import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leftToMerge, letGoEarly, needsLook, startWithoutMerge, unmergedNote, unqueuedNote, waitersNote, type BranchFacts } from '../src/shared/localChain';
import type { Task } from '../src/shared/types';

const dep = (over: Partial<Task> = {}): Task => ({
  id: 'T-1', title: 'First', prompt: '', kind: 'code', repo: 'demo', workerId: 'W-1', status: 'done', branch: 'agent/t-1', prUrl: null, prState: null,
  summary: null, files: [], createdAt: '', updatedAt: '', finishedAt: '2026-12-25T00:00:00Z', reviewSyncedAt: null, seenCommentIds: [], ...over,
});
const waiter = (over: Partial<Task> = {}) => dep({ id: 'T-2', title: 'Second', status: 'blocked', branch: null, finishedAt: null, afterTaskId: 'T-1', ...over });

test('localChain: git is asked only about a finished code task of a local-only repository, not known merged', () => {
  assert.equal(needsLook(dep(), true), true);
  assert.equal(needsLook(dep(), false), false, 'a GitHub repository goes by the PR');
  assert.equal(needsLook(dep({ mergeCommit: 'fcea9bcf' }), true), false);
  assert.equal(needsLook(dep({ kind: 'other' }), true), false);
  assert.equal(needsLook(dep({ branch: null }), true), false);
  assert.equal(needsLook(dep({ prUrl: 'https://github.com/o/r/pull/1' }), true), false);
  assert.equal(needsLook(dep({ status: 'running' }), true), false);
  assert.equal(needsLook(dep({ status: 'failed', finishedAt: null }), true), false, 'nothing finished to merge');
  assert.equal(needsLook(dep({ status: 'failed' }), true), true, 'a later fix failed, the earlier work may still be there');
});

test('localChain: a branch has something to merge unless it is gone, has no commits of its own or changes nothing', () => {
  const f = (over: Partial<BranchFacts>): BranchFacts => ({ base: 'b', tip: 't', ahead: 1, same: false, ...over });
  assert.equal(leftToMerge(f({})), true);
  assert.equal(leftToMerge(f({ same: null })), true, 'a conflict: still to merge');
  assert.equal(leftToMerge(f({ same: true })), false);
  assert.equal(leftToMerge(f({ ahead: 0 })), false);
  assert.equal(leftToMerge(f({ tip: null })), false);
  assert.equal(leftToMerge(f({ base: null })), null, 'git could not tell');
  assert.equal(leftToMerge(f({ ahead: null })), null);
});

test('localChain: a task an older version let go before the merge waits again, unless it started or git was asked', () => {
  const x = waiter({ status: 'queued', queueReason: 'slot' });
  assert.equal(letGoEarly(x, dep(), true, false), true);
  assert.equal(letGoEarly(x, dep(), true, true), false, 'it started: its work goes on');
  assert.equal(letGoEarly(x, dep({ toMerge: false }), true, false), false);
  assert.equal(letGoEarly(x, dep({ mergeCommit: 'fcea9bcf' }), true, false), false);
  assert.equal(letGoEarly(x, dep(), false, false), false);
  assert.equal(letGoEarly(x, null, true, false), false);
});

test('localChain: the Dispatcher hears who goes on waiting and how to start them without the merge', () => {
  assert.equal(waitersNote([], 'main'), '');
  assert.match(waitersNote([waiter()], 'main'), /^Waiting for its merge \(after_task_id\): T-2 "Second"\. It goes on waiting and starts once it is merged into main; .*call start_task with its id/);
  assert.match(waitersNote([waiter(), waiter({ id: 'T-3', title: 'Third' })], 'main'), /T-2 "Second", T-3 "Third"\. They go on waiting and start once/);
  assert.match(unmergedNote(dep(), [waiter()], 'main'), /^T-1 "First" finished, and its branch agent\/t-1 is not merged into main yet\. Waiting for its merge/);
  assert.match(unmergedNote(dep({ status: 'failed' }), [waiter()], 'main'), /^T-1 "First" failed after it had finished once, and its branch agent\/t-1 is not merged into main yet\./);
  assert.match(unqueuedNote(dep(), [waiter()], 'main'), /^The user took T-1 "First" \(agent\/t-1\) out of the merge queue; it is not merged\. Waiting for its merge/);
});

test('localChain: start_task starts a waiting task without the merge only when nothing is merging it', () => {
  const o = { local: true, merging: false };
  assert.deepEqual(startWithoutMerge(waiter(), dep({ toMerge: true }), o), { ok: true });
  assert.deepEqual(startWithoutMerge(waiter(), dep({ status: 'failed', toMerge: true }), o), { ok: true });
  assert.match((startWithoutMerge(waiter(), dep({ toMerge: true }), { ...o, merging: true }) as { error: string }).error, /T-1 is in the merge queue: T-2 starts by itself/);
  assert.match((startWithoutMerge(waiter(), dep({ status: 'running' }), o) as { error: string }).error, /still in progress \(running\)/);
  // Not a wait of this kind: start_task answers as before.
  assert.equal(startWithoutMerge(waiter(), dep({ status: 'pr_open', prUrl: 'https://github.com/o/r/pull/1', prState: 'OPEN' }), { ...o, local: false }), null);
  assert.equal(startWithoutMerge(waiter({ held: true }), dep({ toMerge: true }), o), null);
  assert.equal(startWithoutMerge(waiter({ status: 'queued' }), dep({ toMerge: true }), o), null);
  assert.equal(startWithoutMerge(waiter(), null, o), null);
});
