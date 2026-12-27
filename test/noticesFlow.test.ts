import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { workers } from '../src/main/agents/workers';
import { setNoticeFacts } from '../src/main/agents/workers/notices';
import { AgentSession } from '../src/main/agents/session';
import { loadSettings } from '../src/main/settings';
import { flushNow, store } from '../src/main/store';
import { NOTICE_CHECK, type NoticeFacts } from '../src/shared/notices';
import type { Task, Worker } from '../src/shared/types';

// A notice for a Worker from the moment it has to wait until its session gets it, over a restart of the app (T-0674).
// The state is really written and read again; no Claude Code process is started.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-notices-'));
process.on('exit', () => { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch { /* the OS temp cleanup takes it */ } });
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({
  home: path.join(tmp, 'home'), language: 'en', notifications: false, claudeRules: false, claudeMemory: false, selfReview: false,
  accounts: [{ id: 'acc', label: 'Test', kind: 'login', plan: 'team' }],
}));

/** What each Worker's session was sent, in order. */
const sent = new Map<string, string[]>();
AgentSession.prototype.send = function (text: string) {
  sent.set(this.cfg.label, [...(sent.get(this.cfg.label) ?? []), text]);
  this.busy = true;
  this.ev.onStatus?.('busy', '');
};
AgentSession.prototype.setMode = async function (mode) { this.cfg.permissionMode = mode; };
store.load();

const now = '2026-12-27T10:00:00.000Z';
let n = 0;

function addWorker(): Worker {
  const w: Worker = {
    id: `W-${++n}`, title: 'Worker', model: 'claude-opus-5-5', accountId: null, sessionId: `sid-${n}`, cwd: tmp, repo: null,
    status: 'idle', statusText: '', contextTokens: 0, taskIds: [], createdAt: now, lastActiveAt: now, knowledge: '',
  };
  store.data.workers.push(w);
  workers.ensureSession(w);
  return w;
}

function addTask(w: Worker, over: Partial<Task> = {}): Task {
  const x: Task = {
    id: `T-${++n}`, title: `Task ${n}`, prompt: 'Do it.', kind: 'other', repo: null, workerId: w.id, status: 'running',
    branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: now, updatedAt: now, startedAt: now,
    finishedAt: null, reviewSyncedAt: null, seenCommentIds: [], ...over,
  };
  store.data.tasks.push(x);
  w.taskIds.push(x.id);
  return x;
}

/** A finished task whose PR is open. */
const withPr = (w: Worker) => addTask(w, { kind: 'code', repo: 'own', branch: `agent/t-${n}`, status: 'pr_open', prUrl: `https://github.com/o/r/pull/${n}`, prState: 'OPEN', finishedAt: now });

function report(w: Worker, text = 'RESULT: Done') {
  const s = workers.sessions.get(w.id)! as AgentSession;
  s.busy = false;
  s.ev.onTurnEnd!({ text, isError: false, internal: false });
  s.ev.onStatus?.('idle', '');
}

/** The app stops and starts again: what is not in the saved state is gone. Returns the objects read from it. */
function restart(w: Worker, x: Task): [Worker, Task] {
  flushNow();
  workers.closeAll();
  for (const m of [workers.held, workers.ciFixing, workers.reviewing, workers.followups]) m.clear();
  store.load();
  setNoticeFacts(read);
  workers.resumeAfterRestart();
  return [store.worker(w.id)!, store.task(x.id)!];
}

let facts: NoticeFacts;
let asked = 0;
const read = async () => { asked++; return facts; };
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
/** How often the Worker was sent this text. */
const got = (w: Worker, text: RegExp) => (sent.get(w.id) ?? []).filter((m) => text.test(m)).length;
const notices = () => store.data.notices ?? [];

beforeEach(() => {
  workers.closeAll();
  workers.held.clear();
  Object.assign(store.data, { workers: [], tasks: [], chat: [], pendingUpdates: [], decisions: [], mergeQueue: [], notices: [] });
  store.data.repos = [{ name: 'own', url: 'https://github.com/o/r.git', path: tmp, description: '', defaultBranch: 'main', addedAt: now }];
  sent.clear();
  loadSettings().maxWorkers = 3;
  facts = { open: true, conflicts: true, queued: false };
  asked = 0;
  setNoticeFacts(read);
});

test('notices: one that waits for its Worker outlives a restart and is delivered once', async () => {
  let w = addWorker();
  let a = withPr(w);
  addTask(w);
  workers.sendReview(a, 'a.txt conflicts', 'conflict');
  assert.equal(got(w, /a\.txt conflicts/), 0, 'its Worker is on another task');
  [w, a] = restart(w, a);
  assert.equal(notices().length, 1);
  assert.equal(got(w, /a\.txt conflicts/), 0);
  report(w);
  await settle();
  assert.equal(got(w, /^\[Merge conflict\].*a\.txt conflicts/s), 1);
  assert.equal(a.status, 'running');
  assert.deepEqual(notices(), []);
  // The delivery is on disk already: an app that dies now does not send it a second time.
  [w] = restart(w, a);
  report(w);
  await settle();
  assert.equal(got(w, /a\.txt conflicts/), 1);
});

test('notices: one whose task waits for a slot outlives a restart and is delivered once', async () => {
  loadSettings().maxWorkers = 1;
  const busy = addWorker();
  const b = addTask(busy);
  let w = addWorker();
  let a = withPr(w);
  workers.sendReview(a, 'build failed', 'ci');
  assert.deepEqual([a.status, a.queueReason], ['queued', 'slot']);
  [w, a] = restart(w, a);
  assert.equal(got(w, /build failed/), 0);
  report(store.worker(busy.id)!);
  assert.equal(store.task(b.id)!.status, 'done');
  await settle();
  assert.equal(got(w, /^\[CI failure\].*build failed/s), 1);
  assert.equal(a.status, 'running');
  [w] = restart(w, a);
  await settle();
  assert.equal(got(w, /build failed/), 1);
});

test('notices: a conflict that is gone by then is dropped, and the Dispatcher hears that the merge is still open', async () => {
  let w = addWorker();
  let a = withPr(w);
  addTask(w);
  workers.sendReview(a, 'a.txt conflicts', 'conflict');
  [w, a] = restart(w, a);
  facts = { open: true, conflicts: false, queued: false };
  report(w);
  await settle();
  assert.equal(got(w, /a\.txt conflicts/), 0);
  assert.deepEqual([a.status, notices().length], ['pr_open', 0]);
  assert.match(store.data.pendingUpdates.join('\n'), new RegExp(`conflict of ${a.id} .* was gone`));
});

test('notices: one about a PR merged meanwhile is dropped, and its queued task is what it was before', async () => {
  loadSettings().maxWorkers = 1;
  const busy = addWorker();
  addTask(busy);
  let w = addWorker();
  let a = withPr(w);
  workers.sendReview(a, 'build failed', 'ci');
  [w, a] = restart(w, a);
  assert.equal(a.status, 'queued');
  facts = { open: false, conflicts: null, queued: false };
  report(store.worker(busy.id)!);
  await settle();
  assert.equal(sent.get(w.id), undefined);
  assert.deepEqual([a.status, a.queueReason, notices().length], ['pr_open', null, 0]);
});

test('notices: a message that starts the queued task does not take an unchecked notice along', async () => {
  const w = addWorker();
  const a = withPr(w);
  loadSettings().maxWorkers = 0;
  workers.sendReview(a, 'a.txt conflicts', 'conflict');
  assert.equal(a.status, 'queued');
  await workers.send(w.id, 'user', 'Look at the colours too');
  loadSettings().maxWorkers = 3;
  Object.assign(a, { queueReason: 'limit' });
  facts = { open: true, conflicts: false, queued: false };
  workers.retryQueued();
  assert.deepEqual([got(w, /colours too/), got(w, /a\.txt conflicts/), notices().length], [1, 0, 1]);
  await settle();
  report(w);
  await settle();
  assert.deepEqual([got(w, /colours too/), got(w, /a\.txt conflicts/), notices().length], [1, 0, 0]);
});

test('notices: a cancelled task gets none, waiting or queued', async () => {
  loadSettings().maxWorkers = 1;
  const w = addWorker();
  const a = withPr(w);
  addTask(w);
  workers.sendReview(a, 'a.txt conflicts', 'conflict');
  a.status = 'cancelled';
  const v = addWorker();
  const b = withPr(v);
  workers.sendReview(b, 'build failed', 'ci');
  assert.equal(b.status, 'queued');
  await workers.cancelTask(b.id, 'user');
  report(w);
  await settle();
  assert.equal(got(w, /a\.txt conflicts/) + got(v, /build failed/), 0);
  assert.deepEqual(notices(), []);
});

test('notices: one for a paused task waits until it is resumed, over a restart too', async () => {
  let w = addWorker();
  const a = withPr(w);
  let b = addTask(w);
  await workers.pauseTask(b.id, 'user');
  workers.sendReview(a, 'a.txt conflicts', 'conflict');
  [w] = restart(w, a);
  b = store.task(b.id)!;
  await settle();
  assert.equal(got(w, /a\.txt conflicts/), 0);
  await workers.resumeTask(b.id, 'user');
  report(w);
  await settle();
  assert.equal(got(w, /a\.txt conflicts/), 1);
});

test('notices: one that did not wait goes out at once, unchecked, and the same one is kept only once', async () => {
  const w = addWorker();
  const a = withPr(w);
  workers.sendReview(a, 'build failed', 'ci');
  assert.equal(got(w, /build failed/), 1);
  assert.equal(asked, 0);
  report(w);
  addTask(w);
  workers.sendReview(a, 'lint failed', 'ci');
  workers.sendReview(a, 'lint failed', 'ci');
  assert.equal(notices().length, 1);
  report(w);
  await settle();
  assert.equal(got(w, /lint failed/), 1);
});

test('notices: facts that cannot be read are asked for again, and the notice then goes out as it is', async (t) => {
  const w = addWorker();
  const a = withPr(w);
  addTask(w);
  workers.sendReview(a, 'a.txt conflicts', 'conflict');
  facts = { open: null, conflicts: null, queued: false };
  t.mock.timers.enable({ apis: ['setTimeout'] });
  report(w);
  for (let i = 1; i < NOTICE_CHECK.tries; i++) {
    await settle();
    assert.deepEqual([asked, got(w, /a\.txt conflicts/)], [i, 0]);
    t.mock.timers.tick(NOTICE_CHECK.retryMs);
  }
  await settle();
  assert.deepEqual([asked, got(w, /a\.txt conflicts/)], [NOTICE_CHECK.tries, 1]);
});
