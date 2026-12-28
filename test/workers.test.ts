import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { workers } from '../src/main/agents/workers';
import { taskMessage, toolSeen } from '../src/main/agents/workers/messages';
import { workerCodexTools } from '../src/main/agents/workerTools';
import { suggestFromWorker } from '../src/main/agents/memorySuggest';
import { STEPS_TASK_LINE } from '../src/main/agents/stepsReminder';
import { AgentSession } from '../src/main/agents/session';
import { store } from '../src/main/store';
import { loadSettings } from '../src/main/settings';
import { paths } from '../src/main/paths';
import { carryFile, readCarry } from '../src/main/agents/workers/carry';
import { answer } from '../src/main/decisions';
import type { CanUseTool } from '@anthropic-ai/claude-agent-sdk';
import { ALLOW, ALLOW_TASK, DENY, type Task, type Worker } from '../src/shared/types';
import { workerDecisions } from '../src/shared/inbox';
import { holdsSlot, slotsUsed } from '../src/shared/slots';
import { AMEND_HEAD } from '../src/shared/amend';
import { workerDisallowedTools } from '../src/shared/workerTools';
import { gitBashFound } from '../src/main/agents/gitBash';
import { prsToWatch } from '../src/shared/prs';

// Settings and the IDE home live in a temp folder. Nothing here reads them until a test runs.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-workers-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({
  home: path.join(tmp, 'home'), language: 'en', claudeRules: false, claudeMemory: false, selfReview: false,
  accounts: [{ id: 'acc', label: 'Test', kind: 'login', plan: 'team' }],
}));

/** What each Worker's session was sent, in order. No Claude Code process is started. */
const sent = new Map<string, string[]>();
AgentSession.prototype.send = function (text: string) {
  sent.set(this.cfg.label, [...(sent.get(this.cfg.label) ?? []), text]);
  this.busy = true;
  this.ev.onStatus?.('busy', '');
};
AgentSession.prototype.setMode = async function (mode) { this.cfg.permissionMode = mode; };

/** Every account is held by a usage limit (true), or free again (false). */
const limit = (on: boolean) => { loadSettings().accounts[0].limitedUntil = on ? new Date(Date.now() + 3600_000).toISOString() : null; };
/** The only account is switched off in Settings (true), or on again (false). */
const switchOff = (on: boolean) => Object.assign(loadSettings().accounts[0], { paused: on, pausedUntil: null });
const tick = () => new Promise((r) => setImmediate(r));
const now = new Date().toISOString();
let n = 0;

function addWorker(over: Partial<Worker> = {}): Worker {
  const w: Worker = {
    id: `W-${++n}`, title: 'Worker', model: 'claude-opus-5-5', accountId: null, sessionId: null, cwd: tmp, repo: null,
    status: 'idle', statusText: '', contextTokens: 0, taskIds: [], createdAt: now, lastActiveAt: now, knowledge: '', ...over,
  };
  store.data.workers.push(w);
  return w;
}

/** A task in the store; with a Worker, already assigned to it. */
/** The repository the tests' PRs (github.com/o/r) belong to: only a code task on a branch there records one (T-0150). */
const OWN = { kind: 'code', repo: 'own' } as const;

function addTask(w: Worker | null, over: Partial<Task> = {}): Task {
  const x: Task = {
    id: `T-${++n}`, title: 'Task', prompt: 'Do it.', kind: 'other', repo: null, workerId: w?.id ?? null, status: 'running',
    branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: now, updatedAt: now, startedAt: now,
    finishedAt: null, reviewSyncedAt: null, seenCommentIds: [], ...over,
  };
  store.data.tasks.push(x);
  w?.taskIds.push(x.id);
  return x;
}

/** A Worker on a started task that every account's usage limit then paused, as onLimited leaves it. */
function pausedWorker() {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  const s = workers.ensureSession(w)!;
  limit(true);
  s.ev.onLimited!();
  return { w, x };
}

beforeEach(() => {
  workers.closeAll();
  workers.held.clear();
  Object.assign(store.data, { workers: [], tasks: [], chat: [], pendingUpdates: [], decisions: [] });
  sent.clear();
  limit(false);
  switchOff(false);
  loadSettings().maxWorkers = 3;
  if (!store.repo('own')) store.data.repos.push({ name: 'own', url: 'https://github.com/o/r.git', path: tmp, description: '', defaultBranch: 'main', addedAt: now });
});

test('a usage limit pauses the task: the Worker is idle and the task waits in the queue', () => {
  const { w, x } = pausedWorker();
  assert.equal(x.status, 'queued');
  assert.equal(w.status, 'idle');
  assert.match(w.statusText, /limit/i);
});

test('send_to_worker on a paused task runs the task again, and the periodic retry does not nudge it twice', () => {
  const { w, x } = pausedWorker();
  limit(false);
  void workers.send(w.id, 'dispatcher', 'Continue now.');
  assert.equal(w.status, 'running');
  assert.equal(x.status, 'running');
  assert.equal(w.statusText, '');
  workers.retryQueued();
  assert.deepEqual(sent.get(w.id), ['[Dispatcher] Continue now.']);
});

test('when the limit resets, the paused task runs again and the Worker is told to continue', () => {
  const { w, x } = pausedWorker();
  limit(false);
  workers.retryQueued();
  assert.equal(x.status, 'running');
  assert.equal(w.status, 'running');
  assert.equal(sent.get(w.id)?.length, 1);
  assert.match(sent.get(w.id)![0], /account can take the work again/);
});

test('a message held during the limit pauses the running task and goes out before the next one', () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  limit(true);
  void workers.send(w.id, 'user', 'First.');
  assert.equal(x.status, 'queued');
  assert.equal(sent.get(w.id), undefined);
  limit(false);
  void workers.send(w.id, 'dispatcher', 'Second.');
  assert.equal(x.status, 'running');
  assert.deepEqual(sent.get(w.id), ['[User message] First.', '[Dispatcher] Second.']);
});

test('a task assigned while every account was limited starts with its task message, even on a Worker with a session', async () => {
  const w = addWorker({ sessionId: 'from-an-earlier-task' });
  addTask(w, { status: 'done', finishedAt: now });
  const x = addTask(null, { status: 'queued', startedAt: null });
  limit(true);
  await workers.assign(x, w.id, w.model);
  assert.equal(x.status, 'queued');
  assert.equal(x.startedAt, null);
  limit(false);
  void workers.send(w.id, 'dispatcher', 'Start it now.');
  await tick();
  assert.equal(x.status, 'running');
  assert.ok(x.startedAt);
  const msgs = sent.get(w.id)!;
  assert.equal(msgs.length, 2);
  assert.ok(msgs[0].startsWith(`[Task ${x.id}]`), msgs[0]);
  assert.equal(msgs[1], '[Dispatcher] Start it now.');
});

test('with every account switched off a new task waits in the queue, and starts once one is switched on', async () => {
  const w = addWorker({ sessionId: 'from-an-earlier-task' });
  addTask(w, { status: 'done', finishedAt: now });
  const x = addTask(null, { status: 'queued', startedAt: null });
  switchOff(true);
  await workers.assign(x, w.id, w.model);
  assert.deepEqual([x.status, x.queueReason, x.startedAt], ['queued', 'limit', null]);
  assert.match(w.statusText, /switched on/i);
  assert.equal(sent.get(w.id), undefined);
  switchOff(false);
  workers.retryQueued();
  await tick();
  assert.equal(x.status, 'running');
  assert.ok(sent.get(w.id)![0].startsWith(`[Task ${x.id}]`));
});

test('a turn under way is not cut by a look at its account: it moves only when told its account was switched off', () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  const s = workers.ensureSession(w)!;
  s.send('Go on.');
  switchOff(true);
  assert.equal(workers.ensureSession(w), s);
  assert.equal(x.status, 'running');
  assert.equal(w.status, 'running');
});

/** A second Claude account that is on (T-0334); `drop` removes it. */
function teamB() {
  loadSettings().accounts.push({ id: 'acc-b', label: 'TEAM-B', kind: 'login', plan: 'team', provider: 'claude', fiveHour: { utilization: null, resetsAt: null }, sevenDay: { utilization: null, resetsAt: null }, limitedUntil: null } as never);
  return () => { loadSettings().accounts = loadSettings().accounts.filter((a) => a.id !== 'acc-b'); };
}
type Movable = { accountId: string | null; failover(compact: boolean, why: 'limit' | 'off'): Promise<void>; start(): void; input: unknown };
/** A busy session whose next start is recorded instead of spawning Claude Code. */
function movable(w: Worker) {
  const session = workers.ensureSession(w)!;
  session.send('Go on.');
  const s = session as unknown as Movable;
  const pushed: string[] = [];
  s.start = function (this: Movable) { this.input = { push: (m: { message: { content: string } }) => pushed.push(m.message.content), close() {} }; };
  return { s, pushed };
}

test('switching an account off tells each busy session on it to move, and no other (T-0334)', () => {
  const drop = teamB();
  try {
    const busy = addWorker({ accountId: 'acc' });
    const idle = addWorker({ accountId: 'acc' });
    const other = addWorker({ accountId: 'acc-b' });
    addTask(busy); addTask(other);
    const moved: string[] = [];
    for (const w of [busy, idle, other]) {
      const s = workers.ensureSession(w)!;
      if (w !== idle) s.send('Go on.');
      (s as unknown as { relocate(): void }).relocate = () => moved.push(w.id);
    }
    workers.accountOff('acc');
    assert.deepEqual(moved, [busy.id]);
  } finally {
    drop();
  }
});

test('a session moved off a switched-off account keeps its Worker, session and task, goes on, and its log says where it went (T-0334)', async () => {
  const drop = teamB();
  try {
    const w = addWorker({ sessionId: 'sid', accountId: 'acc' });
    const x = addTask(w);
    const { s, pushed } = movable(w);
    assert.equal(s.accountId, 'acc');
    switchOff(true);
    await s.failover(false, 'off');
    assert.equal(s.accountId, 'acc-b');
    assert.equal(workers.ensureSession(w), s, 'the same session, resumed');
    assert.deepEqual([x.status, x.workerId, w.status], ['running', w.id, 'running']);
    assert.match(pushed[0], /resumed on another account because its account was switched off/);
    const log = (await store.readLog(w.id, undefined, 5)).items.map((i) => i.text);
    assert.ok(log.includes('Account Test → TEAM-B · switched off'), log.join(' | '));
    // Switched on again, the Worker stays where it went.
    switchOff(false);
    assert.equal(workers.ensureSession(w), s);
    assert.equal(s.accountId, 'acc-b');
  } finally {
    drop();
  }
});

test('with no other account on, the work of a switched-off account waits, and goes on when one is switched on (T-0334)', async () => {
  const w = addWorker({ sessionId: 'sid', accountId: 'acc' });
  const x = addTask(w);
  const { s } = movable(w);
  switchOff(true);
  await s.failover(false, 'off');
  assert.deepEqual([x.status, x.queueReason, w.status], ['queued', 'limit', 'idle']);
  assert.match(w.statusText, /switched on/i);
  switchOff(false);
  workers.retryQueued();
  await tick();
  assert.equal(x.status, 'running');
  assert.match(sent.get(w.id)!.at(-1)!, /account can take the work again/);
});

test('a task pinned to an account never moves: switched off, it waits for that account even when another is on (T-0334)', async () => {
  const drop = teamB();
  try {
    const w = addWorker({ sessionId: 'sid', accountId: 'acc' });
    const x = addTask(w, { account: 'acc' });
    const { s, pushed } = movable(w);
    switchOff(true);
    await s.failover(false, 'off');
    assert.equal(s.accountId, 'acc');
    assert.deepEqual(pushed, []);
    assert.deepEqual([x.status, x.queueReason, w.status], ['queued', 'limit', 'idle']);
    assert.equal(w.statusText, 'Waits for Test to be switched on');
    assert.equal(workers.ensureSession(w), null, 'not while its account is off');
    switchOff(false);
    workers.retryQueued();
    await tick();
    assert.equal(x.status, 'running');
    assert.equal(s.accountId, 'acc');
  } finally {
    drop();
  }
});

test('a task pinned to an account that was removed fails with that reason instead of waiting for ever (T-0334)', async () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w, { account: 'gone', status: 'queued', queueReason: 'limit' });
  workers.retryQueued();
  await tick();
  assert.equal(x.status, 'failed');
  assert.match(x.summary ?? '', /was removed/);
});

test('a session that dies mid-task fails the task with it; told to continue, the Worker picks it up again', () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  workers.ensureSession(w)!.ev.onStatus!('error', 'Claude Code native binary failed to launch');
  assert.equal(w.status, 'error');
  assert.equal(x.status, 'failed');
  assert.match(x.summary!, /failed to launch/);
  assert.equal(store.data.chat.filter((c) => c.kind === 'error' && c.ref === x.id).length, 1);
  void workers.send(w.id, 'dispatcher', 'Try again.');
  assert.equal(w.status, 'running');
  assert.equal(x.status, 'running');
});

test('a session error leaves a task the limit paused in the queue', () => {
  const { w, x } = pausedWorker();
  workers.sessions.get(w.id)!.ev.onStatus!('error', 'Something went wrong');
  assert.equal(w.status, 'error');
  assert.equal(x.status, 'queued');
});

test('a turn that ends in an error fails its task once', () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  const s = workers.ensureSession(w)!;
  s.ev.onTurnEnd!({ text: 'It broke.', isError: true, internal: false });
  s.ev.onStatus!('error', 'It broke.');
  assert.equal(x.status, 'failed');
  assert.equal(store.data.chat.filter((c) => c.kind === 'error').length, 1);
});

test('on restart, saved state that disagrees is settled: running on a queued task continues it, an error fails its task', () => {
  // As older versions left them: the Worker ran on after send_to_worker while its task stayed queued ...
  const a = addWorker({ status: 'running', sessionId: 'sa' });
  const ta = addTask(a, { status: 'queued', startedAt: undefined });
  // ... the session died without a result, so the task stayed running ...
  const b = addWorker({ status: 'error', statusText: 'Claude Code native binary failed to launch' });
  const tb = addTask(b, { status: 'running', startedAt: undefined });
  // ... and a limit that paused this one reset while the app was closed.
  const c = addWorker({ sessionId: 'sc' });
  const tc = addTask(c, { status: 'queued', startedAt: undefined });
  workers.resumeAfterRestart();
  assert.deepEqual([a.status, ta.status], ['running', 'running']);
  assert.match(sent.get(a.id)![0], /app restarted/);
  assert.deepEqual([b.status, tb.status], ['error', 'failed']);
  assert.equal(sent.get(b.id), undefined);
  assert.deepEqual([c.status, tc.status], ['running', 'running']);
  assert.match(sent.get(c.id)![0], /account can take the work again/);
});

/** What a Worker session says when Windows ends it with its console (the abnormal exit on 12-18). */
const OUT = 'Claude Code process exited with code 3221225786';

test('T-0496: a session ended from outside mid-run keeps its task and resumes on its session; a second end in a row interrupts it', () => {
  const w = addWorker({ status: 'running', sessionId: 'sa' });
  const x = addTask(w, { status: 'running', branch: 'agent/t-c' });
  const s = workers.ensureSession(w)!;
  s.busy = false;
  s.ev.onStatus!('error', OUT);
  assert.deepEqual([w.status, x.status, x.crashes], ['running', 'running', 1]);
  assert.equal(store.data.chat.filter((c) => c.kind === 'error').length, 0);
  workers.recoverCrashed();
  assert.equal(w.sessionId, 'sa');
  assert.match(sent.get(w.id)![0], /^The app restarted .*so nothing is done twice/);
  assert.match(store.data.pendingUpdates.at(-1)!, new RegExp(`${w.id} continues ${x.id}`));
  s.busy = false;
  s.ev.onStatus!('error', OUT);
  assert.deepEqual([w.status, x.status, x.crashes, x.summary], ['idle', 'failed', 0, 'Interrupted: session ended from outside twice']);
  assert.equal(sent.get(w.id)!.length, 1);
});

test('T-0496: a session ended from outside while compacting before its task starts that task again, with what else was held', async () => {
  const w = addWorker({ status: 'running', sessionId: 'sa', compactingSince: now });
  const x = addTask(w, { status: 'running' });
  const s = workers.ensureSession(w)!;
  s.busy = false;
  s.ev.onStatus!('error', OUT, [`[Task ${x.id}] Task

Do it.`, '[User message] And the README.']);
  assert.deepEqual([w.compactingSince, x.startedAt], [null, null]);
  workers.recoverCrashed();
  await tick();
  const got = sent.get(w.id)!;
  assert.equal(got.length, 2);
  assert.ok(got[0].includes(`[Task ${x.id}] `), got[0]);
  assert.equal(got[1], '[User message] And the README.');
  assert.notEqual(x.startedAt, null);
});

test('T-0496: a message sent before the timer opens the ended session first; the timer then does nothing more', async () => {
  const w = addWorker({ status: 'running', sessionId: 'sa' });
  addTask(w, { status: 'running' });
  const s = workers.ensureSession(w)!;
  s.busy = false;
  s.ev.onStatus!('error', OUT);
  await workers.send(w.id, 'user', 'Also fix the README.');
  const got = sent.get(w.id)!;
  assert.match(got[0], /^The app restarted/);
  assert.match(got.at(-1)!, /Also fix the README/);
  const n = got.length;
  workers.recoverCrashed();
  assert.equal(sent.get(w.id)!.length, n);
});

test('T-0496: at start, Workers left in error by an ended session are repaired, one mid-merge resumes, a real error still fails, and the Dispatcher hears it once', () => {
  const a = addWorker({ status: 'error', statusText: OUT, sessionId: 'sa' });
  addTask(a, { status: 'done' });
  const b = addWorker({ status: 'error', statusText: OUT, sessionId: 'sb' });
  const tb = addTask(b, { status: 'running', ...OWN, branch: 'agent/t-m', prUrl: 'https://github.com/o/r/pull/9' });
  const c = addWorker({ status: 'error', statusText: 'API Error: 500', sessionId: 'sc' });
  const tc = addTask(c, { status: 'running' });
  workers.resumeAfterRestart();
  assert.deepEqual([a.status, a.statusText, a.sessionId], ['idle', '', 'sa']);
  assert.equal(sent.get(a.id), undefined);
  assert.deepEqual([b.status, tb.status, tb.crashes, b.sessionId], ['running', 'running', 1, 'sb']);
  assert.match(sent.get(b.id)![0], /an open or merged PR\), so nothing is done twice/);
  assert.deepEqual([c.status, tc.status], ['error', 'failed']);
  const notes = store.data.pendingUpdates.filter((u) => u.startsWith('After the app restart'));
  assert.equal(notes.length, 1);
  assert.match(notes[0], new RegExp(`${b.id} continues ${tb.id}; ${a.id} is idle again`));
});

test("T-0337: on restart the interrupted task is resumed with its record, and steps the saved state missed come back", () => {
  const w = addWorker({ status: 'running', sessionId: 'sa' });
  const x = addTask(w, { status: 'running', branch: 'agent/t-r', steps: [{ title: 'Read', doneAt: null }, { title: 'Fix', doneAt: null }] });
  // The record has step 1 done; the app stopped before the state with it was saved.
  workers.steps(w, { kind: 'done', step: 1 });
  assert.equal(readCarry(w.id)?.steps[0].doneAt !== null, true);
  x.steps![0].doneAt = null;
  workers.resumeAfterRestart();
  assert.notEqual(x.steps![0].doneAt, null);
  const msg = sent.get(w.id)![0];
  assert.match(msg, /^The app restarted/);
  assert.match(msg, new RegExp(`\\[Task record\\] This is the app's record of ${x.id}`));
  assert.match(msg, /Branch: agent\/t-r/);
  assert.match(msg, /1\. \[done\] Read\n {2}2\. \[now\] Fix/);
  fs.rmSync(carryFile(w.id), { force: true });
});

test('on restart while every account is limited, no Worker is left running', () => {
  limit(true);
  const a = addWorker({ status: 'running', sessionId: 'sa' });
  const ta = addTask(a, { status: 'queued', startedAt: undefined });
  const b = addWorker({ status: 'waiting', sessionId: 'sb' });
  const tb = addTask(b, { status: 'waiting' });
  workers.resumeAfterRestart();
  assert.deepEqual([a.status, b.status], ['idle', 'idle']);
  assert.deepEqual([ta.status, tb.status], ['queued', 'queued']);
  assert.equal(sent.size, 0);
});

/**
 * T-0134 (W-05 T-0096, PR #171): the task's PR is open but named in no RESULT yet, a background `gh run view` loop
 * waits on CI, and a follower waits with after_task_id on the same Worker. A limit pauses it.
 */
function limitScene() {
  const w = addWorker({ sessionId: 'sid' });
  const dep = addTask(w, { title: 'CI 1', ...OWN, branch: 'agent/t-x' });
  const next = addTask(w, { title: 'CI 2', ...OWN, branch: 'agent/t-y', status: 'blocked', afterTaskId: dep.id, startedAt: null });
  const s = workers.ensureSession(w)!;
  limit(true);
  s.ev.onLimited!();
  return { w, dep, next, s };
}
const emptyTurn = { text: '', isError: false, internal: false, queued: false, background: false };
const noPr = () => store.data.pendingUpdates.some((u) => /finished without a PR/.test(u));

test('T-0134: the empty turn Claude Code ends on resume for a shell the last session left keeps the task open and its follower waiting', async () => {
  const { w, dep, next, s } = limitScene();
  limit(false);
  workers.retryQueued();
  assert.equal(dep.status, 'running');
  s.ev.onTurnEnd!(emptyTurn);
  await tick();
  assert.deepEqual([dep.status, dep.finishedAt, next.status], ['running', null, 'blocked']);
  assert.equal(sent.get(w.id)!.length, 1, 'nothing more than the resume message: no reminder, no task message for the follower');
  assert.equal(noPr(), false);
  // The Worker's real report names the PR: the follower waits for its merge.
  s.ev.onTurnEnd!({ ...emptyTurn, text: 'RESULT: CI is green\nPR: https://github.com/o/r/pull/171' });
  assert.deepEqual([dep.status, dep.prUrl, next.status], ['pr_open', 'https://github.com/o/r/pull/171', 'blocked']);
});

test('T-0134: the empty turn after an app restart keeps the task open too', () => {
  const w = addWorker({ status: 'running', sessionId: 'sid' });
  const dep = addTask(w, { kind: 'code', branch: 'agent/t-x' });
  const next = addTask(w, { status: 'blocked', afterTaskId: dep.id, startedAt: null });
  workers.resumeAfterRestart();
  assert.match(sent.get(w.id)![0], /app restarted/);
  workers.sessions.get(w.id)!.ev.onTurnEnd!(emptyTurn);
  assert.deepEqual([dep.status, next.status], ['running', 'blocked']);
});

test('T-0134: a turn with text but no RESULT is reminded once; the next one without RESULT finishes a task with nothing left open', () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  const s = workers.ensureSession(w)!;
  s.ev.onTurnEnd!({ ...emptyTurn, text: 'Waiting for CI run 3 on PR #171.', background: true });
  assert.equal(x.status, 'running', 'kept open while the background shell is alive');
  assert.equal(sent.get(w.id), undefined);
  s.ev.onTurnEnd!({ ...emptyTurn, text: 'Waiting for CI run 3 on PR #171.' });
  assert.equal(x.status, 'running');
  assert.match(sent.get(w.id)![0], new RegExp(`without the RESULT lines, so ${x.id} is still open`));
  s.ev.onTurnEnd!({ ...emptyTurn, text: 'All done.' });
  assert.equal(x.status, 'done', 'a Worker that forgets RESULT twice still ends its task');
  assert.equal(sent.get(w.id)!.length, 1);
});

test('T-0134: after the reminder, a task with steps left stays open instead of finishing', () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w, { steps: [{ title: 'Code', doneAt: now }, { title: 'Merge', doneAt: null }] });
  const s = workers.ensureSession(w)!;
  s.ev.onTurnEnd!({ ...emptyTurn, text: 'Waiting for CI.' });
  s.ev.onTurnEnd!({ ...emptyTurn, text: 'Still waiting for CI.' });
  assert.deepEqual([x.status, x.finishedAt], ['running', null]);
});

test('T-0136: a fix turn on a task whose PR is open ends pr_open after the reminder, not running until the merge', () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w, { ...OWN, branch: 'agent/t-x', prUrl: 'https://github.com/o/r/pull/9', prState: 'OPEN' });
  const s = workers.ensureSession(w)!;
  s.ev.onTurnEnd!({ ...emptyTurn, text: 'Pushed the CI fix.' });
  assert.equal(x.status, 'running');
  s.ev.onTurnEnd!({ ...emptyTurn, text: 'Pushed the CI fix.' });
  assert.deepEqual([x.status, x.prUrl], ['pr_open', 'https://github.com/o/r/pull/9']);
});

test('T-0134: with the PR URL in turns without RESULT, the task ends pr_open after the reminder and its follower keeps waiting', () => {
  const { w, dep, next, s } = limitScene();
  limit(false);
  workers.retryQueued();
  const text = 'PR #171 (https://github.com/o/r/pull/171) is open; waiting for CI.';
  s.ev.onTurnEnd!({ ...emptyTurn, text });
  assert.deepEqual([dep.status, next.status], ['running', 'blocked']);
  s.ev.onTurnEnd!({ ...emptyTurn, text });
  assert.deepEqual([dep.status, dep.prUrl, next.status], ['pr_open', 'https://github.com/o/r/pull/171', 'blocked']);
  assert.ok(w);
});

test('T-0134: a research task that reports without a PR still ends done and starts its follower', () => {
  const w = addWorker({ sessionId: 'sid' });
  const dep = addTask(w, { kind: 'other' });
  const next = addTask(w, { status: 'blocked', afterTaskId: dep.id, startedAt: null });
  workers.ensureSession(w)!.ev.onTurnEnd!({ ...emptyTurn, text: 'RESULT: Wrote the report\nFILE: none' });
  assert.deepEqual([dep.status, next.status], ['done', 'running']);
  assert.equal(noPr(), true);
});

test('cancelling a paused task drops its held messages, nothing restarts it, and the Worker hears it once', async () => {
  const { w, x } = pausedWorker();
  const held = workers.held;
  held.set(w.id, ['[User message] Held.']);
  await workers.cancelTask(x.id, 'user');
  assert.equal(x.status, 'cancelled');
  assert.equal(held.has(w.id), false);
  assert.equal(w.statusText, '');
  assert.equal(w.status, 'archived');
  assert.ok(store.data.chat.some((c) => c.text === `Cancelled "${x.title}". It will not start.`));
  assert.match(store.data.pendingUpdates.at(-1)!, /The user cancelled queued work/);
  limit(false);
  workers.retryQueued();
  assert.equal(x.status, 'cancelled');
  assert.equal(sent.get(w.id), undefined);
  await workers.send(w.id, 'dispatcher', 'Next.');
  await workers.send(w.id, 'dispatcher', 'Again.');
  const msgs = sent.get(w.id)!;
  assert.equal(msgs.length, 2);
  assert.ok(msgs[0].startsWith(`[Cancelled] The user cancelled ${x.id} `), msgs[0]);
  assert.ok(msgs[0].endsWith('\n\n[Dispatcher] Next.'), msgs[0]);
  assert.equal(msgs[1], '[Dispatcher] Again.');
  assert.equal(x.status, 'cancelled');
});

test('a task that never started is cancelled without a note to its Worker', async () => {
  const w = addWorker({ sessionId: 'from-an-earlier-task' });
  addTask(w, { status: 'done', finishedAt: now });
  const x = addTask(w, { status: 'queued', startedAt: null });
  await workers.cancelTask(x.id, 'dispatcher');
  assert.equal(x.status, 'cancelled');
  assert.equal(w.status, 'idle');
  void workers.send(w.id, 'dispatcher', 'Next.');
  assert.deepEqual(sent.get(w.id), ['[Dispatcher] Next.']);
  assert.equal(store.data.pendingUpdates.length, 0);
});

test('cancelling a task waiting for a merge cancels the tasks waiting on it, and running work cannot be cancelled', async () => {
  const a = addWorker({ sessionId: 'sa' });
  const run = addTask(a);
  workers.ensureSession(a)!.send('Working.');
  const pr = addTask(addWorker(), { status: 'pr_open', prUrl: 'https://github.com/o/r/pull/1', prState: 'OPEN', finishedAt: now });
  const blocked = addTask(null, { status: 'blocked', afterTaskId: pr.id, startedAt: null });
  const next = addTask(null, { status: 'blocked', afterTaskId: blocked.id, startedAt: null });
  await assert.rejects(async () => workers.cancelTask(run.id, 'user'), /is not waiting in the queue \(Running\)/);
  await assert.rejects(async () => workers.cancelTask(pr.id, 'user'), /is not waiting in the queue/);
  const rs = await workers.cancelTask(blocked.id, 'user');
  assert.deepEqual(rs.map((r) => [r.id, r.followerOf]), [[blocked.id, null], [next.id, blocked.id]]);
  assert.deepEqual([run.status, pr.status, blocked.status, next.status], ['running', 'pr_open', 'cancelled', 'cancelled']);
  assert.ok(store.data.chat.some((c) => c.text.startsWith('Also cancelled 1 task waiting for it')));
});

test('amending a queued task keeps its Worker and place, and its Worker gets the amended task when it starts', async () => {
  const b = addWorker();
  const y = addTask(b, { status: 'queued', queueReason: 'slot', startedAt: null, queueRank: 2 });
  const { changed } = workers.amendTask(y.id, { append: 'Also check the light theme.', title: 'Task v2' }, 'dispatcher');
  assert.deepEqual(changed, ['prompt', 'title']);
  assert.deepEqual([y.id, y.status, y.workerId, y.queueRank], [y.id, 'queued', b.id, 2]);
  assert.ok(store.data.chat.some((c) => c.ev?.k === 'amended' && c.ev.task === y.id && c.text === 'Amended "Task v2" before it started.'));
  workers.retryQueued();
  assert.equal(y.status, 'running');
  await tick();
  const msg = sent.get(b.id)![0];
  assert.ok(msg.startsWith(`[Task ${y.id}] Task v2`), msg);
  assert.ok(msg.endsWith(`Do it.\n\n${AMEND_HEAD}\nAlso check the light theme.`), msg);
});

test('amending a blocked task keeps its after_task_id and the tasks chained after it', () => {
  const pr = addTask(addWorker(), { status: 'pr_open', prUrl: 'https://github.com/o/r/pull/1', prState: 'OPEN', finishedAt: now });
  const blocked = addTask(null, { status: 'blocked', afterTaskId: pr.id, startedAt: null });
  const next = addTask(null, { status: 'blocked', afterTaskId: blocked.id, startedAt: null });
  workers.amendTask(blocked.id, { append: 'And B.', scope: { target: 'the board' }, topic: 'Board tools' }, 'dispatcher');
  assert.deepEqual([blocked.status, blocked.afterTaskId, next.status, next.afterTaskId], ['blocked', pr.id, 'blocked', blocked.id]);
  assert.deepEqual(blocked.amends?.map((m) => m.fields), [['prompt', 'scope', 'topic']]);
  assert.equal(store.data.tasks.length, 3);
});

test('a prompt amended to name files another task in progress changes finds that overlap again', () => {
  const run = addTask(addWorker(), { ...OWN, changedFiles: ['src/a.ts'] });
  const x = addTask(null, { ...OWN, status: 'queued', startedAt: null });
  workers.amendTask(x.id, { append: 'Also fix src/a.ts.' }, 'dispatcher');
  assert.deepEqual(x.overlaps, [{ taskId: run.id, files: ['src/a.ts'] }]);
});

test('amending a held task keeps it held', () => {
  const x = addTask(null, { status: 'queued', held: true, startedAt: null });
  workers.amendTask(x.id, { replace: 'Do C instead.' }, 'dispatcher');
  assert.deepEqual([x.status, x.held, x.prompt, x.amends?.[0].replaced], ['queued', true, 'Do C instead.', true]);
});

test('a running or paused task is not amended, and a model is not changed under a Worker it already has', () => {
  const a = addWorker({ sessionId: 'sa' });
  const run = addTask(a);
  workers.ensureSession(a)!.send('Working.');
  assert.throws(() => workers.amendTask(run.id, { append: 'More.' }, 'dispatcher'), (e: Error) => e.message.includes(`already started (running): send the addition to ${a.id} with send_to_worker`));
  const { x } = pausedWorker();
  assert.throws(() => workers.amendTask(x.id, { append: 'More.' }, 'dispatcher'), /already started \(queued\)/);
  assert.equal(run.prompt, 'Do it.');
  const y = addTask(addWorker(), { status: 'queued', startedAt: null, model: 'claude-opus-5-5' });
  assert.throws(() => workers.amendTask(y.id, { model: 'claude-fable-5-2' }, 'dispatcher'), /runs its own model/);
  assert.equal(y.model, 'claude-opus-5-5');
  // The model its Worker already runs is no change, and the rest of the amendment goes through.
  assert.deepEqual(workers.amendTask(y.id, { model: 'claude-opus-5-5', append: 'More.' }, 'dispatcher').changed, ['prompt']);
  // A Worker being set up for it was made with the old model.
  const z = addTask(null, { status: 'queued', startedAt: null });
  workers.binding.add(z.id);
  assert.throws(() => workers.amendTask(z.id, { model: 'claude-fable-5-2' }, 'dispatcher'), /is getting its Worker now/);
  workers.binding.delete(z.id);
  assert.deepEqual(workers.amendTask(z.id, { model: 'claude-fable-5-2' }, 'dispatcher').changed, ['model']);
});

test('clearing the queue keeps an open PR whose review work was queued, and leaves running work alone', async () => {
  const { x } = pausedWorker();
  limit(false);
  const a = addWorker({ sessionId: 'sa' });
  const run = addTask(a);
  const rev = addTask(addWorker({ sessionId: 'sr' }), { status: 'queued', prUrl: 'https://github.com/o/r/pull/2', prState: 'OPEN', finishedAt: now });
  const rs = await workers.clearQueue('dispatcher');
  assert.deepEqual(rs.map((r) => [r.id, r.status]).sort(), [[x.id, 'cancelled'], [rev.id, 'pr_open']].sort());
  assert.deepEqual([x.status, rev.status, run.status], ['cancelled', 'pr_open', 'running']);
  assert.ok(store.data.chat.some((c) => c.text === 'Cleared the queue: 2 tasks.'));
  assert.deepEqual(await workers.clearQueue('dispatcher'), []);
});

/** Feed a session what Claude Code would stream, without a process. */
const feed = (s: unknown, ...ms: unknown[]) => ms.forEach((m) => (s as unknown as { handle(m: unknown): void }).handle(m));
const said = (text: string) => ({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text }] } });
const turnEnd = (text: string, queued = 0) => ({ type: 'result', subtype: 'success', is_error: false, result: text, queued_turn_count: queued });
/** Background tasks after a change: n subagents, `shells` background shells, and a watcher that is not activity. */
const agents = (n: number, shells = 0) => ({ type: 'system', subtype: 'background_tasks_changed', tasks: [
  ...Array.from({ length: n }, (_, i) => ({ task_id: `a${i}`, task_type: 'local_agent', description: 'Explore' })),
  ...Array.from({ length: shells }, (_, i) => ({ task_id: `b${i}`, task_type: 'local_bash', description: 'npm run e2e' })),
  { task_id: 'wt', task_type: 'local_bash', description: 'live-update watcher', ambient: true },
] });

const PLAN = '# Plan\nWHAT: Add the thing.\nHOW: Change one file.\nOUTPUT: A PR.\n\n## Steps\n### 1. Edit it\n- Files: a.ts\n- Change: the thing\n- Size: +10\n## Open questions\n- None';

/** The Worker calls ExitPlanMode; resolves once the plan card is in the decision inbox (no card if the plan was sent back). */
async function presentPlan(session: unknown, plan = PLAN) {
  const s = session as AgentSession;
  const opts = { signal: new AbortController().signal, suggestions: [], toolUseID: 'tu' } as unknown as Parameters<CanUseTool>[2];
  const result = s.cfg.canUseTool!('ExitPlanMode', { plan }, opts);
  await tick();
  const card = store.data.decisions.find((d) => d.source === 'plan' && d.status === 'pending')!;
  return { result, card };
}

test('a plan-first turn that ends while its subagents run leaves the task open; approving the plan has the same session build it', async () => {
  // As T-0017 went: the Worker started explorers in the background and ended its turn to wait for them.
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w, { planFirst: true });
  const s = workers.ensureSession(w)! as AgentSession;
  assert.equal(s.cfg.permissionMode, 'plan');
  feed(s, agents(3), said('Explorers are still running. I\'ll finish the plan when their results come in.'), turnEnd(''));
  assert.equal(x.status, 'running');
  assert.equal(x.finishedAt, null);
  assert.equal(sent.get(w.id), undefined);
  assert.equal(store.data.chat.filter((c) => c.kind === 'result').length, 0);
  // Still at work: the subagents start a turn by themselves when they report.
  assert.equal(w.status, 'running');
  assert.equal(w.statusText, 'Waiting for 3 subagents to report');
  // The explorers report back and Claude Code starts a turn by itself: the Worker is at work again.
  feed(s, agents(0), said('Got the reports. Writing the plan.'));
  assert.equal(w.status, 'running');
  const { result, card } = await presentPlan(s);
  assert.equal(x.status, 'waiting');
  assert.deepEqual(card.summary, { what: 'Add the thing.', how: 'Change one file.', output: 'A PR.' });
  assert.deepEqual(card.doc?.steps.map((st) => [st.title, st.files, st.change]), [['Edit it', ['a.ts'], 'the thing']]);
  answer(card.id, ALLOW);
  const r = (await result)!;
  assert.equal(r.behavior, 'allow');
  assert.deepEqual((r as { updatedPermissions?: unknown[] }).updatedPermissions, [{ type: 'setMode', mode: 'auto', destination: 'session' }]);
  assert.equal(s.cfg.permissionMode, 'auto');
  assert.equal(x.planApproved, true);
  // The approved plan stays on the task when its decision is pruned.
  assert.equal(x.plan?.text, PLAN);
  assert.deepEqual(x.plan?.doc, card.doc);
  assert.equal(x.status, 'running');
  // Whatever the task message said ("plan only"), the Worker hears that this approval is the go-ahead.
  assert.match(sent.get(w.id)!.at(-1)!, /^\[Plan approved\] .*carry out the plan now in this session/);
  assert.match(store.data.pendingUpdates.at(-1)!, /approved the plan; .* is carrying it out/);
  feed(s, said('RESULT: Built it\nPR: none'), turnEnd('RESULT: Built it\nPR: none'));
  assert.equal(x.status, 'done');
  assert.equal(x.summary, 'Built it');
  // Its own result, not a follow-up on a task that had closed early.
  assert.deepEqual(store.data.chat.filter((c) => c.kind === 'result').map((c) => c.text), ['Built it']);
});

test('a message mid-wait for subagents leaves the Worker running on its task, not idle', () => {
  // As T-0045 went: explorers in the background, a correction from the Dispatcher, a short reply, then the turn ends.
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  const s = workers.ensureSession(w)! as AgentSession;
  feed(s, agents(3), said('Waiting for the three explorers to report.'), turnEnd(''));
  assert.equal(w.status, 'running');
  s.send('[Dispatcher] A correction: keep the selection visible.');
  feed(s, said("Noted. I'll fold it into the plan once the explorers report back."), turnEnd("Noted. I'll fold it into the plan once the explorers report back."));
  assert.equal(x.status, 'running');
  assert.equal(x.finishedAt, null);
  assert.equal(w.status, 'running');
  assert.equal(w.statusText, 'Waiting for 3 subagents to report');
  // Nothing is stalled while they run, however long they take.
  workers.sweepStalled(Date.now() + 60 * 60_000);
  assert.equal(sent.get(w.id)!.length, 1);
  assert.equal(w.stalledAt ?? null, null);
  feed(s, agents(1));
  assert.equal(w.statusText, 'Waiting for 1 subagent to report');
  // The last one reports and its turn starts: at work again.
  feed(s, agents(0), said('Got the reports.'));
  assert.equal(w.status, 'running');
  assert.equal(w.statusText, 'Got the reports.');
});

test('the last subagent settles before the turn it starts says anything: the Worker stays running on its task (T-0348)', () => {
  // As T-0344 went: two explorers in the background; after the last one reported, the turn it started thought for
  // two minutes before its first message, and the Worker read idle all that time.
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w, { planFirst: true });
  const s = workers.ensureSession(w)! as AgentSession;
  feed(s, agents(2), said('Waiting for the two explorers.'), turnEnd(''));
  feed(s, agents(1), said('One is in; waiting for the other.'), turnEnd(''));
  assert.equal(w.statusText, 'Waiting for 1 subagent to report');
  feed(s, agents(0));
  assert.equal(x.status, 'running');
  assert.equal(w.status, 'running');
  assert.equal(w.statusText, '');
  // Not stalled meanwhile, and the turn that follows keeps it running.
  workers.sweepStalled(Date.now() + 2 * 60_000);
  assert.equal(sent.get(w.id), undefined);
  assert.equal(w.stalledAt ?? null, null);
  feed(s, said('Both reports are in; writing the plan.'));
  assert.equal(w.status, 'running');
  assert.equal(w.statusText, 'Both reports are in; writing the plan.');
});

test('an open task with nothing running it: the Worker is reminded once, then shown as stalled and the Dispatcher told', () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  const s = workers.ensureSession(w)! as AgentSession;
  feed(s, agents(2), said('Waiting for the explorers.'), turnEnd(''));
  // The subagents settle, but no turn of theirs starts (the case the watchdog is for). It shows as running while it
  // waits for that turn (T-0348); the watchdog does not care.
  feed(s, agents(0));
  assert.equal(w.status, 'running');
  workers.sweepStalled(Date.now() + 60_000);
  assert.equal(sent.get(w.id), undefined);
  workers.sweepStalled(Date.now() + 6 * 60_000);
  assert.match(sent.get(w.id)![0], new RegExp(`^\\[Dispatcher\\] Your task ${x.id} is still open, but your session has been idle for \\d+ min`));
  assert.equal(w.status, 'running');
  // The reminder's turn goes nowhere either: no second reminder; it shows as stalled, and the Dispatcher hears it.
  s.busy = false;
  s.ev.onStatus!('idle', '');
  workers.sweepStalled(Date.now() + 12 * 60_000);
  assert.equal(sent.get(w.id)!.length, 1);
  assert.ok(w.stalledAt);
  assert.match(store.data.pendingUpdates.at(-1)!, new RegExp(`${w.id} \\(${x.id} "Task"\\) looks stalled: .*even after a reminder`));
  workers.sweepStalled(Date.now() + 20 * 60_000);
  assert.equal(store.data.pendingUpdates.filter((u) => u.includes('looks stalled')).length, 1);
  // Its next turn clears the flag.
  s.send('Go on.');
  assert.equal(w.stalledAt, null);
  assert.equal(w.status, 'running');
  // Flagged again, then the task settles another way: the flag goes with it.
  s.busy = false;
  s.ev.onStatus!('idle', '');
  workers.sweepStalled(Date.now() + 12 * 60_000);
  assert.ok(w.stalledAt);
  x.status = 'done';
  workers.sweepStalled(Date.now() + 13 * 60_000);
  assert.equal(w.stalledAt, null);
});

test('a Worker that waits on a background test run stays running on its open task until the run wakes it (T-0064)', () => {
  // As the recurring bug went: the e2e run goes to the background, the turn ends without a report.
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  const s = workers.ensureSession(w)! as AgentSession;
  feed(s, agents(0, 1), said('The e2e run is going in the background; I will report when it finishes.'), turnEnd('The e2e run is going in the background; I will report when it finishes.'));
  // Not settled as a result without RESULT lines, and not idle.
  assert.equal(x.status, 'running');
  assert.equal(x.finishedAt, null);
  assert.equal(store.data.chat.filter((c) => c.kind === 'result').length, 0);
  assert.equal(w.status, 'running');
  assert.equal(w.statusText, 'Waiting for 1 background command to finish');
  // A long run is not a stall, and shells coming and going are not activity that restarts the wait.
  const since = w.lastActiveAt;
  feed(s, agents(0, 2), agents(0, 1));
  assert.equal(w.lastActiveAt, since);
  workers.sweepStalled(Date.now() + 20 * 60_000);
  assert.equal(sent.get(w.id), undefined);
  assert.equal(w.stalledAt ?? null, null);
  // Subagents and shells together: the subagents are named first.
  feed(s, agents(2, 1));
  assert.equal(w.statusText, 'Waiting for 2 subagents to report');
  feed(s, agents(0, 1));
  assert.equal(w.statusText, 'Waiting for 1 background command to finish');
  // The run ends and Claude Code starts a turn by itself; this one reports.
  feed(s, agents(0, 0), said('Tests pass.\nRESULT: Fixed it\nPR: none'));
  assert.equal(w.status, 'running');
  feed(s, turnEnd('Tests pass.\nRESULT: Fixed it\nPR: none'));
  assert.equal(x.status, 'done');
  assert.equal(w.status, 'idle');
});

test('a background shell that never ends (a dev server) holds its Worker for 30 minutes, then the stall reminder goes out', () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  const s = workers.ensureSession(w)! as AgentSession;
  feed(s, agents(0, 1), said('Server is up.'), turnEnd('Server is up.'));
  assert.equal(w.status, 'running');
  workers.sweepStalled(Date.now() + 29 * 60_000);
  assert.equal(sent.get(w.id), undefined);
  workers.sweepStalled(Date.now() + 31 * 60_000);
  assert.match(sent.get(w.id)![0], new RegExp(`^\\[Dispatcher\\] Your task ${x.id} is still open, .* with only background commands running`));
  // The reminder's turn ends with the server still up: after another 30 minutes it is flagged, and shown idle.
  feed(s, said('Still waiting.'), turnEnd('Still waiting.'));
  assert.equal(w.status, 'running');
  workers.sweepStalled(Date.now() + 62 * 60_000);
  assert.equal(sent.get(w.id)!.length, 1);
  assert.ok(w.stalledAt);
  assert.equal(w.status, 'idle');
  assert.match(store.data.pendingUpdates.at(-1)!, /looks stalled: .* only 1 background command\(s\) left running/);
});

test('a task that waits for the Dispatcher or a plan approval is never reminded as stalled', () => {
  const a = addWorker({ sessionId: 'sid' });
  addTask(a, { status: 'waiting' });
  const b = addWorker({ sessionId: 'sid' });
  addTask(b, { planFirst: true });
  for (const w of [a, b]) workers.ensureSession(w);
  workers.sweepStalled(Date.now() + 60 * 60_000);
  assert.equal(sent.size, 0);
  assert.equal(store.data.pendingUpdates.length, 0);
});

test('Stop while a Worker waits for its subagents closes their session, so none of them restarts the stopped task', async () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  const s = workers.ensureSession(w)! as AgentSession;
  feed(s, agents(2), said('Waiting for the explorers.'), turnEnd(''));
  assert.equal(w.status, 'running');
  assert.equal(await workers.stop(w.id, 'user'), 'stopped');
  assert.equal(s.closed, true);
  assert.equal(workers.sessions.has(w.id), false);
  assert.equal(w.status, 'idle');
  assert.equal(x.status, 'failed');
  assert.equal(x.stopped, true);
});

test('a plan-first turn that ends without a plan is reminded once, then waits for instructions without closing', () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w, { planFirst: true });
  const s = workers.ensureSession(w)!;
  s.ev.onTurnEnd!({ text: 'I looked around.', isError: false, internal: false });
  assert.equal(x.status, 'running');
  assert.equal(sent.get(w.id)!.length, 1);
  assert.match(sent.get(w.id)![0], /^\[Plan needed\] .*present your plan with ExitPlanMode/);
  s.ev.onTurnEnd!({ text: 'Holding as told.', isError: false, internal: false });
  assert.equal(x.status, 'running');
  assert.equal(x.finishedAt, null);
  assert.equal(sent.get(w.id)!.length, 1);
  assert.ok(store.data.chat.some((c) => c.kind === 'event' && c.ref === x.id && c.text === `${w.id} stopped without a plan for "${x.title}". The task stays open; send it a message to continue.`));
  assert.match(store.data.pendingUpdates.at(-1)!, /is still planning: .*"Holding as told\."/);
  // A turn that fails still fails the task.
  s.ev.onTurnEnd!({ text: 'It broke.', isError: true, internal: false });
  assert.equal(x.status, 'failed');
});

test('a plan without its WHAT / HOW / OUTPUT lines is sent back once, then taken with a summary pulled from its text', async () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w, { planFirst: true });
  assert.match(taskMessage(workers, w, x), /Start the plan with these lines in English, each one short phrase of at most 60 characters, not a sentence: "WHAT: ".*"HOW: ".*"RISK: ".*"OUTPUT: "/);
  const s = workers.ensureSession(w)!;
  const bare = '# Plan: Add dark mode\n\n## Approach\nAdd a theme setting and swap the CSS variables.\n\n## Verification\nRun the tests and check both themes.';
  const first = await presentPlan(s, bare);
  assert.equal(first.card, undefined);
  const r1 = (await first.result)!;
  assert.equal(r1.behavior, 'deny');
  assert.match((r1 as { message: string }).message, /missing its summary lines.*"WHAT: ".*present it again with ExitPlanMode/);
  assert.equal(x.status, 'running');
  // Left out again: no second round trip, the card gets a summary marked as extracted.
  const second = await presentPlan(s, bare);
  assert.deepEqual(second.card.summary, { what: 'Add dark mode', how: 'Add a theme setting and swap the CSS variables.', output: 'Run the tests and check both themes.', auto: true });
  assert.equal(second.card.code, bare);
  answer(second.card.id, 'Use the system theme too');
  assert.equal((await second.result)!.behavior, 'deny');
  // The revised plan has the lines.
  const third = await presentPlan(s);
  assert.equal(third.card.summary?.auto, undefined);
  answer(third.card.id, ALLOW);
  assert.equal((await third.result)!.behavior, 'allow');
});

test('a plan with its summary but without the Steps section is sent back once, then taken and shown from its text', async () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w, { planFirst: true });
  assert.match(taskMessage(workers, w, x), /"## Steps", then for each step "### N\. <step title>" with the lines "- Files: ".*"## Open questions"/);
  const s = workers.ensureSession(w)!;
  const old = 'WHAT: Add it.\nHOW: One file.\nOUTPUT: A PR.\n\n## Steps\n1. Edit it.\n2. Test it.';
  const first = await presentPlan(s, old);
  assert.equal(first.card, undefined);
  const msg = ((await first.result) as { message: string }).message;
  assert.match(msg, /^The plan is missing its steps and sections\. .*"- Files: ".* present it again with ExitPlanMode\.$/);
  assert.doesNotMatch(msg, /missing its summary/);
  const second = await presentPlan(s, old);
  assert.equal(second.card.doc, null);
  assert.equal(second.card.summary?.auto, undefined);
  answer(second.card.id, ALLOW);
  assert.equal((await second.result)!.behavior, 'allow');
  assert.equal(x.plan?.doc, null);
  assert.equal(x.plan?.text, old);
});

test('a turn with more input queued behind it leaves the task to the turn that follows', () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  const s = workers.ensureSession(w)!;
  feed(s, said('Plan approved; noted.'), turnEnd('Plan approved; noted.', 1));
  assert.equal(x.status, 'running');
  assert.equal(w.status, 'running');
  feed(s, said('RESULT: Done'), turnEnd('RESULT: Done'));
  assert.equal(x.status, 'done');
  assert.equal(x.summary, 'Done');
});

/* ---------- Worker slots ---------- */

/** A task the Dispatcher just created, not yet given to a Worker. */
const fresh = () => addTask(null, { status: 'queued', startedAt: null });
/** The Worker's turn ends with its report. */
const report = (w: Worker, text = 'RESULT: Done') => workers.sessions.get(w.id)!.ev.onTurnEnd!({ text, isError: false, internal: false });

test('with one slot, a second task waits for it and starts by itself when the first finishes', async () => {
  loadSettings().maxWorkers = 1;
  const a = addWorker();
  const b = addWorker();
  const x1 = fresh();
  const x2 = fresh();
  await workers.assign(x1, a.id, a.model);
  await workers.assign(x2, b.id, b.model);
  await tick();
  assert.equal(x1.status, 'running');
  assert.deepEqual([x2.status, x2.queueReason], ['queued', 'slot']);
  assert.equal(x2.startedAt, null);
  assert.equal(sent.get(b.id), undefined);
  assert.equal(b.statusText, 'Starts when a Worker slot frees up');
  report(a);
  await tick();
  assert.equal(x1.status, 'done');
  assert.equal(x2.status, 'running');
  assert.equal(x2.queueReason, null);
  assert.equal(b.statusText, '');
  assert.ok(sent.get(b.id)![0].startsWith(`[Task ${x2.id}]`), sent.get(b.id)![0]);
});

test('a Worker waiting for an answer keeps its slot; messages to it go out, and a message for a waiting task waits with it', async () => {
  loadSettings().maxWorkers = 1;
  const a = addWorker({ sessionId: 'sa' });
  const ask = addTask(a, { status: 'waiting' });
  workers.ensureSession(a);
  const b = addWorker();
  const x = fresh();
  await workers.assign(x, b.id, b.model);
  assert.equal(x.status, 'queued');
  void workers.send(a.id, 'user', 'Here is more context.');
  assert.deepEqual(sent.get(a.id), ['[User message] Here is more context.']);
  void workers.send(b.id, 'dispatcher', 'Also check the docs.');
  assert.equal(sent.get(b.id), undefined);
  assert.equal(x.status, 'queued');
  ask.status = 'running';
  report(a);
  await tick();
  assert.equal(x.status, 'running');
  const msgs = sent.get(b.id)!;
  assert.equal(msgs.length, 2);
  assert.ok(msgs[0].startsWith(`[Task ${x.id}]`), msgs[0]);
  assert.equal(msgs[1], '[Dispatcher] Also check the docs.');
});

test('review comments wait for a slot, then go out to the same Worker', () => {
  loadSettings().maxWorkers = 1;
  const a = addWorker({ sessionId: 'sa' });
  addTask(a);
  workers.ensureSession(a);
  const b = addWorker({ sessionId: 'sb' });
  const pr = addTask(b, { ...OWN, branch: 'agent/t-pr', status: 'pr_open', prUrl: 'https://github.com/o/r/pull/3', prState: 'OPEN', finishedAt: now, steps: [{ title: 'Code', doneAt: now }, { title: 'PR', doneAt: null }] });
  workers.sendReview(pr, '- @me (a.ts:1): rename this');
  assert.deepEqual([pr.status, pr.queueReason], ['queued', 'slot']);
  assert.equal(sent.get(b.id), undefined);
  // A new round: the last one's plan goes, also while it waits for a slot.
  assert.equal(pr.steps, null);
  report(a);
  assert.equal(pr.status, 'running');
  assert.equal(sent.get(b.id)!.length, 1);
  assert.match(sent.get(b.id)![0], /^\[Review comments\] New comments on .*rename this/s);
  assert.ok(sent.get(b.id)![0].includes(`report what you changed. If you leave a comment unaddressed, say why in the report. A reply you post on the PR ends with the line \`<!-- oma-worker -->\`.\n${STEPS_TASK_LINE}\n\n`));
  // Its report settles the task again.
  report(b, 'RESULT: Renamed');
  assert.equal(pr.status, 'pr_open');
});

test('a lower limit stops no running Worker; a higher one starts waiting tasks at once, the longest waiting first', async () => {
  loadSettings().maxWorkers = 2;
  const ws = [addWorker(), addWorker(), addWorker(), addWorker()];
  const xs = ws.map(() => fresh());
  await workers.assign(xs[0], ws[0].id, ws[0].model);
  await workers.assign(xs[1], ws[1].id, ws[1].model);
  loadSettings().maxWorkers = 1;
  await workers.assign(xs[2], ws[2].id, ws[2].model);
  await new Promise((r) => setTimeout(r, 5)); // a later place in the queue
  await workers.assign(xs[3], ws[3].id, ws[3].model);
  assert.deepEqual(xs.map((x) => x.status), ['running', 'running', 'queued', 'queued']);
  // One of two finishing still leaves one running: at the limit, so nothing starts.
  report(ws[0]);
  assert.deepEqual(xs.map((x) => x.status), ['done', 'running', 'queued', 'queued']);
  loadSettings().maxWorkers = 2;
  workers.fillSlots();
  assert.deepEqual(xs.map((x) => x.status), ['done', 'running', 'running', 'queued']);
});

test('a task waiting for a slot can be cancelled, and nothing starts it afterwards', async () => {
  loadSettings().maxWorkers = 1;
  const a = addWorker();
  const b = addWorker();
  const x1 = fresh();
  const x2 = fresh();
  await workers.assign(x1, a.id, a.model);
  await workers.assign(x2, b.id, b.model);
  await workers.cancelTask(x2.id, 'user');
  assert.deepEqual([x2.status, x2.queueReason], ['cancelled', null]);
  report(a);
  await tick();
  assert.equal(x2.status, 'cancelled');
  assert.equal(sent.get(b.id), undefined);
});

/* ---------- Waiting without a Worker (T-0146) ---------- */

/** Tasks in one area, so an idle Worker that did one fits the next. */
const area = { title: 'Sidebar queue rows', kind: 'other' as const };
/** A task waiting for `dep` with no Worker yet, as create_task leaves it. */
const chained = (dep: Task, over: Partial<Task> = {}) => addTask(null, { ...area, title: 'Sidebar queue rows tooltip', status: 'blocked', afterTaskId: dep.id, startedAt: null, ...over });
/** A task waiting for a slot or a usage limit with no Worker yet. */
const unbound = (reason: 'slot' | 'limit', over: Partial<Task> = {}) => addTask(null, { ...area, status: 'queued', queueReason: reason, startedAt: null, ...over });
const merge = (d: Task) => { Object.assign(d, { status: 'pr_open', prUrl: 'https://github.com/o/r/pull/9', prState: 'MERGED' }); workers.onPrSettled(d, true); };
const settle = async () => { for (let i = 0; i < 5; i++) await tick(); };

test('waiting without a Worker: a chained task starts on the Worker of its dependency once that is merged', async () => {
  const a = addWorker();
  const b = addWorker();
  addTask(b, { ...area, status: 'done' });
  const d = addTask(a, { ...area, status: 'pr_open', prUrl: 'https://github.com/o/r/pull/9', prState: 'OPEN' });
  const x = chained(d);
  assert.equal(x.workerId, null);
  merge(d);
  assert.deepEqual([x.workerId, x.status], [a.id, 'running']);
  assert.deepEqual(a.taskIds, [d.id, x.id]);
  await settle();
  assert.ok(sent.get(a.id)![0].startsWith(`[Task ${x.id}]`), sent.get(a.id)![0]);
  assert.ok(store.data.pendingUpdates.some((u) => String(u).includes(`went to ${a.id} (the Worker of ${d.id}) and started`)));
  assert.ok(store.data.chat.some((c) => c.ref === x.id && c.text.includes(a.id)));
});

test('waiting without a Worker: with the Worker of its dependency busy, a chained task takes another idle one, else a new one', async () => {
  const a = addWorker({ status: 'running' });
  addTask(a, { ...area, status: 'running' });
  const b = addWorker();
  addTask(b, { ...area, status: 'done' });
  const d = addTask(a, { ...area, status: 'pr_open', prUrl: 'https://github.com/o/r/pull/9', prState: 'OPEN' });
  const x1 = chained(d);
  const x2 = chained(d);
  merge(d);
  assert.deepEqual([x1.workerId, x1.status], [b.id, 'running']);
  await settle();
  assert.equal(x2.status, 'running');
  assert.ok(x2.workerId && ![a.id, b.id].includes(x2.workerId), String(x2.workerId));
  assert.equal(store.data.workers.length, 3);
});

test('waiting without a Worker: freed slots go to the longest waiting, and Workers being made count as taken', async () => {
  loadSettings().maxWorkers = 2;
  const xs = [unbound('slot'), unbound('slot'), unbound('slot')];
  xs.forEach((x, i) => { x.queuedSince = new Date(Date.now() - 1000 * (3 - i)).toISOString(); });
  workers.fillSlots();
  workers.fillSlots();
  await settle();
  assert.deepEqual(xs.map((x) => x.status), ['running', 'running', 'queued']);
  assert.equal(xs[2].workerId, null);
  assert.equal(store.data.workers.length, 2);
});

test('waiting without a Worker: a task held by a usage limit gets one when the limit resets', async () => {
  limit(true);
  const x = unbound('limit');
  workers.retryQueued();
  await settle();
  assert.deepEqual([x.workerId, x.status, x.queueReason], [null, 'queued', 'limit']);
  limit(false);
  workers.retryQueued();
  await settle();
  assert.equal(x.status, 'running');
  assert.ok(x.workerId);
});

test('waiting without a Worker: a task held while every account is off gets one when an account is switched on', async () => {
  switchOff(true);
  const x = unbound('limit');
  workers.retryQueued();
  await settle();
  assert.deepEqual([x.workerId, x.status, x.queueReason], [null, 'queued', 'limit']);
  switchOff(false);
  workers.retryQueued();
  await settle();
  assert.equal(x.status, 'running');
  assert.ok(x.workerId);
});

test('waiting without a Worker: cancel and clear queue take unassigned tasks and their followers, with no Worker to tidy', async () => {
  const a = addWorker();
  const d = addTask(a, { ...area, status: 'running' });
  const x = chained(d);
  const y = chained(x);
  const z = unbound('slot');
  const rs = await workers.cancelTask(x.id, 'user');
  assert.deepEqual(rs.map((r) => [r.id, r.workerId]), [[x.id, null], [y.id, null]]);
  assert.deepEqual([x.status, y.status], ['cancelled', 'cancelled']);
  await workers.clearQueue('user');
  assert.equal(z.status, 'cancelled');
  assert.equal(d.status, 'running');
  assert.equal(store.data.workers.length, 1);
});

test('waiting without a Worker: after a restart, a chained task whose dependency merged meanwhile starts', async () => {
  const a = addWorker();
  const d = addTask(a, { ...area, status: 'pr_open', prUrl: 'https://github.com/o/r/pull/9', prState: 'MERGED' });
  const x = chained(d);
  workers.resumeAfterRestart();
  await settle();
  assert.deepEqual([x.workerId, x.status], [a.id, 'running']);
});

test('waiting without a Worker: a chained task that then waited for a slot still starts on the Worker of its dependency', async () => {
  loadSettings().maxWorkers = 1;
  const a = addWorker();
  const busy = addWorker({ status: 'running' });
  const run = addTask(busy, { ...area, status: 'running' });
  const d = addTask(a, { ...area, status: 'pr_open', prUrl: 'https://github.com/o/r/pull/9', prState: 'OPEN' });
  const x = chained(d);
  merge(d);
  assert.deepEqual([x.workerId, x.status, x.queueReason], [null, 'queued', 'slot']);
  busy.status = 'idle';
  run.status = 'done';
  workers.fillSlots();
  await settle();
  assert.deepEqual([x.workerId, x.status], [a.id, 'running']);
  assert.ok(store.data.pendingUpdates.some((u) => String(u).includes(`went to ${a.id} (the Worker of ${d.id}) and started`)));
});

test('waiting without a Worker: a task cancelled while its new Worker is made stays cancelled; that Worker is left idle', async () => {
  const x = unbound('slot');
  workers.fillSlots();
  await workers.cancelTask(x.id, 'user');
  await settle();
  assert.deepEqual([x.status, x.workerId], ['cancelled', null]);
  assert.equal(store.data.workers.length, 1);
  assert.equal(store.data.workers[0].status, 'idle');
  assert.deepEqual(store.data.workers[0].taskIds, []);
});

test('a new task cancelled while its Worker is set up stays cancelled; that Worker is left idle', async () => {
  const x = addTask(null, { status: 'queued', startedAt: null });
  const made = workers.assign(x, null, loadSettings().workerModel);
  await workers.cancelTask(x.id, 'user');
  const w = await made;
  await settle();
  assert.deepEqual([x.status, x.workerId], ['cancelled', null]);
  assert.equal(w.status, 'idle');
  assert.deepEqual(w.taskIds, []);
  assert.equal(sent.get(w.id), undefined);
});

test('waiting without a Worker: a saved blocked task that already has a Worker still starts on it', async () => {
  const a = addWorker();
  const b = addWorker();
  addTask(b, { ...area, status: 'done' });
  const d = addTask(a, { ...area, status: 'pr_open', prUrl: 'https://github.com/o/r/pull/9', prState: 'OPEN' });
  const c = addWorker();
  const x = addTask(c, { ...area, status: 'blocked', afterTaskId: d.id, startedAt: null });
  merge(d);
  assert.deepEqual([x.workerId, x.status], [c.id, 'running']);
  await settle();
  assert.ok(sent.get(c.id)![0].startsWith(`[Task ${x.id}]`));
});

test('a merge starts a waiting task only when a slot is free; otherwise it joins the queue', () => {
  loadSettings().maxWorkers = 1;
  const a = addWorker({ sessionId: 'sa' });
  addTask(a);
  workers.ensureSession(a);
  const dep = addTask(addWorker(), { status: 'done', prUrl: 'https://github.com/o/r/pull/4', prState: 'MERGED', finishedAt: now });
  const b = addWorker({ sessionId: 'sb' });
  const next = addTask(b, { status: 'blocked', afterTaskId: dep.id, startedAt: null });
  workers.onPrSettled(dep, true);
  assert.deepEqual([next.status, next.queueReason], ['queued', 'slot']);
  report(a);
  assert.equal(next.status, 'running');
});

test('on restart, interrupted work past the limit waits for a slot and is told to continue when it gets one', () => {
  loadSettings().maxWorkers = 1;
  const a = addWorker({ status: 'running', sessionId: 'sa' });
  const ta = addTask(a);
  const b = addWorker({ status: 'running', sessionId: 'sb' });
  const tb = addTask(b);
  workers.resumeAfterRestart();
  assert.equal(ta.status, 'running');
  assert.match(sent.get(a.id)![0], /app restarted/);
  assert.deepEqual([tb.status, tb.queueReason], ['queued', 'slot']);
  assert.equal(sent.get(b.id), undefined);
  report(a);
  assert.equal(tb.status, 'running');
  assert.equal(sent.get(b.id)!.length, 1);
  assert.match(sent.get(b.id)![0], /app restarted/);
});

test('T-0337: a resume held for a slot carries the task record as it is when sent, not as it was at the restart', () => {
  loadSettings().maxWorkers = 1;
  const a = addWorker({ status: 'running', sessionId: 'sa' });
  addTask(a);
  const b = addWorker({ status: 'running', sessionId: 'sb' });
  const tb = addTask(b, { steps: [{ title: 'Read', doneAt: null }, { title: 'Fix', doneAt: null }] });
  workers.resumeAfterRestart();
  assert.equal(tb.status, 'queued');
  // While it waits, its plan moves on (a step_done the saved state had, read in after the restart).
  tb.steps![0].doneAt = new Date().toISOString();
  report(a);
  const msg = sent.get(b.id)![0];
  assert.match(msg, /app restarted/);
  assert.match(msg, /1\. \[done\] Read\n {2}2\. \[now\] Fix/);
  assert.match(msg, /status running\./);
  fs.rmSync(carryFile(b.id), { force: true });
});

test('when a usage limit resets, paused work takes the free slot before a task that waited for one', async () => {
  loadSettings().maxWorkers = 1;
  const { w, x } = pausedWorker();
  const b = addWorker();
  const y = addTask(b, { status: 'queued', queueReason: 'slot', startedAt: null, updatedAt: new Date(Date.now() - 60_000).toISOString() });
  limit(false);
  workers.retryQueued();
  assert.equal(x.status, 'running');
  assert.match(sent.get(w.id)![0], /account can take the work again/);
  assert.deepEqual([y.status, y.queueReason], ['queued', 'slot']);
  assert.equal(sent.get(b.id), undefined);
});

test('a message to a Worker paused by a usage limit waits for a slot when every slot is taken', () => {
  loadSettings().maxWorkers = 1;
  const { w, x } = pausedWorker();
  limit(false);
  const a = addWorker({ sessionId: 'sa' });
  addTask(a);
  workers.ensureSession(a);
  const before = sent.get(w.id)?.length ?? 0;
  void workers.send(w.id, 'user', 'Go on with this.');
  assert.deepEqual([x.status, x.queueReason], ['queued', 'slot']);
  assert.equal(sent.get(w.id)?.length ?? 0, before);
  report(a);
  assert.equal(x.status, 'running');
  assert.deepEqual(sent.get(w.id)!.slice(before), ['[User message] Go on with this.']);
});

test('a Worker archived while its task waits for a slot comes back when the task starts', async () => {
  loadSettings().maxWorkers = 1;
  const a = addWorker();
  const b = addWorker();
  const x1 = fresh();
  const x2 = fresh();
  await workers.assign(x1, a.id, a.model);
  await workers.assign(x2, b.id, b.model);
  await workers.archive(b.id);
  assert.equal(b.status, 'archived');
  report(a);
  await tick();
  assert.equal(x2.status, 'running');
  assert.notEqual(b.status, 'archived');
});

/* ---------- Talking with the Dispatcher ---------- */

/** Times Worker news asked for a Dispatcher turn of its own. */
let wakes = 0;
store.on('wake', () => { wakes += 1; });
beforeEach(() => { wakes = 0; });

/** A Worker with an open session: on a running task, or idle after one whose PR is still open. */
function talking(taskOver: Partial<Task> = {}) {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w, taskOver);
  return { w, x, s: workers.ensureSession(w)! as AgentSession };
}
const finished: Partial<Task> = { status: 'pr_open', finishedAt: now, prUrl: 'https://github.com/o/r/pull/1', prState: 'OPEN' };
/** The Worker's turn says this and ends. */
const turn = (s: unknown, text: string) => feed(s, said(text), turnEnd(text));
const chatLines = () => store.data.chat.map((c) => c.text);

test('a question to an idle Worker reopens no task, and what its turn says reaches the Dispatcher as the answer', async () => {
  const { w, x, s } = talking(finished);
  assert.equal(await workers.ask(w.id, 'Which file holds the parser?'), 'sent');
  assert.equal(x.status, 'pr_open', 'instructions would reopen it as a follow-up; a question does not');
  assert.ok(sent.get(w.id)![0].startsWith('[Dispatcher question] Which file holds the parser?'), sent.get(w.id)![0]);
  assert.equal(w.ask?.text, 'Which file holds the parser?');
  turn(s, 'It is src/parse.ts.');
  assert.equal(w.ask, null);
  assert.equal(x.status, 'pr_open');
  assert.deepEqual(store.data.pendingUpdates, [`${w.id} answered your question "Which file holds the parser?": It is src/parse.ts.`]);
  assert.equal(wakes, 1);
  assert.deepEqual(chatLines(), [`Dispatcher → ${w.id} question: Which file holds the parser?`, `${w.id} → Dispatcher: It is src/parse.ts.`]);
});

test('mid-task, tell_dispatcher answers the question and the task goes on to its own report', async () => {
  const { w, x, s } = talking();
  void workers.ask(w.id, 'How far along are you?');
  assert.match(workers.fromWorker(w, 'answer', 'Half way: the parser is done.'), /^Delivered/);
  assert.equal(w.ask, null);
  assert.equal(x.status, 'running');
  assert.equal(wakes, 1);
  assert.deepEqual((await store.readLog(w.id, undefined, 2)).items.map((i) => [i.from, i.text]), [
    ['dispatcher', 'Question: How far along are you?'],
    ['worker', 'To the Dispatcher: Half way: the parser is done.'],
  ]);
  turn(s, 'RESULT: Done');
  assert.equal(x.status, 'done');
  assert.deepEqual(store.data.pendingUpdates, [
    `${w.id} answered your question "How far along are you?": Half way: the parser is done.`,
    `${w.id} ${x.id} "Task" done: Done`,
  ]);
  assert.equal(wakes, 2, 'the result starts a Dispatcher turn too');
});

test('a Worker that answers in plain text mid-task and stops is told to go on; the answer is no task result', () => {
  const { w, x, s } = talking();
  void workers.ask(w.id, 'How far along are you?');
  turn(s, 'Half way.');
  assert.equal(x.status, 'running');
  assert.equal(w.ask, null);
  assert.ok(sent.get(w.id)![1].startsWith('[Dispatcher] Your answer was delivered.'), sent.get(w.id)![1]);
  assert.deepEqual(store.data.pendingUpdates, [`${w.id} answered your question "How far along are you?": Half way.`]);
  turn(s, 'RESULT: Done');
  assert.equal(x.status, 'done');
});

test('a Worker that answers with the tool and ends its turn there is told to go on too, once', () => {
  const { w, x, s } = talking();
  void workers.ask(w.id, 'How far along are you?');
  workers.fromWorker(w, 'answer', 'Half way.');
  turn(s, 'Answered.');
  assert.equal(x.status, 'running', 'the turn that answered a question says nothing about the task');
  assert.ok(sent.get(w.id)![1].startsWith('[Dispatcher] Your answer was delivered.'), sent.get(w.id)![1]);
  assert.deepEqual(store.data.pendingUpdates, [`${w.id} answered your question "How far along are you?": Half way.`]);
  // The next turn is its report, with the RESULT lines or without: being told to go on was its one reminder.
  turn(s, 'All of it is done now.');
  assert.equal(x.status, 'done');
  assert.equal(sent.get(w.id)!.length, 2);
});

test('a question whose turn fails or says nothing is reported as unanswered, so no later text is taken for the answer', () => {
  const { w, s } = talking(finished);
  void workers.ask(w.id, 'Which file?');
  s.ev.onTurnEnd!({ text: 'It broke.', isError: true, internal: false });
  assert.equal(w.ask, null);
  assert.deepEqual(store.data.pendingUpdates, [`${w.id} did not answer your question "Which file?" (It broke.). Ask again if you still need the answer.`]);
  assert.equal(wakes, 1);
});

/* ---------- The user writing to a Worker (T-0219) ---------- */

/** An idle Worker whose last task finished a moment ago, so a message reopens it as a follow-up. */
function finishedWorker() {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w, { status: 'done', finishedAt: now, summary: 'First' });
  workers.ensureSession(w);
  return { w, x };
}

test('a user message reaches only the Worker, and the end of its follow-up leaves one quiet line and a result row', async () => {
  const { w, x } = finishedWorker();
  assert.equal(await workers.send(w.id, 'user', 'Fix the typo too.'), 'sent');
  assert.deepEqual(store.data.pendingUpdates, []);
  assert.equal(x.status, 'running');
  report(w, 'RESULT: Fixed the typo');
  assert.equal(x.status, 'done');
  assert.equal(wakes, 0);
  assert.deepEqual(store.data.pendingUpdates, [`The user worked with ${w.id} directly: ${x.id} "Task" follow-up done: Fixed the typo`]);
  const card = store.data.chat.at(-1)!;
  assert.deepEqual([card.kind, card.ref, card.ev?.k], ['result', x.id, 'direct']);
  // Another round with the same Worker: still one line for it, the latest. (A session is idle once its turn ends.)
  (workers.sessions.get(w.id) as AgentSession).busy = false;
  await workers.send(w.id, 'user', 'And the other one.');
  report(w, 'RESULT: Fixed both');
  assert.equal(wakes, 0);
  assert.deepEqual(store.data.pendingUpdates, [`The user worked with ${w.id} directly: ${x.id} "Task" follow-up done: Fixed both`]);
});

test('a user message sent with forward on goes to the Dispatcher too, and its end wakes it', async () => {
  const { w, x } = finishedWorker();
  await workers.send(w.id, 'user', 'Fix the typo too.', true);
  assert.deepEqual(store.data.pendingUpdates, [`The user wrote to ${w.id} directly and passed it on to you: Fix the typo too.`]);
  assert.deepEqual((await store.readLog(w.id, undefined, 1)).items.map((i) => [i.from, i.fwd]), [['user', true]]);
  report(w, 'RESULT: Fixed the typo');
  assert.equal(wakes, 1);
  assert.match(store.data.pendingUpdates.at(-1)!, new RegExp(`^${w.id} ${x.id} "Task" follow-up done: Fixed the typo`));
  assert.equal(store.data.chat.at(-1)!.ev, undefined);
});

test('a turn the user started that fails still wakes the Dispatcher', async () => {
  const { w, x } = finishedWorker();
  await workers.send(w.id, 'user', 'Fix the typo too.');
  workers.sessions.get(w.id)!.ev.onTurnEnd!({ text: 'It broke.', isError: true, internal: false });
  assert.equal(x.status, 'failed');
  assert.equal(wakes, 1);
});

test("a turn the user started that stops for the Dispatcher is no longer the user's own", async () => {
  const { w, x } = finishedWorker();
  await workers.send(w.id, 'user', 'Fix the typo too.');
  workers.sessions.get(w.id)!.ev.onTurnEnd!({ text: 'BLOCKED: I need the name of the staging bucket.', isError: false, internal: false });
  assert.equal(x.status, 'waiting');
  assert.equal(workers.direct.has(w.id), false);
  (workers.sessions.get(w.id) as AgentSession).busy = false;
  await workers.send(w.id, 'user', 'It is staging-2.');
  assert.equal(workers.direct.has(w.id), true);
});

test("a user message into the Dispatcher's running task does not make its end the user's", async () => {
  const { w, x, s } = talking();
  s.busy = true;
  await workers.send(w.id, 'user', 'Use tabs.');
  report(w, 'RESULT: Done with tabs');
  assert.equal(x.status, 'done');
  assert.equal(wakes, 1);
  assert.equal(store.data.chat.at(-1)!.ev, undefined);
});

test("a Dispatcher message after the user's gives the turn back to the Dispatcher", async () => {
  const { w } = finishedWorker();
  await workers.send(w.id, 'user', 'Fix the typo too.');
  await workers.send(w.id, 'dispatcher', 'Also run the tests.');
  report(w, 'RESULT: Fixed and tested');
  assert.equal(wakes, 1);
});

test('steps: set and marked on the open task, the Dispatcher hears the latest one without a turn of its own', () => {
  const { w, x } = talking();
  assert.match(workers.steps(w, { kind: 'set', steps: ['Plan', 'Code', 'Test'] }), /^3 steps set\. 0\/3 done; now step 1: Plan\./);
  assert.deepEqual(store.data.pendingUpdates, []);
  assert.match(workers.steps(w, { kind: 'done', step: 1 }), /1\/3 done; now step 2: Code/);
  assert.match(workers.steps(w, { kind: 'done', step: 2 }), /2\/3 done; now step 3: Test/);
  // Marking a step again tells nobody twice.
  workers.steps(w, { kind: 'done', step: 2 });
  assert.deepEqual(store.data.pendingUpdates, [`${w.id} (${x.id}) progress: 2/3 done (just finished step 2 "Code"); next step 3 "Test".`]);
  assert.match(workers.steps(w, { kind: 'done', step: 9 }), /no step 9/);
  assert.equal(wakes, 0);
  assert.deepEqual(x.steps!.map((s) => !!s.doneAt), [true, true, false]);
  // Saved with the task, so a restart keeps them (this file's state counts as read: flush writes nothing before that).
  store.loaded = true;
  store.flush();
  assert.equal(JSON.parse(fs.readFileSync(paths().state, 'utf8')).tasks.find((t: Task) => t.id === x.id).steps.length, 3);
});

test('steps: a Codex Worker has the same tools, with their input checked', () => {
  const ops: unknown[] = [];
  const tools = workerCodexTools(null, () => '', (op) => { ops.push(op); return 'ok'; });
  const run = (name: string, a: unknown) => tools.find((t) => t.name === name)!.run(a as never);
  assert.equal(run('set_steps', { steps: ['a', 'b'] }), 'ok');
  assert.equal(run('step_done', { step: 2 }), 'ok');
  assert.deepEqual(ops, [{ kind: 'set', steps: ['a', 'b'] }, { kind: 'done', step: 2 }]);
});

test('suggest_memory: a Codex Worker proposes one lesson card for its task, and nothing is saved', () => {
  store.data.memorySuggestions = [];
  const w = addWorker({ repo: 'own' });
  const x = addTask(w, OWN);
  // A follow-up queued after it does not take the card.
  const next = addTask(w, { ...OWN, status: 'queued' });
  const tools = workerCodexTools(null, () => '', () => 'ok', () => workers.currentTask(w), (text, reason) => workers.suggest(w, text, reason));
  const run = (a: unknown) => tools.find((t) => t.name === 'suggest_memory')!.run(a as never);
  assert.throws(() => run({ reason: 'x' }), /needs text/);
  assert.match(String(run({ text: 'Run npm run build before the e2e tests here.', reason: 'The e2e flows need dist.' })), /^Proposed/);
  const [card] = store.data.memorySuggestions;
  assert.deepEqual([card.key, card.repo, card.scope, card.status, card.lesson, card.source], [x.id, 'own', 'repo', 'pending', true, `${x.id} ${w.id} lesson`]);
  assert.equal(x.lessonChecked, true);
  assert.equal(next.lessonChecked, undefined);
  // One card per task: a second proposal is refused.
  assert.match(String(run({ text: 'Use npm, not pnpm, in this repository.', reason: '' })), /already has its one memory card/);
  assert.equal(store.data.memorySuggestions.length, 1);
  // With the task done, there is none to propose for.
  x.status = 'pr_open';
  assert.match(suggestFromWorker(null, w.id, 'Use npm, not pnpm, in this repository.', ''), /no open task/);
  assert.match(String(run({ text: 'Use npm, not pnpm, in this repository.', reason: '' })), /no open task/);
});

test('steps: a follow-up on a finished task starts without the old plan, even one left half marked', () => {
  const { w, x } = talking(finished);
  x.steps = [{ title: 'Code', doneAt: now }, { title: 'Test', doneAt: null }];
  void workers.send(w.id, 'dispatcher', 'Also fix the README.');
  assert.equal(x.status, 'running');
  assert.equal(x.steps, null);
  // Like a task message, it asks for steps (T-0131 cause E).
  const msg = sent.get(w.id)!.at(-1)!;
  assert.ok(msg.endsWith(`Also fix the README.\n\n${STEPS_TASK_LINE}`), msg);
});

test('steps: a Worker without an open task has none to set', () => {
  const { w } = talking(finished);
  assert.match(workers.steps(w, { kind: 'set', steps: ['a'] }), /^No task in progress/);
});

test('an answer nobody asked for and a note wait for the next Dispatcher turn; empty text is not sent', () => {
  const { w, x } = talking();
  assert.match(workers.fromWorker(w, 'answer', 'By the way, the tests are slow.'), /^Noted/);
  assert.match(workers.fromWorker(w, 'note', 'Half of the files are migrated.'), /^Noted/);
  assert.match(workers.fromWorker(w, 'note', '  '), /^Nothing was sent/);
  assert.deepEqual(store.data.pendingUpdates, [
    `${w.id} (${x.id}) notes: By the way, the tests are slow.`,
    `${w.id} (${x.id}) notes: Half of the files are migrated.`,
  ]);
  assert.equal(wakes, 0);
  assert.deepEqual(chatLines(), []);
});

test('a reply to instructions with no task to report on goes to the Dispatcher instead of being dropped', async () => {
  const { w, x, s } = talking({ status: 'done', finishedAt: now, prUrl: 'https://github.com/o/r/pull/1', prState: 'MERGED' });
  assert.equal(await workers.send(w.id, 'dispatcher', 'Did the migration touch settings?'), 'sent');
  assert.equal(x.status, 'done', 'a merged task is not reopened');
  turn(s, 'No, only the store.');
  assert.deepEqual(store.data.pendingUpdates, [`${w.id} replied to your message: No, only the store.`]);
  assert.equal(wakes, 0);
  // Only the turn the Dispatcher's message started: a later turn of its own is not reported.
  turn(s, 'Also tidied my notes.');
  assert.equal(store.data.pendingUpdates.length, 1);
});

test('a request the Worker cannot go on without keeps its task open, and the Dispatcher\'s message sets it going again', async () => {
  const { w, x, s } = talking();
  assert.match(workers.fromWorker(w, 'request', 'What is W-9 changing in store.ts?'), /^Delivered/);
  assert.equal(w.request?.text, 'What is W-9 changing in store.ts?');
  assert.equal(wakes, 1);
  assert.deepEqual(chatLines(), [`${w.id} → Dispatcher request: What is W-9 changing in store.ts?`]);
  turn(s, 'I will wait for that.');
  assert.equal(x.status, 'waiting');
  assert.equal(w.status, 'idle');
  assert.equal(w.statusText, 'Waiting for the Dispatcher');
  assert.match(store.data.pendingUpdates[0], new RegExp(`^${w.id} \\(${x.id} "Task"\\) asks you: What is W-9 changing in store\\.ts\\?`));
  // The Dispatcher may have done something about the request without writing back: it hears that the task stopped for it.
  assert.equal(wakes, 2);
  assert.match(store.data.pendingUpdates[1], new RegExp(`^${w.id} \\(${x.id} "Task"\\) stopped and waits for your reply to what it asked: What is W-9 changing in store\\.ts\\?\\n  Its task stays open and keeps its Worker slot until the Worker hears from you`));
  assert.equal(store.data.pendingUpdates.length, 2);

  assert.equal(await workers.send(w.id, 'dispatcher', 'Only pushUpdate.'), 'sent');
  assert.equal(w.request, null);
  assert.equal(x.status, 'running');
  assert.equal(sent.get(w.id)![0], '[Dispatcher] Only pushUpdate.');
  turn(s, 'RESULT: Done');
  assert.equal(x.status, 'done');
});

test('a BLOCKED report keeps the task open with its slot and tells the Dispatcher; a request that the task outlived is closed with it', () => {
  loadSettings().maxWorkers = 1;
  const { w, x, s } = talking();
  turn(s, 'I looked everywhere.\nBLOCKED: I need the name of the staging bucket.');
  assert.equal(x.status, 'waiting');
  assert.equal(w.request?.text, 'I need the name of the staging bucket.');
  assert.equal(wakes, 1);
  assert.match(store.data.pendingUpdates[0], /is blocked and waits for you: I need the name of the staging bucket\./);
  assert.deepEqual(chatLines(), [`${w.id} is blocked and waits for the Dispatcher: I need the name of the staging bucket.`]);
  // Still holding the only slot.
  const b = addWorker();
  const y = fresh();
  return workers.assign(y, b.id, b.model).then(() => {
    assert.equal(y.status, 'queued');
    void workers.send(w.id, 'user', 'It is stage-eu.');
    assert.equal(x.status, 'running');
    workers.fromWorker(w, 'request', 'Is W-9 done?');
    turn(s, 'RESULT: Done');
    assert.equal(x.status, 'done');
    assert.equal(w.request, null);
  });
});

test('past five requests in one task, more of them wait for the next Dispatcher turn', () => {
  const { w } = talking();
  for (let i = 1; i <= 7; i++) workers.fromWorker(w, 'request', `Request ${i}`);
  assert.equal(wakes, 5);
  assert.equal(store.data.pendingUpdates.length, 7);
});

test('with no task open the same holds per Worker, and the count starts over when it is answered', () => {
  const { w } = talking({ status: 'done', finishedAt: now, prUrl: 'https://github.com/o/r/pull/1', prState: 'MERGED' });
  for (let i = 1; i <= 7; i++) workers.fromWorker(w, 'request', `Request ${i}`);
  assert.equal(wakes, 5);
  void workers.send(w.id, 'dispatcher', 'Here is what you asked for.');
  assert.equal(w.request, null);
  workers.fromWorker(w, 'request', 'One more thing.');
  assert.equal(wakes, 6);
});

test('a turn that ends without a report while its subagents run does not finish the task', () => {
  const { x, s } = talking();
  feed(s, agents(1), said('Explorers are still running.'), turnEnd('Explorers are still running.'));
  assert.equal(x.status, 'running');
  assert.deepEqual(store.data.pendingUpdates, []);
  feed(s, agents(0), said('RESULT: Done'), turnEnd('RESULT: Done'));
  assert.equal(x.status, 'done');
});

test('a question held by a usage limit goes out when it resets, still without reopening a task', async () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w, finished);
  limit(true);
  assert.equal(await workers.ask(w.id, 'Which file?'), 'limit');
  limit(false);
  workers.retryQueued();
  assert.ok(sent.get(w.id)![0].startsWith('[Dispatcher question] Which file?'), sent.get(w.id)![0]);
  assert.equal(x.status, 'pr_open');
});

test('on restart a task that waits for the Dispatcher is not told to continue, and an open question is given back', () => {
  const w = addWorker({ sessionId: 'sid', request: { text: 'Need the bucket name.', at: now }, ask: { text: 'Which file?', at: now } });
  const x = addTask(w, { status: 'waiting' });
  workers.resumeAfterRestart();
  assert.equal(sent.get(w.id), undefined);
  assert.equal(x.status, 'waiting');
  assert.equal(w.ask, null);
  assert.deepEqual(store.data.pendingUpdates, [`${w.id} did not answer your question "Which file?" (the app restarted). Ask again if you still need the answer.`]);
  assert.equal(wakes, 0);
});

test('a Worker session leaves out the tools it never needs, caps command output, and has its own tools allowed in any mode', async () => {
  const { s } = talking();
  assert.deepEqual(s.cfg.disallowedTools, workerDisallowedTools(process.platform, gitBashFound()));
  assert.deepEqual(s.cfg.disallowedTools?.slice(0, 4), ['Workflow', 'ScheduleWakeup', 'ReportFindings', 'ListAgents']);
  assert.equal((s.cfg.settings as { bashOutputMaxChars: number }).bashOutputMaxChars, 12_000);
  const opts = { signal: new AbortController().signal, suggestions: [], toolUseID: 'tu' } as unknown as Parameters<CanUseTool>[2];
  const input = { kind: 'note', text: 'Hi' };
  assert.deepEqual(await s.cfg.canUseTool!('mcp__oma__tell_dispatcher', input, opts), { behavior: 'allow', updatedInput: input });
});

test('a task waiting for one that finishes without a PR starts then, and the Dispatcher hears it', async () => {
  const a = addWorker({ sessionId: 'sa' });
  const dep = addTask(a, { title: 'Research' });
  workers.ensureSession(a);
  const b = addWorker({ sessionId: 'sb' });
  const next = addTask(b, { status: 'blocked', afterTaskId: dep.id, startedAt: null });
  report(a, 'RESULT: Wrote the notes');
  assert.equal(dep.status, 'done');
  assert.equal(next.status, 'running');
  await tick();
  assert.match(sent.get(b.id)?.[0] ?? '', new RegExp(`waited for ${dep.id} "Research", which finished without a PR: Wrote the notes`));
  assert.ok(store.data.pendingUpdates.some((u) => u.startsWith(`${next.id} "Task" (${b.id}) waited for ${dep.id}, which finished without a PR; it started`)));
});

test('a task waiting for one that fails is cancelled with the tasks waiting on it, and the Dispatcher hears why', async () => {
  const a = addWorker({ sessionId: 'sa' });
  const dep = addTask(a);
  const s = workers.ensureSession(a)!;
  const next = addTask(addWorker(), { status: 'blocked', afterTaskId: dep.id, startedAt: null });
  const last = addTask(addWorker(), { status: 'blocked', afterTaskId: next.id, startedAt: null });
  s.ev.onTurnEnd!({ text: 'It broke.', isError: true, internal: false });
  assert.deepEqual([dep.status, next.status, last.status], ['failed', 'cancelled', 'cancelled']);
  assert.ok(store.data.chat.some((c) => c.text === `Cancelled "Task": "Task" ended without a PR to merge`));
  assert.ok(store.data.pendingUpdates.some((u) => u.includes(`${dep.id} "Task" ended as failed with no PR to merge, so the tasks waiting for it were cancelled: ${next.id} "Task" cancelled (it waited for ${dep.id}); ${last.id} "Task" cancelled (it waited for ${next.id})`)));
  await tick();
});

test('a review fix that fails leaves its PR open, so the task waiting for the merge keeps waiting', () => {
  const a = addWorker({ sessionId: 'sa' });
  const dep = addTask(a, { prUrl: 'https://github.com/o/r/pull/7', prState: 'OPEN', finishedAt: now });
  const s = workers.ensureSession(a)!;
  const next = addTask(addWorker(), { status: 'blocked', afterTaskId: dep.id, startedAt: null });
  s.ev.onTurnEnd!({ text: 'It broke.', isError: true, internal: false });
  assert.deepEqual([dep.status, next.status], ['failed', 'blocked']);
});

test('a PR closed without merging cancels the tasks waiting for it, and the ones waiting on those', async () => {
  const dep = addTask(addWorker(), { status: 'done', prUrl: 'https://github.com/o/r/pull/8', prState: 'CLOSED', finishedAt: now });
  const next = addTask(addWorker(), { status: 'blocked', afterTaskId: dep.id, startedAt: null });
  const last = addTask(addWorker(), { status: 'blocked', afterTaskId: next.id, startedAt: null });
  workers.onPrSettled(dep, false);
  assert.deepEqual([next.status, last.status], ['cancelled', 'cancelled']);
  assert.equal(store.data.chat.filter((c) => c.kind === 'error').length, 1);
  await tick();
});

test('on restart, a task left waiting for one that already ended without a PR starts', () => {
  const dep = addTask(addWorker(), { status: 'done', finishedAt: now });
  const b = addWorker({ sessionId: 'sb' });
  const next = addTask(b, { status: 'blocked', afterTaskId: dep.id, startedAt: null });
  workers.resumeAfterRestart();
  assert.equal(next.status, 'running');
});

test('a Worker waiting on a permission goes on once that decision is answered with text: the tool is denied with what the user said', async () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  const s = workers.ensureSession(w)! as AgentSession;
  s.ev.onStatus!('busy', '');
  const opts = { signal: new AbortController().signal, suggestions: [], toolUseID: 'tu' } as unknown as Parameters<CanUseTool>[2];
  const result = s.cfg.canUseTool!('Bash', { command: 'rm -rf build' }, opts);
  await tick();
  assert.deepEqual([w.status, x.status], ['waiting', 'waiting']);
  const open = workerDecisions(store.data.decisions, w.id);
  assert.equal(open.length, 1);
  answer(open[0].id, 'Use npm run clean instead');
  assert.deepEqual(await result, { behavior: 'deny', message: 'The user denied this and said: Use npm run clean instead' });
  assert.deepEqual([w.status, x.status], ['running', 'running']);
  assert.deepEqual(workerDecisions(store.data.decisions, w.id), []);
});

test('a PowerShell command is asked about like a Bash one: a rule asks every time, and a yes for the task covers that command only', async () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  const s = workers.ensureSession(w)! as AgentSession;
  s.ev.onStatus!('busy', '');
  const run = (command: string, id: string) => s.cfg.canUseTool!('PowerShell', { command }, { signal: new AbortController().signal, suggestions: [], toolUseID: id } as unknown as Parameters<CanUseTool>[2]);
  const open = () => workerDecisions(store.data.decisions, w.id);
  // A force push, however it is written, is under a rule: the card names the command and the rule, and offers no yes for the task.
  const push = run('git -C . push --force origin feature', 'p1');
  await tick();
  assert.deepEqual([open()[0].title, open()[0].code, open()[0].options.map((o) => o.label)], ['Run this command?', '$ git -C . push --force origin feature', [ALLOW, DENY]]);
  assert.match(open()[0].reason!.what, /run `git -C \. push --force origin feature`/);
  assert.match(open()[0].reason!.why, /force push/);
  answer(open()[0].id, DENY);
  assert.equal((await push)?.behavior, 'deny');
  // An ordinary command can be allowed for the task, by its leading words.
  const status = run('git status', 'p2');
  await tick();
  assert.deepEqual(open()[0].options.at(-1), { label: ALLOW_TASK, description: 'git status' });
  answer(open()[0].id, ALLOW_TASK);
  assert.equal((await status)?.behavior, 'allow');
  assert.deepEqual(x.grants, [{ key: 'powershell:git status', label: 'git status' }]);
  // The same command goes ahead; another PowerShell command is asked about, and so is the allowed one with more chained on.
  assert.equal((await run('git status --short', 'p3'))?.behavior, 'allow');
  assert.equal(open().length, 0);
  for (const [command, id] of [['Remove-Item build -Recurse', 'p4'], ['git status; Remove-Item build -Recurse', 'p5']]) {
    const other = run(command, id);
    await tick();
    assert.equal(open().length, 1, command);
    answer(open()[0].id, ALLOW);
    await other;
  }
});

test('a Worker the user stops is idle, not in error, and its task shows as stopped by user instead of failed', async () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  const s = workers.ensureSession(w)!;
  s.send('Working.');
  await workers.stop(w.id, 'user');
  s.ev.onTurnEnd!({ text: 'Interrupted', isError: true, internal: false });
  s.ev.onStatus!('error', 'Interrupted');
  assert.deepEqual([x.status, x.stopped, x.summary], ['failed', true, 'Stopped by user']);
  assert.deepEqual([w.status, w.statusText], ['idle', '']);
  assert.equal(store.data.chat.filter((c) => c.kind === 'error').length, 0);
  assert.ok(store.data.chat.some((c) => c.kind === 'result' && c.ref === x.id && c.text === `Stopped by user (${w.id})`));
  assert.ok(store.data.pendingUpdates.some((u) => u.startsWith(`The user stopped ${w.id} on ${x.id}`)));
  // Told to go on, it picks the task up again and it is no longer marked stopped.
  void workers.send(w.id, 'user', 'Go on.');
  assert.deepEqual([x.status, x.stopped], ['running', false]);
});

test('a session that dies after a stop without ending its turn still leaves its task stopped, not running', async () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  const s = workers.ensureSession(w)!;
  s.send('Working.');
  await workers.stop(w.id, 'user');
  s.ev.onStatus!('error', 'Process exited with code 1');
  assert.deepEqual([x.status, x.stopped, w.status], ['failed', true, 'idle']);
  assert.equal(store.data.chat.filter((c) => c.kind === 'error').length, 0);
});

test('pause: the turn a pause cuts settles nothing, and messages and PR feedback wait for the resume (T-0494)', async () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w, { ...OWN, branch: 'agent/t-1', prUrl: 'https://github.com/o/r/pull/1', prState: 'OPEN' });
  const s = workers.ensureSession(w)!;
  s.send('Working.');
  await workers.pauseTask(x.id, 'user');
  s.ev.onTurnEnd!({ text: 'RESULT: Done\nPR: https://github.com/o/r/pull/1', isError: false, internal: false });
  s.ev.onStatus!('error', 'Interrupted');
  assert.deepEqual([x.status, w.status, workers.sessions.has(w.id)], ['paused', 'idle', false]);
  assert.equal(store.data.chat.filter((c) => c.kind === 'error').length, 0);
  assert.ok(store.data.pendingUpdates.some((u) => u.startsWith(`The user paused ${x.id}`)));
  assert.equal(await workers.send(w.id, 'dispatcher', 'Go on.'), 'paused');
  workers.sendReview(x, 'Rename it.', 'review', 1);
  workers.retryQueued();
  workers.fillSlots();
  assert.deepEqual([x.status, workers.sessions.has(w.id)], ['paused', false]);
});

test('pause: a paused task gives its slot to a queued one, and its resume waits for a slot in turn (T-0494)', async () => {
  loadSettings().maxWorkers = 1;
  const a = addWorker();
  const b = addWorker();
  const x1 = fresh();
  const x2 = fresh();
  await workers.assign(x1, a.id, a.model);
  await workers.assign(x2, b.id, b.model);
  assert.deepEqual([x1.status, x2.status], ['running', 'queued']);
  await workers.pauseTask(x1.id, 'user');
  assert.deepEqual([x1.status, x2.status], ['paused', 'running']);
  assert.equal(await workers.resumeTask(x1.id, 'user'), 'slot');
  assert.equal(x1.status, 'queued');
  report(b);
  assert.deepEqual([x1.status, x2.status], ['running', 'done']);
  assert.ok(sent.get(a.id)!.at(-1)!.startsWith('[Resumed]'));
});

test('pause: with the setting off, a paused task keeps its slot (T-0494)', async () => {
  loadSettings().maxWorkers = 1;
  loadSettings().pauseFreesSlot = false;
  try {
    const a = addWorker();
    const b = addWorker();
    const x1 = fresh();
    const x2 = fresh();
    await workers.assign(x1, a.id, a.model);
    await workers.assign(x2, b.id, b.model);
    await workers.pauseTask(x1.id, 'dispatcher');
    assert.deepEqual([x1.status, x2.status, slotsUsed(store.data.tasks)], ['paused', 'queued', 1]);
    assert.equal(await workers.resumeTask(x1.id, 'dispatcher'), 'running');
    assert.equal(x2.status, 'queued');
  } finally {
    loadSettings().pauseFreesSlot = true;
  }
});

test('resume: the Worker goes on in the same session, with what was sent to it while paused (T-0494)', async () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  workers.ensureSession(w)!.send('Working.');
  await workers.pauseTask(x.id, 'user');
  await workers.send(w.id, 'user', 'Also update the docs.');
  assert.equal(await workers.resumeTask(x.id, 'user'), 'running');
  assert.deepEqual([x.status, x.pausedAt, w.sessionId], ['running', null, 'sid']);
  const out = sent.get(w.id)!.slice(-2);
  assert.ok(out[0].startsWith('[Resumed]'));
  assert.equal(out[1], '[User message] Also update the docs.');
});

test('pause: a paused task stays paused when the app restarts, and only a running or waiting task can be paused (T-0494)', async () => {
  const w = addWorker({ sessionId: 'sid', status: 'running' });
  const x = addTask(w, { status: 'paused', pausedAt: now, slotReleased: true });
  workers.resumeAfterRestart();
  assert.deepEqual([x.status, w.status, workers.sessions.has(w.id)], ['paused', 'idle', false]);
  const q = addTask(null, { status: 'blocked', afterTaskId: x.id, startedAt: null });
  await assert.rejects(workers.pauseTask(x.id, 'user'), /already paused/);
  await assert.rejects(workers.pauseTask(q.id, 'user'), /has not started/);
  await assert.rejects(workers.resumeTask(q.id, 'user'), /is not paused/);
});

test('a stop by the Dispatcher is marked as its own, and an error after a stop that came too late is still an error', async () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  const s = workers.ensureSession(w)!;
  s.send('Working.');
  await workers.stop(w.id, 'dispatcher');
  s.ev.onTurnEnd!({ text: 'Interrupted', isError: true, internal: false });
  s.ev.onStatus!('error', 'Interrupted');
  assert.deepEqual([x.status, x.summary], ['failed', 'Stopped by the Dispatcher']);
  assert.ok(store.data.chat.some((c) => c.kind === 'result' && c.text === `Stopped by the Dispatcher (${w.id})`));
  const y = addTask(w);
  s.send('Working on the next one.');
  s.ev.onTurnEnd!({ text: 'It broke.', isError: true, internal: false });
  s.ev.onStatus!('error', 'It broke.');
  assert.deepEqual([y.status, y.stopped, w.status], ['failed', false, 'error']);
});

// Regression tests for the T-0006 review (H3, M1, M3, L1, L2, L12): its repro tests, with the assertions inverted.

const askBash = (s: AgentSession, command: string, id: string) =>
  s.cfg.canUseTool!('Bash', { command }, { signal: new AbortController().signal, suggestions: [], toolUseID: id } as unknown as Parameters<CanUseTool>[2]);

test('PR feedback for a finished task waits while its Worker is on another task, and settles its own task, not the other', () => {
  const pr = 'https://github.com/o/r/pull/1';
  const w = addWorker({ sessionId: 'sid' });
  const a = addTask(w, { title: 'A', ...OWN, status: 'pr_open', prUrl: pr, prState: 'OPEN', branch: 'a', finishedAt: now });
  const b = addTask(w, { title: 'B' });
  const s = workers.ensureSession(w)!;
  s.send('Working on B.');
  workers.sendReview(a, 'Please rename x.');
  // Not sent into B's turn: A keeps its state and takes no slot.
  assert.equal(a.status, 'pr_open');
  assert.equal(sent.get(w.id)!.length, 1);
  // B's report settles B; then the review comments go out for A.
  s.busy = false;
  s.ev.onTurnEnd!({ text: 'RESULT: B is done', isError: false, internal: false });
  assert.deepEqual([b.status, b.summary, b.prUrl], ['done', 'B is done', null]);
  assert.equal(a.status, 'running');
  assert.match(sent.get(w.id)!.at(-1)!, /^\[Review comments\] New comments on https:\/\/github\.com\/o\/r\/pull\/1\..*Please rename x\.$/s);
  s.busy = false;
  s.ev.onTurnEnd!({ text: `RESULT: renamed x as the review asked\nPR: ${pr}`, isError: false, internal: false });
  s.ev.onStatus!('idle', '');
  assert.deepEqual([a.status, a.summary], ['pr_open', 'renamed x as the review asked']);
  assert.deepEqual([b.status, b.summary, b.prUrl], ['done', 'B is done', null]);
  assert.equal(slotsUsed(store.data.tasks), 0);
});

test('T-0364: a review round the app hands to a Worker ends as one chat line, and the Dispatcher gets a line that wakes nothing', () => {
  const pr = 'https://github.com/o/r/pull/3';
  const w = addWorker({ sessionId: 'sid' });
  const a = addTask(w, { title: 'A', ...OWN, status: 'pr_open', prUrl: pr, prState: 'OPEN', branch: 'a', finishedAt: now });
  const s = workers.ensureSession(w)!;
  const round = (summary: string) => {
    workers.sendReview(a, '- @rev (a.ts:1): rename x', 'review', 2);
    assert.match(sent.get(w.id)!.at(-1)!, /^\[Review comments\].*ends with the line `<!-- oma-worker -->`/s);
    s.busy = false;
    s.ev.onTurnEnd!({ text: `RESULT: ${summary}\nPR: ${pr}`, isError: false, internal: false });
    s.ev.onStatus!('idle', '');
  };
  round('renamed x');
  round('renamed y');
  const results = store.data.chat.filter((c) => c.kind === 'result');
  assert.equal(results.length, 2);
  assert.deepEqual(results.map((c) => [c.ev?.k, c.ev?.n]), [['review', 2], ['review', 2]]);
  assert.equal(wakes, 0);
  // One line per task, the latest round's.
  const lines = store.data.pendingUpdates.filter((u) => u.startsWith(`Review comments on ${a.id} were handled by its Worker:`));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /renamed y/);
  assert.equal(a.status, 'pr_open');
});

test('T-0364: a merge conflict round still wakes the Dispatcher with its result', () => {
  const pr = 'https://github.com/o/r/pull/4';
  const w = addWorker({ sessionId: 'sid' });
  const a = addTask(w, { title: 'A', ...OWN, status: 'pr_open', prUrl: pr, prState: 'OPEN', branch: 'a', finishedAt: now });
  const s = workers.ensureSession(w)!;
  workers.sendReview(a, 'conflicts', 'conflict');
  s.busy = false;
  s.ev.onTurnEnd!({ text: `RESULT: resolved\nPR: ${pr}`, isError: false, internal: false });
  assert.equal(store.data.chat.filter((c) => c.kind === 'result').at(-1)!.ev, undefined);
  assert.equal(wakes, 1);
});

test('T-0364: the PR comments a Worker posts or reads with gh are kept on its task', () => {
  const w = addWorker({ sessionId: 'sid' });
  const a = addTask(w, { title: 'A', ...OWN, branch: 'a' });
  const s = workers.ensureSession(w)!;
  s.send('Working on A.');
  s.ev.onPrComments!({ read: false, write: true, prs: [] }, 'https://github.com/o/r/pull/1#issuecomment-55\n', '2026-12-14T10:00:00Z');
  assert.deepEqual(a.ownCommentRefs, ['issuecomment-55']);
  assert.equal(a.commentReads, undefined);
  s.ev.onPrComments!({ read: true, write: false, prs: ['1'] }, '[{"html_url":"https://github.com/o/r/pull/1#discussion_r9"}]', '2026-12-14T10:01:00Z');
  assert.deepEqual(a.ownCommentRefs, ['issuecomment-55']);
  assert.deepEqual(a.commentReads, { 1: '2026-12-14T10:01:00Z' });
});

test('T-0689: the pages a Worker publishes are kept on its task with their files', () => {
  const w = addWorker({ sessionId: 'sid' });
  const a = addTask(w, { title: 'A', ...OWN, branch: 'a' });
  const s = workers.ensureSession(w)!;
  s.send('Working on A.');
  s.ev.onPublished!({ url: 'https://claude.ai/artifact/One1', path: '/o/a.html' });
  s.ev.onPublished!({ url: 'https://claude.ai/artifact/One1', path: '/o/a2.html' });
  assert.deepEqual(a.published, [{ url: 'https://claude.ai/artifact/One1', path: '/o/a2.html' }]);
});

test('held PR feedback is dropped when its PR was merged meanwhile', () => {
  const w = addWorker({ sessionId: 'sid' });
  const a = addTask(w, { title: 'A', status: 'pr_open', prUrl: 'https://github.com/o/r/pull/2', prState: 'OPEN', branch: 'a', finishedAt: now });
  addTask(w, { title: 'B' });
  const s = workers.ensureSession(w)!;
  s.send('Working on B.');
  workers.sendReview(a, 'Checks failed.', 'ci');
  Object.assign(a, { status: 'done', prState: 'MERGED' });
  s.busy = false;
  s.ev.onTurnEnd!({ text: 'RESULT: B is done', isError: false, internal: false });
  assert.equal(a.status, 'done');
  assert.equal(sent.get(w.id)!.length, 1);
});

test('a message to an archived repository Worker waits for its worktree, so its turn starts there and is not shown as idle', async () => {
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, stdio: 'pipe' });
  const origin = path.join(tmp, 'origin');
  const clone = path.join(tmp, 'clone');
  fs.mkdirSync(origin);
  git(origin, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(origin, 'a.txt'), 'a');
  git(origin, 'add', '.');
  git(origin, 'commit', '-q', '-m', 'init');
  git(tmp, 'clone', '-q', origin, clone);
  const repo = { name: 'r', path: clone, url: origin, defaultBranch: 'main', description: '' } as never;
  store.data.repos.push(repo);
  try {
    const id = `W-${n + 1}`;
    const w = addWorker({ sessionId: 'sid', repo: 'r', status: 'archived', cwd: path.join(paths().worktrees, 'r', id) });
    assert.equal(w.id, id);
    addTask(w, { repo: 'r', status: 'done', finishedAt: now });
    const how = workers.send(w.id, 'user', 'One more change, please.');
    assert.equal(sent.get(w.id), undefined, 'nothing is sent before the folder exists');
    assert.equal(await how, 'sent');
    assert.ok(fs.existsSync(path.join(w.cwd, '.git')));
    assert.equal(sent.get(w.id)!.length, 1);
    assert.equal(w.status, 'running');
  } finally {
    store.data.repos.splice(store.data.repos.indexOf(repo), 1);
  }
});

test('a message to an archived Worker whose worktree cannot be made again fails, and nothing is sent', async () => {
  const repo = { name: 'gone', path: path.join(tmp, 'no-such-repo'), url: '', defaultBranch: 'main', description: '' } as never;
  store.data.repos.push(repo);
  try {
    const w = addWorker({ sessionId: 'sid', repo: 'gone', status: 'archived', cwd: path.join(tmp, 'no-such-worktree') });
    await assert.rejects(workers.send(w.id, 'user', 'Hello.'));
    assert.equal(w.status, 'archived');
    assert.equal(sent.get(w.id), undefined);
  } finally {
    store.data.repos.splice(store.data.repos.indexOf(repo), 1);
  }
});

test('each wait for an answer is timed from its own start: a slot given back in one wait is held again in the next', async () => {
  loadSettings().waitSlotMinutes = 10;
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  const s = workers.ensureSession(w)! as AgentSession;
  s.ev.onStatus!('busy', '');
  const t0 = Date.now();
  const first = askBash(s, 'rm -rf build', 'tu1');
  await tick();
  assert.ok(x.waitingSince && Date.parse(x.waitingSince) >= t0, 'the wait is timed from when it began, before any sweep');
  x.waitingSince = new Date(t0).toISOString();
  workers.sweepWaiting(t0 + 10 * 60_000 + 1000);
  assert.equal(x.slotReleased, true);
  answer(workerDecisions(store.data.decisions, w.id)[0].id, ALLOW);
  await first;
  assert.deepEqual([x.status, x.waitingSince, x.slotReleased], ['running', null, false]);

  // Nine and a half minutes of work later it asks again; the sweep has not run in between.
  const second = askBash(s, 'rm -rf dist', 'tu2');
  await tick();
  assert.equal(x.status, 'waiting');
  assert.equal(x.slotReleased, false);
  x.waitingSince = new Date(t0 + 9.5 * 60_000).toISOString(); // the second wait began nine and a half minutes in
  workers.sweepWaiting(t0 + 10 * 60_000 + 1000);
  assert.equal(x.slotReleased, false, 'the new wait is timed from now, not from the first one');
  assert.equal(holdsSlot(x), true);
  workers.sweepWaiting(t0 + 20 * 60_000 + 2000);
  assert.equal(x.slotReleased, true, 'and gives its slot back once it has lasted the setting');
  answer(workerDecisions(store.data.decisions, w.id)[0].id, ALLOW);
  await second;
});

test('answering one of two open permission requests leaves the Worker waiting for the other', async () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  const s = workers.ensureSession(w)! as AgentSession;
  s.ev.onStatus!('busy', '');
  const first = askBash(s, 'rm -rf build', 'tu1');
  const second = askBash(s, 'rm -rf dist', 'tu2');
  await tick();
  const open = workerDecisions(store.data.decisions, w.id);
  assert.equal(open.length, 2);
  answer(open[0].id, ALLOW);
  await first;
  assert.deepEqual([w.status, x.status], ['waiting', 'waiting']);
  answer(open[1].id, ALLOW);
  await second;
  assert.deepEqual([w.status, x.status], ['running', 'running']);
});

test('Stop works on a task that waits for the Dispatcher: it is stopped, gives its slot back, and a message continues it', async () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  const s = workers.ensureSession(w)!;
  s.send('Working.');
  s.busy = false;
  s.ev.onTurnEnd!({ text: 'BLOCKED: I need the staging URL.', isError: false, internal: false });
  s.ev.onStatus!('idle', '');
  assert.deepEqual([w.status, x.status], ['idle', 'waiting']);
  assert.equal(await workers.stop(w.id, 'dispatcher'), 'stopped');
  assert.deepEqual([w.status, x.status, x.stopped, w.request], ['idle', 'failed', true, null]);
  assert.equal(slotsUsed(store.data.tasks), 0);
  assert.equal(await workers.stop(w.id, 'dispatcher'), 'idle', 'nothing is left to stop');
  assert.equal(await workers.send(w.id, 'user', 'Here it is: https://staging.example'), 'sent');
  assert.equal(x.status, 'running');
});

test('a follow-up to an idle Worker waits for a slot like a new task when every slot is taken', async () => {
  loadSettings().maxWorkers = 1;
  const busy = addWorker({ sessionId: 'b' });
  const other = addTask(busy);
  const w = addWorker({ sessionId: 'sid' });
  const last = addTask(w, { status: 'done', finishedAt: now, summary: 'Done.' });
  assert.equal(await workers.send(w.id, 'user', 'One more change, please.'), 'slot');
  assert.deepEqual([last.status, last.queueReason], ['queued', 'slot']);
  assert.equal(sent.get(w.id), undefined);
  assert.equal(slotsUsed(store.data.tasks), 1);
  // A question reopens nothing, so it needs no slot.
  const asked = addWorker({ sessionId: 'q' });
  const answered = addTask(asked, { status: 'done', finishedAt: now });
  assert.equal(await workers.ask(asked.id, 'Which file was it?'), 'sent');
  assert.equal(answered.status, 'done');
  other.status = 'done';
  workers.fillSlots();
  assert.equal(last.status, 'running');
  assert.ok(sent.get(w.id)!.some((m) => m.includes('[User message] One more change, please.')));
});

test('Stop between turns hands the Worker its held PR feedback, and shows it running on that', async () => {
  const w = addWorker({ sessionId: 'sid' });
  const a = addTask(w, { title: 'A', status: 'pr_open', prUrl: 'https://github.com/o/r/pull/3', prState: 'OPEN', branch: 'a', finishedAt: now });
  const b = addTask(w, { title: 'B' });
  const s = workers.ensureSession(w)!;
  s.send('Working on B.');
  s.busy = false;
  s.ev.onTurnEnd!({ text: 'BLOCKED: I need the staging URL.', isError: false, internal: false });
  s.ev.onStatus!('idle', '');
  workers.sendReview(a, 'Please rename x.');
  assert.equal(a.status, 'pr_open');
  assert.equal(await workers.stop(w.id, 'user'), 'stopped');
  assert.deepEqual([b.status, b.stopped], ['failed', true]);
  assert.deepEqual([a.status, w.status], ['running', 'running']);
  assert.match(sent.get(w.id)!.at(-1)!, /^\[Review comments\]/);
});

test('a queued task whose archived Worker cannot get its worktree back fails once, instead of retrying on every fill', async () => {
  const repo = { name: 'gone2', path: path.join(tmp, 'no-such-repo-2'), url: '', defaultBranch: 'main', description: '' } as never;
  store.data.repos.push(repo);
  try {
    const w = addWorker({ sessionId: 'sid', repo: 'gone2', status: 'archived', cwd: path.join(tmp, 'no-such-worktree-2') });
    const x = addTask(w, { status: 'queued', queueReason: 'slot', startedAt: null });
    workers.fillSlots();
    for (let i = 0; i < 100 && x.status === 'queued'; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(x.status, 'failed');
    assert.match(x.summary ?? '', /Could not restore the worktree/);
    assert.equal(w.status, 'archived');
    assert.equal(sent.get(w.id), undefined);
  } finally {
    store.data.repos.splice(store.data.repos.indexOf(repo), 1);
  }
});

test('progress steps are required: the Worker prompt and every task message ask for them, small tasks included (T-0033)', async () => {
  const { workerPrompt } = await import('../src/main/agents/workerPrompt');
  const w = addWorker({});
  const x = addTask(w, { kind: 'other' });
  const prompt = workerPrompt(w);
  assert.match(prompt, /required for every task, small ones included/);
  assert.match(prompt, /Within your first few actions, declare the expected steps \(at least 2/);
  assert.doesNotMatch(prompt, /Skip this for small tasks/);
  const msg = taskMessage(workers, w, x);
  assert.match(msg, /Progress: declare your expected steps with set_steps within your first few actions, even for a small task/);
});

test('worker prompt: reads are batched, several files or ranges in one read_files call (T-0529)', async () => {
  const { workerPrompt } = await import('../src/main/agents/workerPrompt');
  const w = addWorker({});
  for (const p of [workerPrompt(w), workerPrompt(w, true)]) assert.match(p, /one read_files call with all of them, not one read per call/);
  assert.match(workerPrompt(w), /Do not read files with shell commands \(cat, sed, head, Get-Content\)/);
  assert.match(workerPrompt(w), /several Grep, Glob or Read calls go in one message/);
});

test('worker prompt: holds the preferences and its repository note, and no other repository (T-0197)', async () => {
  const { workerPrompt } = await import('../src/main/agents/workerPrompt');
  const mem = paths().memory;
  fs.mkdirSync(path.join(mem, 'repos'), { recursive: true });
  const prefs = path.join(mem, 'preferences.md');
  const before = fs.existsSync(prefs) ? fs.readFileSync(prefs, 'utf8') : null;
  fs.writeFileSync(prefs, '# Prefs\n\n- answer in Korean _(2026-11-01)_\n');
  fs.writeFileSync(path.join(mem, 'repos', 'dg.md'), '# dg\n\n- e2e needs a build first _(2026-11-02)_\n');
  fs.writeFileSync(path.join(mem, 'repos', 'other.md'), '# other\n\n- other repository fact\n');
  fs.mkdirSync(path.join(mem, 'repos', 'dg'), { recursive: true });
  fs.writeFileSync(path.join(mem, 'repos', 'dg', 'tests.md'), '# dg: tests\n> Checks. Read before tests.\n\n- a port for each flow\n');
  try {
    for (const p of [workerPrompt(addWorker({ repo: 'dg' })), workerPrompt(addWorker({ repo: 'dg' }), true)]) {
      assert.match(p, /<memory>\n# dg\n\n- e2e needs a build first[^]*# Prefs\n\n- answer in Korean[^]*- repos\/dg\/tests\.md: Checks\. Read before tests\.\n[^]*<\/memory>/);
      assert.doesNotMatch(p, /other repository fact|a port for each flow/);
    }
  } finally {
    fs.rmSync(path.join(mem, 'repos', 'dg.md'));
    fs.rmSync(path.join(mem, 'repos', 'dg'), { recursive: true });
    fs.rmSync(path.join(mem, 'repos', 'other.md'));
    if (before === null) fs.rmSync(prefs); else fs.writeFileSync(prefs, before);
  }
});

test('worker prompt: a UI change is reported with before and after screenshots on FILE: lines (T-0102)', async () => {
  const { workerPrompt } = await import('../src/main/agents/workerPrompt');
  const w = addWorker({});
  for (const p of [workerPrompt(w), workerPrompt(w, true)]) {
    assert.match(p, /capture the changed screen before your change \(on the default branch\) and after it/);
    assert.match(p, /`<screen>-before\.png` and `<screen>-after\.png`/);
    assert.match(p, /Name both on FILE: lines in the report/);
    assert.match(p, /A separate checkout of the default branch has no build output: build it there before you start the app from it\./);
  }
});

test('worker: its session and its instructions name the GitHub host of its repository, not the one in Settings (T-0723)', async () => {
  const { workerPrompt } = await import('../src/main/agents/workerPrompt');
  const repo = (name: string, url: string) => ({ name, url, path: tmp, description: '', defaultBranch: 'main', addedAt: now });
  const added = [repo('hub', 'https://github.com/o/hub.git'), repo('ent', 'git@ghe.example.com:o/ent.git'), repo('alias', 'git@github-work:o/alias.git')];
  const was = { settings: loadSettings().githubHost, env: process.env.GH_HOST };
  store.data.repos.push(...added);
  loadSettings().githubHost = 'other.example.com';
  process.env.GH_HOST = 'ambient.example.com';
  try {
    for (const [name, host] of [['hub', 'github.com'], ['ent', 'ghe.example.com'], ['alias', undefined]] as const) {
      const w = addWorker({ repo: name });
      const said = workerPrompt(w).match(/GH_HOST is set to (\S+)\./)?.[1];
      assert.equal(said, host, name);
      const s = workers.ensureSession(w) as AgentSession;
      assert.ok('GH_HOST' in s.cfg.env!, `${name}: the app's own GH_HOST does not reach the session`);
      assert.equal(s.cfg.env!.GH_HOST, host, name);
    }
  } finally {
    loadSettings().githubHost = was.settings;
    if (was.env === undefined) delete process.env.GH_HOST; else process.env.GH_HOST = was.env;
    store.data.repos = store.data.repos.filter((r) => !added.includes(r));
  }
});

test('local-only repository: the task message has no fetch, push or PR, and a finished task is done on its branch, not a PR (T-0027)', async () => {
  const { workerPrompt } = await import('../src/main/agents/workerPrompt');
  store.data.repos.push({ name: 'loc', url: tmp, path: tmp, description: '', defaultBranch: 'trunk', addedAt: now, local: true });
  try {
    const w = addWorker({ repo: 'loc' });
    const x = addTask(w, { kind: 'code', repo: 'loc', branch: 'agent/t-9' });
    const msg = taskMessage(workers, w, x);
    assert.match(msg, /git switch -c agent\/t-9 trunk`/);
    assert.match(msg, /local only/);
    assert.doesNotMatch(msg, /git fetch origin|origin\/trunk/);
    assert.doesNotMatch(workerPrompt(w), /gh pr create/);
    assert.match(workerPrompt(w), /local only/);
    workers.ensureSession(w);
    // A PR line in the report is ignored: there is no remote to have opened it on.
    report(w, 'RESULT: Built it\nPR: https://github.com/o/x/pull/7');
    assert.equal(x.status, 'done');
    assert.equal(x.prUrl, null);
    assert.equal(x.prState, null);
    assert.match(x.summary!, /^Built it .*agent\/t-9.*git merge agent\/t-9/);
  } finally {
    store.data.repos = store.data.repos.filter((r) => r.name !== 'loc');
  }
});

test('a branch a Worker switches to with a Monitor command is read as the task branch, as with Bash (T-0611)', async () => {
  const dir = path.join(tmp, 'monitor-branch');
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: dir, stdio: 'pipe' });
  fs.mkdirSync(dir);
  git('init', '-q', '-b', 'main');
  git('commit', '-q', '--allow-empty', '-m', 'init');
  store.data.repos.push({ name: 'mon', url: dir, path: dir, description: '', defaultBranch: 'main', addedAt: now, local: true });
  try {
    const w = addWorker({ repo: 'mon', cwd: dir });
    const x = addTask(w, { kind: 'code', repo: 'mon', branch: 'agent/t-mon' });
    git('switch', '-q', '-c', 'feature/monitor');
    toolSeen(workers, w, 'Monitor', '$ git switch -c feature/monitor && npm test');
    for (let i = 0; i < 200 && x.branch === 'agent/t-mon'; i++) await new Promise((r) => setTimeout(r, 25));
    assert.equal(x.branch, 'feature/monitor');
  } finally {
    store.data.repos = store.data.repos.filter((r) => r.name !== 'mon');
  }
});

test('a task that reports a PR merged while it waited is done, not in review for good (T-0601)', () => {
  const url = 'https://github.com/o/r/pull/901';
  const at = '2026-12-25T01:00:00.000Z';
  addTask(addWorker({}), { ...OWN, status: 'done', prUrl: url, prState: 'MERGED', mergedAt: at });
  const w = addWorker({});
  // The monitor settled the PR on this task too while it waited for an answer; its status is its Worker's.
  const x = addTask(w, { ...OWN, branch: 'agent/t-901', prUrl: url, prState: 'MERGED', mergedAt: at });
  workers.ensureSession(w);
  report(w, `RESULT: Fixed the comments\nPR: ${url}`);
  assert.deepEqual([x.status, x.prState, x.mergedAt], ['done', 'MERGED', at]);
  // One that names the merged PR for the first time takes its state over.
  const w2 = addWorker({});
  const y = addTask(w2, { ...OWN, branch: 'agent/t-901' });
  workers.ensureSession(w2);
  report(w2, `RESULT: Added to it\nPR: ${url}`);
  assert.deepEqual([y.status, y.prUrl, y.prState, y.mergedAt], ['done', url, 'MERGED', at]);
});

test('a task that reports a PR closed before is in review, so the monitor reads whether it is open again (T-0601)', () => {
  const url = 'https://github.com/o/r/pull/904';
  addTask(addWorker({}), { ...OWN, status: 'done', prUrl: url, prState: 'CLOSED' });
  const w = addWorker({});
  const x = addTask(w, { ...OWN, branch: 'agent/t-904', prUrl: url, prState: 'CLOSED' });
  workers.ensureSession(w);
  report(w, `RESULT: Opened it again\nPR: ${url}`);
  assert.deepEqual([x.status, x.prState], ['pr_open', 'OPEN']);
  // Still closed, it settles without a second announcement.
  assert.deepEqual(prsToWatch(store.data.tasks).filter((p) => p.url === url).map((p) => [p.tasks.length, p.announced]), [[1, true]]);
});

test('a new PR of a task whose earlier PR was merged is in review and watched (T-0601)', () => {
  const w = addWorker({});
  const x = addTask(w, { ...OWN, branch: 'agent/t-902', prUrl: 'https://github.com/o/r/pull/902', prState: 'MERGED', mergedAt: '2026-12-25T01:00:00.000Z' });
  workers.ensureSession(w);
  report(w, 'RESULT: The second part\nPR: https://github.com/o/r/pull/903');
  assert.deepEqual([x.status, x.prUrl, x.prState, x.mergedAt], ['pr_open', 'https://github.com/o/r/pull/903', 'OPEN', null]);
  assert.deepEqual(prsToWatch(store.data.tasks).filter((p) => p.tasks.includes(x)).map((p) => p.url), [x.prUrl]);
});

test('a repository with origin keeps the fetch and origin base in its task message', () => {
  store.data.repos.push({ name: 'rem', url: 'https://github.com/o/rem', path: tmp, description: '', defaultBranch: 'main', addedAt: now });
  try {
    const w = addWorker({ repo: 'rem' });
    const x = addTask(w, { kind: 'code', repo: 'rem', branch: 'agent/t-8' });
    const msg = taskMessage(workers, w, x);
    assert.match(msg, /git fetch origin.*origin\/main/);
  } finally {
    store.data.repos = store.data.repos.filter((r) => r.name !== 'rem');
  }
});

test('Worker sessions get the claude.ai artifacts and connectors, unless they are off in Settings', () => {
  const on = workers.ensureSession(addWorker({ sessionId: 'sa' }))! as AgentSession;
  assert.equal(on.cfg.connectors, true);
  assert.match(on.cfg.systemAppend, /claude\.ai artifacts and connectors:/);
  assert.deepEqual(on.cfg.allowedTools, ['ArtifactComments']);
  assert.match(on.cfg.systemAppend, /Answer it with ArtifactComments/);
  loadSettings().artifactAutoReply = false;
  try {
    const quiet = workers.ensureSession(addWorker({ sessionId: 'sq' }))! as AgentSession;
    assert.equal(quiet.cfg.allowedTools, undefined);
    assert.doesNotMatch(quiet.cfg.systemAppend, /ArtifactComments/);
  } finally {
    loadSettings().artifactAutoReply = true;
  }
  loadSettings().claudeConnectors = false;
  try {
    const off = workers.ensureSession(addWorker({ sessionId: 'sb' }))! as AgentSession;
    assert.equal(off.cfg.connectors, false);
    assert.equal(off.cfg.allowedTools, undefined);
    assert.doesNotMatch(off.cfg.systemAppend, /claude\.ai artifacts/);
  } finally {
    loadSettings().claudeConnectors = true;
  }
});

test('T-0150: a report citing a PR of another repository finishes done, with the PR as a link, on a code or a read-only task', () => {
  const foreign = 'https://github.com/electron/electron/pull/51989';
  for (const over of [{}, { ...OWN, branch: 'agent/t-c' }] as Partial<Task>[]) {
    const w = addWorker({ sessionId: `s-${n}` });
    const x = addTask(w, over);
    const s = workers.ensureSession(w)!;
    const text = `RESULT: Upstream bug (${foreign})\nPR: ${foreign}`;
    feed(s, said(text), turnEnd(text));
    assert.deepEqual([x.status, x.prUrl, x.prState], ['done', null, null]);
    assert.ok(x.links?.includes(foreign));
  }
});

test('T-0150: a fix turn that cites a PR of another repository keeps the task\'s own PR', () => {
  const own = 'https://github.com/o/r/pull/12';
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w, { ...OWN, branch: 'agent/t-k', prUrl: own, prState: 'OPEN' });
  const s = workers.ensureSession(w)!;
  const text = 'RESULT: Fixed, as in https://github.com/electron/electron/pull/51989';
  feed(s, said(text), turnEnd(text));
  assert.deepEqual([x.status, x.prUrl], ['pr_open', own]);
});

test('the artifact a report names under its RESULT line is kept with the result and told to the Dispatcher', () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  const s = workers.ensureSession(w)!;
  const text = 'RESULT: Wrote the audit\nFILE: C:/nowhere/audit.html\n\n아티팩트: https://claude.ai/artifact/2hL4515n1HmJCSDrwV96T7';
  feed(s, said(text), turnEnd(text));
  assert.equal(x.summary, 'Wrote the audit');
  assert.deepEqual(x.links, ['https://claude.ai/artifact/2hL4515n1HmJCSDrwV96T7']);
  assert.match(store.data.pendingUpdates.at(-1)!, /Wrote the audit\. Links: https:\/\/claude\.ai\/artifact\/2hL4515n1HmJCSDrwV96T7$/);
  // A follow-up that names no link keeps the ones the task already had.
  x.status = 'running';
  feed(s, said('RESULT: Fixed a typo'), turnEnd('RESULT: Fixed a typo'));
  assert.deepEqual(x.links, ['https://claude.ai/artifact/2hL4515n1HmJCSDrwV96T7']);
  // One that names another adds it; the task's own PR is not listed again.
  Object.assign(x, { status: 'running', ...OWN, branch: 'agent/t-x', prUrl: 'https://github.com/o/r/pull/3' });
  const more = 'RESULT: Added a page\n\nSee https://github.com/o/r/pull/3 and https://claude.ai/artifact/second';
  feed(s, said(more), turnEnd(more));
  assert.deepEqual(x.links, ['https://claude.ai/artifact/2hL4515n1HmJCSDrwV96T7', 'https://claude.ai/artifact/second']);
});

/* ---------- T-0322: Worker queue fixes from the T-0319 audit ---------- */

test('T-0322 W-2: a task that could not get a Worker fails, and the tasks chained to it are cancelled', () => {
  const x = unbound('slot');
  const f = chained(x);
  workers.unassigned(x, 'boom');
  assert.deepEqual([x.status, x.summary], ['failed', 'boom']);
  assert.equal(f.status, 'cancelled');
});

test('T-0322 W-3: a pinned task whose dependency merged waits while its Worker is still on another task, then starts', async () => {
  const a = addWorker();
  const r = addTask(a, { ...area, status: 'running' });
  const c = addWorker();
  const d = addTask(c, { ...area, status: 'pr_open', prUrl: 'https://github.com/o/r/pull/9', prState: 'OPEN' });
  const x = addTask(a, { ...area, status: 'blocked', afterTaskId: d.id, startedAt: null });
  merge(d);
  assert.deepEqual([x.status, x.queueReason], ['queued', 'slot']);
  assert.equal(sent.get(a.id), undefined);
  r.status = 'done';
  workers.fillSlots();
  assert.equal(x.status, 'running');
  await settle();
  assert.ok(sent.get(a.id)![0].startsWith(`[Task ${x.id}]`), sent.get(a.id)![0]);
});

test('T-0322 W-4: a slot task whose archived Worker cannot come back fails once, however often the queue is filled', async () => {
  const repo = { name: 'gone4', path: path.join(tmp, 'no-such-repo-4'), url: '', defaultBranch: 'main', description: '' } as never;
  store.data.repos.push(repo);
  try {
    const w = addWorker({ sessionId: 'sid', repo: 'gone4', status: 'archived', cwd: path.join(tmp, 'no-such-worktree-4') });
    const x = addTask(w, { status: 'queued', queueReason: 'slot', startedAt: null });
    workers.fillSlots();
    workers.fillSlots();
    for (let i = 0; i < 100 && x.status === 'queued'; i++) await new Promise((r) => setTimeout(r, 20));
    await settle();
    assert.equal(x.status, 'failed');
    assert.equal(store.data.chat.filter((c) => c.ref === x.id).length, 1);
  } finally {
    store.data.repos.splice(store.data.repos.indexOf(repo), 1);
  }
});

test('T-0322 W-4: a slot task cancelled while its archived Worker is being restored stays cancelled when that fails', async () => {
  const repo = { name: 'gone5', path: path.join(tmp, 'no-such-repo-5'), url: '', defaultBranch: 'main', description: '' } as never;
  store.data.repos.push(repo);
  try {
    const w = addWorker({ sessionId: 'sid', repo: 'gone5', status: 'archived', cwd: path.join(tmp, 'no-such-worktree-5') });
    const x = addTask(w, { status: 'queued', queueReason: 'slot', startedAt: null });
    workers.fillSlots();
    const restoring = workers.unarchiving.get(w.id)!;
    await workers.cancelTask(x.id, 'user');
    await restoring.catch(() => {});
    await settle();
    assert.equal(x.status, 'cancelled');
  } finally {
    store.data.repos.splice(store.data.repos.indexOf(repo), 1);
  }
});

test('T-0322 W-4: a slot task whose Worker is being restored by something else starts once that restore ends', async () => {
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, stdio: 'pipe' });
  const origin = path.join(tmp, 'origin-w4');
  const clone = path.join(tmp, 'clone-w4');
  fs.mkdirSync(origin);
  git(origin, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(origin, 'a.txt'), 'a');
  git(origin, 'add', '.');
  git(origin, 'commit', '-q', '-m', 'init');
  git(tmp, 'clone', '-q', origin, clone);
  const repo = { name: 'r4', path: clone, url: origin, defaultBranch: 'main', description: '' } as never;
  store.data.repos.push(repo);
  try {
    const id = `W-${n + 1}`;
    const w = addWorker({ sessionId: 'sid', repo: 'r4', status: 'archived', cwd: path.join(paths().worktrees, 'r4', id) });
    const x = addTask(w, { status: 'queued', queueReason: 'slot', startedAt: null });
    const restoring = workers.unarchive(w);
    assert.equal(w.status, 'archived');
    workers.fillSlots();
    await restoring;
    await settle();
    assert.equal(x.status, 'running');
    assert.equal(sent.get(w.id)!.length, 1);
  } finally {
    store.data.repos.splice(store.data.repos.indexOf(repo), 1);
  }
});

test('T-0322 W-5: while GitHub is asked for a finished task\'s branch PR, a task chained to it later does not start', async () => {
  const a = addWorker();
  const dep = addTask(a, { ...OWN, title: 'Dep', branch: 'agent/t-w5', status: 'done', finishedAt: now });
  const x1 = chained(dep);
  workers.enqueue(x1, 'blocked');
  const x2 = chained(dep);
  workers.enqueue(x2, 'blocked');
  assert.deepEqual([x1.status, x1.workerId, x2.status, x2.workerId], ['blocked', null, 'blocked', null]);
  assert.equal(workers.binding.size, 0, 'no Worker is being made for them either');
  // gh cannot tell here (no repository in this folder): they start once it answers, as before. A CI runner's gh
  // can take several seconds to give up, so the wait ends on the answer, with a cap far past it.
  for (let i = 0; i < 1500 && x1.status === 'blocked'; i++) await new Promise((r) => setTimeout(r, 20));
  assert.notEqual(x1.status, 'blocked');
  assert.notEqual(x2.status, 'blocked');
});

test('T-0322 W-6: a Worker brought back while archive looks at its worktree keeps that folder', async () => {
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, stdio: 'pipe' });
  const origin = path.join(tmp, 'origin-w6');
  fs.mkdirSync(origin);
  git(origin, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(origin, 'a.txt'), 'a');
  git(origin, 'add', '.');
  git(origin, 'commit', '-q', '-m', 'init');
  const wt = path.join(tmp, 'wt-w6');
  git(origin, 'worktree', 'add', '-q', '--detach', wt);
  const repo = { name: 'r6', path: origin, url: origin, defaultBranch: 'main', description: '' } as never;
  store.data.repos.push(repo);
  try {
    const w = addWorker({ repo: 'r6', cwd: wt });
    workers.held.set(w.id, ['[User message] Later.']);
    const archiving = workers.archive(w.id);
    w.status = 'idle';
    assert.deepEqual(await archiving, { kept: null });
    assert.deepEqual(workers.held.get(w.id), ['[User message] Later.'], 'its held messages stay too');
    workers.held.delete(w.id);
    assert.ok(fs.existsSync(path.join(wt, '.git')), 'the folder of a Worker in use again stays');
    // Archived for real, the clean folder goes.
    await workers.archive(w.id);
    assert.equal(fs.existsSync(path.join(wt, '.git')), false);
  } finally {
    store.data.repos.splice(store.data.repos.indexOf(repo), 1);
  }
});

test('T-0322 W-7: archiving drops the messages held for the Worker, so no session opens later without a worktree', async () => {
  const w = addWorker({ sessionId: 'sid' });
  workers.held.set(w.id, ['[User message] Later.']);
  await workers.archive(w.id);
  assert.equal(workers.held.has(w.id), false);
  // Saved before that change: the retry drops them too.
  workers.held.set(w.id, ['[User message] Later.']);
  workers.retryQueued();
  assert.equal(workers.held.has(w.id), false);
  assert.equal(sent.get(w.id), undefined);
  assert.equal(w.status, 'archived');
});

test('T-0322 W-7: a task paused for a usage limit on a Worker archived meanwhile gets its worktree back before it goes on', async () => {
  const w = addWorker({ sessionId: 'sid', status: 'archived', cwd: path.join(tmp, 'w7-folder') });
  const x = addTask(w, { status: 'queued', queueReason: 'limit' });
  workers.retryQueued();
  assert.equal(sent.get(w.id), undefined, 'nothing is sent before the Worker is back');
  await settle();
  assert.notEqual(w.status, 'archived');
  assert.equal(x.status, 'running');
  assert.equal(sent.get(w.id)!.length, 1);
});

test('T-0322 W-8: held messages that reopen the last task wait for a slot when all are taken', () => {
  loadSettings().maxWorkers = 1;
  const b = addWorker();
  const r = addTask(b, { status: 'running' });
  const w = addWorker({ sessionId: 'sid' });
  const last = addTask(w, { status: 'done', finishedAt: now });
  workers.held.set(w.id, ['[User message] One more change.']);
  workers.retryQueued();
  assert.equal(sent.get(w.id), undefined);
  assert.deepEqual([last.status, last.queueReason], ['queued', 'slot']);
  r.status = 'done';
  workers.fillSlots();
  assert.equal(last.status, 'running');
  assert.ok(sent.get(w.id)!.some((s) => s.includes('One more change.')), String(sent.get(w.id)));
});

test('T-0322 W-9: cancelling a reopened task that waits for a slot settles the task chained to it', async () => {
  loadSettings().maxWorkers = 1;
  const b = addWorker();
  addTask(b, { status: 'running' });
  const w = addWorker({ sessionId: 'sid' });
  const last = addTask(w, { ...area, status: 'done', finishedAt: now });
  assert.equal(await workers.send(w.id, 'user', 'One more change.'), 'slot');
  assert.deepEqual([last.status, last.queueReason], ['queued', 'slot']);
  const f = chained(last);
  await workers.cancelTask(last.id, 'user');
  assert.equal(last.status, 'done');
  assert.deepEqual([f.status, f.queueReason], ['queued', 'slot']);
});

test('T-0322 W-10: a failed task is no longer taken for a review or CI fix turn', async () => {
  const { fail } = await import('../src/main/agents/workers/results');
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w);
  workers.reviewing.set(x.id, 1);
  for (const s of [workers.ciFixing, workers.followups, workers.resultReminded, workers.branchChecked]) s.add(x.id);
  fail(workers, w, x, 'boom');
  for (const s of [workers.reviewing, workers.ciFixing, workers.followups, workers.resultReminded, workers.branchChecked]) assert.equal(s.has(x.id), false);
});

/* ---------- T-0322: decisions and plans ---------- */

test('T-0322 D-5: a bot proposal or a CI question of the Worker does not keep it waiting once its own question is answered', async () => {
  const { awaitDecision, decided } = await import('../src/main/agents/workers/permissions');
  const w = addWorker({ status: 'running' });
  const x = addTask(w);
  const card = { workerId: w.id, taskId: x.id, title: 'Card', detail: '', code: null, options: [], questionKey: null, status: 'pending' as const, answer: null, createdAt: now, answeredAt: null };
  store.data.decisions.push({ ...card, id: 'bot-card', source: 'bot' }, { ...card, id: 'ci-card', source: 'question', kind: 'ci' });
  const prev = awaitDecision(workers, w, x);
  assert.equal(x.status, 'waiting');
  decided(workers, w, x, prev);
  assert.deepEqual([w.status, x.status], ['running', 'running']);
});

test('T-0322 D-4: a plan-first task saved on a Codex Worker finishes with its report instead of waiting for a plan forever', () => {
  const w = addWorker({ sessionId: 'sid' });
  const x = addTask(w, { planFirst: true });
  workers.ensureSession(w);
  w.model = 'gpt-5.5';
  report(w, 'RESULT: Done without a plan');
  assert.equal(x.status, 'done');
  assert.equal(x.summary, 'Done without a plan');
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

test('T-0585: a task that waited for another task is held near the usage limit when that one settles, and starts when the forecast clears', async () => {
  const w = addWorker({ sessionId: 'sid' });
  const dep = addTask(w, { kind: 'other' });
  const next = addTask(w, { title: 'Follower', status: 'blocked', afterTaskId: dep.id, startedAt: null });
  nearLimit(true);
  workers.ensureSession(w)!.ev.onTurnEnd!({ ...emptyTurn, text: 'RESULT: Wrote the report\nFILE: none' });
  assert.deepEqual([dep.status, next.status, next.queueReason], ['done', 'queued', 'limit']);
  assert.ok(Math.abs(Date.parse(next.usageHold!) - (Date.now() + 90 * 60_000)) <= 60_000, 'held until the reset');
  assert.equal(sent.get(w.id), undefined, 'the task is not sent to its Worker');
  assert.ok(store.data.pendingUpdates.some((u) => u.includes(next.id) && /it is now held near the usage limit\.$/.test(u)), 'the Dispatcher hears why it waits');
  assert.equal(store.data.pendingUpdates.some((u) => u.includes(next.id) && /it started\.$/.test(u)), false);
  // The forecast clears: the next look at held tasks starts it.
  nearLimit(false);
  workers.sweepNear();
  await settle();
  assert.deepEqual([next.status, next.usageHold ?? null], ['running', null]);
  assert.match(sent.get(w.id)![0], new RegExp(`\\[Task ${next.id}\\]`));
});

test('T-0585: with the hold off a task that waited for another task starts when that one settles, as before', () => {
  const w = addWorker({ sessionId: 'sid' });
  const dep = addTask(w, { kind: 'other' });
  const next = addTask(w, { status: 'blocked', afterTaskId: dep.id, startedAt: null });
  nearLimit(true);
  loadSettings().usageHold = false;
  workers.ensureSession(w)!.ev.onTurnEnd!({ ...emptyTurn, text: 'RESULT: Wrote the report\nFILE: none' });
  assert.deepEqual([dep.status, next.status, next.usageHold ?? null], ['done', 'running', null]);
});

/** A Worker whose new task is held near the usage limit, as waitNear leaves it. */
function heldNear() {
  const w = addWorker({ sessionId: 'sid' });
  nearLimit(true);
  const x = addTask(w, { title: 'Held', status: 'queued', queueReason: 'limit', startedAt: null, usageHold: new Date(Date.now() + 90 * 60_000).toISOString() });
  return { w, x };
}

test('T-0585: a message to a Worker whose task is held near the usage limit is kept and does not start the task', async () => {
  const { w, x } = heldNear();
  assert.equal(await workers.send(w.id, 'user', 'Also update the docs.'), 'limit');
  assert.deepEqual([x.status, x.queueReason, !!x.usageHold], ['queued', 'limit', true]);
  assert.equal(sent.get(w.id), undefined, 'nothing reaches the session');
  assert.equal(workers.held.get(w.id)?.length, 1);
  assert.match(workers.held.get(w.id)![0], /Also update the docs\./);
});

test('T-0585: a retry of the queue leaves the held messages of a task held near the usage limit, and they go out when it starts', async () => {
  const { w, x } = heldNear();
  workers.held.set(w.id, ['[User message] Also update the docs.']);
  workers.retryQueued();
  assert.deepEqual([x.status, !!x.usageHold], ['queued', true]);
  assert.equal(sent.get(w.id), undefined, 'the held message does not start the task');
  assert.equal(workers.held.get(w.id)?.length, 1);
  // The forecast clears: the task starts and takes the message with it.
  nearLimit(false);
  workers.retryQueued();
  await settle();
  assert.equal(x.status, 'running');
  assert.equal(workers.held.has(w.id), false);
  const all = sent.get(w.id)!.join('\n');
  assert.match(all, new RegExp(`\\[Task ${x.id}\\]`));
  assert.match(all, /Also update the docs\./);
});
