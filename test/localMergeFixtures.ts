import { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { workers } from '../src/main/agents/workers';
import { AgentSession } from '../src/main/agents/session';
import { requestMerge } from '../src/main/mergeRequest';
import { runMergeQueue } from '../src/main/prmonitor';
import { startMergeNews } from '../src/main/taskMerged';
import { store } from '../src/main/store';
import type { Repo, Task, Worker } from '../src/shared/types';

// What the tests of a local-only repository's merge flow share (T-0601, audit T-0595): real git repositories and the
// app's own queue; no Claude Code process is started. Import it once per test file: it loads the store and clears it.
export const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-lmf-'));
process.on('exit', () => { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch { /* the OS temp cleanup takes it */ } });
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({
  home: path.join(tmp, 'home'), language: 'en', notifications: false, claudeRules: false, claudeMemory: false, selfReview: false,
  accounts: [{ id: 'acc', label: 'Test', kind: 'login', plan: 'team' }],
}));

/** What each Worker's session was sent, in order. */
export const sent = new Map<string, string[]>();
AgentSession.prototype.send = function (text: string) {
  sent.set(this.cfg.label, [...(sent.get(this.cfg.label) ?? []), text]);
  this.busy = true;
  this.ev.onStatus?.('busy', '');
};
AgentSession.prototype.setMode = async function (mode) { this.cfg.permissionMode = mode; };

// Loaded like the app, so a state write works: the queue writes the state before it moves the default branch.
store.load();
startMergeNews();
export const now = () => new Date().toISOString();
let n = 0;

/** A local-only repository `demo` with one file on main, and a Worker's worktree of it. */
export function fixture() {
  const root = fs.mkdtempSync(path.join(tmp, 'demo-'));
  const repo = path.join(root, 'repo');
  const wt = path.join(root, 'wt');
  fs.mkdirSync(repo);
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'user.name', 't');
  git(repo, 'config', 'user.email', 't@t');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'one\ntwo\nthree\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'init');
  git(repo, 'worktree', 'add', '-q', '--detach', wt, 'main');
  const wt2 = path.join(root, 'wt2');
  git(repo, 'worktree', 'add', '-q', '--detach', wt2, 'main');
  store.data.repos.push({ name: 'demo', url: repo, path: repo, description: '', defaultBranch: 'main', addedAt: now(), local: true } as Repo);
  const commitIn = (cwd: string, file: string, text: string, msg: string) => {
    fs.writeFileSync(path.join(cwd, file), text);
    git(cwd, 'add', '.');
    git(cwd, 'commit', '-q', '-m', msg);
  };
  return {
    repo, wt, wt2,
    /** A new branch in the Worker's worktree. */
    branch: (name: string, from = 'main') => git(wt, 'switch', '-q', '-c', name, from),
    /** A commit in the Worker's worktree, or on main by the user. */
    commit: (file: string, text: string) => commitIn(wt, file, text, `work on ${file}`),
    /** The default branch taken into the Worker's branch, with the one file in conflict as given. */
    take: (from: string, file: string, text: string) => {
      try { git(wt, 'merge', '-q', from); } catch { /* the conflict */ }
      commitIn(wt, file, text, `take ${from} in`);
    },
    onMain: (file: string, text: string) => commitIn(repo, file, text, `user edit of ${file}`),
    inRepo: (...args: string[]) => git(repo, ...args),
    /** A file as it is on main, null when it is not there. */
    show: (f: string) => { try { return git(repo, 'show', `main:${f}`); } catch { return null; } },
  };
}

export function addWorker(cwd: string): Worker {
  const w: Worker = {
    id: `W-${++n}`, title: 'Worker', model: 'claude-opus-5-5', accountId: null, sessionId: `sid-${n}`, cwd, repo: 'demo',
    status: 'idle', statusText: '', contextTokens: 0, taskIds: [], createdAt: now(), lastActiveAt: now(), knowledge: '',
  };
  store.data.workers.push(w);
  workers.ensureSession(w);
  return w;
}

export function addTask(w: Worker | null, over: Partial<Task> = {}): Task {
  const id = `T-${++n}`;
  const x: Task = {
    id, title: `Task ${n}`, prompt: 'Do it.', kind: 'code', repo: 'demo', workerId: w?.id ?? null, status: 'running',
    branch: `agent/${id.toLowerCase()}`, prUrl: null, prState: null, summary: null, files: [], createdAt: now(), updatedAt: now(), startedAt: now(),
    finishedAt: null, reviewSyncedAt: null, seenCommentIds: [], ...over,
  };
  store.data.tasks.push(x);
  w?.taskIds.push(x.id);
  return x;
}

/** The Worker's turn ends with its report. */
export function report(w: Worker, text = 'RESULT: Done') {
  const s = workers.sessions.get(w.id)! as AgentSession;
  s.busy = false;
  s.ev.onTurnEnd!({ text, isError: false, internal: false });
  s.ev.onStatus?.('idle', '');
}

export const last = (w: Worker) => sent.get(w.id)?.at(-1) ?? '';
export const queue = () => store.data.mergeQueue ?? [];
export const updates = () => store.data.pendingUpdates.join('\n');

/** Wait until `check` holds: the app looks at git in the background. */
export async function until(check: () => boolean, what: string) {
  for (let i = 0; i < 600; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`timed out: ${what}`);
}

/** Let the merge queue work until nothing is in line. */
export async function drain() {
  for (let i = 0; i < 300; i++) {
    await runMergeQueue();
    if (!queue().some((e) => !e.left)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail('the merge queue did not drain');
}

/** A task chained after another (after_task_id), on a Worker of its own in the same repository or on the one given. */
export function follower(g: ReturnType<typeof fixture>, dep: Task, over: Partial<Task> = {}, w = addWorker(g.wt2)): [Worker, Task] {
  return [w, addTask(w, { status: 'blocked', afterTaskId: dep.id, startedAt: null, ...over })];
}

/** Every look at git the app has started is over. */
export const looked = (dep: Task) => until(() => dep.toMerge !== undefined || !!dep.mergeCommit, 'git is asked what is left to merge');

/** The Worker's task: a commit on its branch, request_merge, and the report. */
export async function build(g: ReturnType<typeof fixture>, w: Worker, x: Task, file: string, text: string) {
  g.branch(x.branch!);
  g.commit(file, text);
  assert.match(await requestMerge(w, x), /^Queued for merge: 1 of 1/);
  report(w);
}

beforeEach(() => {
  workers.closeAll();
  workers.held.clear();
  Object.assign(store.data, { workers: [], tasks: [], chat: [], pendingUpdates: [], decisions: [], repos: [], mergeQueue: [], mergePolicy: [], notices: [] });
  sent.clear();
});
