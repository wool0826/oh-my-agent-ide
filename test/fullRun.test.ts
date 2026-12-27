import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterRun, again, alreadyTested, askedFor, begun, fullRunStep, mayRetry, noteMerge, openWork, repairPrompt, repairTitle, sameFailure, settled } from '../src/shared/fullRun';
import { cutOff, triedAgain } from '../src/shared/mergeRetry';
import type { FullRun, MergeQueueEntry, Task, UntestedMerge } from '../src/shared/types';

const now = '2026-12-27T10:00:00.000Z';
const later = '2026-12-27T11:00:00.000Z';
const merge = (n: number, over: Partial<UntestedMerge> = {}): UntestedMerge => ({ taskId: `T-${n}`, title: `Task ${n}`, pr: `https://github.com/o/r/pull/${n}`, at: now, ...over });
const task = (id: string, over: Partial<Task> = {}) => ({ id, kind: 'code', repo: 'demo', status: 'done', held: false, afterTaskId: null, ...over }) as Task;
const waiting = (n = 1): FullRun => {
  let r: FullRun | undefined;
  for (let i = 1; i <= n; i++) r = noteMerge(r, merge(i), `base${i}`, now, false);
  return r!;
};
const build = { buildOnly: true, open: [] as string[] };

test('fullRun: it runs when something merged on its build alone and no code task is open', () => {
  assert.equal(fullRunStep(undefined, build), 'none', 'nothing was merged that way');
  assert.equal(fullRunStep(waiting(), build), 'run');
  assert.equal(fullRunStep(waiting(), { ...build, open: ['T-9'] }), 'wait');
  assert.equal(fullRunStep(begun(waiting(), 'c1', now), build), 'none', 'it runs already');
});

test('fullRun: each open state of a code task holds it back, and so does the merge queue', () => {
  for (const status of ['running', 'waiting', 'paused', 'queued', 'blocked'] as const) {
    assert.deepEqual(openWork('Demo', [task('T-1', { status })], []), ['T-1'], status);
  }
  for (const status of ['done', 'pr_open', 'failed', 'cancelled'] as const) {
    assert.deepEqual(openWork('demo', [task('T-1', { status })], []), [], status);
  }
  const entry = (over: Partial<MergeQueueEntry> = {}): MergeQueueEntry => ({ taskId: 'T-1', prUrl: 'x', phase: 'waiting', since: now, ...over });
  assert.deepEqual(openWork('demo', [task('T-1', { status: 'pr_open' })], [entry()]), ['T-1']);
  assert.deepEqual(openWork('demo', [task('T-1', { status: 'pr_open' })], [entry({ left: { why: 'conflict', at: now } })]), []);
});

test('fullRun: held and scheduled tasks, what waits behind them, and other work do not hold it back', () => {
  const tasks = [
    task('T-1', { status: 'queued', held: true }),
    task('T-2', { status: 'queued', held: true, startAt: later }),
    task('T-3', { status: 'blocked', held: true, afterTaskId: 'T-9' }),
    task('T-4', { status: 'blocked', afterTaskId: 'T-1' }),
    task('T-5', { status: 'blocked', afterTaskId: 'T-4' }),
    task('T-6', { status: 'running', kind: 'other' }),
    task('T-7', { status: 'running', repo: 'other' }),
  ];
  assert.deepEqual(openWork('demo', tasks, []), []);
  // Tasks that wait for each other never end the search.
  assert.deepEqual(openWork('demo', [task('T-1', { status: 'blocked', afterTaskId: 'T-2' }), task('T-2', { status: 'blocked', afterTaskId: 'T-1' })], []), ['T-1', 'T-2']);
});

test('fullRun: a merge is noted once, and the first one says what the run compares with', () => {
  const r = noteMerge(waiting(2), merge(2, { pr: 'https://github.com/O/R/pull/2' }), 'baseX', later, false);
  assert.deepEqual([r.from, r.merges.map((m) => m.taskId)], ['base1', ['T-1', 'T-2']]);
  const local = noteMerge(undefined, merge(1, { pr: undefined, commit: 'abc' }), 'b', now, false);
  assert.equal(noteMerge(local, merge(1, { pr: undefined, commit: 'abc' }), 'b', now, false).merges.length, 1);
});

test('fullRun: checks set back to full by hand drop it, but not the merges made during the last run', () => {
  assert.equal(fullRunStep(waiting(), { buildOnly: false, open: [] }), 'drop');
  assert.equal(fullRunStep({ ...waiting(), phase: 'asked' }, { buildOnly: false, open: [] }), 'drop');
  const during = noteMerge(begun(waiting(2), 'c1', now), merge(3), 'c1', now, false);
  assert.equal(during.phase, 'testing');
  const r = settled(during, later);
  assert.deepEqual([r.from, r.tested, r.phase, r.left, r.merges.map((m) => m.taskId)], ['c1', 'c1', 'waiting', true, ['T-3']]);
  assert.equal(fullRunStep(r, { buildOnly: false, open: [] }), 'run');
});

test('fullRun: a commit that had its run is not tested again', () => {
  const r = settled(begun(waiting(), 'c1', now), later);
  assert.deepEqual([r.merges, r.left], [[], undefined]);
  assert.equal(fullRunStep(r, build), 'none');
  assert.equal(alreadyTested(r, 'c1'), true);
  assert.equal(alreadyTested(r, 'c2'), false);
  assert.equal(alreadyTested(waiting(), 'c1'), false);
});

test('fullRun: a result passes, repairs, retries or asks', () => {
  assert.equal(afterRun({ state: 'pass' }), 'pass');
  assert.equal(afterRun({ state: 'skip' }), 'pass');
  assert.equal(afterRun({ state: 'fail', cmd: 'npm test', tail: '' }), 'repair');
  assert.equal(afterRun({ state: 'error', detail: 'npm test failed, other dependencies', tail: 'x' }), 'repair');
  assert.equal(afterRun({ state: 'error', detail: 'late', unfinished: { by: 'limit' } }), 'retry');
  assert.equal(afterRun({ state: 'error', detail: 'worktree not made' }), 'ask');
});

test('fullRun: a run cut off by a restart counts as a try; the second one asks, and the answer starts over', () => {
  const first = begun(waiting(), 'c1', now);
  assert.equal(cutOff(first, Date.parse(later)), true);
  assert.equal(cutOff(first, Date.parse(now)), false, 'it began in this run of the app');
  const once = triedAgain(first, later);
  assert.deepEqual([once.phase, mayRetry(once), fullRunStep(once, build)], ['waiting', true, 'run']);
  const twice = triedAgain(begun(once, 'c1', later), later);
  assert.equal(mayRetry(twice), false);
  const asked = askedFor(twice, 'the app closed', later, { by: 'restart' });
  assert.equal(fullRunStep(asked, build), 'none');
  // A merge meanwhile waits for the answer while the card is there, and starts over when it is gone.
  assert.equal(noteMerge(asked, merge(2), 'b', later, true).phase, 'asked');
  assert.deepEqual([noteMerge(asked, merge(2), 'b', later, false)].map((r) => [r.phase, r.unfinished, r.stopped]), [['waiting', undefined, undefined]]);
  assert.equal(mayRetry(triedAgain(again(asked, later), later)), true);
});

test('fullRun: the same failure gets no second repair task, a new one or one that came back does', () => {
  const prev = { cmd: 'npm test', tests: ['a', 'b'], taskId: 'T-9' };
  const open = task('T-9', { status: 'cancelled' });
  assert.equal(sameFailure(prev, { cmd: 'npm test', tests: ['a'] }, open, later), true);
  assert.equal(sameFailure(prev, { cmd: 'npm test', tests: ['a', 'c'] }, open, later), false);
  assert.equal(sameFailure(prev, { cmd: 'npm run build', tests: [] }, open, later), false);
  assert.equal(sameFailure(prev, { cmd: 'npm test', tests: ['a'] }, null, later), false, 'its task is gone');
  assert.equal(sameFailure(undefined, { cmd: 'npm test', tests: ['a'] }, open, later), false);
  const merged = task('T-9', { prState: 'MERGED', mergedAt: now });
  assert.equal(sameFailure(prev, { cmd: 'npm test', tests: ['a'] }, merged, later), false, 'repaired before the run, and broken again');
  assert.equal(sameFailure(prev, { cmd: 'npm test', tests: ['a'] }, { ...merged, mergedAt: later }, now), true, 'repaired while it ran');
  // A pass forgets it.
  const r = settled(begun(waiting(), 'c1', now), later, prev);
  assert.equal(r.failure, prev);
  assert.equal(settled(begun(noteMerge(r, merge(2), 'c1', later, false), 'c2', later), later).failure, undefined);
});

test('fullRun: the repair task names the commit, the failing tests, their output and the merges', () => {
  const repo = { name: 'demo', defaultBranch: 'main', local: false };
  assert.equal(repairTitle(repo, '0123456789ab'), 'Fix the full test run on main (0123456)');
  const p = repairPrompt({ repo, commit: '0123456789ab', from: 'fedcba987654', merges: [merge(1), merge(2, { pr: undefined, commit: 'abc' })], cmd: 'npm test', tests: ['sum adds'], output: 'expected 2' });
  for (const s of ['0123456789ab', 'Command: npm test', '- sum adds', 'expected 2', 'fedcba9..0123456', '- T-1 "Task 1" (https://github.com/o/r/pull/1)', '- T-2 "Task 2" (abc)', 'from origin/main', 'Open the PR']) {
    assert.ok(p.includes(s), s);
  }
  const local = repairPrompt({ repo: { ...repo, local: true }, commit: 'c', from: 'b', merges: [], cmd: 'npm test', tests: Array.from({ length: 45 }, (_, i) => `t${i}`) });
  assert.match(local, /- t39\n- and 5 more\n/);
  assert.match(local, /from main as/);
  assert.doesNotMatch(local, /the PR/);
});
