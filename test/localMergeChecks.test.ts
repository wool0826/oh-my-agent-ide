import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { workers } from '../src/main/agents/workers';
import { taskMessage } from '../src/main/agents/workers/messages';
import { setNoticeFacts } from '../src/main/agents/workers/notices';
import { buildOnly, setMergeChecks } from '../src/main/ciGate';
import { answerHoldCard, queueMerge, runMergeQueue } from '../src/main/prmonitor';
import { answer } from '../src/main/decisions';
import { noticeFacts } from '../src/main/noticeCheck';
import { store } from '../src/main/store';
import { addTask, addWorker, build, drain, fixture, last, queue, report, until, updates } from './localMergeFixtures';
import type { Decision, Task } from '../src/shared/types';

// The checks of the merge queue in a local-only repository: over the time limit, failed, cut off by a restart, and a
// conflict that waited. Apart from localMergeFlow.test.ts, since the time limits make these the slow ones (T-0686).

test('localMergeChecks: build only merges past a failing npm test, also after a restart, and full holds it again (T-0659)', async () => {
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

test('localMergeChecks: a test run over its time limit is tried once more, and the merge goes through when that one passes', () => shortLimit(async () => {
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

test('localMergeChecks: after the second run over the limit a card names what stopped, and "try again" runs it again', () => shortLimit(async () => {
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

test('localMergeChecks: "hand to its Worker" sends it what did not finish, and the branch stays out of the queue', () => shortLimit(async () => {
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

test('localMergeChecks: a test run that finished and failed goes to its Worker at once and is not run again', async () => {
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

test('localMergeChecks: checks cut off by a restart are run once more by themselves', async () => {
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

test('localMergeChecks: checks cut off by a second restart ask the user, as the count is saved', async () => {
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

test('localMergeChecks: a conflict that waited is looked at in the repository again, and goes out while it is there', async () => {
  const { w, x } = await lateConflict(() => {});
  assert.match(last(w), /conflicts with main/);
  assert.equal(x.status, 'running');
});

test('localMergeChecks: a conflict that waited is dropped when the branch no longer has it, or is gone', async () => {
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

test('localMergeChecks: a merge the checkout held up takes the pass of its first run when it is put back, and the Worker reads who runs what (T-0880)', async () => {
  const g = fixture(), runs = path.join(g.repo, '..', 'runs.txt');
  const w = addWorker(g.wt), x = addTask(w);
  assert.match(taskMessage(workers, w, x), /Checks \(app state.*it runs nothing\), so nobody checks your work after you/);
  g.onMain('t.js', `require('fs').appendFileSync(${JSON.stringify(runs)}, 'x');\n`);
  g.onMain('package.json', JSON.stringify({ scripts: { test: 'node t.js' } }));
  assert.match(taskMessage(workers, w, x), /run only typecheck, lint and the tests related to your change before request_merge.*the merge queue runs `npm test` once/);
  await build(g, w, x, 'b.txt', 'two\n');
  // The user has an edit of their own on main: tested, then not moved.
  fs.writeFileSync(path.join(g.repo, 'a.txt'), 'edited\n');
  await drain();
  assert.equal(queue()[0]?.left?.why, 'mergeFailed');
  g.inRepo('checkout', '-q', '--', 'a.txt');
  queueMerge([x.id]);
  await drain();
  assert.equal(g.show('b.txt'), 'two');
  assert.equal(fs.readFileSync(runs, 'utf8'), 'x', 'the tests ran once');
});
