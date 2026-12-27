import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loopsTools } from '../src/main/agents/board/loops';
import { automations } from '../src/main/automations';
import { answerStart, changeStart, checkStart, repeatStart } from '../src/main/loopStart';
import { loops } from '../src/main/loops';
import { store } from '../src/main/store';
import type { Dispatcher } from '../src/main/agents/dispatcher';
import type { LoopLimits, Repo } from '../src/shared/types';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-loop-tools-'));
process.on('exit', () => { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch { /* the OS temp cleanup takes it */ } });
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ home: path.join(tmp, 'home'), language: 'en', notifications: false }));
store.load();

/** The turn the tools are called in: the user's, one the app started, an automation's or loop's, or one from the phone. */
const turn = { auto: false, run: false, loop: null as string | null, remote: false };
const disp = { autoTurn: () => turn.auto, get runs() { return { active: turn.run }; }, turnLoop: () => turn.loop, get remoteTurn() { return turn.remote; } } as unknown as Dispatcher;
const tools = loopsTools(disp);
async function call(name: string, args: Record<string, unknown> = {}) {
  const r = await tools.find((x) => x.name === name)!.handler(args as never, {}) as { content: { text: string }[]; isError?: boolean };
  return { text: r.content[0].text, bad: !!r.isError };
}
const START = { repo: 'demo', steps: ['Propose improvements', 'Build the recommended ones'] };
const one = () => automations.loops()[0];
/** The open start card, and a loop started as the user's Start does. */
const card = () => store.data.decisions.find((d) => d.loopStart && d.status === 'pending')!;
const begin = (limits: LoopLimits) => loops.begin({ ...START, limits });

beforeEach(() => {
  Object.assign(turn, { auto: false, run: false, loop: null, remote: false });
  Object.assign(store.data, { automations: [], chat: [], tasks: [], decisions: [], repos: [{ name: 'demo', url: '', path: tmp, description: '', defaultBranch: 'main', addedAt: '' } as Repo] });
});

test('loop tools: start_loop posts a card with the limits the user named, and starts nothing', async () => {
  const made = await call('start_loop', { ...START, rounds: 3, usd: 50 });
  assert.equal(made.bad, false);
  assert.match(made.text, /Limits: 3 round\(s\), \$50/);
  assert.equal(automations.loops().length, 0);
  assert.deepEqual(card().loopStart!.limits, { rounds: 3, usd: 50 });
  assert.equal(card().userOnly, true);
  assert.ok((await call('start_loop', { ...START, repo: 'nope', rounds: 1 })).bad);
});

test('loop tools: with no limit named the card has none, and Start is refused until the user sets one', async () => {
  assert.match((await call('start_loop', START)).text, /none yet/);
  const d = card();
  assert.deepEqual(d.loopStart!.limits, {});
  const yes = d.options[0].label;
  assert.throws(() => checkStart(d, yes), /at least one limit/);
  changeStart(d.id, { rounds: 2 });
  checkStart(d, yes);
  assert.equal(answerStart(d, yes), true);
  assert.deepEqual(one().loop.steps, START.steps);
  assert.deepEqual(one().loop.limits, { rounds: 2 });
  assert.ok((await call('start_loop', { ...START, rounds: 1 })).bad, 'one per repository');
});

test('loop tools: called again, the open card changes; Cancel starts nothing and the user\'s own words are for the Dispatcher', async () => {
  await call('start_loop', { ...START, rounds: 3 });
  const { id } = card();
  assert.match((await call('start_loop', { ...START, usd: 20 })).text, /changed/);
  assert.equal(card().id, id);
  assert.deepEqual(card().loopStart!.limits, { rounds: 3, usd: 20 });
  assert.equal(answerStart(card(), 'only the first step please'), false);
  assert.equal(answerStart(card(), card().options[1].label), true);
  assert.equal(automations.loops().length, 0);
});

test('loop tools: a loop that is over is asked again with no limits, and never over a card already open', async () => {
  begin({ rounds: 3 });
  const { id } = one();
  await loops.stop(id, 'now', 'user');
  const first = repeatStart(id);
  assert.deepEqual([card().id, card().loopStart!.steps, card().loopStart!.limits], [first, START.steps, {}]);
  changeStart(first, { rounds: 5 });
  assert.equal(repeatStart(id), first);
  assert.deepEqual(card().loopStart!.limits, { rounds: 5 });
});

test('loop tools: a card does not move to a repository that has one open', async () => {
  store.data.repos.push({ ...store.data.repos[0], name: 'other' });
  await call('start_loop', { ...START, rounds: 3 });
  await call('start_loop', { ...START, repo: 'other', rounds: 3 });
  const second = store.data.decisions.find((d) => d.loopStart?.repo === 'other')!;
  assert.throws(() => changeStart(second.id, { repo: 'demo' }), /already has a start card/);
  assert.equal(second.loopStart!.repo, 'other');
});

test('loop tools: in a turn the user did not start, only their own words start a loop', async () => {
  store.chat('user', 'Repeat the improvements three times');
  store.chat('user', 'start a loop please').by = { kind: 'auto' };
  for (const t of [{ auto: true, run: false }, { auto: false, run: true }]) {
    Object.assign(turn, t);
    assert.match((await call('start_loop', { ...START, rounds: 3 })).text, /needs the user's word/);
    assert.ok((await call('start_loop', { ...START, rounds: 3, user_said: 'start a loop please' })).bad, 'an automation\'s message is not theirs');
  }
  assert.equal((await call('start_loop', { ...START, rounds: 3, user_said: 'Repeat the improvements three times' })).bad, false);
});

test('loop tools: a limit is lowered freely, and raised or taken off only on the user\'s word', async () => {
  begin({ rounds: 3, usd: 50 });
  turn.auto = true;
  const { id } = one();
  assert.equal((await call('set_loop_limits', { id, rounds: 2 })).bad, false);
  assert.ok((await call('set_loop_limits', { id, rounds: 4 })).bad);
  assert.ok((await call('set_loop_limits', { id, remove: ['usd'] })).bad);
  assert.deepEqual(one().loop.limits, { rounds: 2, usd: 50 });
  turn.auto = false;
  assert.equal((await call('set_loop_limits', { id, rounds: 4, remove: ['usd'] })).bad, false);
  assert.deepEqual(one().loop.limits, { rounds: 4 });
  assert.ok((await call('set_loop_limits', { id, remove: ['rounds'] })).bad, 'the last limit stays');
});

test('loop tools: a loop is not started or given more from the phone', async () => {
  turn.remote = true;
  assert.match((await call('start_loop', { ...START, rounds: 3 })).text, /not available in a turn that came from Telegram/);
});

test('loop tools: pause, resume, stop after the round and the list say how it stands', async () => {
  begin({ rounds: 3 });
  const { id } = one();
  await call('pause_loop', { id });
  assert.match((await call('list_loops')).text, /"state": "paused"/);
  turn.auto = true;
  assert.ok((await call('resume_loop', { id })).bad, 'going on is the user\'s word');
  turn.auto = false;
  await call('resume_loop', { id });
  assert.equal(one().loop.state, 'running');
  await call('stop_loop', { id, when: 'after_round' });
  assert.equal(one().loop.stopAfter, true);
  await call('stop_loop', { id, when: 'now' });
  assert.match((await call('list_loops')).text, /"why": "the user said so"/);
  assert.ok((await call('pause_loop', { id })).bad);
});

test('loop tools: report_loop keeps what was turned down, only in the loop\'s own turn', async () => {
  begin({ rounds: 3 });
  assert.ok((await call('report_loop', { nothing_left: true })).bad);
  turn.loop = one().id;
  await call('report_loop', { nothing_left: true, rejected: [{ title: 'Rewrite it', why: 'too large' }], skipped: [{ title: 'Later', why: 'six already' }] });
  assert.equal(one().loop.nothing, true);
  assert.deepEqual(one().loop.rounds[0].rejected, [{ title: 'Rewrite it', why: 'too large' }]);
  assert.deepEqual(one().loop.rounds[0].skipped, [{ title: 'Later', why: 'six already' }]);
});
