// A Claude Code process that ends while the app's /compact is on its way (T-0604).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { workers } from '../src/main/agents/workers';
import { recoverCrashed } from '../src/main/agents/workers/recover';
import { startTask } from '../src/main/agents/workers/queue';
import type { AgentSession } from '../src/main/agents/session';
import { store } from '../src/main/store';
import type { Task, Worker } from '../src/shared/types';
import { fakeProcesses, lastProc, procs, said } from './fixtures/sessionProc';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-crash-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({
  home: path.join(tmp, 'home'), language: 'en', notifications: false, claudeRules: false, claudeMemory: false, selfReview: false,
  accounts: [{ id: 'acc', label: 'Test', kind: 'login', plan: 'team' }],
}));
fakeProcesses();
const now = () => new Date().toISOString();
const tick = () => new Promise((r) => setTimeout(r, 10));

let n = 0;
/** A Worker whose context is large enough to be compacted before the task it is given. */
function start() {
  const w = { id: `W-${++n}`, title: 'Worker', model: 'claude-opus-5-5', accountId: 'acc', sessionId: `sid-${n}`, cwd: tmp, repo: null, status: 'running', statusText: '', contextTokens: 190_000, taskIds: [`T-${n}`], createdAt: now(), lastActiveAt: now(), knowledge: '' } as unknown as Worker;
  const x = { id: `T-${n}`, title: `Task ${n}`, prompt: 'Do it.', kind: 'other', repo: null, workerId: w.id, status: 'running', branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: now(), updatedAt: now(), startedAt: null, finishedAt: null } as unknown as Task;
  store.data.workers.push(w);
  store.data.tasks.push(x);
  const s = workers.ensureSession(w) as AgentSession;
  startTask(workers, w, s, x);
  return { w, x, s };
}

beforeEach(() => {
  workers.closeAll();
  procs.length = 0;
  Object.assign(store.data, { workers: [], tasks: [], chat: [], pendingUpdates: [], decisions: [] });
});

test('session crash: a task whose process was killed while compacting before it ends with its RESULT', async () => {
  const { x, s } = start();
  await tick();
  assert.match(lastProc().got[0], /^\/compact/);
  lastProc().die('Claude Code process terminated by signal SIGTERM');
  await tick();
  recoverCrashed(workers);
  await tick();
  assert.equal(procs.length, 2);
  const p = lastProc();
  p.say(said.init('sid-new'));
  if (/^\/compact/.test(p.got[0])) { p.say(said.compacted); p.say(said.result()); await tick(); }
  assert.match(p.got.at(-1)!, new RegExp(x.id));
  p.say(said.text('RESULT: Done'));
  p.say(said.result('RESULT: Done'));
  await tick();
  assert.equal(x.status, 'done');
  assert.equal(s.busy, false);
});

test('session crash: a task that waited for a compaction goes out when the process ends without an error', async () => {
  const { w, x } = start();
  await tick();
  lastProc().end();
  await tick();
  assert.equal(procs.length, 2);
  assert.ok(lastProc().got.some((g) => g.includes(x.id)), 'the task reaches the Worker');
  assert.equal(w.status, 'running');
  assert.equal(w.compactingSince ?? null, null);
  lastProc().say(said.text('RESULT: Done'));
  lastProc().say(said.result('RESULT: Done'));
  await tick();
  assert.equal(x.status, 'done');
});

test('session crash: after a process that ended in the middle of a compaction by hand, the next message runs as usual', async () => {
  const { w, x, s } = start();
  await tick();
  // The task runs; /compact comes from the user.
  lastProc().say(said.compacted);
  lastProc().say(said.result());
  await tick();
  lastProc().say(said.text('BLOCKED: which colour?'));
  lastProc().say(said.result('BLOCKED: which colour?'));
  await tick();
  s.compact();
  lastProc().say({ type: 'system', subtype: 'background_tasks_changed', tasks: [{ task_id: 'b1', task_type: 'local_bash', description: 'dev server' }] });
  await tick();
  lastProc().end();
  await tick();
  assert.equal(w.status, 'idle', 'nothing of the dead process is waited for');
  await workers.send(w.id, 'user', 'Red.');
  await tick();
  assert.equal(procs.length, 2);
  lastProc().say(said.text('RESULT: Done'));
  lastProc().say(said.result('RESULT: Done'));
  await tick();
  assert.equal(x.status, 'done');
});
