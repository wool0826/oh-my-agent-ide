// Workers on an account that is removed in Settings (T-0604).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { accounts } from '../src/main/accounts';
import { workers } from '../src/main/agents/workers';
import { CodexSession } from '../src/main/agents/codexSession';
import { loadSettings } from '../src/main/settings';
import { store } from '../src/main/store';
import type { Task, Worker } from '../src/shared/types';
import { fakeProcesses, lastProc, procs, said } from './fixtures/sessionProc';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-removed-'));
process.env.OMA_DATA_DIR = tmp;
const none = { utilization: null, resetsAt: null };
const account = (id: string, label: string, provider = 'claude') => ({ id, label, kind: 'login', plan: 'team', provider, fiveHour: none, sevenDay: none });
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({
  home: path.join(tmp, 'home'), language: 'en', notifications: false, claudeRules: false, claudeMemory: false, selfReview: false,
  accounts: [account('a1', 'One'), account('a2', 'Two')],
}));
fakeProcesses();
const now = () => new Date().toISOString();
const tick = () => new Promise((r) => setTimeout(r, 10));
// As the app wires it (main/index.ts).
accounts.on('switchedOff', (id: string) => workers.accountOff(id));

let n = 0;
function atWork() {
  const w = { id: `W-${++n}`, title: 'Worker', model: 'claude-opus-5-5', accountId: 'a1', sessionId: `sid-${n}`, cwd: tmp, repo: null, status: 'running', statusText: '', contextTokens: 0, taskIds: [`T-${n}`], createdAt: now(), lastActiveAt: now(), knowledge: '' } as unknown as Worker;
  const x = { id: `T-${n}`, title: `Task ${n}`, prompt: 'Do it.', kind: 'other', repo: null, workerId: w.id, status: 'running', branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: now(), updatedAt: now(), startedAt: now(), finishedAt: null } as unknown as Task;
  store.data.workers.push(w);
  store.data.tasks.push(x);
  workers.ensureSession(w)!.send('Go on.');
  return { w, x };
}
const logOf = async (w: Worker) => (await store.readLog(w.id, undefined, 10)).items.map((i) => i.text);

beforeEach(() => {
  workers.closeAll();
  procs.length = 0;
  Object.assign(store.data, { workers: [], tasks: [], chat: [], pendingUpdates: [], decisions: [] });
  loadSettings().accounts = [account('a1', 'One'), account('a2', 'Two')] as never;
});

test('account removed: a Worker in a turn on it is interrupted and goes on under another account', async () => {
  const { w, x } = atWork();
  await tick();
  assert.equal(lastProc().account, 'a1');
  accounts.remove('a1');
  assert.deepEqual(procs[0].asked, ['interrupt']);
  lastProc().say(said.result('', { subtype: 'error_during_execution', is_error: true, terminal_reason: 'aborted_streaming' }));
  await tick();
  assert.equal(procs.length, 2);
  assert.equal(lastProc().account, 'a2');
  assert.match(lastProc().got[0], /Continue the work/);
  assert.equal(x.status, 'running');
  assert.ok((await logOf(w)).includes('Account One → Two · switched off'));
});

test('account removed: a Worker between turns takes its next message on another account', async () => {
  const { w } = atWork();
  await tick();
  lastProc().say(said.text('BLOCKED: Which one?'));
  lastProc().say(said.result('BLOCKED: Which one?'));
  await tick();
  accounts.remove('a1');
  assert.equal(procs.length, 1);
  await workers.send(w.id, 'user', 'The first.');
  await tick();
  assert.equal(procs.length, 2);
  assert.equal(lastProc().account, 'a2');
  assert.match(lastProc().got[0], /The first\./);
});

test('account removed: with no other account the work waits instead of going on there', async () => {
  loadSettings().accounts = [account('a1', 'One')] as never;
  const { w, x } = atWork();
  await tick();
  accounts.remove('a1');
  lastProc().say(said.result('', { subtype: 'error_during_execution', is_error: true, terminal_reason: 'aborted_streaming' }));
  await tick();
  assert.equal(procs.length, 1);
  assert.deepEqual([x.status, x.queueReason], ['queued', 'limit']);
  assert.equal(w.statusText, 'Waits for an account to be added');
  assert.ok((await logOf(w)).includes('Paused: no account is left. Continues when one is added in Settings.'));
});

test('account removed: a turn whose process dies before it is interrupted leaves no move for the next one', async () => {
  const { w } = atWork();
  await tick();
  accounts.remove('a1');
  lastProc().end();
  await tick();
  await workers.send(w.id, 'user', 'Go on.');
  await tick();
  assert.equal(lastProc().account, 'a2');
  const before = procs.length;
  lastProc().say(said.result('Something else failed', { subtype: 'error_during_execution', is_error: true }));
  await tick();
  assert.equal(procs.length, before);
});

test('account removed: a Codex thread waits for the ChatGPT account and goes on when it is added again', () => {
  loadSettings().accounts = [account('c1', 'ChatGPT', 'chatgpt')] as never;
  const seen: (string | null)[] = [];
  const link = { request: async () => ({}) as never, subscribe: () => () => {} };
  const s = new CodexSession({ label: 'W', model: 'gpt-test', cwd: tmp, instructions: '', accountId: 'c1', resume: 'th' }, { onAccount: (id) => seen.push(id) }, link);
  assert.equal(s.ready(), true);
  accounts.remove('c1');
  assert.equal(s.ready(), false);
  loadSettings().accounts = [account('c2', 'ChatGPT', 'chatgpt')] as never;
  assert.equal(s.ready(), true);
  assert.deepEqual([s.accountId, seen], ['c2', ['c2']]);
});
