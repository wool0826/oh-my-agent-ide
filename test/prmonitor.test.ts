import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { automations } from '../src/main/automations';
import { checkPrs, cleanUpLeft, mergeNow, pendingCleanups, pollAutomationEvents, resumeCiQuestion, roundFailures, settle } from '../src/main/prmonitor';
import { parsePrUrl } from '../src/shared/prPoll';
import { workers } from '../src/main/agents/workers';
import { answer } from '../src/main/decisions';
import { store } from '../src/main/store';
import { prsToWatch } from '../src/shared/prs';
import type { Decision, Task, Worker } from '../src/shared/types';

// Settings and the IDE home live in a temp folder. Tasks have no repository, so no git command runs.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-prmonitor-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ home: path.join(tmp, 'home'), language: 'en', notifications: false, accounts: [] }));

const now = new Date().toISOString();
let n = 0;

function addTask(over: Partial<Task>): Task {
  const x: Task = {
    id: `T-${++n}`, title: `Task ${n}`, prompt: '', kind: 'code', repo: null, workerId: 'W-21', status: 'pr_open',
    branch: `agent/t-${n}`, prUrl: null, prState: null, summary: null, files: [], createdAt: now, updatedAt: now, startedAt: now,
    finishedAt: now, reviewSyncedAt: null, seenCommentIds: [], ...over,
  };
  store.data.tasks.push(x);
  return x;
}

function onPr(url: string) {
  const w = prsToWatch(store.data.tasks).find((x) => x.url === url);
  assert.ok(w, url);
  return w;
}

store.data.workers.push({
  id: 'W-21', title: 'Worker', model: 'claude-opus-5-5', accountId: null, sessionId: null, cwd: tmp, repo: null,
  status: 'idle', statusText: '', contextTokens: 0, taskIds: [], createdAt: now, lastActiveAt: now, knowledge: '',
} satisfies Worker);

test('prmonitor: a merged PR two tasks recorded is announced once and settles both', async () => {
  const url = 'https://github.com/o/r/pull/17';
  const opened = addTask({ title: 'B3: Worker cap', prUrl: url, prState: 'OPEN' });
  const followup = addTask({ title: 'Resolve PR #17 conflicts', prUrl: url, prState: 'OPEN' });
  const failed = addTask({ title: 'Later fix that failed', prUrl: url, prState: 'OPEN', status: 'failed' });
  const chat = store.data.chat.length;
  const updates = store.data.pendingUpdates.length;

  await settle(onPr(url), 'MERGED', 'agent/t-1');

  const events = store.data.chat.slice(chat);
  assert.deepEqual(events.map((c) => c.text), ['B3: Worker cap: PR merged, branch cleaned up']);
  assert.equal(store.data.pendingUpdates.length - updates, 1);
  assert.match(store.data.pendingUpdates.at(-1)!, new RegExp(`${opened.id} "B3: Worker cap" PR merged \\(also recorded by ${followup.id}\\)`));
  for (const x of [opened, followup]) {
    assert.equal(x.status, 'done', x.id);
    assert.equal(x.prState, 'MERGED', x.id);
    assert.ok(x.mergedAt, x.id);
  }
  // A task that recorded the PR but was not in review keeps its status and learns the PR merged.
  assert.equal(failed.status, 'failed');
  assert.equal(failed.prState, 'MERGED');
  assert.deepEqual(prsToWatch(store.data.tasks).filter((x) => x.url === url), []);
});

test('prmonitor: a follow-up still open on a PR already announced settles quietly', async () => {
  const url = 'https://github.com/o/r/pull/18';
  addTask({ prUrl: url, prState: 'MERGED', status: 'done' });
  const followup = addTask({ prUrl: url, prState: 'OPEN' });
  const chat = store.data.chat.length;

  await settle(onPr(url), 'MERGED', 'agent/t-x');

  assert.equal(store.data.chat.length, chat);
  assert.equal(followup.status, 'done');
  assert.equal(followup.prState, 'MERGED');
});

test('prmonitor: a PR closed, opened again and then merged gives its merge notice, and automations fire once', async () => {
  const url = 'https://github.com/o/r/pull/20';
  addTask({ prUrl: url, prState: 'CLOSED', status: 'done' });
  addTask({ title: 'Try again', prUrl: url, prState: 'OPEN' });
  const chat = store.data.chat.length;
  const fired: string[] = [];
  const was = automations.onEvent;
  automations.onEvent = (ev) => { fired.push(ev.id); };
  try {
    await settle(onPr(url), 'MERGED', 'agent/t-x');
    // A task that recorded the PR after its merge: told already.
    addTask({ prUrl: url, prState: 'OPEN' });
    await settle(onPr(url), 'MERGED', 'agent/t-x');
  } finally { automations.onEvent = was; }
  assert.deepEqual(store.data.chat.slice(chat).map((c) => c.text), ['Try again: PR merged, branch cleaned up']);
  assert.deepEqual(fired, [url]);
});

test('prmonitor: tasks waiting for the follow-up are released when the shared PR closes', async () => {
  const url = 'https://github.com/o/r/pull/19';
  addTask({ prUrl: url, prState: 'OPEN' });
  const followup = addTask({ prUrl: url, prState: 'OPEN' });
  const waiting = addTask({ status: 'blocked', afterTaskId: followup.id, finishedAt: null, startedAt: null });

  await settle(onPr(url), 'CLOSED', 'agent/t-x');

  assert.equal(waiting.status, 'cancelled');
  assert.equal(followup.prState, 'CLOSED');
  assert.equal(store.data.chat.filter((c) => c.text.includes('PR closed without merging')).length, 1);
});

test('prmonitor: tasks waiting on a PR are settled before its branch cleanup runs git', async () => {
  store.data.repos.push({ name: 'slow', url: '', path: tmp, description: '', defaultBranch: 'main', addedAt: now });
  const url = 'https://github.com/o/r/pull/41';
  const dep = addTask({ repo: 'slow', prUrl: url, prState: 'OPEN' });
  const waiting = addTask({ status: 'blocked', afterTaskId: dep.id, finishedAt: null, startedAt: null });
  const shown = store.data.chat.length;

  const p = settle(onPr(url), 'CLOSED', dep.branch!);
  // Before the first await: the cleanup (fetch, branch -D, push --delete) has not run yet.
  assert.equal(waiting.status, 'cancelled');
  assert.equal(dep.prState, 'CLOSED');
  assert.equal(store.data.chat.length - shown > 0, true);
  await p;
});

test('prmonitor: the branch of a merged PR is cleaned up only once its Worker is out of the worktree (L7)', async () => {
  store.data.repos.push({ name: 'busy', url: '', path: tmp, description: '', defaultBranch: 'main', addedAt: now });
  store.data.workers.push({
    id: 'W-31', title: 'Worker', model: 'claude-opus-5-5', accountId: null, sessionId: null, cwd: tmp, repo: 'busy',
    status: 'running', statusText: '', contextTokens: 0, taskIds: [], createdAt: now, lastActiveAt: now, knowledge: '',
  });
  const url = 'https://github.com/o/r/pull/31';
  const x = addTask({ workerId: 'W-31', repo: 'busy', prUrl: url, prState: 'OPEN' });
  const running = addTask({ workerId: 'W-31', repo: 'busy', status: 'running' });
  store.worker('W-31')!.taskIds.push(x.id, running.id);
  await settle(onPr(url), 'MERGED', x.branch!);
  assert.equal(x.status, 'done');
  assert.deepEqual(pendingCleanups(), [x.branch]);
});

test('prmonitor: a CI question left open at a restart is waited for again, and keeping on sends a fix (L5)', async () => {
  const x = addTask({ prUrl: 'https://github.com/o/r/pull/41', prState: 'OPEN', ciFixAttempts: 3 });
  const d: Decision = {
    id: 'ci-41', kind: 'ci', source: 'question', workerId: 'W-21', taskId: x.id, title: 'CI still fails', detail: 'build, lint', code: null,
    options: [{ label: 'Keep fixing' }, { label: 'Leave it' }], questionKey: null, status: 'pending', answer: null, createdAt: now, answeredAt: null,
  };
  store.data.decisions.push(d);
  // Not a CI question, or one whose PR is gone: withdrawn as before.
  assert.equal(resumeCiQuestion({ ...d, id: 'q', kind: undefined }), false);
  assert.equal(resumeCiQuestion({ ...d, id: 'q2', taskId: 'T-none' }), false);
  assert.equal(resumeCiQuestion(d), true);
  const sent: [string, string | undefined, string][] = [];
  const own = workers.sendReview;
  workers.sendReview = (task, body, kind) => { sent.push([task.id, kind, body]); };
  try {
    answer('ci-41', 'Keep fixing');
    await new Promise((r) => setImmediate(r));
  } finally { workers.sendReview = own; }
  assert.equal(sent.length, 1);
  assert.equal(sent[0][1], 'ci');
  assert.match(sent[0][2], /Checks still fail on https:\/\/github.com\/o\/r\/pull\/41: build, lint/);
  assert.equal(x.ciFixAttempts, 1);
});

test('prmonitor: words with the CI answer go to the Worker with a retry, and to the Dispatcher with a stop (T-0682)', async () => {
  const card = (n: number): Decision => ({
    id: `ci-${n}`, kind: 'ci', source: 'question', workerId: 'W-21', taskId: addTask({ prUrl: `https://github.com/o/r/pull/${n}`, prState: 'OPEN', ciFixAttempts: 3 }).id,
    title: 'CI still fails', detail: 'build', code: null, options: [{ label: 'Keep fixing' }, { label: 'Leave it' }], questionKey: null, status: 'pending', answer: null, createdAt: now, answeredAt: null,
  });
  const [go, stop] = [card(42), card(43)];
  store.data.decisions.push(go, stop);
  for (const d of [go, stop]) assert.equal(resumeCiQuestion(d), true);
  const sent: string[] = [];
  const own = workers.sendReview;
  workers.sendReview = (_task, body) => { sent.push(body); };
  try {
    answer(go.id, 'Keep fixing', true, 'skip the macOS job');
    answer(stop.id, 'Leave it', true, 'I will look at it');
    await new Promise((r) => setImmediate(r));
  } finally { workers.sendReview = own; }
  assert.equal(sent.length, 1);
  assert.match(sent[0], /\n\nThe user says: skip the macOS job$/);
  assert.match(store.data.pendingUpdates.at(-1)!, /with "Leave it"\. The user's own words: I will look at it$/);
});

/** Like the app: origin (bare), the registered checkout, and the Worker's worktree on the task branch, pushed. */
function gitFixture(branch: string) {
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-settle-'));
  const origin = path.join(root, 'origin.git');
  const repo = path.join(root, 'repo');
  const wt = path.join(root, 'wt');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'clone', '-q', origin, repo);
  fs.writeFileSync(path.join(repo, 'a.txt'), 'one\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'init');
  git(repo, 'push', '-q', 'origin', 'HEAD:main');
  git(repo, 'fetch', '-q', 'origin');
  git(repo, 'worktree', 'add', '-q', '-b', branch, wt, 'origin/main');
  fs.writeFileSync(path.join(wt, 'b.txt'), 'two\n');
  git(wt, 'add', '.');
  git(wt, 'commit', '-q', '-m', 'work');
  git(wt, 'push', '-q', 'origin', branch);
  const has = (b: string) => git(repo, 'branch', '--list', b).trim() !== '';
  return { git, repo, wt, has };
}

for (const late of [true, false]) {
  test(`prmonitor: a branch whose cleanup waited for the Worker's turn is ${late ? 'kept when the turn committed after the merge' : 'deleted when the turn added nothing'}`, async () => {
    const id = late ? 'W-41' : 'W-42';
    const name = late ? 'late' : 'quiet';
    const branch = `agent/t-${name}`;
    const g = gitFixture(branch);
    store.data.repos.push({ name, url: '', path: g.repo, description: '', defaultBranch: 'main', addedAt: now });
    store.data.workers.push({
      id, title: 'Worker', model: 'claude-opus-5-5', accountId: null, sessionId: null, cwd: g.wt, repo: name,
      status: 'running', statusText: '', contextTokens: 0, taskIds: [], createdAt: now, lastActiveAt: now, knowledge: '',
    });
    const url = `https://github.com/o/r/pull/${late ? 51 : 52}`;
    const x = addTask({ workerId: id, repo: name, branch, prUrl: url, prState: 'OPEN' });
    const fixing = addTask({ workerId: id, repo: name, status: 'running', branch: null });
    store.worker(id)!.taskIds.push(x.id, fixing.id);
    await settle(onPr(url), 'MERGED', branch);
    assert.ok(pendingCleanups().includes(branch));
    // The review fix the turn was making lands after the merge.
    if (late) {
      fs.writeFileSync(path.join(g.wt, 'c.txt'), 'fix\n');
      g.git(g.wt, 'add', '.');
      g.git(g.wt, 'commit', '-q', '-m', 'late fix');
    }
    fixing.status = 'done';
    const updates = store.data.pendingUpdates.length;
    await cleanUpLeft();
    assert.equal(pendingCleanups().includes(branch), false);
    assert.equal(g.has(branch), late);
    const said = store.data.pendingUpdates.slice(updates).join('\n');
    if (late) assert.ok(said.includes(`${id} added 1 commit(s) to ${branch} after the PR of ${x.id} was merged`), said);
    else assert.equal(said, '');
  });
}

test('prmonitor: a PR taken out of the merge queue while gh reads its repository is not merged (T-0322)', async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'gh-'));
  const stub = path.join(dir, 'gh.mjs');
  // gh as a script: it notes each command it runs.
  fs.writeFileSync(stub, [
    "import fs from 'node:fs';",
    "import path from 'node:path';",
    `fs.appendFileSync(path.join(${JSON.stringify(dir)}, 'calls.txt'), process.argv.slice(2, 4).join(' ') + String.fromCharCode(10));`,
    "if (process.argv[2] === 'repo') process.stdout.write('{\"squashMergeAllowed\":true}');",
  ].join('\n'));
  const was = process.env.OMA_GH_STUB;
  process.env.OMA_GH_STUB = stub;
  try {
    const url = 'https://github.com/o/r/pull/7';
    const calls = () => fs.readFileSync(path.join(dir, 'calls.txt'), 'utf8').trim().split('\n');
    // Asked only once gh has read the repository: what the merge queue holds by then decides.
    let askedAfter: string[] = [];
    assert.equal(await mergeNow(url, process.env, parsePrUrl(url)!, 'abc', () => { askedAfter = calls(); return false; }), false);
    assert.deepEqual(askedAfter, ['repo view']);
    assert.deepEqual(calls(), ['repo view'], 'no gh pr merge');
    assert.equal(await mergeNow(url, process.env, parsePrUrl(url)!, 'abc', () => true), null);
    assert.deepEqual(calls(), ['repo view', 'repo view', 'pr merge']);
  } finally {
    if (was === undefined) delete process.env.OMA_GH_STUB; else process.env.OMA_GH_STUB = was;
  }
});

test('prmonitor: a PR a report names on a host gh cannot read does not slow the rounds down (T-0322)', async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'gh-'));
  const stub = path.join(dir, 'gh.mjs');
  // Every state query fails, as it does for a host gh is not signed in to.
  fs.writeFileSync(stub, "process.stderr.write('not logged in'); process.exit(1);");
  const was = process.env.OMA_GH_STUB;
  process.env.OMA_GH_STUB = stub;
  const tasks = store.data.tasks;
  try {
    store.data.tasks = [];
    // A company GitHub user's report names a github.com PR, where gh is not signed in.
    addTask({ status: 'done', summary: 'Also see https://github.com/o/r/pull/5' });
    await checkPrs();
    assert.equal(roundFailures(), 0);
  } finally {
    store.data.tasks = tasks;
    if (was === undefined) delete process.env.OMA_GH_STUB; else process.env.OMA_GH_STUB = was;
  }
});

/** Runs `fn` with one automation on `kind` in a repository of its own; `poll` reads GitHub's rows and says what fired it. */
async function watching(kind: 'prOpened' | 'securityAlert', fn: (poll: (rows: object[]) => Promise<string[]>) => Promise<void>) {
  const dir = fs.mkdtempSync(path.join(tmp, 'gh-'));
  const stub = path.join(dir, 'gh.mjs');
  const rows = path.join(dir, 'rows.json');
  fs.writeFileSync(stub, `import fs from 'node:fs'; process.stdout.write(fs.readFileSync(${JSON.stringify(rows)}, 'utf8'));`);
  const was = { gh: process.env.OMA_GH_STUB, onEvent: automations.onEvent, tasks: store.data.tasks, repos: store.data.repos, automations: store.data.automations, seen: store.data.autoSeen };
  process.env.OMA_GH_STUB = stub;
  const fired: string[] = [];
  automations.onEvent = (ev) => { fired.push(ev.id); };
  Object.assign(store.data, { tasks: [], automations: [], autoSeen: {}, repos: [{ name: 'demo', url: 'https://github.com/o/demo', path: dir, description: '', defaultBranch: 'main', addedAt: now }] });
  automations.add({ prompt: 'Look at it', trigger: { kind, repo: 'demo' } });
  try {
    await fn(async (list) => {
      fs.writeFileSync(rows, JSON.stringify(list));
      await pollAutomationEvents();
      return fired.splice(0);
    });
  } finally {
    automations.onEvent = was.onEvent;
    Object.assign(store.data, { tasks: was.tasks, repos: was.repos, automations: was.automations, autoSeen: was.seen });
    if (was.gh === undefined) delete process.env.OMA_GH_STUB; else process.env.OMA_GH_STUB = was.gh;
  }
}

test('prmonitor: a PR a Worker opened in the middle of its turn does not set off "PR opened" (T-0609)', async () => {
  await watching('prOpened', async (poll) => {
    const pr = (number: number, headRefName: string) => ({ number, title: `PR ${number}`, url: `https://github.com/o/demo/pull/${number}`, baseRefName: 'main', headRefName, isCrossRepository: false });
    assert.deepEqual(await poll([]), []);
    const x = addTask({ repo: 'demo', status: 'running', branch: 'agent/t-own', prUrl: null });
    assert.deepEqual(await poll([pr(9, 'agent/t-own')]), []);
    // The turn ends and the PR is on the task; somebody else's PR still sets it off.
    Object.assign(x, { status: 'pr_open', prUrl: 'https://github.com/o/demo/pull/9' });
    assert.deepEqual(await poll([pr(10, 'fix-typo'), pr(9, 'agent/t-own')]), ['10']);
  });
});

test('prmonitor: what a watch has seen is saved with where it starts, and state from before that goes on (T-0609)', async () => {
  await watching('securityAlert', async (poll) => {
    const alerts = (...without: number[]) => Array.from({ length: 36 }, (_, i) => 36 - i).filter((n) => !without.includes(n)).slice(0, 30).map((number) => ({ number, state: 'open' }));
    const key = 'securityAlert|demo';
    assert.deepEqual(await poll(alerts(36)), []);
    assert.equal(store.data.autoFloor?.[key], 6);
    // As an older version saved it, and an alert was closed and one opened before the first look after the update.
    store.data.autoFloor = undefined;
    assert.deepEqual(await poll(alerts(20, 21)), ['36']);
    assert.deepEqual(await poll(alerts(19, 20, 21)), []);
    // Switched off, the watch forgets both, so the next look takes note again.
    automations.setEnabled(automations.list()[0].id, false);
    await poll([]);
    assert.deepEqual([store.data.autoSeen, store.data.autoFloor], [{}, {}]);
  });
});
