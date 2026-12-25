import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busyPrs, canMerge, conflictBody, gateCi, mayQueue, mergeMethod, mergeWait, planConflictFix, readyToMerge } from '../src/shared/prMerge';
import type { PrChecks, TaskStatus } from '../src/shared/types';

const ok: PrChecks = { ci: 'passing', failed: [], conflicts: false, review: null };

test('a conflict is handed over once per pair of head and base commits', () => {
  const task: { conflictSeen?: string } = {};
  assert.equal(planConflictFix(task, true, 'aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb'), true);
  assert.equal(planConflictFix(task, true, 'aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb'), false);
  // The base moved again, or the Worker pushed and it still conflicts: a new conflict.
  assert.equal(planConflictFix(task, true, 'aaaaaaaaaaaaaaaa', 'cccccccccccccccc'), true);
  assert.equal(planConflictFix(task, true, 'dddddddddddddddd', 'cccccccccccccccc'), true);
});

test('nothing is handed over without a conflict or without both commits', () => {
  const task: { conflictSeen?: string } = {};
  assert.equal(planConflictFix(task, false, 'a', 'b'), false);
  assert.equal(planConflictFix(task, true, '', 'b'), false);
  assert.equal(planConflictFix(task, true, 'a', ''), false);
  assert.equal(task.conflictSeen, undefined);
});

test('the Worker is told to merge the base in, not to rebase', () => {
  const body = conflictBody('main');
  assert.match(body, /merge `origin\/main`/);
  assert.match(body, /Do not rebase and do not force-push/);
});

test('a PR can be merged when nothing is failing, running, conflicting or waiting for review', () => {
  assert.equal(canMerge(ok), true);
  assert.equal(canMerge({ ...ok, ci: 'none' }), true);
  assert.equal(canMerge({ ...ok, review: 'approved' }), true);
  assert.equal(canMerge({ ...ok, ci: 'pending' }), false);
  assert.equal(canMerge({ ...ok, ci: 'failing', failed: ['test'] }), false);
  assert.equal(canMerge({ ...ok, conflicts: true }), false);
  assert.equal(canMerge({ ...ok, review: 'required' }), false);
  assert.equal(canMerge({ ...ok, review: 'changes' }), false);
  assert.equal(canMerge(null), false);
});

test('work may join the merge queue: an open PR ready to merge and not worked on, a local-only branch not merged and not worked on', () => {
  const url = 'https://github.com/o/r/pull/1';
  const pr = { prUrl: url, prState: 'OPEN', status: 'pr_open' as const, prChecks: ok };
  assert.equal(mayQueue(pr, new Set()), true);
  assert.equal(mayQueue(pr, new Set([url])), false);
  assert.equal(mayQueue({ ...pr, prState: 'CLOSED' }, new Set()), false);
  assert.equal(mayQueue({ ...pr, prChecks: { ...ok, ci: 'pending' } }, new Set()), false);
  const branch = { prUrl: null, status: 'done' as const };
  assert.equal(mayQueue(branch, new Set(), true), true);
  assert.equal(mayQueue({ ...branch, mergeCommit: 'abc' }, new Set(), true), false);
  assert.equal(mayQueue({ ...branch, status: 'running' }, new Set(), true), false);
  // Without its PR, work of a GitHub repository has nothing to merge.
  assert.equal(mayQueue(branch, new Set()), false);
});

test('the merge method is one the repository allows, squash first', () => {
  assert.equal(mergeMethod({ squashMergeAllowed: true, mergeCommitAllowed: true, rebaseMergeAllowed: true }), 'squash');
  assert.equal(mergeMethod({ squashMergeAllowed: false, mergeCommitAllowed: true, rebaseMergeAllowed: true }), 'merge');
  assert.equal(mergeMethod({ squashMergeAllowed: false, mergeCommitAllowed: false, rebaseMergeAllowed: true }), 'rebase');
  assert.equal(mergeMethod(null), 'squash');
});

test('"Merge N" takes each ready open PR once and leaves out one still being worked on', () => {
  const ok = { ci: 'passing' as const, failed: [], conflicts: false, review: 'approved' as const };
  const pr = (id: string, n: number, status: TaskStatus, prState: string | null, prChecks: typeof ok | null) => ({ id, prUrl: `https://github.com/o/r/pull/${n}`, prState, status, prChecks });
  const tasks = [
    pr('T-1', 1, 'pr_open', 'OPEN', ok), pr('T-2', 1, 'done', 'OPEN', ok),
    pr('T-3', 2, 'pr_open', 'OPEN', { ...ok, conflicts: true }), pr('T-4', 3, 'done', 'MERGED', ok),
    pr('T-5', 4, 'pr_open', 'OPEN', ok), pr('T-6', 4, 'running', 'OPEN', ok), pr('T-7', 5, 'pr_open', 'OPEN', ok),
    { id: 'T-8', prUrl: null, prState: null, status: 'done' as const, prChecks: null },
  ];
  assert.deepEqual(readyToMerge(tasks).map((x) => x.id), ['T-1', 'T-7']);
});

test('mergeWait names the first thing a PR waits for, and nothing exactly when canMerge holds', () => {
  assert.equal(mergeWait(ok), null);
  assert.equal(mergeWait({ ...ok, ci: 'none' }), null);
  assert.equal(mergeWait(ok, true), 'worker');
  // In the merge queue already: that comes first, whatever else it waits for.
  assert.equal(mergeWait({ ...ok, ci: 'pending' }, true, true), 'queued');
  assert.equal(mergeWait({ ...ok, ci: 'pending', conflicts: true }), 'ci');
  assert.equal(mergeWait({ ...ok, ci: 'failing' }), 'ciFailed');
  assert.equal(mergeWait({ ...ok, conflicts: true, review: 'required' }), 'conflicts');
  assert.equal(mergeWait({ ...ok, review: 'changes' }), 'changes');
  assert.equal(mergeWait({ ...ok, review: 'required' }), 'review');
  for (const ci of ['passing', 'failing', 'pending', 'none'] as const) for (const conflicts of [false, true]) for (const review of [null, 'approved', 'changes', 'required'] as const) {
    const c = { ...ok, ci, conflicts, review };
    assert.equal(mergeWait(c) === null, canMerge(c), JSON.stringify(c));
  }
});

test('busyPrs: the PRs a queued, running, waiting or blocked task works on', () => {
  const busy = busyPrs([
    { prUrl: 'https://github.com/o/r/pull/1', status: 'running' },
    { prUrl: 'https://github.com/O/R/pull/2', status: 'blocked' },
    { prUrl: 'https://github.com/o/r/pull/3', status: 'pr_open' },
    { prUrl: null, status: 'running' },
  ]);
  assert.deepEqual([...busy], ['https://github.com/o/r/pull/1', 'https://github.com/o/r/pull/2']);
});

test('gateCi: a failure main has too does not hold the merge, a new one does (T-0424)', () => {
  const red: PrChecks = { ...ok, ci: 'failing', failed: ['CI / e2e (windows-latest, 2/4)', 'CI / check (windows-latest)'] };
  assert.equal(gateCi(red), 'failing');
  assert.equal(gateCi({ ...red, onMain: ['CI / e2e (windows-latest, 2/4)'] }), 'failing');
  const onMain = { ...red, onMain: [...red.failed] };
  assert.equal(gateCi(onMain), 'passing');
  assert.equal(canMerge(onMain), true);
  assert.equal(mergeWait(onMain), null);
  // Others still run: it waits for them.
  assert.equal(gateCi({ ...onMain, running: true }), 'pending');
  assert.equal(mergeWait({ ...onMain, running: true }), 'ci');
});

test('gateCi: a failure not compared with main yet waits; one with a new failure beside it fails', () => {
  const red: PrChecks = { ...ok, ci: 'failing', failed: ['CI / a', 'CI / b'] };
  assert.equal(gateCi({ ...red, reading: ['CI / a', 'CI / b'] }), 'pending');
  assert.equal(gateCi({ ...red, reading: ['CI / a'] }), 'failing');
  assert.equal(gateCi({ ...red, reading: ['CI / a'], onMain: ['CI / b'] }), 'pending');
});

test('gateCi: a waiver of the merge policy lets failing or pending CI through, never a conflict or a review', () => {
  const red: PrChecks = { ...ok, ci: 'failing', failed: ['CI / a'], waived: 'today' };
  assert.equal(canMerge(red), true);
  assert.equal(canMerge({ ...red, ci: 'pending', failed: [] }), true);
  assert.equal(canMerge({ ...red, conflicts: true }), false);
  assert.equal(canMerge({ ...red, review: 'changes' }), false);
});
