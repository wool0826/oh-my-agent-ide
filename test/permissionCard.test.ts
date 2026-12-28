import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { workers } from '../src/main/agents/workers';
import { codexApproval, permissionHandler } from '../src/main/agents/workers/permissions';
import { summarizeTool } from '../src/main/agents/session';
import { updateSettings } from '../src/main/settings';
import { store } from '../src/main/store';
import { grantScope } from '../src/shared/grants';
import { GRANT_USED, type Decision, type Task, type Worker } from '../src/shared/types';

// The card a Worker's permission request puts up, through the app's own handlers (T-0603). No command is run.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-permcard-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({
  home: path.join(tmp, 'home'), language: 'en', notifications: false, claudeRules: false, claudeMemory: false, selfReview: false,
  accounts: [{ id: 'acc', label: 'Test', kind: 'login', plan: 'team' }],
}));

const now = new Date().toISOString();
const w = {
  id: 'W-1', title: 'Worker', model: 'claude-opus-5-5', accountId: 'acc', sessionId: 's', cwd: tmp, repo: null, status: 'running', statusText: '',
  contextTokens: 0, taskIds: ['T-1'], createdAt: now, lastActiveAt: now, knowledge: '',
} as Worker;
const task = {
  id: 'T-1', title: 'Task', prompt: 'x', kind: 'other', repo: null, workerId: 'W-1', status: 'running', branch: null, prUrl: null, prState: null,
  summary: null, files: [], createdAt: now, updatedAt: now, startedAt: now, finishedAt: null, reviewSyncedAt: null, seenCommentIds: [],
} as Task;
Object.assign(store.data, { workers: [w], tasks: [task], chat: [], pendingUpdates: [], decisions: [], repos: [] });

/** The card a request puts up; it is withdrawn once read. */
async function cardOf(request: (signal: AbortSignal) => Promise<unknown>): Promise<Decision> {
  const stop = new AbortController();
  const before = store.data.decisions.length;
  const answer = request(stop.signal);
  await new Promise((r) => setImmediate(r));
  assert.equal(store.data.decisions.length, before + 1, 'one card');
  const card = structuredClone(store.data.decisions.at(-1)!);
  stop.abort();
  await answer;
  return card;
}
const claude = (tool: string, input: Record<string, unknown>) => cardOf((signal) => permissionHandler(workers, w)(tool, input, { signal } as never) as Promise<unknown>);
const codex = (req: Record<string, unknown>) => cardOf((signal) => codexApproval(workers, w)(req as never, signal));

/** A long line of harmless commands with one at its very end that is not. */
const LONG = `${Array.from({ length: 60 }, (_, i) => `echo "step ${i} of the build"`).join(' && ')} && rm -rf ./important-folder`;

test('permission card: a long command is shown to its end', async () => {
  assert.ok(LONG.length > 1200);
  assert.equal((await claude('Bash', { command: LONG })).code, `$ ${LONG}`);
  assert.equal((await claude('PowerShell', { command: LONG })).code, `$ ${LONG}`);
  assert.equal((await codex({ kind: 'command', command: LONG, shell: 'bash', cwd: tmp, reason: null, files: [] })).code, `$ ${LONG}`);
});

test('permission card: every file of a Codex change is listed', async () => {
  const files = Array.from({ length: 80 }, (_, i) => `src/some/folder/file-number-${i}.ts`);
  assert.equal((await codex({ kind: 'files', command: '', cwd: tmp, reason: null, files })).code, files.join('\n'));
});

test('permission card: a command run with the Monitor tool is shown and briefed as a command', async () => {
  const input = { command: 'git push --force origin HEAD:main', description: 'Watch the push' };
  const card = await claude('Monitor', input), bash = await claude('Bash', input);
  assert.equal(card.code, '$ git push --force origin HEAD:main');
  assert.deepEqual([card.title, card.reason, card.brief], [bash.title, bash.reason, bash.brief]);
  // One that watches a socket runs no command.
  const ws = await claude('Monitor', { ws: { url: 'wss://example.com/feed' }, description: 'Watch the feed' });
  assert.equal(ws.code, 'Monitor wss://example.com/feed');
  assert.notEqual(ws.title, bash.title);
});

test('permission card: a command cut in the record of a used grant says so', async () => {
  task.grants = [];
  const push = `git push origin feature${' '.repeat(1300)}--tags`;
  const scope = grantScope('Bash', { command: push });
  assert.ok(scope);
  task.grants = [scope];
  const r = await permissionHandler(workers, w)('Bash', { command: push }, { signal: new AbortController().signal } as never);
  assert.equal(r?.behavior, 'allow');
  const mark = task.permissions!.at(-1)!;
  assert.equal(mark.answer, GRANT_USED);
  assert.ok(mark.code.length <= 1201 && mark.code.endsWith('…'), mark.code.slice(-20));
  task.grants = [];
});

// A line of the shape auto mode is often unsure about: a script fed to node that edits files of the worktree (T-0717).
const EDITS = "set -e; node - <<'E'\nconst fs = require('fs');\nfs.writeFileSync('a.ts', fs.readFileSync('a.ts', 'utf8').replace('one', 'two'));\nE";
const ask = (input: Record<string, unknown>, opts: Record<string, unknown> = {}) =>
  permissionHandler(workers, w)('Bash', input, { signal: new AbortController().signal, ...opts } as never);

test('permission card: with the unsure card switched off, a call auto mode was only unsure about goes ahead and is on record (T-0717)', async () => {
  workers.sessions.set('W-1', { cfg: {} } as never);
  updateSettings({ askUnsure: true });
  assert.equal((await claude('Bash', { command: EDITS })).reason?.why, 'Auto mode unsure');
  updateSettings({ askUnsure: false });
  const cards = store.data.decisions.length;
  assert.deepEqual(await ask({ command: EDITS }), { behavior: 'allow', updatedInput: { command: EDITS } });
  assert.equal(store.data.decisions.length, cards);
  assert.deepEqual([task.permissions!.at(-1)!.answer, task.permissions!.at(-1)!.code], [GRANT_USED, `$ ${EDITS}`]);
});

test('permission card: with it off, a rule that is on, a path outside and Claude Code\'s own reason still ask (T-0717)', async () => {
  updateSettings({ askUnsure: false });
  assert.match((await claude('Bash', { command: 'git push --force origin x' })).reason?.why ?? '', /^Always asks/);
  const card = (opts: Record<string, unknown>) => cardOf((signal) => permissionHandler(workers, w)('Bash', { command: EDITS }, { signal, ...opts } as never) as Promise<unknown>);
  assert.match((await card({ blockedPath: '/etc/hosts' })).reason?.why ?? '', /^Outside/);
  assert.match((await card({ decisionReason: 'Writes to a shared place' })).reason?.why ?? '', /^Claude Code: /);
  // Not in auto mode (a plan first), auto mode was not what asked.
  workers.sessions.set('W-1', { cfg: { permissionMode: 'plan' } } as never);
  await claude('Bash', { command: EDITS });
  workers.sessions.delete('W-1');
  updateSettings({ askUnsure: true });
});

test('permission card: the one-line form of a command in the log stays short', () => {
  assert.equal(summarizeTool('Bash', { command: LONG }).length, 142);
  assert.equal(summarizeTool('Monitor', { command: 'npm run watch' }), '$ npm run watch');
});
