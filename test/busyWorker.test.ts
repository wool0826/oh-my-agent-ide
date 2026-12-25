// A message to a Worker in the middle of a shell command, and what a Stop does to a command in the background (T-0604).
import { test, beforeEach, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { workers } from '../src/main/agents/workers';
import { workersTools } from '../src/main/agents/board/workers';
import { startTask } from '../src/main/agents/workers/queue';
import type { AgentSession } from '../src/main/agents/session';
import { store } from '../src/main/store';
import type { Task, Worker } from '../src/shared/types';
import { fakeProcesses, lastProc, procs, said } from './fixtures/sessionProc';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-busy-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({
  home: path.join(tmp, 'home'), language: 'en', notifications: false, claudeRules: false, claudeMemory: false, selfReview: false,
  accounts: [{ id: 'acc', label: 'Test', kind: 'login', plan: 'team' }],
}));
fakeProcesses();
const now = () => new Date().toISOString();
const settled = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };

const running = (task: string, tool: string) => ({ type: 'system', subtype: 'task_started', task_id: task, tool_use_id: tool, description: '', is_backgrounded: false, task_type: 'local_bash' });
const inBackground = (...ids: string[]) => ({ type: 'system', subtype: 'background_tasks_changed', tasks: ids.map((id) => ({ task_id: id, task_type: 'local_bash', description: '' })) });

/** A Worker on a task whose turn waits for `npm run e2e`, which began `ms` ago. */
let n = 0;
async function inCommand(t: TestContext, ms: number) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
  const w = { id: `W-${++n}`, title: 'Worker', model: 'claude-opus-5-5', accountId: 'acc', sessionId: `sid-${n}`, cwd: tmp, repo: null, status: 'running', statusText: '', contextTokens: 0, taskIds: [`T-${n}`], createdAt: now(), lastActiveAt: now(), knowledge: '' } as unknown as Worker;
  const x = { id: `T-${n}`, title: `Task ${n}`, prompt: 'Do it.', kind: 'other', repo: null, workerId: w.id, status: 'running', branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: now(), updatedAt: now(), startedAt: null, finishedAt: null } as unknown as Task;
  store.data.workers.push(w);
  store.data.tasks.push(x);
  const s = workers.ensureSession(w) as AgentSession;
  startTask(workers, w, s, x);
  await settled();
  const p = lastProc();
  p.say(said.init(w.sessionId!));
  p.say(said.tool('tu1', 'Bash', { command: 'npm run e2e' }));
  p.say(running('b1', 'tu1'));
  await settled();
  t.mock.timers.tick(ms);
  return { w, x, s, p };
}
const call = async (name: string, a: Record<string, unknown>): Promise<string> => {
  const tools = workersTools({ mayWrite: () => null, wrote() {}, acted() {} } as never) as unknown as { name: string; handler(a: unknown): Promise<{ content: { text: string }[] }> }[];
  return (await tools.find((x) => x.name === name)!.handler(a)).content[0].text;
};

beforeEach(() => {
  workers.closeAll();
  procs.length = 0;
  Object.assign(store.data, { workers: [], tasks: [], chat: [], pendingUpdates: [], decisions: [] });
});

test('busy Worker: a message moves a long command to the background, and the answer names it and its time', async (t) => {
  const { w, p } = await inCommand(t, 180_000);
  const text = await call('send_to_worker', { worker_id: w.id, message: 'Stop the script.' });
  assert.deepEqual(p.asked, ['background tu1']);
  assert.match(p.got.at(-1)!, /Stop the script\./);
  assert.match(text, /^Sent\. The app moved "npm run e2e" \(running for 3 min\) to the background, so W-\d+ reads the message without waiting for it/);
});

test('busy Worker: the user\'s message, a question and a broadcast move it too', async (t) => {
  const { w, p } = await inCommand(t, 60_000);
  await workers.send(w.id, 'user', 'Hello');
  assert.deepEqual(p.asked, ['background tu1']);
  assert.match(await call('ask_worker', { worker_id: w.id, question: 'Where are you?' }), /^Asked\. The app moved "npm run e2e" \(running for 1 min\).* The answer arrives by itself/);
  assert.match(await call('broadcast_instruction', { message: 'Wrap up.' }), /The app moved "npm run e2e" \(running for 1 min\)/);
  // Moved once: Claude Code would say no the second time.
  assert.equal(p.asked.length, 1);
});

test('busy Worker: a short command is left to end by itself', async (t) => {
  const { w, p } = await inCommand(t, 5_000);
  assert.match(await call('send_to_worker', { worker_id: w.id, message: 'Hello' }), /reads the message when "npm run e2e" \(running for 5 s\) ends, or once it has run for 30 s/);
  p.say(said.toolResult('tu1'));
  await settled();
  t.mock.timers.tick(60_000);
  await settled();
  assert.deepEqual(p.asked, []);
});

test('busy Worker: a short command that goes on is moved once it is long', async (t) => {
  const { w, p } = await inCommand(t, 5_000);
  await workers.send(w.id, 'user', 'Hello');
  t.mock.timers.tick(24_000);
  await settled();
  assert.deepEqual(p.asked, []);
  t.mock.timers.tick(1_000);
  await settled();
  assert.deepEqual(p.asked, ['background tu1']);
});

test('busy Worker: a command that starts after the message, such as one waiting for approval, is moved once it has run long', async (t) => {
  const { w, p } = await inCommand(t, 0);
  p.say(said.toolResult('tu1'));
  p.say(said.tool('tu2', 'Bash', { command: 'npm test' }));
  await settled();
  t.mock.timers.tick(600_000);
  assert.match(await call('send_to_worker', { worker_id: w.id, message: 'Hello' }), /"npm test" \(not seen running yet\)/);
  assert.deepEqual(p.asked, []);
  p.say(running('b2', 'tu2'));
  await settled();
  t.mock.timers.tick(26_000);
  await settled();
  assert.deepEqual(p.asked, []);
  t.mock.timers.tick(1_000);
  await settled();
  assert.deepEqual(p.asked, ['background tu2']);
});

test('busy Worker: when Claude Code does not move the command, the answer says the message waits for it', async (t) => {
  const { w, p } = await inCommand(t, 180_000);
  for (const no of [false, new Error('Background tasks are disabled in this session.')]) {
    p.background = no;
    assert.match(await call('send_to_worker', { worker_id: w.id, message: 'Hello' }), /reads the message only when "npm run e2e" \(running for 3 min\) ends: the app could not move it/);
  }
});

test('busy Worker: a command that ends while it is asked to move is not said to be in the way', async (t) => {
  const { w, p } = await inCommand(t, 180_000);
  p.background = false;
  const answer = call('send_to_worker', { worker_id: w.id, message: 'Hello' });
  (workers.sessions.get(w.id) as unknown as { commands: Map<string, unknown> }).commands.clear();
  assert.equal(await answer, 'Sent.');
});

test('busy Worker: with no command running the answer stays short', async (t) => {
  const { w, p } = await inCommand(t, 60_000);
  p.say(said.toolResult('tu1'));
  p.say(said.tool('tu2', 'Bash', { command: 'npm start', run_in_background: true }));
  await settled();
  assert.equal(await call('send_to_worker', { worker_id: w.id, message: 'Hello' }), 'Sent.');
  assert.deepEqual(p.asked, []);
});

test('busy Worker: a session on an Ollama server keeps its command', async (t) => {
  const { w, s, p } = await inCommand(t, 60_000);
  Object.defineProperty(s, 'onOllama', { value: true });
  assert.equal(await call('send_to_worker', { worker_id: w.id, message: 'Hello' }), 'Sent.');
  assert.deepEqual(p.asked, []);
});

test('busy Worker: a Stop also stops the command that was moved', async (t) => {
  const { w, p } = await inCommand(t, 60_000);
  await workers.send(w.id, 'user', 'Hello');
  p.say(inBackground('b1'));
  p.say(said.toolResult('tu1'));
  await settled();
  assert.equal(await workers.stop(w.id, 'user'), 'interrupted');
  assert.deepEqual(p.asked, ['background tu1', 'stop b1', 'interrupt']);
});

test('busy Worker: a Stop right after the move does not miss the command', async (t) => {
  const { w, p } = await inCommand(t, 60_000);
  await workers.send(w.id, 'user', 'Hello');
  await workers.stop(w.id, 'user');
  assert.deepEqual(p.asked, ['background tu1', 'stop b1', 'interrupt']);
});

test('busy Worker: a Stop between turns and a pause stop its background commands before the process closes', async (t) => {
  const a = await inCommand(t, 60_000);
  a.p.say(inBackground('b1'));
  a.p.say(said.toolResult('tu1'));
  a.p.say(said.result('Waiting for the tests.'));
  await settled();
  assert.equal(a.s.busy, false);
  assert.equal(await workers.stop(a.w.id, 'user'), 'stopped');
  assert.deepEqual(a.p.asked, ['stop b1', 'close']);
  t.mock.timers.reset();
  const b = await inCommand(t, 60_000);
  b.p.say(inBackground('b1', 'b2'));
  await settled();
  await workers.pauseTask(b.x.id, 'user');
  assert.deepEqual(b.p.asked, ['stop b1', 'stop b2', 'interrupt', 'close']);
});
