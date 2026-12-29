import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTask } from '../src/main/agents/dispatcher/tasks';
import { AgentSession } from '../src/main/agents/session';
import { workers } from '../src/main/agents/workers';
import { automations } from '../src/main/automations';
import { answer, createDecision } from '../src/main/decisions';
import { rerunTask } from '../src/main/ipc/workers';
import { loops } from '../src/main/loops';
import { store } from '../src/main/store';
import { roundOf, usersPick } from '../src/shared/loops';
import { MERGED } from './loopFixtures';
import type { LoopLimits, Repo, Task } from '../src/shared/types';

// The loops as the app runs them (T-0686): the saved state, the Workers and their queue, with a stand-in for the
// Dispatcher's turns; no Claude Code process is started.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-loops-'));
process.on('exit', () => { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch { /* the OS temp cleanup takes it */ } });
process.env.OMA_DATA_DIR = tmp;
const SETTINGS = {
  home: path.join(tmp, 'home'), language: 'en', notifications: false, claudeRules: false, claudeMemory: false, selfReview: false, maxWorkers: 4,
  accounts: [{ id: 'acc', label: 'Test', kind: 'login', plan: 'team' }],
};
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify(SETTINGS));

AgentSession.prototype.send = function () { this.busy = true; this.ev.onStatus?.('busy', ''); };
AgentSession.prototype.interrupt = async function () { this.busy = false; };
store.load();

/** The Dispatcher's side: the steps it was sent, and the loops whose turn it is in. */
const sent: { id: string; text: string }[] = [];
const inTurn = new Set<string>();
let free = true;
automations.start((text, a) => { sent.push({ id: a.id, text }); inTurn.add(a.id); });
automations.stop();
loops.start({ ready: () => free && !inTurn.size, pending: (id) => inTurn.has(id), rerun: (id) => rerunTask(id, 'again', null, [], 'The loop') });

beforeEach(() => {
  sent.length = 0;
  inTurn.clear();
  free = true;
  for (const s of workers.sessions.values()) s.close();
  workers.sessions.clear();
  Object.assign(store.data, { tasks: [], workers: [], decisions: [], automations: [], pendingUpdates: [], chat: [], mergeQueue: [] });
  store.data.repos = ['demo', 'other'].map((name) => ({ name, url: name, path: path.join(tmp, name), description: '', defaultBranch: 'main', addedAt: '' }) as Repo);
});

const begin = (limits: LoopLimits = { rounds: 5 }, steps = ['Improve it'], repo = 'demo') => loops.begin({ repo, steps, limits });
const make = async (title: string, more: Partial<Parameters<typeof createTask>[0]> = {}) => (await createTask({ title, prompt: title, kind: 'other', new_worker: true, ...more } as Parameters<typeof createTask>[0])).task;
const over = (x: Task, patch: Partial<Task> = MERGED) => { Object.assign(x, { finishedAt: new Date().toISOString() }, patch); };
/** The step's turn: it makes these tasks and ends. */
async function turn(id: string, titles: string[] = []) {
  assert.ok(inTurn.has(id), 'the step was sent');
  const made: Task[] = [];
  for (const x of titles) made.push(await make(x, { loop_turn: id }));
  inTurn.delete(id);
  loops.turnEnded(id, 'ok');
  loops.pass();
  return made;
}
const settle = () => new Promise<void>((r) => { setImmediate(r); });

test('loop engine: each step waits for the tasks of the one before, and the round is followed by the next', async () => {
  const a = begin({ rounds: 5 }, ['Propose', 'Build']);
  loops.pass();
  assert.match(sent[0].text, /^\[Automation: Propose\]\nRound 1 · step 1\/2\nPropose$/);
  const [one] = await turn(a.id, ['one']);
  assert.deepEqual(one.loop, { id: a.id, round: 1, step: 0 });
  assert.equal(sent.length, 1, 'waits for the task');
  over(one);
  loops.pass();
  assert.match(sent[1].text, /step 2\/2\nBuild$/);
  await turn(a.id);
  assert.equal(sent.length, 3);
  assert.match(sent[2].text, /Round 2 · step 1\/2/);
  assert.match(loops.note(a), /Built before:\n- T-\d+ "one"/);
});

test('loop engine: a step waits while the Dispatcher is not free, and is sent once', () => {
  free = false;
  const a = begin();
  loops.pass();
  loops.pass();
  assert.equal(sent.length, 0);
  assert.equal(a.loop.turn, 'due');
  free = true;
  loops.pass();
  loops.pass();
  assert.equal(sent.length, 1);
});

test('loop engine: the last round ends it, and the user reads why', async () => {
  const a = begin({ rounds: 1 });
  loops.pass();
  const [one] = await turn(a.id, ['one']);
  over(one);
  loops.pass();
  assert.equal(a.loop.state, 'ended');
  assert.equal(a.loop.why, 'rounds');
  assert.equal(store.data.chat.at(-1)?.ev?.k, 'loopEnded');
  loops.pass();
  assert.equal(sent.length, 1);
});

test('loop engine: at the end time what runs finishes, what waits is cancelled and nothing new starts', async () => {
  const a = begin({ until: new Date(Date.now() + 3_600_000).toISOString() });
  loops.pass();
  const [one] = await turn(a.id, ['one']);
  const two = await make('two', { after_task_id: one.id });
  assert.equal(two.loop?.id, a.id, 'a chained task is the loop\'s');
  loops.pass(Date.now() + 2 * 3_600_000);
  await settle();
  assert.equal(a.loop.state, 'ending');
  assert.equal(one.status, 'running');
  assert.equal(two.status, 'cancelled');
  over(one);
  loops.pass(Date.now() + 2 * 3_600_000);
  assert.equal(a.loop.state, 'ended');
  assert.equal(a.loop.why, 'until');
});

test('loop engine: the spend of its tasks and of its own turns counts toward the limit', async () => {
  const a = begin({ usd: 3 });
  loops.pass();
  loops.spent(a.id, 1);
  loops.spent(null, 50);
  assert.deepEqual(Object.values(a.loop.rounds[0]!.turnUsd ?? {}), [1], 'kept by round and day');
  const [one] = await turn(a.id, ['one']);
  one.spend = { costUsd: 1.5 } as Task['spend'];
  loops.pass();
  assert.equal(a.loop.state, 'running');
  one.spend = { costUsd: 2 } as Task['spend'];
  loops.pass();
  assert.equal(a.loop.state, 'ending');
  // The user raises it: the loop goes on.
  loops.setLimits(a.id, { usd: 10 });
  over(one);
  loops.pass();
  assert.equal(a.loop.state, 'running');
  assert.equal(roundOf(a.loop).n, 2);
  assert.throws(() => loops.setLimits(a.id, {}), /at least one limit/);
});

test('loop engine: a failed task runs once more, and failing again the loop asks after the round', async () => {
  const a = begin();
  loops.pass();
  const [one, two] = await turn(a.id, ['one', 'two']);
  over(one, { status: 'failed' });
  loops.pass();
  loops.pass();
  await settle();
  for (let i = 0; i < 50 && !store.data.tasks.some((x) => x.rerunOf === one.id); i += 1) await settle();
  const again = store.data.tasks.filter((x) => x.rerunOf === one.id);
  assert.equal(again.length, 1, 'one rerun, however often it looks');
  assert.equal(again[0].loop?.id, a.id);
  over(again[0], { status: 'failed' });
  loops.pass();
  assert.equal(a.loop.state, 'running', 'the rest of the round first');
  over(two);
  loops.pass();
  assert.equal(a.loop.state, 'paused');
  assert.equal(a.loop.why, 'failed');
  const card = store.data.decisions.find((d) => d.id === a.loop.ask)!;
  assert.equal(card.userOnly, true);
  answer(card.id, 'Go on');
  await settle();
  loops.pass();
  assert.equal(a.loop.state, 'running');
  assert.equal(roundOf(a.loop).n, 2);
  assert.equal(sent.length, 2);
});

test('loop engine: Stop on the card that asks ends the loop', async () => {
  const a = begin();
  for (let i = 0; i < 3; i += 1) { loops.pass(); inTurn.delete(a.id); loops.turnEnded(a.id, 'failed'); }
  loops.pass();
  assert.equal(a.loop.why, 'error');
  answer(a.loop.ask!, 'Stop');
  await settle();
  assert.equal(a.loop.state, 'ended');
  assert.equal(sent.length, 3);
});

test('loop engine: the loop stays paused when words came with the answer, for the Dispatcher to follow (T-0682)', async () => {
  const a = begin();
  for (let i = 0; i < 3; i += 1) { loops.pass(); inTurn.delete(a.id); loops.turnEnded(a.id, 'failed'); }
  loops.pass();
  answer(a.loop.ask!, 'Go on', true, 'but only one more round');
  await settle();
  assert.equal(a.loop.state, 'paused');
  await loops.stop(a.id, 'now', 'dispatcher');
});

test('loop engine: pause pauses its running tasks and holds the waiting ones, and resume goes on from there', async () => {
  const a = begin();
  loops.pass();
  const [one, two] = await turn(a.id, ['one', 'two']);
  const mine = await make('mine');
  over(two);
  const late = await make('late', { rerun_of: two.id });
  Object.assign(late, { status: 'queued', queueReason: 'slot', workerId: null, startedAt: null });
  await loops.pause(a.id, 'user');
  assert.equal(one.status, 'paused');
  assert.equal(mine.status, 'running', 'the user\'s own task goes on');
  workers.fillSlots();
  assert.equal(late.status, 'queued');
  loops.pass();
  assert.equal(sent.length, 1);
  await loops.resume(a.id, 'user');
  assert.equal(one.status, 'running');
  for (let i = 0; i < 50 && (late.status as string) !== 'running'; i += 1) await settle();
  assert.equal(late.status, 'running');
  assert.equal(roundOf(a.loop).n, 1);
  assert.equal(a.loop.state, 'running');
});

test('loop engine: a task the user had paused themselves stays paused on resume', async () => {
  const a = begin();
  loops.pass();
  const [one, two] = await turn(a.id, ['one', 'two']);
  await workers.pauseTask(one.id, 'user');
  await loops.pause(a.id, 'user');
  await loops.resume(a.id, 'user');
  assert.equal(one.status, 'paused');
  assert.equal(two.status, 'running');
});

test('loop engine: stop now cancels and stops its tasks, keeps branches and PRs, and leaves the user\'s work', async () => {
  const a = begin();
  loops.pass();
  const [run, held, pr, waits] = await turn(a.id, ['run', 'held', 'pr', 'waits']);
  await workers.pauseTask(held.id, 'user');
  over(pr, { status: 'pr_open', prUrl: 'https://github.com/o/r/pull/9', prState: 'OPEN', branch: 'agent/pr' });
  Object.assign(waits, { status: 'queued', queueReason: 'slot', workerId: null, startedAt: null });
  const mine = await make('mine');
  await loops.stop(a.id, 'now', 'user');
  for (let i = 0; i < 50 && run.status === 'running'; i += 1) await settle();
  assert.equal(a.loop.state, 'ended');
  assert.equal(a.loop.why, 'user');
  assert.notEqual(held.status, 'paused');
  assert.equal(waits.status, 'cancelled');
  assert.equal(pr.prState, 'OPEN');
  assert.equal(pr.branch, 'agent/pr');
  assert.equal(mine.status, 'running');
  assert.equal(workers.sessions.get(run.workerId!)?.busy, false, 'its turn was interrupted');
  await assert.rejects(make('more', { loop_turn: a.id }), /starts nothing new/);
});

test('loop engine: stop after this round lets the round finish, and resume takes it back', async () => {
  const a = begin();
  loops.pass();
  const [one] = await turn(a.id, ['one']);
  await loops.stop(a.id, 'after', 'user');
  assert.equal(one.status, 'running');
  await loops.resume(a.id, 'user');
  assert.equal(a.loop.stopAfter, undefined);
  await loops.stop(a.id, 'after', 'user');
  over(one);
  loops.pass();
  assert.equal(a.loop.state, 'ended');
  assert.equal(sent.length, 1);
});

test('loop engine: a restart in the middle of a round neither loses nor repeats it', async () => {
  const a = begin({ rounds: 5 }, ['Propose', 'Build']);
  loops.pass();
  const one = await make('one', { loop_turn: a.id });
  // The app closes during the turn: the state is all that is left, and the turn is with no one.
  store.data.automations = JSON.parse(JSON.stringify(store.data.automations));
  const b = automations.loops()[0];
  inTurn.clear();
  (loops as unknown as { first: boolean }).first = true;
  loops.pass();
  assert.equal(roundOf(b.loop).n, 1);
  assert.equal(b.loop.step, 0);
  assert.equal(b.loop.tries, 0, 'a lost turn is no failure');
  assert.equal(sent.length, 2);
  assert.match(loops.note(b), /was sent before[^]*do not make any of them again[^]*This round so far:\n- T-\d+ "one"/);
  await turn(b.id);
  // Closed again while the task runs: nothing is sent until it is over.
  (loops as unknown as { first: boolean }).first = true;
  loops.pass();
  assert.equal(sent.length, 2);
  over(one);
  loops.pass();
  assert.equal(b.loop.step, 1);
  assert.equal(sent.length, 3);
});

test('loop engine: a pick during a later round joins it, and after the loop it is an ordinary task', async () => {
  const a = begin({ rounds: 2 });
  loops.pass();
  const card = createDecision(usersPick({ source: 'dispatcher', workerId: null, taskId: null, title: 'Which layout?', detail: '', code: null, questionKey: null, msgs: [], userOnly: true, options: [{ label: 'A' }, { label: 'B' }] }) as Parameters<typeof createDecision>[0]);
  loops.noteCard(a.id, card);
  const [one] = await turn(a.id, ['one']);
  over(one);
  loops.pass();
  assert.equal(roundOf(a.loop).n, 2, 'the card does not hold the round');
  assert.match(loops.note(a), /never propose again or answer:\n- Card .* "Which layout\?"/);
  const [two] = await turn(a.id, ['two']);
  answer(card.id, 'B');
  const pick = await make('picked', { loop_id: a.id });
  assert.equal(pick.loop?.round, 2);
  over(two);
  loops.pass();
  assert.equal(a.loop.state, 'running', 'the round waits for the picked work');
  over(pick);
  loops.pass();
  assert.equal(a.loop.state, 'ended');
  assert.equal(a.loop.cards[0].answer, 'B');
  assert.equal((await make('later', { loop_id: a.id })).loop, undefined);
});

test('loop engine: two rounds in a row that only made cards or merged nothing end it', async () => {
  const a = begin();
  for (let i = 1; i <= 2; i += 1) {
    loops.pass();
    a.loop.cards.push({ id: `c${i}`, round: i, title: `Pick ${i}` });
    await turn(a.id);
  }
  assert.equal(a.loop.state, 'ended');
  assert.equal(a.loop.why, 'noMerge');
});

test('loop engine: loops on two repositories go round on their own, one turn at a time, with one slot left free', async () => {
  const a = begin();
  const b = begin({ rounds: 5 }, ['Tidy it'], 'other');
  assert.throws(() => begin(), /One loop per repository/);
  loops.pass();
  assert.equal(sent.length, 1);
  await turn(a.id, ['a1', 'a2']);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].id, b.id);
  const [b1, b2] = await turn(b.id, ['b1', 'b2']);
  assert.equal(b1.status, 'running');
  assert.equal(b2.status, 'queued', 'three of four slots are the loops\'');
  assert.equal((await make('mine')).status, 'running');
  const [a1, a2] = store.data.tasks.filter((x) => x.loop?.id === a.id);
  over(a1);
  over(a2);
  loops.pass();
  assert.equal(roundOf(a.loop).n, 2);
  assert.equal(roundOf(b.loop).n, 1);
});

test('loop engine: a loop is not among the automations the user edits, and ends when its repository goes', () => {
  const a = begin();
  assert.equal(automations.list().length, 0);
  assert.equal(automations.remove(a.id), false);
  store.data.repos = [];
  loops.pass();
  assert.equal(a.loop.why, 'repo');
});
