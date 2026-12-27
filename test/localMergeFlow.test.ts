import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTask } from '../src/main/agents/dispatcher/tasks';
import { workers } from '../src/main/agents/workers';
import { setNoticeFacts } from '../src/main/agents/workers/notices';
import { AgentSession } from '../src/main/agents/session';
import { requestMerge } from '../src/main/mergeRequest';
import { buildOnly, setMergeChecks } from '../src/main/ciGate';
import { checkLocalMerges } from '../src/main/localMerges';
import { answerHoldCard, queueMerge, runMergeQueue, unqueueMerge } from '../src/main/prmonitor';
import { answer } from '../src/main/decisions';
import { automations } from '../src/main/automations';
import { noticeFacts } from '../src/main/noticeCheck';
import { startMergeNews } from '../src/main/taskMerged';
import { outbox } from '../src/main/remote/bridge';
import { store } from '../src/main/store';
import { pickMessage } from '../src/shared/compare';
import type { RemoteNews } from '../src/shared/remoteNotice';
import type { Decision, Repo, Task, Worker } from '../src/shared/types';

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
startMergeNews();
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

/** A task chained after another (after_task_id), on a Worker of its own in the same repository or on the one given. */
function follower(g: ReturnType<typeof fixture>, dep: Task, over: Partial<Task> = {}, w = addWorker(g.wt2)): [Worker, Task] {
  return [w, addTask(w, { status: 'blocked', afterTaskId: dep.id, startedAt: null, ...over })];
}

/** Every look at git the app has started is over. */
const looked = (dep: Task) => until(() => dep.toMerge !== undefined || !!dep.mergeCommit, 'git is asked what is left to merge');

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
  Object.assign(store.data, { workers: [], tasks: [], chat: [], pendingUpdates: [], decisions: [], repos: [], mergeQueue: [], mergePolicy: [], notices: [] });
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

test('localMergeFlow: the result of a task in the merge queue does not say to merge the branch by hand', async () => {
  const g = fixture();
  const w = addWorker(g.wt);
  const x = addTask(w);
  await build(g, w, x, 'b.txt', 'first\n');
  assert.equal(x.summary, `Done The work is on branch ${x.branch}; the merge queue merges it into main.`);
  assert.doesNotMatch(updates(), /git merge/);
  // Without request_merge the merge is the user's.
  const y = addTask(w);
  g.branch(y.branch!);
  g.commit('c.txt', 'second\n');
  report(w);
  assert.match(y.summary!, new RegExp(`merge it with \`git merge ${y.branch}\` on main\\.$`));
});

test('localMergeFlow: the picked one of two attempts asks for the merge and reaches main', async () => {
  const g = fixture();
  const w = addWorker(g.wt);
  const x = addTask(w, { compare: { group: 'c1', picked: null } });
  g.branch(x.branch!);
  g.commit('b.txt', 'first\n');
  report(w);
  assert.equal(x.status, 'done');
  // What compare:pick sends (src/main/ipc/workers.ts).
  await workers.send(w.id, 'user', pickMessage(true));
  assert.equal(workers.currentTask(w), x, 'the same task goes on');
  assert.match(last(w), /call request_merge/);
  assert.match(await requestMerge(w, x), /^Queued for merge: 1 of 1/);
  report(w);
  await drain();
  assert.ok(x.mergeCommit);
  assert.equal(g.show('b.txt'), 'first');
});

// Bug 2: a chain in a local-only repository waits for the merge, as one on a PR does.

test('localMergeFlow: a chained task waits while the one before it is in the merge queue, and starts on its merge', async () => {
  const g = fixture();
  const w = addWorker(g.wt);
  const x = addTask(w);
  const [w2, y] = follower(g, x);
  await build(g, w, x, 'b.txt', 'first\n');
  assert.equal(x.status, 'done');
  await looked(x);
  assert.equal(y.status, 'blocked');
  assert.doesNotMatch(updates(), /Waiting for its merge/, 'the queue is merging it: nothing to tell');
  await drain();
  await until(() => y.status === 'running', 'the merge starts the next task');
  assert.ok(x.mergeCommit);
  assert.equal(g.show('b.txt'), 'first');
  assert.match(last(w2), new RegExp(`This task builds on ${x.id} "Task \\d+", which has been merged into main \\(${x.mergeCommit!.slice(0, 8)}\\)\\.`));
  assert.doesNotMatch(last(w2), /start your branch from it/);
});

test('localMergeFlow: a chained task goes on waiting when the merge queue hands the work back, and starts once the fix is merged', async () => {
  const g = fixture();
  const w = addWorker(g.wt);
  const x = addTask(w);
  const [, y] = follower(g, x, {}, w);
  await build(g, w, x, 'a.txt', 'one\nTWO\nthree\n');
  g.onMain('a.txt', 'one\n2\nthree\n');
  await drain();
  assert.equal(queue()[0]?.left?.why, 'conflict');
  assert.match(last(w), /conflicts with main/);
  assert.equal(x.status, 'running', 'its Worker has the conflict');
  assert.equal(y.status, 'blocked');
  // The fix: main taken into the branch, the conflict resolved.
  g.take('main', 'a.txt', 'one\nTWO and 2\nthree\n');
  assert.match(await requestMerge(w, x), /^Queued for merge/);
  report(w);
  await drain();
  await until(() => y.status === 'running', 'the merge of the fix starts the next task');
  assert.equal(g.show('a.txt'), 'one\nTWO and 2\nthree');
  // It starts from main, so its change of the same line merges.
  await build(g, w, y, 'a.txt', 'one\nnext\nthree\n');
  await drain();
  assert.ok(y.mergeCommit);
  assert.equal(g.show('a.txt'), 'one\nnext\nthree');
});

test('localMergeFlow: a fix of handed-back work that fails leaves the chained task waiting, not cancelled', async () => {
  const g = fixture();
  const w = addWorker(g.wt);
  const x = addTask(w);
  const [, y] = follower(g, x);
  await build(g, w, x, 'a.txt', 'one\nTWO\nthree\n');
  g.onMain('a.txt', 'one\n2\nthree\n');
  await drain();
  assert.equal(x.status, 'running');
  const s = workers.sessions.get(w.id)! as AgentSession;
  s.busy = false;
  s.ev.onTurnEnd!({ text: 'API Error: 500', isError: true, internal: false });
  await until(() => x.status === 'failed', 'the fix fails');
  assert.equal(y.status, 'blocked');
  // The user merges the branch by hand after all.
  g.inRepo('merge', '-q', '--no-edit', '-X', 'theirs', x.branch!);
  await until(() => { workers.recheckLocalWaits(); return y.status === 'running'; }, 'that merge starts the next task');
});

test('localMergeFlow: a task chained while handed-back work is being fixed goes on waiting when that fix fails', async () => {
  const g = fixture();
  const w = addWorker(g.wt);
  const x = addTask(w);
  // Nobody waits when it finishes, so git was not asked what is left to merge.
  await build(g, w, x, 'a.txt', 'one\nTWO\nthree\n');
  g.onMain('a.txt', 'one\n2\nthree\n');
  await drain();
  assert.deepEqual([x.status, x.toMerge], ['running', undefined]);
  const [, y] = follower(g, x);
  const s = workers.sessions.get(w.id)! as AgentSession;
  s.busy = false;
  s.ev.onTurnEnd!({ text: 'API Error: 500', isError: true, internal: false });
  await until(() => x.status === 'failed' && x.toMerge !== undefined, 'the fix fails and git is asked');
  assert.equal(y.status, 'blocked');
  assert.match(updates(), new RegExp(`${x.id} "Task \\d+" failed after it had finished once, and its branch ${x.branch} is not merged into main yet\\. Waiting for its merge`));
});

test('localMergeFlow: taking the branch out of the merge queue leaves the chained task waiting and tells the Dispatcher; it can be released', async () => {
  const g = fixture();
  const w = addWorker(g.wt);
  const x = addTask(w);
  const [w2, y] = follower(g, x);
  await build(g, w, x, 'b.txt', 'first\n');
  await looked(x);
  assert.match((workers.startUnmerged(y.id) as { error: string }).error, new RegExp(`${x.id} is in the merge queue`));
  unqueueMerge(x.id);
  assert.deepEqual(queue(), []);
  assert.match(updates(), new RegExp(`The user took ${x.id} "Task \\d+" \\(${x.branch}\\) out of the merge queue; it is not merged\\. Waiting for its merge \\(after_task_id\\): ${y.id} .*start_task`));
  workers.recheckLocalWaits();
  workers.fillSlots();
  assert.equal(y.status, 'blocked');
  // The user says to start it without that merge.
  assert.deepEqual(workers.startUnmerged(y.id), { task: y, dep: x });
  assert.equal(y.status, 'running');
  assert.equal(y.afterTaskId, null);
  assert.doesNotMatch(last(w2), new RegExp(x.id), 'it is not told to build on work it does not have');
  assert.equal(g.show('b.txt'), null);
});

test('localMergeFlow: work finished without a merge request keeps the chained task waiting, and the Dispatcher hears it once', async () => {
  const g = fixture();
  const w = addWorker(g.wt);
  const x = addTask(w);
  const [, y] = follower(g, x);
  g.branch(x.branch!);
  g.commit('b.txt', 'first\n');
  report(w);
  await looked(x);
  assert.equal(y.status, 'blocked');
  const told = () => updates().split(`its branch ${x.branch} is not merged into main yet`).length - 1;
  assert.equal(told(), 1);
  workers.recheckLocalWaits();
  // The user merges it by hand.
  g.inRepo('merge', '-q', '--squash', x.branch!);
  g.inRepo('commit', '-q', '-m', 'merged by hand');
  await until(() => { workers.recheckLocalWaits(); return y.status === 'running'; }, 'a merge by hand starts the next task');
  assert.ok(x.mergeCommit, 'and it is recorded as merged');
  assert.equal(told(), 1);
});

test('localMergeFlow: a task that finished with nothing to merge lets the chained one start', async () => {
  const g = fixture();
  const w = addWorker(g.wt);
  // It only looked at the code: no branch was made.
  const x = addTask(w);
  const [w2, y] = follower(g, x);
  report(w, 'RESULT: Nothing to change');
  await until(() => y.status === 'running', 'the next task starts');
  assert.equal(x.toMerge, false);
  assert.match(last(w2), new RegExp(`This task waited for ${x.id} "Task \\d+", which finished with nothing to merge`));
});

test('localMergeFlow: a chain an older version left in its state waits for the merge after the update, and starts on it', async () => {
  const g = fixture();
  const w = addWorker(g.wt);
  const x = addTask(w, { status: 'done', finishedAt: now() });
  g.branch(x.branch!);
  g.commit('b.txt', 'first\n');
  // Let go too early, but still in line for a slot; and one waiting on work whose merge the older version did not follow.
  const [, early] = follower(g, x, { status: 'queued', queueReason: 'slot' });
  const [, waiting] = follower(g, x);
  workers.resumeAfterRestart();
  await looked(x);
  assert.deepEqual([early.status, waiting.status], ['blocked', 'blocked']);
  await checkLocalMerges(true);
  g.inRepo('merge', '-q', '--no-ff', '--no-edit', x.branch!);
  await until(() => { workers.recheckLocalWaits(); return early.status === 'running' && waiting.status === 'running'; }, 'the merge starts both');
});

test('localMergeFlow: a chain an older version left waiting on work already merged starts after the update', async () => {
  const g = fixture();
  const w = addWorker(g.wt);
  const x = addTask(w, { status: 'done', finishedAt: now(), mergeCommit: 'fcea9bcf1e128d96', mergedAt: now() });
  const [, y] = follower(g, x);
  workers.resumeAfterRestart();
  await until(() => y.status === 'running', 'nothing is left to wait for');
});

test('localMergeFlow: a new task may be chained after finished work that is not merged yet', async () => {
  const g = fixture();
  const w = addWorker(g.wt);
  const x = addTask(w);
  g.branch(x.branch!);
  g.commit('b.txt', 'first\n');
  report(w);
  const { task: y } = await createTask({ title: 'Next', prompt: 'Do it.', kind: 'code', repo: 'demo', after_task_id: x.id, hold: true });
  assert.deepEqual([y.status, y.afterTaskId], ['blocked', x.id]);
  // With nothing to merge there is nothing to wait for.
  const z = addTask(addWorker(g.wt2), { status: 'done', finishedAt: now() });
  await assert.rejects(createTask({ title: 'Next', prompt: 'Do it.', kind: 'code', repo: 'demo', after_task_id: z.id, hold: true }), /nothing to wait for/);
});

/** What a merge set off: its chat lines, the phone's notices and the "on merge" automation's runs. */
function listen() {
  const phone: RemoteNews[] = [];
  const auto: string[] = [];
  const was = outbox.tell;
  outbox.tell = (n) => { if (n.type === 'pr') phone.push(n); return true; };
  store.data.automations = [];
  automations.start((text) => { auto.push(text); });
  automations.add({ prompt: 'Look at it', trigger: { kind: 'merged' } });
  return {
    phone, auto,
    chat: () => store.data.chat.filter((c) => c.ev?.k === 'merged').map((c) => c.text),
    count: () => [store.data.chat.filter((c) => c.ev?.k === 'merged').length, phone.length, auto.length],
    end: () => { outbox.tell = was; automations.stop(); store.data.automations = []; },
  };
}

/** Two tasks in progress that change the same screen, as told when it was found (T-0427). */
const overlaps = (a: Task, b: Task) => {
  a.uiOverlaps = [{ taskId: b.id, parts: ['screen:chat'] }];
  b.uiOverlaps = [{ taskId: a.id, parts: ['screen:chat'] }];
  b.changedFiles = ['src/renderer/ui/chat.ts'];
};

test('localMergeFlow: a merge by the queue gives the notice, runs the automation and tells the overlapping task, once', async () => {
  const g = fixture();
  const w = addWorker(g.wt);
  const x = addTask(w);
  const w2 = addWorker(g.wt2);
  const later = addTask(w2);
  overlaps(x, later);
  const heard = listen();
  try {
    await build(g, w, x, 'b.txt', 'first\n');
    await drain();
    assert.deepEqual(heard.chat(), [`${x.title}: merged into main`]);
    assert.deepEqual(heard.count(), [1, 1, 1]);
    assert.match(heard.auto[0], new RegExp(`Branch ${x.branch} \\("${x.title}"\\) was merged without a PR as commit ${x.mergeCommit!.slice(0, 8)}`));
    assert.match(updates(), new RegExp(`${x.id} "${x.title}" was squash-merged into main of demo by the merge queue`));
    assert.match(last(w2), new RegExp(`\\[Overlap\\] The branch of ${x.id} was merged`));
    assert.doesNotMatch(last(w2), /\bPR\b|push/);
    // Looked for again, by the queue and by hand: told already.
    const told = sent.get(w2.id)!.length;
    await runMergeQueue();
    await checkLocalMerges(true);
    assert.deepEqual([...heard.count(), sent.get(w2.id)!.length], [1, 1, 1, told]);
  } finally { heard.end(); }
});

test('localMergeFlow: a merge by hand is told like one by the queue, once for two tasks on one branch', async () => {
  const g = fixture();
  const w = addWorker(g.wt);
  const x = addTask(w, { status: 'done', finishedAt: now() });
  const again = addTask(w, { status: 'done', finishedAt: now(), branch: x.branch });
  g.branch(x.branch!);
  g.commit('b.txt', 'first\n');
  const heard = listen();
  try {
    await checkLocalMerges(true);
    assert.deepEqual(heard.count(), [0, 0, 0]);
    g.inRepo('merge', '-q', '--squash', x.branch!);
    g.inRepo('commit', '-q', '-m', 'By hand');
    await checkLocalMerges(true);
    assert.ok(x.mergeCommit && x.mergeCommit === again.mergeCommit);
    assert.deepEqual(heard.count(), [1, 1, 1]);
    assert.match(updates(), new RegExp(`${x.id} "${x.title}" \\(also recorded by ${again.id}\\) was merged into main of demo by hand`));
    // A third task on that branch finishes later: its merge is that one.
    const third = addTask(w, { status: 'done', finishedAt: now(), branch: x.branch });
    await checkLocalMerges(true);
    assert.equal(third.mergeCommit, x.mergeCommit);
    assert.deepEqual(heard.count(), [1, 1, 1]);
  } finally { heard.end(); }
});

test('localMergeFlow: a merge made before the update is recorded without any news, and what waits for it starts', async () => {
  const g = fixture();
  const w = addWorker(g.wt);
  const x = addTask(w, { status: 'done', finishedAt: now() });
  g.branch(x.branch!);
  g.commit('b.txt', 'first\n');
  g.inRepo('merge', '-q', '--squash', x.branch!);
  g.inRepo('commit', '-q', '-m', 'By hand');
  const [w2, later] = [addWorker(g.wt2), addTask(null)];
  overlaps(x, later);
  const [, y] = follower(g, x, {}, w2);
  const heard = listen();
  const from = store.data.mergeNewsFrom;
  store.data.mergeNewsFrom = new Date(Date.now() + 60_000).toISOString();
  try {
    await checkLocalMerges(true);
    assert.ok(x.mergeCommit);
    assert.deepEqual(heard.count(), [0, 0, 0]);
    assert.doesNotMatch(updates(), /by hand|Overlap|was merged/);
    await until(() => y.status === 'running', 'the waiting task starts');
  } finally { heard.end(); store.data.mergeNewsFrom = from; }
});

/** git keeps whole seconds: a task made in the second of its merge would read as made after it. */
const before = new Date(Date.now() - 60_000).toISOString();

/** As the app that stopped in the middle left it: main has the queue's squash commit, the task does not know it. */
function cutMerge(g: ReturnType<typeof fixture>, x: Task) {
  g.branch(x.branch!);
  g.commit('b.txt', 'first\n');
  g.inRepo('merge', '-q', '--squash', x.branch!);
  g.inRepo('commit', '-q', '-m', `${x.title}\n\nTask: ${x.id}`);
  const commit = g.inRepo('rev-parse', 'main');
  store.data.mergeQueue = [{ taskId: x.id, prUrl: '', branch: x.branch!, repo: 'demo', requested: true, phase: 'merging', since: now(), moving: { commit, at: new Date(Date.now() - 86_400_000).toISOString() } }];
  return commit;
}

test('localMergeFlow: a merge cut by a restart is told once at the next start, as the queue\'s, and not again after another', async () => {
  for (const first of ['queue', 'look'] as const) {
    store.data.chat = [];
    store.data.repos = [];
    store.data.pendingUpdates = [];
    const g = fixture();
    const x = addTask(addWorker(g.wt), { status: 'done', finishedAt: now(), createdAt: before });
    const heard = listen();
    try {
      const commit = cutMerge(g, x);
      // Whichever of the two comes to it first.
      if (first === 'queue') await drain(); else await checkLocalMerges(true);
      assert.equal(x.mergeCommit, commit);
      assert.deepEqual(heard.count(), [1, 1, 1], first);
      assert.match(updates(), /by the merge queue/);
      // On disk with the news already: the app stopped right here knows it told of it.
      const id = x.id;
      store.load();
      assert.equal(store.task(id)?.mergeCommit, commit);
      assert.equal(heard.chat().length, 1);
      await drain();
      await checkLocalMerges(true);
      assert.deepEqual(heard.count(), [1, 1, 1], `${first}, after a restart`);
    } finally { heard.end(); }
  }
});

test('localMergeFlow: a merge an older version was cut in the middle of is recorded without any news', async () => {
  const g = fixture();
  const x = addTask(addWorker(g.wt), { status: 'done', finishedAt: now(), createdAt: before });
  const heard = listen();
  const from = store.data.mergeNewsFrom;
  try {
    const commit = cutMerge(g, x);
    store.data.mergeNewsFrom = new Date(Date.now() + 60_000).toISOString();
    await drain();
    assert.equal(x.mergeCommit, commit);
    assert.deepEqual(heard.count(), [0, 0, 0]);
  } finally { heard.end(); store.data.mergeNewsFrom = from; }
});

test('localMergeFlow: a local branch merged already, or still worked on, is not put in the queue', () => {
  const g = fixture();
  const w = addWorker(g.wt);
  const merged = addTask(w, { status: 'done', mergeCommit: 'abc' });
  const running = addTask(w);
  for (const x of [merged, running]) assert.throws(() => queueMerge([x.id]), /The branch is merged already, or a Worker is at work on it/);
  assert.deepEqual(queue(), []);
});

test('localMergeFlow: build only merges past a failing npm test, also after a restart, and full holds it again (T-0659)', async () => {
  const g = fixture();
  g.onMain('package.json', JSON.stringify({ scripts: { test: 'node -e "process.exit(1)"', build: 'node -e "process.exit(0)"' } }));
  const w = addWorker(g.wt);
  const x = addTask(w);
  await build(g, w, x, 'b.txt', 'first\n');
  await drain();
  assert.equal(queue()[0]?.left?.why, 'tests', 'by default the tests hold it');
  assert.equal(g.show('b.txt'), null);

  // The policy is in the saved state, so a restarted app reads it back.
  setMergeChecks('build', null, 'dispatcher');
  store.flush();
  store.load();
  assert.equal(buildOnly('demo'), true);

  // Put back from its row.
  store.task(x.id)!.status = 'done';
  queueMerge([x.id]);
  await drain();
  assert.equal(g.show('b.txt'), 'first', 'the entry that left on the tests goes through');
  assert.match(updates(), /was merged; its tests, e2e files and screens were not checked on what merged \(the merge policy is build only\)/);

  setMergeChecks('full', null, 'dispatcher');
  assert.equal(buildOnly('demo'), false);
  assert.deepEqual(store.data.mergePolicy, []);
});

/** Main gets an `npm test` that writes a line per run and then does what `RUNS` says for that run: 'hang', 'fail' or 'pass'. */
function withTests(g: ReturnType<typeof fixture>, runs: string[]) {
  const log = path.join(path.dirname(g.repo), 'runs.log');
  fs.writeFileSync(path.join(g.repo, 'run.mjs'), [
    'import fs from "node:fs";',
    `const log = ${JSON.stringify(log)}, runs = ${JSON.stringify(runs)};`,
    'fs.appendFileSync(log, "run\\n");',
    'const what = runs[fs.readFileSync(log, "utf8").trim().split("\\n").length - 1] ?? "pass";',
    'if (what === "hang") { console.log("test/slow.test.mjs still running"); setInterval(() => {}, 1000); }',
    'else if (what === "fail") { console.log("boom"); process.exitCode = 1; }',
  ].join('\n'));
  g.onMain('package.json', JSON.stringify({ scripts: { test: 'node run.mjs' } }));
  return () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').length : 0);
}

/** Every command of the queue's checks ends after a few seconds. */
async function shortLimit(body: () => Promise<void>) {
  process.env.OMA_CHECK_LIMIT_MS = '4000';
  try { await body(); } finally { delete process.env.OMA_CHECK_LIMIT_MS; }
}
const cards = () => store.data.decisions.filter((d) => d.mergeHold && d.status === 'pending');
/** The user answers a hold card, as src/main/ipc/decisions.ts carries it out. */
const press = (d: Decision, label: string) => { answer(d.id, label); return answerHoldCard(d, label); };

test('localMergeFlow: a test run over its time limit is tried once more, and the merge goes through when that one passes', () => shortLimit(async () => {
  const g = fixture();
  const runs = withTests(g, ['hang', 'pass']);
  const w = addWorker(g.wt);
  const x = addTask(w);
  await build(g, w, x, 'b.txt', 'first\n');
  await drain();
  assert.equal(runs(), 2);
  assert.ok(x.mergeCommit);
  assert.deepEqual(cards(), []);
  assert.doesNotMatch(updates(), /left the merge queue/);
}));

test('localMergeFlow: after the second run over the limit a card names what stopped, and "try again" runs it again', () => shortLimit(async () => {
  const g = fixture();
  const runs = withTests(g, ['hang', 'hang', 'pass']);
  const w = addWorker(g.wt);
  const x = addTask(w);
  await build(g, w, x, 'b.txt', 'first\n');
  await drain();
  assert.equal(runs(), 2);
  assert.equal(x.mergeCommit, undefined);
  const [d] = cards();
  assert.equal(cards().length, 1);
  assert.equal(d!.userOnly, true);
  assert.deepEqual(d!.options.map((o) => o.label), ['Try again', 'Hand to its Worker']);
  assert.match(d!.detail, /npm test did not finish.*\nStuck file: test\/slow\.test\.mjs/);
  assert.equal(queue()[0]?.left?.why, 'testsError');
  assert.match(updates(), /its checks did not finish, 2 times/);
  assert.doesNotMatch(last(w), /\[Merge queue\]/, 'the Worker is not asked before the user is');
  await runMergeQueue();
  assert.equal(runs(), 2, 'no third run by itself');

  press(d!, 'Try again');
  await drain();
  assert.equal(runs(), 3);
  assert.ok(x.mergeCommit);
}));

test('localMergeFlow: "hand to its Worker" sends it what did not finish, and the branch stays out of the queue', () => shortLimit(async () => {
  const g = fixture();
  const runs = withTests(g, ['hang', 'hang']);
  const w = addWorker(g.wt);
  const x = addTask(w);
  await build(g, w, x, 'b.txt', 'first\n');
  await drain();
  press(cards()[0]!, 'Hand to its Worker');
  assert.match(last(w), /^\[Merge queue\] .*did not finish, 2 times.*test\/slow\.test\.mjs/);
  assert.equal(x.status, 'running');
  await runMergeQueue();
  assert.equal(runs(), 2);
  assert.equal(queue().some((e) => !e.left), false);
}));

test('localMergeFlow: a test run that finished and failed goes to its Worker at once and is not run again', async () => {
  const g = fixture();
  const runs = withTests(g, ['fail', 'pass']);
  const w = addWorker(g.wt);
  const x = addTask(w);
  await build(g, w, x, 'b.txt', 'first\n');
  await drain();
  assert.equal(runs(), 1);
  assert.equal(queue()[0]?.left?.why, 'tests');
  assert.match(last(w), /^\[Merge queue\][\s\S]*boom/);
  assert.deepEqual(cards(), []);
});

/** The saved entry as an app that closed during the tests left it. */
const cutOff = (unfinished?: number) => { store.data.mergeQueue = queue().map((e) => ({ ...e, phase: 'testing', since: '2026-01-01T00:00:00.000Z', ...(unfinished ? { unfinished } : {}) })); };

test('localMergeFlow: checks cut off by a restart are run once more by themselves', async () => {
  const g = fixture();
  const runs = withTests(g, []);
  const w = addWorker(g.wt);
  const x = addTask(w);
  await build(g, w, x, 'b.txt', 'first\n');
  cutOff();
  await drain();
  assert.equal(runs(), 1);
  assert.ok(x.mergeCommit);
  assert.deepEqual(cards(), []);
});

test('localMergeFlow: checks cut off by a second restart ask the user, as the count is saved', async () => {
  const g = fixture();
  const runs = withTests(g, []);
  const w = addWorker(g.wt);
  const x = addTask(w);
  await build(g, w, x, 'b.txt', 'first\n');
  cutOff(1);
  await drain();
  assert.equal(runs(), 0);
  assert.equal(x.mergeCommit, undefined);
  assert.match(cards()[0]!.detail, /The app closed during the checks/);
});

/** A conflict handed back while its Worker is on another task; `then` runs before that one ends. */
async function lateConflict(then: (g: ReturnType<typeof fixture>, x: Task) => void) {
  const g = fixture();
  const w = addWorker(g.wt);
  const x = addTask(w);
  await build(g, w, x, 'a.txt', 'one\nTWO\nthree\n');
  g.onMain('a.txt', 'one\n2\nthree\n');
  addTask(w, { kind: 'other', repo: null, branch: null });
  await drain();
  setNoticeFacts(noticeFacts);
  try {
    then(g, x);
    report(w);
    await until(() => !store.data.notices?.length, 'the notice is delivered or dropped');
  } finally { setNoticeFacts(null); }
  return { w, x };
}

test('localMergeFlow: a conflict that waited is looked at in the repository again, and goes out while it is there', async () => {
  const { w, x } = await lateConflict(() => {});
  assert.match(last(w), /conflicts with main/);
  assert.equal(x.status, 'running');
});

test('localMergeFlow: a conflict that waited is dropped when the branch no longer has it, or is gone', async () => {
  const solved = await lateConflict((g) => g.take('main', 'a.txt', 'one\nTWO and 2\nthree\n'));
  assert.doesNotMatch(last(solved.w), /conflicts with main/);
  assert.equal(solved.x.status, 'done');
  assert.match(updates(), new RegExp(`conflict of ${solved.x.id} .* was gone`));
  store.data.repos = [];
  store.data.pendingUpdates = [];
  const gone = await lateConflict((g, x) => { g.inRepo('worktree', 'remove', '--force', g.wt); g.inRepo('branch', '-D', x.branch!); });
  assert.doesNotMatch(last(gone.w), /conflicts with main/);
  assert.equal(gone.x.status, 'done');
});
