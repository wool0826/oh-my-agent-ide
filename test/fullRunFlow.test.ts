import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createTask } from '../src/main/agents/dispatcher/tasks';
import { buildOnly, setMergeChecks } from '../src/main/ciGate';
import { fullRuns } from '../src/main/fullRun';
import { store } from '../src/main/store';
import { events, fixture, now, rec, repairs, settled, stand, task, until, updates } from './fullRunFixtures';

// The full run after build-only merges (T-0675), from the merge to what follows it.
test('fullRunFlow: after the last build-only merge the tests run once on the default branch, in a folder of their own, and the checks are full again', async () => {
  const g = fixture('demo');
  setMergeChecks('build', 'demo', 'dispatcher');
  const open = task('demo');
  await g.merge();
  await g.merge();
  assert.equal(fullRuns.commands, 0);
  assert.deepEqual(g.tested(), [], 'a task is still open');
  Object.assign(open, { status: 'done' });
  store.changed();
  await until(() => !buildOnly('demo'), 'the checks are full again');
  await settled('demo');
  assert.deepEqual(g.tested(), [g.tip()]);
  assert.notEqual(fs.realpathSync(path.dirname(g.folders()[0]!)), fs.realpathSync(path.dirname(g.repo)));
  assert.deepEqual(events('fullPass'), [`The full tests of demo passed, so its merge checks are full again (${g.tip().slice(0, 7)})`]);
  assert.match(updates(), new RegExp(`The full checks of demo passed on main at ${g.tip()}, for the 2 merges made on the build alone\\. Its merge checks are full again\\.`));
  assert.deepEqual(repairs, []);
});

test('fullRunFlow: with full checks, or with nothing merged, nothing runs by itself', async () => {
  const g = fixture('demo');
  await g.merge();
  assert.equal(g.tested().length, 1, 'the queue ran the tests at the merge');
  setMergeChecks('build', 'demo', 'dispatcher');
  assert.deepEqual([fullRuns.commands, rec('demo')], [0, undefined]);
});

test('fullRunFlow: a failure makes one repair task with the tests, the output and the merges, and the checks are full again', async () => {
  const g = fixture('demo', ['fail']);
  setMergeChecks('build', 'demo', 'dispatcher');
  const a = await g.merge();
  await until(() => repairs.length > 0, 'the repair task');
  await settled('demo');
  const [x] = repairs;
  assert.equal(repairs.length, 1);
  assert.equal(x!.title, `Fix the full test run on main (${g.tip().slice(0, 7)})`);
  for (const has of [/Command: npm (run )?test/, /- adds two numbers/, /boom/, new RegExp(`- ${a.id} "${a.title}" \\(${a.mergeCommit}\\)`), new RegExp(`at ${g.tip()}`)]) assert.match(x!.prompt, has);
  assert.equal(buildOnly('demo'), false);
  assert.deepEqual(events('fullFail'), [`The full tests of demo failed, so ${x!.id} was created to fix them (${g.tip().slice(0, 7)})`]);
  assert.match(updates(), /do not make another task for it\. Its merge checks are full again\./);
});

test('fullRunFlow: the same failure in the next batch gets no second repair task while the first one stands', async () => {
  const g = fixture('demo', ['fail', 'fail']);
  setMergeChecks('build', 'demo', 'dispatcher');
  await g.merge();
  await until(() => repairs.length > 0, 'the repair task');
  await settled('demo');
  repairs[0]!.status = 'failed';
  setMergeChecks('build', 'demo', 'dispatcher');
  await g.merge();
  await until(() => events('fullFail').length === 2, 'the second failure is told');
  assert.equal(repairs.length, 1);
  assert.equal(buildOnly('demo'), false);
  assert.match(events('fullFail')[1]!, new RegExp(`failed the same way again\\. ${repairs[0]!.id} is the task`));
});

test('fullRunFlow: the repair task is a real one, on a branch from the default branch', async () => {
  const g = fixture('demo', ['fail']);
  fullRuns.stop();
  fullRuns.start({ ...stand, repair: (a, created) => createTask({ ...a, kind: 'code', by_kind: true }, created) });
  setMergeChecks('build', 'demo', 'dispatcher');
  await g.merge();
  await until(() => !buildOnly('demo'), 'the checks are full again');
  const x = store.data.tasks.find((t) => t.title.startsWith('Fix the full test run'))!;
  assert.deepEqual([x.kind, x.repo, rec('demo')?.failure?.taskId], ['code', 'demo', x.id]);
  await until(() => x.status === 'running', 'its Worker has it');
});

test('fullRunFlow: work that starts and commits during the run does not stop it, and the result names the commit tested', async () => {
  const g = fixture('demo', ['wait']);
  setMergeChecks('build', 'demo', 'dispatcher');
  await g.merge();
  const tested = g.tip();
  await until(() => g.tested().length === 1, 'the run is on');
  task('demo');
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'by the user'], { cwd: g.repo });
  store.changed();
  g.go();
  await until(() => !buildOnly('demo'), 'the checks are full again');
  assert.notEqual(g.tip(), tested);
  assert.equal(rec('demo')?.tested, tested);
  assert.match(events('fullPass')[0]!, new RegExp(`\\(${tested.slice(0, 7)}\\)$`));
});

test('fullRunFlow: a commit that had its run is not tested again', async () => {
  const g = fixture('demo');
  setMergeChecks('build', 'demo', 'dispatcher');
  const x = await g.merge();
  await until(() => !buildOnly('demo'), 'the checks are full again');
  await settled('demo');
  const r = rec('demo')!;
  // Noted once more for the same commit.
  setMergeChecks('build', 'demo', 'dispatcher');
  store.data.fullRuns = { demo: { ...r, merges: [{ taskId: x.id, title: x.title, commit: x.mergeCommit!, at: now() }] } };
  store.changed();
  await until(() => !buildOnly('demo'), 'full again without a run');
  assert.deepEqual([g.tested().length, rec('demo')?.merges], [1, []]);
});

test('fullRunFlow: under "*" each repository has its own run, and the one that is done leaves the other on build only', async () => {
  const a = fixture('one');
  const b = fixture('two');
  setMergeChecks('build', null, 'dispatcher');
  const open = task('two');
  await a.merge();
  await b.merge();
  await until(() => !buildOnly('one'), 'the first is full again');
  await settled('one');
  assert.deepEqual([buildOnly('two'), a.tested().length, b.tested().length], [true, 1, 0]);
  open.status = 'done';
  store.changed();
  await until(() => !buildOnly('two'), 'the second is full again');
  assert.deepEqual(b.tested(), [b.tip()]);
  assert.equal(a.tested().length, 1);
});

test('fullRunFlow: checks set back to full by hand end the wait without a run', async () => {
  const g = fixture('demo');
  setMergeChecks('build', 'demo', 'dispatcher');
  const open = task('demo');
  await g.merge();
  setMergeChecks('full', 'demo', 'user');
  await until(() => !rec('demo')?.merges.length, 'the record is dropped');
  open.status = 'done';
  assert.equal(fullRuns.commands, 0);
  assert.deepEqual(g.tested(), []);
});
