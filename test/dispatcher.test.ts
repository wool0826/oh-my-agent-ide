import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dispatcher } from '../src/main/agents/dispatcher';
import { boardTools } from '../src/main/agents/board/list';
import { accountsOffLines, readWorker } from '../src/main/agents/dispatcher/lines';
import { systemPrompt } from '../src/main/agents/dispatcher/prompt';
import { createTask } from '../src/main/agents/dispatcher/tasks';
import { workers } from '../src/main/agents/workers';
import { bots } from '../src/main/bots';
import { saveEntry, writeMemory } from '../src/main/memory';
import { AgentSession } from '../src/main/agents/session';
import { store } from '../src/main/store';
import { checkDeadlines } from '../src/main/decisionDeadlines';
import { stepDecision } from '../src/main/decisions';
import { userAnswer } from '../src/main/ipc/decisions';
import { partsAnswer, partsNote } from '../src/shared/decisionParts';
import { loadSettings } from '../src/main/settings';
import type { Task, Worker } from '../src/shared/types';
import { outbox } from '../src/main/remote/bridge';
import { withReply } from '../src/shared/reply';
import { localStamp } from '../src/shared/schedule';

// Settings and the IDE home live in a temp folder. Nothing here reads them until a test runs.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-dispatcher-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({
  home: path.join(tmp, 'home'), language: 'en', claudeRules: false, claudeMemory: false, selfReview: false,
  accounts: [{ id: 'acc', label: 'Test', kind: 'login', plan: 'team' }],
}));

/** What the Dispatcher's session was sent, in order. No Claude Code process is started. */
let sent: string[] = [];
AgentSession.prototype.send = function (text: string) {
  sent.push(text);
  this.busy = true;
  this.ev.onStatus?.('busy', '');
};

const AUTO = '[Automatic turn] No message from the user: the Worker updates above started this turn. Judge them, tell the user only what they should know, and act only where needed. If there is nothing to say or do, reply with exactly NOOP.';
const WAIT_MS = 5;
/** Longer than the wait in which Worker news is gathered. */
const settled = () => new Promise((r) => setTimeout(r, WAIT_MS * 8));
const limit = (on: boolean) => { loadSettings().accounts[0].limitedUntil = on ? new Date(Date.now() + 3600_000).toISOString() : null; };
/** The Dispatcher's turn says this and ends. */
function turn(text: string) {
  const s = dispatcher.session as unknown as { handle(m: unknown): void };
  s.handle({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text }] } });
  s.handle({ type: 'result', subtype: 'success', is_error: false, result: text });
}
/** What would go to the phone. */
let phone: string[] = [];
outbox.tell = (n) => { if (n.type === 'reply') phone.push(n.text); return true; };
/** The turn in progress says this; the session has more queued, so another turn follows. */
function queuedTurn(text: string) {
  const s = dispatcher.session as unknown as { handle(m: unknown): void; ev: { onTurnEnd(r: { queued: boolean }): void } };
  s.handle({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text }] } });
  s.ev.onTurnEnd({ queued: true });
}
/** Worker news worth a Dispatcher turn. */
const news = (text: string) => store.pushUpdate(text, true);
const said = () => store.data.chat.filter((c) => c.kind === 'dispatcher').map((c) => c.text);
const events = () => store.data.chat.filter((c) => c.kind === 'event').map((c) => c.text);

// As the app wires it.
store.on('wake', () => dispatcher.wake());

beforeEach(() => {
  dispatcher.close();
  dispatcher.wakeDelay = WAIT_MS;
  const d = dispatcher as unknown as { held: string[]; heldReply: unknown; cutOff: boolean; wakeDue: boolean; lastVia: string; userSpoke(): void };
  d.held = [];
  d.lastVia = 'desktop';
  phone = [];
  d.heldReply = undefined;
  d.cutOff = false;
  d.wakeDue = false;
  d.userSpoke();
  Object.assign(store.data, { workers: [], tasks: [], chat: [], pendingUpdates: [], dispatcher: { sessionId: null, date: null, contextTokens: 0, accountId: null } });
  sent = [];
  store.takeReports();
  limit(false);
});

test('Worker news worth a turn starts one by itself, several items together; other news waits for the next message', async () => {
  store.pushUpdate('W-1 (T-1) notes: half way.');
  await settled();
  assert.deepEqual(sent, [], 'a note starts no turn');

  news('W-1 answered your question "Which file?": src/parse.ts');
  news('W-2 T-2 "Task" done: Done');
  assert.deepEqual(sent, [], 'not before the news has settled');
  await settled();
  assert.deepEqual(sent, [
    `[Worker updates]\n- W-1 (T-1) notes: half way.\n- W-1 answered your question "Which file?": src/parse.ts\n- W-2 T-2 "Task" done: Done\n\n${AUTO}`,
  ]);
  assert.deepEqual(store.data.pendingUpdates, []);
});

test('news that comes while the Dispatcher is in a turn gets its own turn when that one ends', async () => {
  dispatcher.send('Hello');
  news('W-1 T-1 "Task" failed: It broke.');
  await settled();
  assert.deepEqual(sent, ['Hello']);
  turn('Hi.');
  await settled();
  assert.equal(sent.length, 2);
  assert.equal(sent[1], `[Worker updates]\n- W-1 T-1 "Task" failed: It broke.\n\n${AUTO}`);
});

test('an update waiting to install sees the turn for Worker news coming, but not news held by a usage limit', async () => {
  let seen: boolean | null = null;
  const look = () => { seen ??= dispatcher.wakeSoon; };
  store.on('changed', look);
  news('W-1 T-1 "Task" done: Done');
  store.off('changed', look);
  assert.equal(seen, true, 'already due when the news is told as a change');
  await settled();
  assert.deepEqual([dispatcher.wakeSoon, dispatcher.busy], [false, true]);
  turn('T-1 is done.');

  limit(true);
  news('W-2 T-2 "Task" failed: It broke.');
  assert.equal(dispatcher.wakeSoon, true);
  await settled();
  assert.deepEqual([dispatcher.wakeSoon, dispatcher.wakePending, dispatcher.busy], [false, true, false]);
});

test("a message from the user takes the waiting news along, so no turn starts for it afterwards", async () => {
  news('W-1 T-1 "Task" done: Done');
  dispatcher.send('What is going on?');
  assert.deepEqual(sent, ['[Worker updates]\n- W-1 T-1 "Task" done: Done\n\nWhat is going on?']);
  turn('T-1 is done.');
  await settled();
  assert.equal(sent.length, 1);
});

test('an automatic turn with nothing to say answers NOOP, which the chat does not show', async () => {
  news('W-1 T-1 "Task" done: Done');
  await settled();
  turn('NOOP');
  assert.deepEqual(said(), []);

  news('W-1 answered your question "Which file?": src/parse.ts');
  await settled();
  turn('The parser is in src/parse.ts, W-1 says.');
  assert.deepEqual(said(), ['The parser is in src/parse.ts, W-1 says.']);

  // A reply of only NOOP is hidden in any turn; one that mentions NOOP among other words is shown.
  dispatcher.send('Reply with NOOP.');
  turn('NOOP');
  assert.deepEqual(said(), ['The parser is in src/parse.ts, W-1 says.']);
  dispatcher.send('Anything new?');
  turn('Nothing new, so NOOP.');
  assert.deepEqual(said(), ['The parser is in src/parse.ts, W-1 says.', 'Nothing new, so NOOP.']);
});

test('acting on Worker news by itself stops after 8 turns in a row; the next message from the user starts it over', async () => {
  for (let i = 1; i <= 8; i++) {
    news(`news ${i}`);
    await settled();
    assert.equal(sent.length, i);
    dispatcher.acted();
    turn('Created the next task.');
  }
  news('news 9');
  news('news 10');
  await settled();
  assert.equal(sent.length, 8);
  assert.deepEqual(events(), ['The Dispatcher acted on Worker news 8 times in a row and stopped following up by itself. Send a message to continue.']);
  assert.deepEqual(store.data.pendingUpdates, ['news 9', 'news 10'], 'kept for the next message');

  dispatcher.send('Go on.');
  assert.equal(sent[8], '[Worker updates]\n- news 9\n- news 10\n\nGo on.');
  turn('Going on.');
  news('news 11');
  await settled();
  assert.equal(sent.length, 10);
});

test('automatic turns that only report do not count towards that limit', async () => {
  for (let i = 1; i <= 10; i++) {
    news(`news ${i}`);
    await settled();
    turn(i % 2 ? 'NOOP' : 'T-1 is done.');
  }
  assert.equal(sent.length, 10);
  assert.deepEqual(events(), []);
});

test('in automatic turns the Dispatcher writes to one Worker three times at most, until the user speaks', async () => {
  dispatcher.send('Ask W-1 as often as you like.');
  for (let i = 0; i < 5; i++) { assert.equal(dispatcher.mayWrite('W-1'), null, "the user's own turn has no such limit"); dispatcher.wrote('W-1'); }
  turn('Asked.');

  for (let i = 1; i <= 3; i++) {
    news(`W-1 answered your question "Q${i}": A${i}`);
    await settled();
    assert.equal(dispatcher.mayWrite('W-1'), null);
    dispatcher.wrote('W-1');
    turn('Asked again.');
  }
  news('W-1 answered your question "Q4": A4');
  await settled();
  assert.match(dispatcher.mayWrite('W-1') ?? '', /^Not sent: you have written to W-1 3 times since the user last spoke/);
  assert.equal(dispatcher.mayWrite('W-2'), null, 'another Worker has its own count');
  turn('W-1 and I went back and forth three times; here is where it stands.');

  dispatcher.send('Ask once more.');
  turn('Asked.');
  news('W-1 answered your question "Q5": A5');
  await settled();
  assert.equal(dispatcher.mayWrite('W-1'), null);
});

test('while a usage limit holds every account, the news waits and starts its turn when the limit resets', async () => {
  limit(true);
  news('W-1 T-1 "Task" done: Done');
  await settled();
  assert.deepEqual(sent, []);
  assert.equal(store.data.pendingUpdates.length, 1);
  limit(false);
  dispatcher.retryHeld();
  assert.deepEqual(sent, [`[Worker updates]\n- W-1 T-1 "Task" done: Done\n\n${AUTO}`]);
});

test("read_worker shows what a Worker is doing, what is unanswered, and the latest of its conversation, long messages cut", async () => {
  const at = new Date();
  const hhmm = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  const w: Worker = {
    id: 'W-7', title: 'Worker', model: 'claude-opus-5-5', accountId: null, sessionId: 'sid', cwd: tmp, repo: 'app',
    status: 'idle', statusText: 'Waiting for the Dispatcher', contextTokens: 120_400, taskIds: [], createdAt: at.toISOString(), lastActiveAt: at.toISOString(), knowledge: '',
    ask: { text: 'Which file holds the parser?', at: at.toISOString() },
    request: { text: 'I need the bucket name.', at: at.toISOString() },
  };
  store.data.workers.push(w);
  assert.equal(await readWorker('W-0'), null);
  assert.match((await readWorker(w.id))!, /\(latest 0 of 0 messages, oldest first\)\n\(empty\)$/);

  store.log(w.id, 'dispatcher', '[Task T-1] Do it.');
  store.log(w.id, 'worker', 'Looking at the parser.');
  store.log(w.id, 'worker', `RESULT: Done\n${'x'.repeat(2000)}`);
  const view = (await readWorker(w.id, 2))!;
  assert.ok(view.startsWith('- W-7 [idle] app, '), view);
  assert.ok(view.includes('context 120K\n  Now: Waiting for the Dispatcher\n  Tasks: none'), view);
  assert.ok(view.includes(`\n  Has not answered your question yet (asked ${hhmm}): Which file holds the parser?`), view);
  assert.ok(view.includes(`\n  Waits for your answer (since ${hhmm}): I need the bucket name.`), view);
  assert.ok(view.includes('Conversation (latest 2 of 3 messages, oldest first)\n'), view);
  assert.ok(!view.includes('[Task T-1]'), 'only the latest two');
  // The messages are logged now, which may be a minute after `at`.
  assert.match(view, /\[\d\d:\d\d worker\] Looking at the parser\.\n\n\[\d\d:\d\d worker\] RESULT: Done\n/);
  assert.ok(view.endsWith('… (513 more characters cut)'), view.slice(-60));
});

test("a Worker's line says a task is merged by its PR or in a local-only repository (T-0635)", async () => {
  const at = new Date().toISOString();
  const task = (id: string, over: Partial<Task>): Task => ({
    id, title: id, prompt: '', kind: 'code', repo: null, workerId: 'W-635', status: 'done', branch: `agent/${id.toLowerCase()}`, prUrl: null, prState: null,
    summary: null, files: [], createdAt: at, updatedAt: at, finishedAt: at, reviewSyncedAt: null, seenCommentIds: [], ...over,
  });
  const url = 'https://github.com/o/r/pull/1';
  const added = [task('T-635', { mergeCommit: 'abc1234def' }), task('T-636', {}), task('T-637', { prUrl: url, prState: 'MERGED' })];
  store.data.tasks.push(...added);
  store.data.workers.push({
    id: 'W-635', title: 'Worker', model: 'claude-opus-5-5', accountId: null, sessionId: 'sid', cwd: tmp, repo: null,
    status: 'idle', statusText: '', contextTokens: 0, taskIds: added.map((x) => x.id), createdAt: at, lastActiveAt: at, knowledge: '',
  });
  try {
    const view = (await readWorker('W-635'))!;
    assert.ok(view.includes(`Tasks: T-635 T-635 (done merged); T-636 T-636 (done); T-637 T-637 (done ${url} merged)`), view);
  } finally {
    store.data.tasks = store.data.tasks.filter((x) => !added.includes(x));
    store.data.workers = store.data.workers.filter((w) => w.id !== 'W-635');
  }
});

test('a memory change is told once with the next message, in the same session; its own is not (T-0393, T-0670)', async () => {
  saveEntry('preference', 'Reply in Korean.', null, { always: true });
  dispatcher.send('Hello.');
  const first = dispatcher.session;
  turn('Hi.');
  dispatcher.send('Nothing changed.');
  assert.ok(!sent.at(-1)!.includes('[Memory updated]'), 'the session began with it');
  turn('Right.');
  // By hand in the Memory view, by a card into a topic file, and by the session's own tool.
  writeMemory('preferences.md', '# Prefs\n\n- Reply in English.\n');
  const card = saveEntry('preference', 'Buttons show an icon only.');
  dispatcher.memorySaved(card.file, 'Buttons show an icon only.');
  await callTool('remember', { scope: 'preference', text: 'At most two Workers.', always: true });
  dispatcher.send('Go on.');
  assert.equal(dispatcher.session, first);
  const msg = sent.at(-1)!;
  assert.match(msg, /\[Memory updated\]\n- Taken out of preferences\.md: Reply in Korean\..*\n- preferences\.md: Reply in English\.\n- Index: preferences\/ui\.md: .+\n- preferences\/ui\.md: Buttons show an icon only\./);
  assert.doesNotMatch(msg, /two Workers/);
  turn('Noted.');
  dispatcher.send('And now?');
  assert.ok(!sent.at(-1)!.includes('[Memory updated]'));
  turn('All told.');
});

test('a new day never cuts the turn under way; the next message starts a new session, said in the chat, with the end of the earlier conversation (M6)', async () => {
  dispatcher.send('Fix the login bug.');
  const first = dispatcher.session;
  store.data.dispatcher.sessionId = 'yesterday';
  turn('On it.');
  dispatcher.send('Also the footer.');
  // Midnight passes during that turn: the message goes to the same session, which is not closed.
  store.data.dispatcher.date = '2000-01-01';
  dispatcher.send('And the header.');
  assert.equal(dispatcher.session, first);
  assert.equal(first?.closed, false);
  turn('Both noted.');
  dispatcher.send('Status?');
  assert.notEqual(dispatcher.session, first);
  assert.ok(events().some((e) => e.startsWith('A new day: the Dispatcher started a new conversation')));
  const msg = sent[sent.length - 1];
  assert.match(msg, /^\[Earlier conversation\] A new day started/);
  assert.match(msg, /- User \([^)]*\): Fix the login bug\./);
  assert.match(msg, /- You \([^)]*\): Both noted\./);
  assert.match(msg, /\n\nStatus\?$/);
  // Only the first message of the new session carries it.
  turn('All quiet.');
  dispatcher.send('Thanks.');
  assert.equal(sent[sent.length - 1], 'Thanks.');
});

test('a context refresh during a turn starts the fresh session with the next message after it', async () => {
  dispatcher.send('Hello.');
  const first = dispatcher.session;
  dispatcher.refreshContext();
  assert.equal(dispatcher.session, first);
  turn('Hi.');
  dispatcher.send('Again.');
  assert.notEqual(dispatcher.session, first);
  assert.equal(first?.closed, true);
});

test('create_task with a Worker that does not exist, or one of another repository, is refused before any task is made (M2, T-0322)', async () => {
  await assert.rejects(createTask({ title: 'Lost', prompt: 'Do it.', kind: 'other', worker_id: 'W-404' }), /No such Worker: W-404/);
  assert.equal(store.data.tasks.length, 0);
  if (!store.repo('d6')) store.data.repos.push({ name: 'd6', url: '', path: tmp, description: '', defaultBranch: 'main', addedAt: '' } as never);
  const at = new Date().toISOString();
  store.data.workers.push({ id: 'W-9', title: 'Worker', model: 'claude-opus-5-5', accountId: null, sessionId: null, cwd: tmp, repo: null, status: 'idle', statusText: '', contextTokens: 0, taskIds: [], createdAt: at, lastActiveAt: at, knowledge: '' });
  await assert.rejects(createTask({ title: 'Code', prompt: 'Do it.', kind: 'code', repo: 'd6', worker_id: 'W-9' }), /W-9 works on general, so it cannot take a d6 task/);
  assert.equal(store.data.tasks.length, 0);
  assert.equal(store.data.chat.some((c) => c.kind === 'error'), false, 'no failed task in the chat either');
});

test('create_task refuses plan_first on a Codex model, which has no read-only plan step (T-0322)', async () => {
  await assert.rejects(createTask({ title: 'Plan', prompt: 'Do it.', kind: 'other', model_id: 'gpt-5.5', plan_first: true }), /a Codex model, which has no read-only plan step/);
  const at = new Date().toISOString();
  store.data.workers.push({ id: 'W-7', title: 'Worker', model: 'gpt-5.5', accountId: null, sessionId: null, cwd: tmp, repo: null, status: 'idle', statusText: '', contextTokens: 0, taskIds: [], createdAt: at, lastActiveAt: at, knowledge: '' });
  await assert.rejects(createTask({ title: 'Plan', prompt: 'Do it.', kind: 'other', worker_id: 'W-7', plan_first: true }), /W-7 runs .*Pick a Claude model or another Worker/);
  assert.equal(store.data.tasks.length, 0);
});

test('create_task: a task of a bot that plans first runs on a Claude model instead of failing on Codex (T-0322)', async () => {
  if (!store.repo('d4')) store.data.repos.push({ name: 'd4', url: '', path: tmp, description: '', defaultBranch: 'main', addedAt: '' } as never);
  const bot = bots.add({ name: 'planner', repo: 'd4', job: 'Look.', permission: 'plan', telegram: false, template: 'custom', triggers: [] });
  const assign = workers.assign;
  try {
    let runs = '';
    workers.assign = async (_t, _w, model) => { runs = model ?? ''; return null as never; };
    const { task } = await createTask({ title: 'Look', prompt: 'Look.', kind: 'other', model_id: 'gpt-5.5', bot_id: bot.id });
    assert.equal(task.planFirst, true);
    assert.match(task.model ?? runs, /^claude/);
  } finally {
    workers.assign = assign;
    bots.remove(bot.id);
  }
});

test('create_task: a Worker still on a task takes a new one only after it, never started beside it', async () => {
  const at = new Date().toISOString();
  store.data.workers.push({ id: 'W-8', title: 'Worker', model: 'claude-opus-5-5', accountId: null, sessionId: null, cwd: tmp, repo: null, status: 'running', statusText: '', contextTokens: 0, taskIds: ['T-1'], createdAt: at, lastActiveAt: at, knowledge: '' });
  store.data.tasks.push({ id: 'T-1', title: 'First', prompt: '', kind: 'other', repo: null, workerId: 'W-8', status: 'running', branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: at, updatedAt: at, startedAt: at, finishedAt: null, reviewSyncedAt: null, seenCommentIds: [] } as Task);
  await assert.rejects(createTask({ title: 'Second', prompt: 'Do it.', kind: 'other', worker_id: 'W-8' }), /W-8 is still on T-1 \(running\)\. Give it the new task with after_task_id: T-1/);
  assert.deepEqual(store.data.tasks.map((x) => x.id), ['T-1'], 'no task was made');
  // Its PR already merged: after_task_id waits for nothing, so the advice is not to use it again.
  Object.assign(store.data.tasks[0], { prUrl: 'https://github.com/o/r/pull/1', prState: 'MERGED' });
  await assert.rejects(createTask({ title: 'Second', prompt: 'Do it.', kind: 'other', worker_id: 'W-8', after_task_id: 'T-1' }), /PR of T-1 is already merged, so there is nothing to wait for\. Send more instructions/);
  Object.assign(store.data.tasks[0], { prUrl: null, prState: null });
  const { task } = await createTask({ title: 'Second', prompt: 'Do it.', kind: 'other', worker_id: 'W-8', after_task_id: 'T-1' });
  assert.equal(task.status, 'blocked');
  assert.deepEqual(store.data.workers[0].taskIds, ['T-1', task.id]);
  // Pinned, it is that Worker's open work: nothing else is given to it meanwhile.
  assert.equal(task.workerId, 'W-8');
});

test('create_task: a burst of 13 tasks, 11 of them chained, makes no more Workers than can run at once (T-0146)', async () => {
  loadSettings().maxWorkers = 3;
  const made: Awaited<ReturnType<typeof createTask>>[] = [];
  for (const title of ['Parser cleanup', 'Login screen']) made.push(await createTask({ title, prompt: 'Do it.', kind: 'other' }));
  for (let i = 0; i < 11; i++) {
    const after = made[i % 2 === 0 ? made.length - 2 : made.length - 1].task.id;
    made.push(await createTask({ title: `Step ${i + 1}`, prompt: 'Do it.', kind: 'other', after_task_id: after }));
  }
  const chainedOnes = made.slice(2);
  // Only the two that can start have a Worker; the chained ones keep theirs for later.
  assert.equal(store.data.workers.length, 2);
  assert.deepEqual(chainedOnes.map((r) => [r.worker, r.task.workerId, r.task.status]), chainedOnes.map(() => [null, null, 'blocked']));
  assert.equal(chainedOnes[0].task.model, 'claude-opus-5-5');
});

test('a Dispatcher turn the user stopped shows as stopped, not as a red error; a real failure still does', async () => {
  const end = () => (dispatcher.session as unknown as { handle(m: unknown): void }).handle({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'Request was aborted.' });
  const errors = () => store.data.chat.filter((c) => c.kind === 'error').map((c) => c.text);
  dispatcher.send('Plan the week');
  assert.equal(dispatcher.busy, true);
  await dispatcher.stop();
  end();
  assert.deepEqual(errors(), []);
  assert.deepEqual(events().slice(-1), ['Dispatcher stopped by user']);
  // The next turn that fails is not taken for a Stop.
  dispatcher.send('Again');
  end();
  assert.equal(errors().length, 1);
});

test('a Stop whose turn ended without a status does not mark the next turn as stopped', async () => {
  const s = () => dispatcher.session as unknown as { busy: boolean; handle(m: unknown): void };
  const errors = () => store.data.chat.filter((c) => c.kind === 'error').length;
  dispatcher.send('Plan the week');
  const before = errors();
  // Stop while busy, but the turn goes quiet with no result.
  const pending = dispatcher.stop();
  s().busy = false;
  await pending;
  dispatcher.send('Again');
  s().handle({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'Boom.' });
  assert.equal(errors(), before + 1);
});

/** The chat's messages from the Dispatcher with the report each answers. */
const replies = () => store.data.chat.filter((c) => c.kind === 'dispatcher').map((c) => [c.text, c.replyTo ?? null]);
const card = (id: string) => store.chat('result', 'Done', id);

test("an automatic turn started by one Worker's report answers that report; several reports leave it top level", async () => {
  card('T-1');
  store.pushUpdate('W-1 T-1 "Task" done: Done', true, 'T-1');
  // A note with no report does not change which report the turn answers.
  store.pushUpdate('W-2 (T-2) notes: half way.');
  await settled();
  turn('T-1 is done; PR #7 is ready.');
  assert.deepEqual(replies(), [['T-1 is done; PR #7 is ready.', 'T-1']]);

  card('T-2');
  card('T-3');
  store.pushUpdate('W-2 T-2 "Task" done: Done', true, 'T-2');
  store.pushUpdate('W-3 T-3 "Task" failed: It broke.', true, 'T-3');
  await settled();
  turn('Two reports.');
  assert.deepEqual(replies()[1], ['Two reports.', null]);
});

test('a message the user files under a report, and the answer to it, go under that card; a plain message does not', async () => {
  card('T-1');
  dispatcher.send('[Reply to W-1]' + String.fromCharCode(10) + '> Task: Done' + String.fromCharCode(10, 10) + 'Why?', [], 'T-1');
  assert.equal(store.data.chat.find((c) => c.kind === 'user')?.replyTo, 'T-1');
  turn('Because.');
  dispatcher.send('Something else.');
  turn('Sure.');
  assert.deepEqual(replies(), [['Because.', 'T-1'], ['Sure.', null]]);
  // No such card in the chat: a plain message.
  dispatcher.send('About T-9?', [], 'T-9');
  assert.equal(store.data.chat.filter((c) => c.kind === 'user').pop()?.replyTo, undefined);
});

test('a reply to a Dispatcher message opens a thread on it; a reply to one of its replies stays in that thread', async () => {
  dispatcher.send('Plan?');
  turn('Here is the plan.');
  const root = store.data.chat.filter((c) => c.kind === 'dispatcher').pop()!;
  dispatcher.send('And step 2?', [], root.id);
  turn('Step 2 is tests.');
  const answer = store.data.chat.filter((c) => c.kind === 'dispatcher').pop()!;
  assert.equal(answer.replyTo, root.id);
  dispatcher.send('Which tests?', [], answer.id);
  assert.equal(store.data.chat.filter((c) => c.kind === 'user').pop()?.replyTo, root.id);
  turn('Unit.');
  // The user's own message is no root: a reply to it is a plain message.
  const mine = store.data.chat.filter((c) => c.kind === 'user' && !c.replyTo).pop()!;
  dispatcher.send('Again', [], mine.id);
  assert.equal(store.data.chat.filter((c) => c.kind === 'user').pop()?.replyTo, undefined);
});

test("the user's message to the Dispatcher's turn in progress: its answer goes where the message was filed", async () => {
  card('T-1');
  dispatcher.send('Hello');
  dispatcher.send('And T-1?', [], 'T-1');
  const s = dispatcher.session as unknown as { handle(m: unknown): void; ev: { onTurnEnd(r: { queued: boolean }): void } };
  s.handle({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text: 'Hi.' }] } });
  s.ev.onTurnEnd({ queued: true });
  s.handle({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text: 'T-1 is fine.' }] } });
  assert.deepEqual(replies(), [['Hi.', null], ['T-1 is fine.', 'T-1']]);
});

test('a reply held by a usage limit: the answer, when it goes, is filed under the same card', async () => {
  card('T-1');
  dispatcher.send('Hello');
  turn('Hi.');
  limit(true);
  dispatcher.close();
  dispatcher.send('About T-1?', [], 'T-1');
  assert.equal(sent.length, 1, 'held');
  limit(false);
  dispatcher.retryHeld();
  turn('T-1 is fine.');
  assert.deepEqual(replies(), [['Hi.', null], ['T-1 is fine.', 'T-1']]);
});

test('dispatcher: under "[Away]" it decides ordinary choices itself and keeps request_decision for needs_user', () => {
  for (const p of [systemPrompt(), systemPrompt(true)]) {
    assert.match(p, /"\[Away\]" under a message means the user is away/);
    assert.match(p, /answer it with send_to_worker/);
    assert.match(p, /Use needs_user true only for what only the user may decide/);
    // A choice made without a card leaves nothing in the return summary (T-0387 F1).
    assert.match(p, /still goes through request_decision, with needs_user false, recommended set to your pick and your reason in why/);
    assert.match(p, /Do not make such a choice without a card while away/);
  }
});

test('dispatcher: a short request gets its target pinned with scope, a card only for two equal targets, no unasked screen elements', () => {
  for (const p of [systemPrompt(), systemPrompt(true)]) {
    assert.match(p, /"\[Request target\]" under a short or pointing message/);
    assert.match(p, /pin it with create_task's scope \(target, what changes, what stays\); go ahead without asking/);
    assert.match(p, /Only when two or more targets are about equally likely, ask with request_decision/);
    assert.match(p, /adds or removes screen elements only where the request asks for it/);
    assert.match(p, /Workers may still make closely related improvements and report them/);
  }
});

test('dispatcher: a new screen or a change to its structure goes through a mock-up and the user\'s pick first', () => {
  for (const p of [systemPrompt(), systemPrompt(true)]) {
    assert.match(p, /first create a mock-up task: kind other/);
    assert.match(p, /put the choice in the decision inbox/);
    assert.match(p, /with the mock-up task as mockup_task_id/);
    // T-0520: the app carries the pick into the code task.
    assert.match(p, /Only after the answer create the code task with mockup_task_id: the app adds the chosen option's name and link/);
    assert.match(p, /Skip the mock-up for small fixes/);
  }
});

test('the Claude Dispatcher is told about claude.ai artifacts and has the Artifact tool; a Codex one is not told', () => {
  assert.match(systemPrompt(), /claude\.ai artifacts and connectors:/);
  assert.doesNotMatch(systemPrompt(true), /claude\.ai artifacts/);
  // The settings file here has no artifactAutoReply: it is on by default, so only the comment tool is allowed.
  assert.equal(loadSettings().artifactAutoReply, true);
  assert.match(systemPrompt(), /Answer it with ArtifactComments/);
  assert.deepEqual((dispatcher as unknown as { open(): AgentSession }).open().cfg.allowedTools, ['ArtifactComments']);
  loadSettings().claudeConnectors = false;
  try {
    assert.doesNotMatch(systemPrompt(), /claude\.ai artifacts/);
  } finally {
    loadSettings().claudeConnectors = true;
  }
});

test('dispatcher: list_workers names the accounts switched off, so it does not promise their capacity', () => {
  assert.equal(accountsOffLines([{ label: 'Work', paused: false, pausedUntil: null }]), '');
  const some = accountsOffLines([{ label: 'Work', paused: false, pausedUntil: null }, { label: 'Side', paused: true, pausedUntil: null }]);
  assert.match(some, /- Side: off until the user switches it on/);
  assert.match(some, /do not count these as capacity/);
  assert.doesNotMatch(some, /- Work/);
  const all = accountsOffLines([{ label: 'Work', paused: true, pausedUntil: null }, { label: 'Side', paused: true, pausedUntil: null }]);
  assert.match(all, /Every account is off: new tasks wait in the queue/);
  assert.match(all, /Do not promise when/);
});

test('dispatcher: words from the phone are marked for the model, and only their turn is answered on the phone', async () => {
  dispatcher.send('Fix the login', [], null, 'telegram');
  assert.match(sent[0], /^\[From Telegram\]\nFix the login/);
  assert.equal(store.data.chat.find((c) => c.kind === 'user')?.via, 'telegram');
  turn('On it.');
  dispatcher.send('And the docs');
  turn('Sure.');
  assert.deepEqual(phone, ['On it.']);
});

test('dispatcher: a message queued behind another turn takes its own origin when its turn comes', async () => {
  dispatcher.send('From the desk');
  dispatcher.send('From the phone', [], null, 'telegram');
  queuedTurn('Desk answer.');
  turn('Phone answer.');
  dispatcher.send('Phone again', [], null, 'telegram');
  dispatcher.send('Desk again');
  queuedTurn('To the phone.');
  turn('Desk only.');
  // Queued together, a phone and a desk message are one turn, answered on both.
  dispatcher.send('Busy at the desk');
  dispatcher.send('From the phone', [], null, 'telegram');
  dispatcher.send('And the desk');
  queuedTurn('Desk.');
  turn('Both.');
  assert.deepEqual(phone, ['Phone answer.', 'To the phone.', 'Both.']);
});

test('dispatcher: words from the phone held by a usage limit are answered on the phone when they go', async () => {
  dispatcher.send('Hello');
  turn('Hi.');
  limit(true);
  dispatcher.close();
  dispatcher.send('Still there?', [], null, 'telegram');
  limit(false);
  dispatcher.retryHeld();
  turn('Yes.');
  assert.deepEqual(phone, ['Yes.']);
});

test('dispatcher: an automation\'s and a bot\'s messages keep who sent them, a bot\'s answer its name, and the Dispatcher hears the same text', () => {
  const repos = store.data.repos;
  if (!store.repo('d9')) store.data.repos = [...repos, { name: 'd9', url: '', path: tmp, description: '', defaultBranch: 'main', addedAt: '' } as never];
  const bot = bots.add({ name: 'watcher', repo: 'd9', job: 'Watch.', permission: 'auto', telegram: false, template: 'custom', triggers: [] });
  const last = (kind: string) => store.data.chat.filter((c) => c.kind === kind).pop()!;
  try {
    dispatcher.send('Hello');
    turn('Hi.');
    assert.equal('by' in last('user'), false);
    assert.equal('by' in last('dispatcher'), false);

    dispatcher.send('[Automation: Deps]\nCheck them.', [], null, 'auto', null, { id: 'a1', title: 'Deps', at: '09:00', named: true });
    assert.deepEqual(last('user').by, { kind: 'auto', name: 'Deps' });
    assert.equal(last('user').text, '[Automation: Deps]\nCheck them.');
    assert.match(sent.at(-1)!, /\[Automation: Deps\]\nCheck them\./);
    turn('Checked.');
    assert.equal('by' in last('dispatcher'), false, 'the Dispatcher answers an automation as itself');

    dispatcher.send('[Automation: watcher: Look.]\nLook.', [], null, 'auto', null, { id: 'a2', title: 'watcher: Look.', at: '09:00', bot: bot.id });
    assert.deepEqual(last('user').by, { kind: 'bot', name: 'watcher' });
    turn('Nothing new.');
    assert.deepEqual(last('dispatcher').by, { kind: 'bot', name: 'watcher' });

    // The user's own question to the bot is theirs; its answer is the bot's.
    dispatcher.send('What did you see?', [], null, 'desktop', null, { id: '', title: 'Ask watcher', at: '09:00', bot: bot.id, ask: true });
    assert.equal('by' in last('user'), false);
    turn('Nothing.');
    assert.deepEqual(last('dispatcher').by, { kind: 'bot', name: 'watcher' });
  } finally {
    bots.remove(bot.id);
    store.data.repos = repos;
  }
});

test('dispatcher: a turn that starts by itself answers on the phone only when the user last wrote from it', async () => {
  dispatcher.send('Daily check', [], null, 'auto');
  turn('Checked.');
  dispatcher.send('Ping', [], null, 'telegram');
  turn('Pong.');
  dispatcher.send('Daily check', [], null, 'auto');
  turn('Checked again.');
  dispatcher.send('Back at the desk');
  turn('Welcome back.');
  dispatcher.send('Daily check', [], null, 'auto');
  turn('Checked once more.');
  assert.deepEqual(phone, ['Pong.', 'Checked again.']);
});

test('dispatcher: a decision answered from the phone is taken up in a turn answered on the phone', async () => {
  dispatcher.decisionAnswered('Ship it?', 'Yes', true);
  turn('Shipping.');
  dispatcher.decisionAnswered('Again?', 'No');
  turn('Stopped.');
  assert.deepEqual(phone, ['Shipping.']);
});

test('dispatcher: a card with several questions reaches it with each question and its answer, one in words too (T-0629)', () => {
  store.data.decisions = [];
  sent = [];
  const d = dispatcher.postDecision({ question: 'Audit', options: [], questions: [{ key: 'L3', question: 'Gap', options: ['A', 'B'] }, { key: 'L4', question: 'Text', options: ['X', 'Y'] }] });
  stepDecision(d.id, { act: 'pick', q: 0, label: 'B' });
  stepDecision(d.id, { act: 'say', q: 1, text: 'An icon' });
  assert.deepEqual([d.status, d.step], ['pending', 2]);
  const ans = partsAnswer(d.parts!, 'After lunch');
  dispatcher.decisionAnswered(d.title, ans, false, partsNote(d.parts, ans) !== null);
  assert.match(sent.join('\n'), /Question: Audit\nAnswers:\nL3 Gap: B\nL4 Text: \(no option picked\)\n {2}The user's own words: An icon\nNote: After lunch/);
  turn('Noted.');
});

/** The turn in progress says this and goes on. */
function speak(text: string) {
  const s = dispatcher.session as unknown as { handle(m: unknown): void };
  s.handle({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text }] } });
}
const lastSaid = () => store.data.chat.filter((c) => c.kind === 'dispatcher').pop()!;

test('a card keeps the messages of the turn that posted it, before and after it, and none of a later turn (T-0237)', async () => {
  store.data.decisions = [];
  dispatcher.send('Ship it?');
  speak('One question first.');
  const before = lastSaid().id;
  const d = dispatcher.postDecision({ question: 'Split the PR?', options: ['Split', 'Keep'] });
  turn('It is in the inbox.');
  const after = lastSaid().id;
  dispatcher.send('Ok');
  turn('Waiting for you.');
  assert.deepEqual(d.msgs, [before, after]);
});

test('a command of the app comes with its rules before the message, which the chat shows as sent; an automation runs none (T-0877)', () => {
  dispatcher.send('/memory-tidy only ui');
  assert.match(sent.at(-1)!, /^[\s\S]*\[IDE command \/memory-tidy\][\s\S]*\[End of IDE command\]\n\n\/memory-tidy only ui/);
  assert.equal(store.data.chat.filter((c) => c.kind === 'user').at(-1)!.text, '/memory-tidy only ui');
  turn('Looking.');
  dispatcher.send('/memory-tidy', [], null, 'auto', null, { id: 'a-1', title: 'Weekly', at: '10:00', iso: new Date().toISOString() });
  assert.ok(sent.at(-1)!.includes('/memory-tidy'));
  assert.ok(!sent.at(-1)!.includes('[IDE command'));
});

test('a command sent from the phone in reply to a card\'s message answers no card and joins no thread (T-0877)', () => {
  store.data.decisions = [];
  dispatcher.send('Ship it?');
  speak('One question first.');
  const d = dispatcher.postDecision({ question: 'Split the PR?', options: ['Split', 'Keep'] });
  turn('It is in the inbox.');
  dispatcher.send('/status', [], d.msgs![0], 'telegram');
  assert.equal(d.status, 'pending');
  assert.equal(store.data.chat.filter((c) => c.kind === 'user').at(-1)!.replyTo ?? null, null);
  assert.match(sent.at(-1)!, /- Open decisions: 1\n {2}- Dispatcher, dispatcher: Split the PR\?\n- Merge queue: empty/);
});

test('when memory cannot be copied, a command throws and leaves nothing in the chat or the session (T-0877)', (t) => {
  t.mock.method(fs, 'mkdirSync', () => { throw new Error('disk full'); });
  assert.throws(() => dispatcher.send('/memory-compact'), /could not be backed up/);
  t.mock.restoreAll();
  assert.deepEqual([store.data.chat.length, sent.length], [0, 0]);
});

test('a command\'s card is only the user\'s to answer, and its answer brings the rules and the card\'s context again (T-0877)', () => {
  store.data.decisions = [];
  dispatcher.send('/memory-tidy');
  const d = dispatcher.postDecision({ question: 'Tidy 3 entries?', options: ['All', 'None'], context: '- Old rule -> remove', needs_user: false, ide_command: 'memory-tidy' });
  assert.equal(d.userOnly, true);
  assert.ok(sent.at(-1)!.includes(d.ideCommand!.backup));
  turn('It is in the inbox.');
  // A new session, as on the next day.
  dispatcher.close();
  userAnswer(d.id, 'All');
  const heard = sent.at(-1)!;
  assert.match(heard, /\[Decision answer\] Question: Tidy 3 entries\?\nAnswer: All/);
  assert.match(heard, /\[IDE command \/memory-tidy\]/);
  assert.ok(heard.includes(d.ideCommand!.backup) && heard.includes('- Old rule -> remove'));
});

test('a card waits for the user unless the Dispatcher says needs_user false (T-0335)', () => {
  store.data.decisions = [];
  assert.equal(dispatcher.postDecision({ question: 'A?', options: ['X', 'Y'] }).userOnly, true);
  assert.equal(dispatcher.postDecision({ question: 'B?', options: ['X', 'Y'], needs_user: true }).userOnly, true);
  assert.equal(dispatcher.postDecision({ question: 'C?', options: ['X', 'Y'], needs_user: false }).userOnly, false);
});

test('a card with a deadline settles with its default when it passes, and the Dispatcher hears it (T-0513)', () => {
  store.data.decisions = [];
  store.data.pendingUpdates = [];
  assert.throws(() => dispatcher.postDecision({ question: 'A?', options: ['X', 'Y'], recommended: 'X', deadline_minutes: 10 }), /needs_user false/);
  assert.equal(store.data.decisions.length, 0, 'nothing posted');
  const d = dispatcher.postDecision({ question: 'B?', options: ['X', 'Y'], recommended: 'X', needs_user: false, deadline_minutes: 10, default_option: 'Y' });
  assert.equal(d.deadline?.option, 'Y');
  checkDeadlines(Date.now());
  assert.equal(d.status, 'pending');
  checkDeadlines(Date.now() + 11 * 60_000);
  assert.equal(d.status, 'answered');
  assert.equal(d.answer, 'Y');
  assert.equal(d.deadline?.hit, true);
  assert.match(store.data.pendingUpdates.at(-1)!, /^\[Decision answer\] Question: B\?\nAnswer: Y \(auto: deadline/);
});

test("a card with several questions settled by its deadline reads in the chat as a user's answer to it does (T-0643)", () => {
  store.data.decisions = [];
  const d = dispatcher.postDecision({
    question: 'Audit', options: [], needs_user: false, deadline_minutes: 10,
    questions: [{ key: 'L3', question: 'Gap', options: ['A', 'B'], recommended: 'A' }, { key: 'L4', question: 'Text', options: ['X', 'Y'], recommended: 'Y' }],
  });
  stepDecision(d.id, { act: 'pick', q: 0, label: 'B' });
  checkDeadlines(Date.now() + 11 * 60_000);
  assert.equal(d.status, 'answered');
  assert.equal(store.data.chat.filter((c) => c.kind === 'decision').at(-1)!.text, 'Deadline · Audit → L3 B · L4 Y');
});

test('a reply to the message a card was posted with answers the card; the Dispatcher hears it with the reply, in one turn (T-0237)', async () => {
  store.data.decisions = [];
  dispatcher.send('Ship it?');
  const d = dispatcher.postDecision({ question: 'Split the PR?', options: ['Split', 'Keep'] });
  turn('Asked in the inbox.');
  const msg = lastSaid();
  sent = [];
  // An automation's message is not the user's answer.
  dispatcher.send('Daily check', [], msg.id, 'auto');
  turn('Checked.');
  assert.equal(d.status, 'pending');
  sent = [];
  dispatcher.send(withReply({ who: 'Dispatcher', quote: msg.text }, 'Keep it as one'), [], msg.id);
  assert.equal(d.status, 'answered');
  assert.equal(d.answer, 'Keep it as one');
  assert.equal(sent.length, 1, 'no second turn for the answer');
  assert.match(sent[0], /\[Decision answer\] .* Question: Split the PR\?/);
  assert.doesNotMatch(sent[0], /\[Open decision cards\]/);
});

test('a plain message lists the open cards; close_decision closes one with the user\'s words, only in a turn the user started (T-0237)', async () => {
  store.data.decisions = [];
  dispatcher.send('Ask me');
  const d = dispatcher.postDecision({ question: 'Which side?', options: ['Left', 'Right'] });
  turn('Asked.');
  sent = [];
  dispatcher.send('Left, please');
  assert.equal(d.status, 'pending', 'a plain message closes nothing by itself');
  assert.ok(sent[0].endsWith(['[Open decision cards]', `- ${d.id}: Which side? (Left / Right)`].join(String.fromCharCode(10))), sent[0]);
  assert.equal(dispatcher.closeDecision('nope'), 'No decision card of yours is nope.');
  assert.equal(dispatcher.closeDecision(d.id), null);
  assert.equal(d.answer, 'Left, please');
  assert.match(dispatcher.closeDecision(d.id) ?? '', /already answered/);
  turn('Going left.');
  const e = dispatcher.postDecision({ question: 'Again?', options: ['Yes', 'No'] });
  assert.match(dispatcher.closeDecision(e.id, 'Yes') ?? '', /Only a message from the user/);
  assert.equal(e.status, 'pending');
});

test('close_decision records the words of the message its turn answers, not of one queued behind it (T-0237)', async () => {
  store.data.decisions = [];
  dispatcher.send('Ask me');
  const d = dispatcher.postDecision({ question: 'Which side?', options: ['Left', 'Right'] });
  const e = dispatcher.postDecision({ question: 'Which way?', options: ['Up', 'Down'] });
  turn('Asked twice.');
  dispatcher.send('Left');
  dispatcher.send('Up');
  assert.equal(dispatcher.closeDecision(d.id), null);
  assert.equal(d.answer, 'Left');
  queuedTurn('Going left.');
  assert.equal(dispatcher.closeDecision(e.id), null);
  assert.equal(e.answer, 'Up');
});

test('a reply from the phone answers the card too; with no account nothing reads it, so the card stays open (T-0237)', async () => {
  store.data.decisions = [];
  dispatcher.send('Ship it?');
  const d = dispatcher.postDecision({ question: 'Split the PR?', options: ['Split', 'Keep'] });
  turn('Asked in the inbox.');
  const msg = lastSaid();
  const accs = loadSettings().accounts;
  loadSettings().accounts = [];
  dispatcher.close();
  dispatcher.send('Split', [], msg.id);
  assert.equal(d.status, 'pending');
  loadSettings().accounts = accs;
  dispatcher.send('Split', [], msg.id, 'telegram');
  assert.deepEqual([d.status, d.answer], ['answered', 'Split']);
});

/** The Dispatcher asks `text` with these reply buttons under it; its message. */
function asks(text: string, ...labels: string[]) {
  dispatcher.send('Go on');
  assert.equal(dispatcher.suggestReplies(labels.map((label) => ({ label }))), null);
  turn(text);
  return lastSaid();
}
const userSaid = () => store.data.chat.filter((c) => c.kind === 'user').at(-1)!;

test('a press on a reply button sends it once, as the reply to its message; other messages keep theirs (T-0871)', () => {
  store.data.decisions = [];
  store.data.chat = [];
  const login = asks('Log in, please.', 'Logged in');
  const next = asks('What next?', 'Docs', 'Speed');
  sent = [];
  assert.equal(dispatcher.pressReply(login.id, 5), false, 'no such button');
  assert.equal(dispatcher.pressReply(login.id, 0), true);
  assert.equal(dispatcher.pressReply(login.id, 0), false);
  assert.equal(sent.length, 1);
  assert.ok(sent[0].startsWith('[Reply to Dispatcher]\n> Log in, please.\n\nLogged in'), sent[0]);
  assert.ok(sent[0].includes(`[Open reply buttons]\n- ${next.id}: What next? (Docs / Speed)`), sent[0]);
  assert.equal(userSaid().replyTo, login.id);
  assert.deepEqual([login.replies, next.replies?.length], [undefined, 2]);
  // While that turn is under way a press waits behind it as a message does.
  assert.equal(dispatcher.pressReply(next.id, 1), true);
  assert.equal(userSaid().text, '[Reply to Dispatcher]\n> What next?\n\nSpeed');
  turn('Fine.');
});

test('a typed message leaves the reply buttons; close_replies takes them off and hangs the message under what it answered (T-0871)', async () => {
  store.data.decisions = [];
  store.data.chat = [];
  const login = asks('Log in, please.', 'Logged in');
  dispatcher.send('How is the build?');
  turn('Green.');
  assert.equal(login.replies?.length, 1, 'something else leaves them');
  assert.equal(userSaid().replyTo, undefined);
  dispatcher.send('I just did that');
  assert.ok(sent.at(-1)!.includes(`- ${login.id}: Log in, please. (Logged in)`));
  assert.equal((await callTool('close_replies', { message_id: login.id, answered: true })).error, false);
  turn('Going on with the deploy.');
  assert.equal(login.replies, undefined);
  assert.equal(userSaid().text, 'I just did that');
  assert.equal(userSaid().replyTo, login.id);
  assert.equal(lastSaid().replyTo, login.id, 'the answer to it is beside it');
  sent = [];
  assert.equal(dispatcher.pressReply(login.id, 0), false);
  assert.equal(sent.length, 0, 'a press after that sends nothing');
  assert.match((await callTool('close_replies', { message_id: login.id, answered: true })).text, /No message of yours with open reply buttons/);
});

test('a typed reply to the message is its answer at once; an automation\'s is not (T-0871)', () => {
  store.data.decisions = [];
  store.data.chat = [];
  const login = asks('Log in, please.', 'Logged in');
  dispatcher.send('Daily check', [], login.id, 'auto');
  turn('Checked.');
  assert.equal(login.replies?.length, 1);
  dispatcher.send(withReply({ who: 'Dispatcher', quote: login.text }, 'It worked'), [], login.id);
  assert.equal(login.replies, undefined);
  assert.doesNotMatch(sent.at(-1)!, /\[Open reply buttons\]/);
  turn('Good.');
});

test('close_replies: no answer without the user\'s message in the turn, and moot buttons go at any time (T-0871)', () => {
  store.data.chat = [];
  const login = asks('Log in, please.', 'Logged in');
  assert.match(dispatcher.closeReplies(login.id, true) ?? '', /Only a message from the user in this turn/);
  assert.equal(login.replies?.length, 1);
  assert.equal(dispatcher.closeReplies(login.id, false), null);
  assert.equal(login.replies, undefined);
});

test('reply buttons go under the turn\'s last message, and under none of a turn that failed, posted a card or asked wrongly (T-0871)', () => {
  store.data.decisions = [];
  store.data.chat = [];
  dispatcher.send('Go');
  dispatcher.suggestReplies([{ label: 'Done' }]);
  const s = dispatcher.session as unknown as { handle(m: unknown): void };
  s.handle({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text: 'Looking.' }] } });
  turn('Please check it.');
  assert.deepEqual(store.data.chat.filter((c) => c.replies).map((c) => c.text), ['Please check it.']);
  dispatcher.send('Go');
  dispatcher.postDecision({ question: 'Merge?', options: ['Yes', 'No'] });
  assert.match(dispatcher.suggestReplies([{ label: 'Yes' }]) ?? '', /decision card/);
  turn('Asked.');
  dispatcher.send('Go');
  assert.match(dispatcher.suggestReplies([{ label: 'x'.repeat(99) }]) ?? '', /longer/);
  turn('Hm.');
  dispatcher.send('Go');
  dispatcher.suggestReplies([{ label: 'Broken' }]);
  s.handle({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text: 'Half' }] } });
  dispatcher.close();
  dispatcher.send('Go');
  turn('Whole.');
  assert.deepEqual(store.data.chat.filter((c) => c.replies).map((c) => c.text), ['Please check it.']);
  dispatcher.clear();
  assert.equal(store.data.chat.filter((c) => c.replies).length, 0, 'a cleared conversation leaves none');
});

test('reply buttons of a turn that never ended go nowhere, and what it said still reaches the phone (T-0871)', () => {
  store.data.decisions = [];
  store.data.chat = [];
  const s = () => dispatcher.session as unknown as { busy: boolean; handle(m: unknown): void; ev: { onStatus(st: string, text: string): void; onLimited(): void } };
  const says = (text: string) => s().handle({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text }] } });
  const half = (text: string) => { dispatcher.send('Go', [], null, 'telegram'); dispatcher.suggestReplies([{ label: 'Done' }]); says(text); };
  half('Cut off.');
  assert.deepEqual(phone, [], 'it waits for the buttons');
  s().busy = false;
  s().ev.onStatus('idle', '');
  s().ev.onLimited();
  assert.deepEqual(phone, ['Cut off.']);
  dispatcher.cutOff = false;
  // The process died: idle, with no end of the turn.
  half('Died.');
  s().busy = false;
  s().ev.onStatus('idle', '');
  dispatcher.send('Something else', [], null, 'telegram');
  turn('Sure.');
  assert.deepEqual(phone, ['Cut off.', 'Died.', 'Sure.']);
  assert.equal(store.data.chat.filter((c) => c.replies).length, 0);
});

test('a reply sent before the buttons came answers the message, so none are put on; with no account nothing is answered (T-0871)', () => {
  store.data.decisions = [];
  store.data.chat = [];
  dispatcher.send('Go');
  dispatcher.suggestReplies([{ label: 'Done' }]);
  (dispatcher.session as unknown as { handle(m: unknown): void }).handle({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text: 'Tell me when.' }] } });
  dispatcher.send('It is done', [], lastSaid().id);
  (dispatcher.session as unknown as { ev: { onTurnEnd(r: { queued: boolean }): void } }).ev.onTurnEnd({ queued: true });
  assert.equal(lastSaid().replies, undefined);
  turn('Good.');
  const login = asks('Log in, please.', 'Logged in');
  const accs = loadSettings().accounts;
  loadSettings().accounts = [];
  dispatcher.close();
  assert.equal(dispatcher.pressReply(login.id, 0), false);
  assert.equal(login.replies?.length, 1);
  loadSettings().accounts = accs;
});

/** A second Claude account for the tests that pin a task to one (T-0334); removed again by `drop`. */
function teamB(extra: Record<string, unknown> = {}) {
  loadSettings().accounts.push({ id: 'acc-b', label: 'TEAM-B', kind: 'login', plan: 'team', provider: 'claude', fiveHour: { utilization: null, resetsAt: null }, sevenDay: { utilization: null, resetsAt: null }, limitedUntil: null, ...extra } as never);
  return () => { loadSettings().accounts = loadSettings().accounts.filter((a) => a.id !== 'acc-b'); };
}
const sessionOf = (id: string) => (workers as unknown as { sessions: Map<string, { accountId: string | null }> }).sessions.get(id);

test('create_task: an account is matched by its label ignoring case; an unknown one, or one that cannot run the model, is refused before any task is made (T-0334)', async () => {
  const drop = teamB();
  try {
    await assert.rejects(createTask({ title: 'Lost', prompt: 'Do it.', kind: 'other', account: 'TEAM-C' }), /No account named "TEAM-C"\. Accounts: Test \(claude\), TEAM-B \(claude\)\./);
    await assert.rejects(createTask({ title: 'Codex', prompt: 'Do it.', kind: 'other', account: 'team-b', model_id: 'gpt-5.5' }), /TEAM-B is a claude account and cannot run/);
    assert.equal(store.data.tasks.length, 0);
    const { task, worker } = await createTask({ title: 'Pinned', prompt: 'Do it.', kind: 'other', account: '  team-b ' });
    assert.equal(task.account, 'acc-b');
    assert.equal(sessionOf(worker!.id)?.accountId, 'acc-b', 'its session opened on the pinned account, not the freest one');
  } finally {
    drop();
  }
});

test('create_task: a pinned task reuses an idle Worker only when its session is on that account; else a new Worker starts there (T-0334)', async () => {
  const drop = teamB();
  try {
    const at = new Date().toISOString();
    store.data.workers.push({ id: 'W-5', title: 'Worker', model: 'claude-opus-5-5', accountId: 'acc', sessionId: null, cwd: tmp, repo: null, status: 'idle', statusText: '', contextTokens: 0, taskIds: [], createdAt: at, lastActiveAt: at, knowledge: '' });
    const r = await callTool('create_task', { title: 'On B', prompt: 'Do it.', kind: 'other', account: 'TEAM-B' });
    assert.equal(r.error, false, r.text);
    assert.match(r.text, /is a new Worker: no idle Worker and on TEAM-B fit/);
    assert.match(r.text, /It runs only on TEAM-B\./);
    const task = store.data.tasks.at(-1)!;
    assert.notEqual(task.workerId, 'W-5');
  } finally {
    drop();
  }
});

test('create_task: a task pinned to an account that is off waits in the queue for it and never starts on another (T-0334)', async () => {
  const drop = teamB({ paused: true, pausedUntil: null });
  try {
    const r = await callTool('create_task', { title: 'Wait for B', prompt: 'Do it.', kind: 'other', account: 'team-b' });
    assert.equal(r.error, false, r.text);
    assert.match(r.text, /queued with no Worker yet/);
    assert.match(r.text, /TEAM-B is switched off in Settings; the task waits in the queue and starts on TEAM-B when it can take it\. It does not move to another account\./);
    const task = store.data.tasks.at(-1)!;
    assert.deepEqual([task.status, task.workerId, task.account], ['queued', null, 'acc-b']);
    assert.equal(workers.accountFree('claude-opus-5-5', 'acc-b'), false);
    assert.equal(workers.accountFree('claude-opus-5-5'), true, 'another account is free, and still not used');
    Object.assign(loadSettings().accounts.find((a) => a.id === 'acc-b')!, { paused: false });
    assert.equal(workers.accountFree('claude-opus-5-5', 'acc-b'), true);
  } finally {
    drop();
  }
});

test('create_task says when the effort it was given was not applied because the user fixed effort in Settings', async () => {
  const s = loadSettings();
  const was = s.effortPerTask;
  s.effortPerTask = false;
  try {
    const r = await callTool('create_task', { title: 'Hard', prompt: 'Do it.', kind: 'other', effort: 'high' });
    assert.match(r.text, /Effort high was not applied: the user fixed effort in Settings/);
    assert.equal(store.data.tasks.at(-1)!.effort, null);
  } finally {
    s.effortPerTask = was;
  }
});

test('create_task with no effort sets it by the kind of task and says so; a named effort wins (T-0528)', async () => {
  const s = loadSettings();
  const was = [s.effortPerTask, s.workerEffort] as const;
  s.effortPerTask = true; s.workerEffort = 'high';
  try {
    const r = await callTool('create_task', { title: 'Look up the Node version', prompt: 'Find it.', kind: 'other' });
    assert.equal(store.data.tasks.at(-1)!.effort, 'low');
    assert.match(r.text, /Effort low: the default for this kind of task/);
    const plain = await callTool('create_task', { title: 'Token usage report', prompt: 'Write it.', kind: 'other' });
    assert.equal(store.data.tasks.at(-1)!.effort, null);
    assert.doesNotMatch(plain.text, /default for this kind/);
    await callTool('create_task', { title: 'Look up the Node version', prompt: 'Find it.', kind: 'other', effort: 'xhigh' });
    assert.equal(store.data.tasks.at(-1)!.effort, 'xhigh');
  } finally {
    [s.effortPerTask, s.workerEffort] = was;
  }
});

test('list_accounts lists each account with its state and Workers, and the model ids create_task takes (T-0334)', async () => {
  const drop = teamB({ paused: true, pausedUntil: null });
  try {
    const at = new Date().toISOString();
    store.data.workers.push({ id: 'W-6', title: 'Worker', model: 'claude-opus-5-5', accountId: 'acc', sessionId: null, cwd: tmp, repo: null, status: 'idle', statusText: '', contextTokens: 0, taskIds: [], createdAt: at, lastActiveAt: at, knowledge: '' });
    const r = await callTool('list_accounts', {});
    assert.match(r.text, /- Test \(claude\): on; usage 5h .*; Workers: W-6 \(idle\)/);
    assert.match(r.text, /- TEAM-B \(claude\): off until the user switches it on; .*Workers: none/);
    assert.match(r.text, /Defaults: opus = claude-/);
  } finally {
    drop();
  }
});

test('dispatcher: the board lists the same tools in the same order after the split into board/ modules (T-0523)', () => {
  assert.deepEqual((boardTools(dispatcher) as unknown as { name: string }[]).map((t) => t.name), [
    'list_repos', 'register_repo', 'repo_settings', 'list_workers', 'list_tasks', 'usage_report', 'list_accounts', 'set_account', 'create_task',
    'send_to_worker', 'broadcast_instruction', 'ask_worker', 'read_worker', 'stop_worker', 'archive_worker', 'pause_task',
    'resume_task', 'cancel_task', 'update_task', 'clear_queue', 'start_task', 'reorder_queue', 'schedule_task',
    'create_chain', 'merge_queue', 'set_merge_policy', 'request_decision', 'close_decision', 'withdraw_decision', 'update_decision',
    'suggest_replies', 'close_replies', 'notify_user', 'run_script', 'saved_scripts', 'remember', 'forget', 'memos', 'recall', 'search_history', 'task_detail', 'read_result',
    'edit_summary', 'repo_status', 'merge_local_branches', 'predict_overlap', 'find_similar_tasks',
    'app_build_status', 'update_app', 'app_settings', 'capture_app_screen', 'revert_task', 'rerun_task', 'compare_task', 'pick_attempt', 'create_automation',
    'list_automations', 'update_automation', 'remove_automation', 'bots', 'start_loop', 'list_loops', 'pause_loop', 'resume_loop', 'stop_loop',
    'set_loop_limits', 'report_loop', 'sleep_when_done',
  ]);
});

/** Call one of the Dispatcher's tools as its session would. */
async function callTool(name: string, args: Record<string, unknown>) {
  const t = (boardTools(dispatcher) as unknown as { name: string; handler(a: unknown, x: unknown): Promise<{ content: { text?: string }[]; isError?: boolean }> }[]).find((x) => x.name === name)!;
  const r = await t.handler(args, {});
  return { text: r.content.map((c) => c.text ?? '').join(''), error: !!r.isError };
}

test('stop_worker with a Worker id that does not exist says so, instead of reporting nothing to stop (T-0322)', async () => {
  assert.deepEqual(await callTool('stop_worker', { worker_id: 'W-404' }), { text: 'No such Worker: W-404', error: true });
});

test('pause_task and resume_task pause a running task and go on with it, and say why when they cannot (T-0494)', async () => {
  const at = new Date().toISOString();
  store.data.workers.push({ id: 'W-9', title: 'Worker', model: 'claude-opus-5-5', accountId: null, sessionId: null, cwd: tmp, repo: null, status: 'idle', statusText: '', contextTokens: 0, taskIds: ['T-9'], createdAt: at, lastActiveAt: at, knowledge: '' });
  store.data.tasks.push({ id: 'T-9', title: 'Fix', prompt: 'Fix it.', kind: 'other', repo: null, workerId: 'W-9', status: 'running', branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: at, updatedAt: at, startedAt: at, finishedAt: null, reviewSyncedAt: null, seenCommentIds: [] });
  assert.deepEqual(await callTool('pause_task', { task_id: 'T-404' }), { text: 'No such task: T-404', error: true });
  assert.deepEqual(await callTool('resume_task', { task_id: 'T-9' }), { text: 'T-9 is not paused.', error: true });
  assert.deepEqual(await callTool('pause_task', { task_id: 'T-9' }), { text: 'Paused T-9 on W-9. It stays paused until resume_task.', error: false });
  assert.equal(store.task('T-9')!.status, 'paused');
  assert.deepEqual(await callTool('pause_task', { task_id: 'T-9' }), { text: 'T-9 is already paused.', error: true });
  assert.equal((await callTool('resume_task', { task_id: 'T-9' })).error, false);
  assert.notEqual(store.task('T-9')!.status, 'paused');
});

test('in automatic turns a message that could not be sent does not count towards the limit of three (T-0322)', async () => {
  const at = new Date().toISOString();
  store.data.workers.push({ id: 'W-1', title: 'Worker', model: 'claude-opus-5-5', accountId: null, sessionId: null, cwd: tmp, repo: null, status: 'idle', statusText: '', contextTokens: 0, taskIds: [], createdAt: at, lastActiveAt: at, knowledge: '' });
  dispatcher.send('Start.');
  turn('Started.');
  news('W-1 answered your question "Q1": A1');
  await settled();
  const send = workers.send;
  try {
    workers.send = async () => { throw new Error('boom'); };
    for (let i = 0; i < 4; i++) assert.deepEqual(await callTool('send_to_worker', { worker_id: 'W-1', message: 'More.' }), { text: 'boom', error: true });
    workers.send = async () => 'sent';
    for (let i = 0; i < 3; i++) assert.equal((await callTool('send_to_worker', { worker_id: 'W-1', message: 'More.' })).text, 'Sent.');
    assert.match((await callTool('send_to_worker', { worker_id: 'W-1', message: 'More.' })).text, /^Not sent: you have written to W-1 3 times/);
  } finally {
    workers.send = send;
  }
  turn('Done.');
});

test('compare_task gives both attempts the bot of the turn, as create_task does (T-0322)', async () => {
  if (!store.repo('d9')) store.data.repos.push({ name: 'd9', url: '', path: tmp, description: '', defaultBranch: 'main', addedAt: '' } as never);
  const bot = bots.add({ name: 'nightly', repo: 'd9', job: 'Check things.', permission: 'auto', telegram: false, template: 'custom', triggers: [] });
  const d = dispatcher as unknown as { taskBot(n: string | undefined): { bot: string | null } | { error: string } };
  const taskBot = d.taskBot;
  const assign = workers.assign;
  try {
    d.taskBot = () => ({ bot: bot.id });
    workers.assign = async () => null as never;
    const r = await callTool('compare_task', { title: 'Try', prompt: 'Do it.', repo: 'd9' });
    assert.equal(r.error, false, r.text);
    const made = store.data.tasks.filter((x) => x.compare);
    assert.equal(made.length, 2);
    assert.deepEqual(made.map((x) => x.botId), [bot.id, bot.id]);
  } finally {
    d.taskBot = taskBot;
    workers.assign = assign;
    bots.remove(bot.id);
  }
});

test('create_task with hold: the task waits held, with no Worker and no slot, until start_task (T-0400)', async () => {
  loadSettings().maxWorkers = 3;
  const r = await callTool('create_task', { title: 'Later', prompt: 'Do it.', kind: 'other', hold: true });
  assert.equal(r.error, false);
  assert.match(r.text, /It is held: nothing starts it until the user starts it/);
  const x = store.data.tasks.at(-1)!;
  assert.deepEqual([x.status, x.held, x.workerId, store.data.workers.length], ['queued', true, null, 0]);
  assert.match(events().at(-1) ?? '', /on hold; it starts when you start it/);
  // Nothing the scheduler runs starts it.
  workers.fillSlots();
  workers.retryQueued();
  assert.deepEqual([x.status, x.workerId], ['queued', null]);
  const go = await callTool('start_task', { task_id: x.id });
  assert.equal(go.error, false);
  assert.equal(x.held, false);
  await settled();
  assert.equal(x.status, 'running');
  assert.ok(x.workerId);
});

test('create_task refuses hold with worker_id or new_worker; start_task refuses a task that is not held (T-0400)', async () => {
  await assert.rejects(createTask({ title: 'Held', prompt: 'Do it.', kind: 'other', hold: true, new_worker: true }), /hold cannot be combined with worker_id or new_worker/);
  assert.equal(store.data.tasks.length, 0);
  assert.deepEqual(await callTool('start_task', {}), { text: 'Name a held task in task_id, or pass all: true.', error: true });
  assert.deepEqual(await callTool('start_task', { all: true }), { text: 'No task is held.', error: true });
  assert.deepEqual(await callTool('start_task', { task_id: 'T-404' }), { text: 'No such task: T-404', error: true });
});

test('in a turn the user did not start, start_task needs the user\'s words; with them it releases (T-0400)', async () => {
  const { task: x } = await createTask({ title: 'Later', prompt: 'Do it.', kind: 'other', hold: true });
  (dispatcher as unknown as { auto: boolean }).auto = true;
  try {
    const no = await callTool('start_task', { task_id: x.id });
    assert.equal(no.error, true);
    assert.match(no.text, /^Not started: held tasks start only on the user's word/);
    assert.equal(x.held, true);
    assert.equal((await callTool('start_task', { all: true, user_said: 'start it after lunch' })).error, true);
    store.chat('user', 'Queue it and start it after lunch.');
    const yes = await callTool('start_task', { all: true, user_said: 'start it after lunch' });
    assert.equal(yes.error, false);
    assert.equal(x.held, false);
  } finally {
    (dispatcher as unknown as { auto: boolean }).auto = false;
  }
});

test('held with after_task_id: the merge leaves it held; the release then starts it, and the other order works too (T-0400)', async () => {
  loadSettings().maxWorkers = 3;
  const at = new Date().toISOString();
  const dep = (id: string): Task => ({ id, title: id, prompt: '', kind: 'other', repo: null, workerId: null, status: 'pr_open', branch: null, prUrl: `https://github.com/o/r/pull/${id.slice(2)}`, prState: 'OPEN', summary: null, files: [], createdAt: at, updatedAt: at, finishedAt: at, reviewSyncedAt: null, seenCommentIds: [] });
  store.data.tasks.push(dep('T-91'), dep('T-92'));
  const { task: a } = await createTask({ title: 'Merge first', prompt: 'Do it.', kind: 'other', hold: true, after_task_id: 'T-91' });
  const { task: b } = await createTask({ title: 'Release first', prompt: 'Do it.', kind: 'other', hold: true, after_task_id: 'T-92' });
  assert.deepEqual([a.status, a.held, b.status, b.held], ['blocked', true, 'blocked', true]);
  // Merge first: still held, now queued.
  store.task('T-91')!.prState = 'MERGED';
  workers.onPrSettled(store.task('T-91')!, true);
  assert.deepEqual([a.status, a.held, a.workerId], ['queued', true, null]);
  // Release first: still blocked until the merge.
  workers.startHeld([b.id], 'user');
  assert.deepEqual([b.status, b.held], ['blocked', false]);
  workers.startHeld([a.id], 'user');
  store.task('T-92')!.prState = 'MERGED';
  workers.onPrSettled(store.task('T-92')!, true);
  await settled();
  assert.deepEqual([a.status, b.status], ['running', 'running']);
});

test('start_task on a task waiting for a local-only branch starts it without the merge, only on the user\'s word (T-0601)', async () => {
  loadSettings().maxWorkers = 3;
  const at = new Date().toISOString();
  store.data.repos.push({ name: 'solo', url: tmp, path: tmp, description: '', defaultBranch: 'main', addedAt: at, local: true });
  const dep: Task = { id: 'T-95', title: 'Before', prompt: '', kind: 'code', repo: 'solo', workerId: null, status: 'done', branch: 'agent/t-95', prUrl: null, prState: null, summary: null, files: [], createdAt: at, updatedAt: at, finishedAt: at, reviewSyncedAt: null, seenCommentIds: [], toMerge: true };
  const x: Task = { ...dep, id: 'T-96', title: 'After', kind: 'other', repo: null, status: 'blocked', branch: null, finishedAt: null, afterTaskId: 'T-95', toMerge: undefined };
  store.data.tasks.push(dep, x);
  try {
    store.data.mergeQueue = [{ taskId: 'T-95', prUrl: '', repo: 'solo', branch: 'agent/t-95', phase: 'waiting', since: at }];
    assert.match((await callTool('start_task', { task_id: 'T-96' })).text, /T-95 is in the merge queue: T-96 starts by itself once it is merged/);
    store.data.mergeQueue = [];
    (dispatcher as unknown as { auto: boolean }).auto = true;
    assert.match((await callTool('start_task', { task_id: 'T-96' })).text, /^Not started/);
    (dispatcher as unknown as { auto: boolean }).auto = false;
    assert.equal(x.status, 'blocked');
    // all: true is about held tasks, never this.
    assert.equal((await callTool('start_task', { all: true })).error, true);
    const go = await callTool('start_task', { task_id: 'T-96' });
    assert.equal(go.error, false);
    assert.match(go.text, /T-96 "After" .*It no longer waits for T-95: it starts from the default branch, without the work on agent\/t-95, which is not merged\./);
    await settled();
    assert.equal(x.status, 'running');
  } finally {
    (dispatcher as unknown as { auto: boolean }).auto = false;
    store.data.mergeQueue = [];
    store.data.repos = store.data.repos.filter((r) => r.name !== 'solo');
  }
});

test('schedule_task and reorder_queue name what a waiting task waits for: a branch in a local-only repository, else a PR (T-0611)', async () => {
  const at = new Date().toISOString();
  const later = localStamp(new Date(Date.now() + 2 * 3_600_000).toISOString());
  store.data.repos.push({ name: 'solo', url: tmp, path: tmp, description: '', defaultBranch: 'main', addedAt: at, local: true });
  store.data.repos.push({ name: 'hub', url: 'https://github.com/o/hub', path: tmp, description: '', defaultBranch: 'main', addedAt: at });
  const added: string[] = [];
  try {
    for (const [repo, what] of [['solo', 'branch'], ['hub', 'PR']] as const) {
      const dep: Task = { id: `T-611-${repo}`, title: 'Before', prompt: '', kind: 'code', repo, workerId: null, status: 'running', branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: at, updatedAt: at, finishedAt: null, reviewSyncedAt: null, seenCommentIds: [] };
      const x: Task = { ...dep, id: `T-612-${repo}`, title: 'After', status: 'blocked', afterTaskId: dep.id };
      store.data.tasks.push(dep, x);
      added.push(dep.id, x.id);
      const waits = `waits for ${dep.id}'s ${what} to merge`;
      const moved = await callTool('reorder_queue', { task_id: x.id, position: 1 });
      assert.ok(moved.text.includes(waits), moved.text);
      const urgent = await callTool('reorder_queue', { task_id: x.id, priority: 'urgent' });
      assert.ok(urgent.text.includes(waits), urgent.text);
      const timed = await callTool('schedule_task', { task_id: x.id, start_at: later });
      assert.ok(timed.text.includes(`It also ${waits}, whichever comes later.`), timed.text);
    }
  } finally {
    store.data.tasks = store.data.tasks.filter((t) => !added.includes(t.id));
    store.data.repos = store.data.repos.filter((r) => r.name !== 'solo' && r.name !== 'hub');
  }
});

test('read_result gives the whole report from the Worker log, which read_worker cuts (T-0483)', async () => {
  const at = new Date().toISOString();
  store.data.tasks.push({ id: 'T-483', title: 'Report', prompt: '', kind: 'other', repo: null, workerId: 'W-483', status: 'done', branch: null, prUrl: null, prState: null, summary: 'Done', files: [], createdAt: at, updatedAt: at, finishedAt: at, reviewSyncedAt: null, seenCommentIds: [] });
  store.log('W-483', 'dispatcher', '[Task T-483] Report');
  store.log('W-483', 'worker', `RESULT: Done\nLINK: https://claude.ai/artifact/abc\n${'y'.repeat(3000)}\nRecommendation: B`);
  const r = await callTool('read_result', { task_id: 'T-483' });
  assert.equal(r.error, false);
  assert.match(r.text, /LINK: https:\/\/claude\.ai\/artifact\/abc/);
  assert.match(r.text, /Recommendation: B$/);
  assert.deepEqual(await callTool('read_result', { task_id: 'T-404' }), { text: 'No such task: T-404', error: true });
});

test('schedule_task: a new task waits held until its time, which releases it; cancel takes the time off (T-0484)', async () => {
  loadSettings().maxWorkers = 3;
  const later = localStamp(new Date(Date.now() + 2 * 3_600_000).toISOString());
  const r = await callTool('schedule_task', { task: { title: 'Tonight', prompt: 'Do it.', kind: 'other' }, start_at: later });
  assert.equal(r.error, false);
  assert.ok(r.text.includes(`starts at ${later} (local time)`), r.text);
  const x = store.data.tasks.at(-1)!;
  assert.deepEqual([x.status, x.held, x.workerId, localStamp(x.startAt!)], ['queued', true, null, later]);
  assert.match((await callTool('schedule_task', { task_id: x.id, start_at: '2020-01-01 09:00' })).text, /in the past/);
  assert.match((await callTool('schedule_task', { task_id: x.id, cancel: true })).text, /no start time now; it stays held/);
  assert.deepEqual([x.held, x.startAt], [true, null]);
  await callTool('schedule_task', { task_id: x.id, start_at: later });
  // Its time comes: the scheduler releases it as the user's go would.
  x.startAt = new Date(Date.now() - 1000).toISOString();
  workers.armSchedule();
  await settled();
  assert.deepEqual([x.held, x.startAt, x.status], [false, null, 'running']);
});

test('create_chain makes each task wait for the one before; reorder_queue moves a task in the line for a slot (T-0484)', async () => {
  loadSettings().maxWorkers = 1;
  const r = await callTool('create_chain', { topic: 'Queue tools', tasks: [{ title: 'One', prompt: 'a' }, { title: 'Two', prompt: 'b' }, { title: 'Three', prompt: 'c' }] });
  assert.equal(r.error, false);
  const [a, b, c] = store.data.tasks.slice(-3);
  assert.deepEqual([b!.afterTaskId, c!.afterTaskId, c!.topic], [a!.id, b!.id, 'Queue tools']);
  assert.match(r.text, /^Made a chain of 3 tasks/);
  // Two more wait for the one slot; the later one goes first.
  const { task: p } = await createTask({ title: 'P', prompt: 'p', kind: 'other' });
  const { task: q } = await createTask({ title: 'Q', prompt: 'q', kind: 'other' });
  await settled();
  const m = await callTool('reorder_queue', { task_id: q.id, position: 1 });
  assert.equal(m.error, false);
  assert.ok(m.text.includes(`1. ${q.id} "Q"\n2. ${p.id} "P"`), m.text);
  // Urgent is pinned even with no pinned task ahead, so normal can take it off again.
  assert.ok((await callTool('reorder_queue', { task_id: p.id, priority: 'urgent' })).text.includes(`1. ${p.id} "P" (urgent)`));
  assert.equal((await callTool('reorder_queue', { task_id: p.id, priority: 'normal' })).error, false);
  // A task already given to a Worker cannot wait held for a time.
  p.workerId = 'W-77';
  assert.match((await callTool('schedule_task', { task_id: p.id, start_at: '23:59' })).text, /already has W-77, so it cannot wait held/);
  assert.equal(p.held, undefined);
  assert.match((await callTool('reorder_queue', { task_id: c!.id, position: 1 })).text, new RegExp(`waits for ${b!.id}'s PR to merge`));
});

test('run_script only posts a user-only card showing the saved command; any other name is refused (T-0486)', async () => {
  store.data.scripts = [{ id: 's1', name: 'deploy', cmd: 'npm run deploy', repo: '', createdAt: '', updatedAt: '', lastRunAt: null }];
  const before = store.data.chat.length;
  const r = await callTool('run_script', { script_name: 'Deploy' });
  assert.equal(r.error, false);
  const card = store.data.decisions.find((x) => x.script?.id === 's1' && x.status === 'pending')!;
  assert.equal(card.userOnly, true);
  assert.equal(card.code, 'npm run deploy');
  assert.equal(card.options.length, 2);
  assert.equal(store.data.chat.slice(before).some((c) => c.kind === 'shell'), false);
  assert.ok((await callTool('run_script', { script_name: 'deploy' })).text.includes(`already asks to run it (${card.id})`));
  const bad = await callTool('run_script', { script_name: 'rm -rf /' });
  assert.equal(bad.error, true);
  assert.match(bad.text, /runs only the user's saved scripts: "deploy"/);
  assert.match((await callTool('close_decision', { decision_id: card.id, answer: card.options[0]!.label })).text, /only the user's own Run press/);
  assert.equal(card.status, 'pending');
  await callTool('withdraw_decision', { decision_id: card.id, reason: 'test' });
});

test('update_app posts a user-only card where the app builds main, and only its yes starts the build (T-0519)', async () => {
  const { answerUpdateCard } = await import('../src/main/updateApp');
  const { selfUpdate, sourceInUse } = await import('../src/main/update');
  // A run from a checkout cannot build itself.
  assert.match((await callTool('update_app', {})).text, /cannot build itself/);
  // The app's own repository is registered and nothing was picked: main is the source, with no setting written.
  if (!store.repo('oma')) store.data.repos.push({ name: 'oma', url: 'https://github.com/wool0826/oh-my-agent-ide.git', path: tmp, description: '', defaultBranch: 'main', addedAt: '' } as never);
  assert.equal(sourceInUse(), 'main');
  const env = { agent: process.env.OMA_FAKE_AGENT, main: process.env.OMA_FAKE_MAIN };
  process.env.OMA_FAKE_AGENT = '1';
  process.env.OMA_FAKE_MAIN = '4';
  try {
    const r = await callTool('update_app', { why: 'deadline fix' });
    assert.equal(r.error, false);
    const card = store.data.decisions.find((x) => x.status === 'pending' && x.appUpdate)!;
    assert.deepEqual([card.userOnly, card.title, card.options.map((o) => o.label)], [true, 'Update the app to main (4 commits)?', ['Update', 'Not now']]);
    assert.match((await callTool('update_app', {})).text, new RegExp(`already asks to update the app \\(${card.id}\\)`));
    assert.match((await callTool('close_decision', { decision_id: card.id, answer: 'Update' })).text, /only the user's own press/);
    assert.match((await callTool('update_decision', { decision_id: card.id, question: 'x' })).text, /call update_app again/);
    const no = answerUpdateCard(card, 'Not now');
    no.start();
    assert.equal(no.heard, 'Not now');
    assert.equal(selfUpdate().state, 'behind');
    const yes = answerUpdateCard(card, 'Update');
    assert.match(yes.heard, /^Update \(the app builds main now/);
    assert.equal(selfUpdate().state, 'behind');
    yes.start();
    assert.equal(selfUpdate().state, 'building');
    await callTool('withdraw_decision', { decision_id: card.id, reason: 'test' });
  } finally {
    process.env.OMA_FAKE_AGENT = env.agent ?? '';
    process.env.OMA_FAKE_MAIN = env.main ?? '';
    store.data.repos = store.data.repos.filter((x) => x.name !== 'oma');
  }
});

test('withdraw_decision takes the card out of the inbox so no answer is taken; update_decision changes it in place (T-0486)', async () => {
  const { answer } = await import('../src/main/decisions');
  const card = dispatcher.postDecision({ question: 'Ship it?', options: ['Yes', 'No'] });
  assert.equal((await callTool('update_decision', { decision_id: card.id, options: ['Yes', 'Later', 'No'], recommended: 'Later' })).error, false);
  assert.deepEqual(card.options.map((o) => o.label), ['Later', 'Yes', 'No']);
  assert.equal((await callTool('withdraw_decision', { decision_id: card.id, reason: 'already merged' })).error, false);
  assert.equal(store.data.decisions.some((x) => x.id === card.id), false);
  assert.equal(answer(card.id, 'Yes'), null);
  assert.ok(events().some((e) => e.includes('already merged')));
  assert.match((await callTool('withdraw_decision', { decision_id: card.id, reason: 'again' })).text, /No decision card of yours/);
});

/* ---------- The hold near the usage limit (T-0579, T-0585) ---------- */

/**
 * The hold is on and the only account is forecast to run out within the hour, before its reset in 90 min (90% used
 * 210 min into the 5h window: the rest goes in about 23 min); or the setting is off and the figures are gone again.
 */
function nearLimit(on: boolean) {
  const none = { utilization: null, resetsAt: null };
  Object.assign(loadSettings(), { usageHold: on, usageHoldAt: 60 });
  Object.assign(loadSettings().accounts[0], { fiveHour: on ? { utilization: 90, resetsAt: new Date(Date.now() + 90 * 60_000).toISOString() } : none, sevenDay: none, pace: null });
}
beforeEach(() => nearLimit(false));

test('create_task: a task held near the usage limit says so, until about when and how to start it, and the chat line gives the time (T-0585)', async () => {
  nearLimit(true);
  const r = await callTool('create_task', { title: 'Held job', prompt: 'Do it.', kind: 'other' });
  assert.equal(r.error, false, r.text);
  const task = store.data.tasks.at(-1)!;
  assert.deepEqual([task.status, task.queueReason, task.workerId], ['queued', 'limit', null]);
  assert.ok(Math.abs(Date.parse(task.usageHold!) - (Date.now() + 90 * 60_000)) <= 60_000, 'held until the reset');
  assert.match(r.text, /queued with no Worker yet/);
  assert.match(r.text, /It is held near the usage limit: every account that is on is forecast to run out before its reset/);
  assert.match(r.text, /It starts by itself at about (?:\d\d-\d\d )?\d\d:\d\d, when the first limit resets, or sooner if the forecast clears\./);
  assert.match(r.text, /reorder_queue/);
  assert.doesNotMatch(r.text, /held by a usage limit or switched off/);
  assert.match(events().at(-1)!, /^Queued "Held job"; near the usage limit, it starts about (?:\d\d-\d\d )?\d\d:\d\d$/);
});

test('start_task: a task held near the usage limit starts on the user\'s word, and stays held in a turn of its own (T-0881)', async () => {
  nearLimit(true);
  await callTool('create_task', { title: 'Held job', prompt: 'Do it.', kind: 'other' });
  const task = store.data.tasks.at(-1)!;
  const d = dispatcher as unknown as { auto: boolean };
  d.auto = true;
  try {
    assert.equal((await callTool('start_task', { task_id: task.id })).error, true);
    assert.equal(task.status, 'queued');
  } finally { d.auto = false; }
  const r = await callTool('start_task', { task_id: task.id });
  assert.equal(r.error, false, r.text);
  assert.match(r.text, /no longer waits for the usage forecast/);
  assert.equal(task.status, 'running');
});

test('create_task: two tasks made in a row near the usage limit are both held with the same note (T-0585)', async () => {
  nearLimit(true);
  const a = await callTool('create_task', { title: 'First', prompt: 'Do it.', kind: 'other' });
  const b = await callTool('create_task', { title: 'Second', prompt: 'Do it.', kind: 'other' });
  for (const r of [a, b]) assert.match(r.text, /It is held near the usage limit/);
  assert.deepEqual(store.data.tasks.map((x) => [x.status, !!x.usageHold]), [['queued', true], ['queued', true]]);
  assert.deepEqual(events().slice(-2).map((e) => /near the usage limit, it starts about/.test(e)), [true, true]);
});

test('create_task: with the hold off the same forecast holds nothing and the result has no hold note (T-0585)', async () => {
  nearLimit(true);
  loadSettings().usageHold = false;
  const r = await callTool('create_task', { title: 'Free job', prompt: 'Do it.', kind: 'other' });
  assert.equal(r.error, false, r.text);
  assert.doesNotMatch(r.text, /held near the usage limit/);
  assert.equal(store.data.tasks.at(-1)!.status, 'running');
});

test('set_merge_policy: build only is refused without the user\'s word, holds until full is set, and needs a repository (T-0659)', async () => {
  const at = new Date().toISOString();
  store.data.repos.push({ name: 'solo', url: tmp, path: tmp, description: '', defaultBranch: 'main', addedAt: at, local: true });
  const had = store.data.mergePolicy;
  store.data.mergePolicy = [];
  const auto = (on: boolean) => { (dispatcher as unknown as { auto: boolean }).auto = on; };
  try {
    auto(true);
    const no = await callTool('set_merge_policy', { checks: 'build', repo: '*' });
    assert.equal(no.error, true);
    assert.match(no.text, /^Not set: the merge policy changes only on the user's word/);
    assert.equal((await callTool('set_merge_policy', { checks: 'build', repo: '*', user_said: 'merge with the build only' })).error, true, 'words the user never wrote');
    assert.deepEqual(store.data.mergePolicy, []);
    store.chat('user', 'For this batch, merge with the build only.');
    const yes = await callTool('set_merge_policy', { checks: 'build', repo: '*', user_said: 'merge with the build only' });
    assert.equal(yes.error, false);
    assert.match(yes.text, /^\[Merge policy\] The merge queue is BUILD ONLY for every repository/);
    auto(false);
    const back = await callTool('set_merge_policy', { checks: 'full', repo: '*' });
    assert.match(back.text, /The merge queue runs every check of its own/);
    assert.deepEqual(store.data.mergePolicy, []);
    // One repository, by its registered name.
    assert.match((await callTool('set_merge_policy', { checks: 'build', repo: 'Solo' })).text, /BUILD ONLY for solo \(since/);
    assert.match((await callTool('set_merge_policy', { checks: 'full', repo: 'SOLO' })).text, /runs every check of its own/);
    assert.deepEqual(store.data.mergePolicy, []);
    // The queue's kept passes are forgotten on the user's word, for one repository (T-0880).
    assert.match((await callTool('set_merge_policy', { recheck: true, repo: 'solo' })).text, /The passes kept for solo are forgotten: the next merge runs its checks anew\./);
    assert.equal((await callTool('set_merge_policy', { recheck: true })).error, true);
    assert.match((await callTool('set_merge_policy', { checks: 'build', repo: 'nope' })).text, /^No such repository: nope/);
    for (const half of [{}, { checks: 'build' }, { repo: '*' }, { waive: true }, { scope: 'today' }]) assert.equal((await callTool('set_merge_policy', half)).error, true, JSON.stringify(half));
  } finally {
    auto(false);
    store.data.mergePolicy = had;
    store.data.repos = store.data.repos.filter((r) => r.name !== 'solo');
  }
});
