import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { workers } from '../src/main/agents/workers';
import { AgentSession } from '../src/main/agents/session';
import { requestMerge } from '../src/main/mergeRequest';
import { runMergeQueue } from '../src/main/prmonitor';
import { store } from '../src/main/store';
import type { Repo, Task, Worker } from '../src/shared/types';

// The merge flow of a local-only repository from the Worker's turn to the default branch (T-0601, audit T-0595): real
// git repositories and the app's own queue; no Claude Code process is started.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-lmf-'));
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

// Loaded like the app, so a state write works: the queue writes the state before it moves the default branch.
store.load();
const now = () => new Date().toISOString();
let n = 0;

/** A local-only repository `demo` with one file on main, and a Worker's worktree of it. */
function fixture() {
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
  store.data.repos.push({ name: 'demo', url: repo, path: repo, description: '', defaultBranch: 'main', addedAt: now(), local: true } as Repo);
  const commitIn = (cwd: string, file: string, text: string, msg: string) => {
    fs.writeFileSync(path.join(cwd, file), text);
    git(cwd, 'add', '.');
    git(cwd, 'commit', '-q', '-m', msg);
  };
  return {
    repo, wt,
    /** A new branch in the Worker's worktree. */
    branch: (name: string, from = 'main') => git(wt, 'switch', '-q', '-c', name, from),
    /** A commit in the Worker's worktree, or on main by the user. */
    commit: (file: string, text: string) => commitIn(wt, file, text, `work on ${file}`),
    onMain: (file: string, text: string) => commitIn(repo, file, text, `user edit of ${file}`),
    inRepo: (...args: string[]) => git(repo, ...args),
    /** A file as it is on main, null when it is not there. */
    show: (f: string) => { try { return git(repo, 'show', `main:${f}`); } catch { return null; } },
  };
}

function addWorker(cwd: string): Worker {
  const w: Worker = {
    id: `W-${++n}`, title: 'Worker', model: 'claude-opus-5-5', accountId: null, sessionId: `sid-${n}`, cwd, repo: 'demo',
    status: 'idle', statusText: '', contextTokens: 0, taskIds: [], createdAt: now(), lastActiveAt: now(), knowledge: '',
  };
  store.data.workers.push(w);
  workers.ensureSession(w);
  return w;
}

function addTask(w: Worker | null, over: Partial<Task> = {}): Task {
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
function report(w: Worker, text = 'RESULT: Done') {
  const s = workers.sessions.get(w.id)! as AgentSession;
  s.busy = false;
  s.ev.onTurnEnd!({ text, isError: false, internal: false });
  s.ev.onStatus?.('idle', '');
}

const last = (w: Worker) => sent.get(w.id)?.at(-1) ?? '';
const queue = () => store.data.mergeQueue ?? [];
const updates = () => store.data.pendingUpdates.join('\n');

/** Wait until `check` holds: the app looks at git in the background. */
async function until(check: () => boolean, what: string) {
  for (let i = 0; i < 600; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(`timed out: ${what}`);
}

/** Let the merge queue work until nothing is in line. */
async function drain() {
  for (let i = 0; i < 300; i++) {
    await runMergeQueue();
    if (!queue().some((e) => !e.left)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail('the merge queue did not drain');
}

/** The Worker's task: a commit on its branch, request_merge, and the report. */
async function build(g: ReturnType<typeof fixture>, w: Worker, x: Task, file: string, text: string) {
  g.branch(x.branch!);
  g.commit(file, text);
  assert.match(await requestMerge(w, x), /^Queued for merge: 1 of 1/);
  report(w);
}

beforeEach(() => {
  workers.closeAll();
  workers.held.clear();
  workers.feedback.clear();
  Object.assign(store.data, { workers: [], tasks: [], chat: [], pendingUpdates: [], decisions: [], repos: [], mergeQueue: [] });
  sent.clear();
});

test('localMergeFlow: instructions after the merge open a follow-up on a new branch, and its commits reach main', async () => {
  const g = fixture();
  const w = addWorker(g.wt);
  const x = addTask(w);
  await build(g, w, x, 'b.txt', 'first\n');
  await drain();
  assert.ok(x.mergeCommit);

  await workers.send(w.id, 'user', 'Also add c.txt.');
  assert.equal(x.status, 'done', 'the merged task is not opened again');
  assert.match(last(w), new RegExp(`${x.id} is finished \\(its branch is merged into main\\)\\. .*new branch from main, not on ${x.branch}\\.$`));
  g.branch('feature/c');
  g.commit('c.txt', 'second\n');
  (workers.sessions.get(w.id)! as AgentSession).ev.onTool?.('Bash', '$ git commit -m c');
  const next = workers.currentTask(w)!;
  assert.equal(next.parentId, x.id);
  await until(() => next.branch === 'feature/c', 'the follow-up takes the branch checked out');
  assert.match(await requestMerge(w, next), /^Queued for merge: 1 of 1/);
  report(w);
  await drain();
  assert.ok(next.mergeCommit);
  assert.equal(g.show('c.txt'), 'second');
});

test('localMergeFlow: request_merge on a task that was merged already is refused with why', async () => {
  const g = fixture();
  const w = addWorker(g.wt);
  const x = addTask(w);
  await build(g, w, x, 'b.txt', 'first\n');
  await drain();
  // A task opened again by an older version of the app.
  x.status = 'running';
  g.commit('c.txt', 'second\n');
  assert.match(await requestMerge(w, x), new RegExp(`^Refused: ${x.id} was merged into main already \\(${x.mergeCommit!.slice(0, 8)}\\)`));
  assert.deepEqual(queue(), []);
});

test('localMergeFlow: a conflict handed back while the Worker is on another task reaches it once that one ends', async () => {
  const g = fixture();
  const w = addWorker(g.wt);
  const x = addTask(w);
  await build(g, w, x, 'a.txt', 'one\nTWO\nthree\n');
  g.onMain('a.txt', 'one\n2\nthree\n');
  const other = addTask(w, { kind: 'other', repo: null, branch: null });
  await drain();
  assert.equal(queue()[0]?.left?.why, 'conflict');
  assert.doesNotMatch(last(w), /conflicts with main/, 'not while it is on the other task');
  report(w);
  assert.equal(other.status, 'done');
  assert.match(last(w), /conflicts with main/);
  assert.equal(x.status, 'running');
});

test('localMergeFlow: a branch whose changes are on main already leaves the queue as nothing to merge, not as failed tests', async () => {
  const g = fixture();
  const w = addWorker(g.wt);
  const x = addTask(w);
  await build(g, w, x, 'b.txt', 'first\n');
  // The user made the same change on main in another commit.
  g.onMain('b.txt', 'first\n');
  await drain();
  assert.deepEqual(queue(), []);
  assert.match(updates(), new RegExp(`${x.id} ".*" left the merge queue: there is nothing to merge, the changes of ${x.branch} are on main of demo already\\.`));
  assert.doesNotMatch(updates(), /tests/);
});
