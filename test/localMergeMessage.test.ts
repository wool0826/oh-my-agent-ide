import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergedBefore, squashMessage, squashTitle } from '../src/shared/localMergeMessage';
import { localTaskLines } from '../src/shared/localRepo';
import { queueCommitOf } from '../src/shared/queueRecovery';

// The message of a local-only squash merge (T-0714). `git log` gives the branch's own commits, oldest first.
const log = (...subjects: string[]) => subjects.map((s, i) => `2026-12-28T10:0${i}:00+09:00\x1f${s}\n`).join('');
const TITLE = '막힌 작업 고치기';

test('localMergeMessage: the title is the subject of the one commit, not the task title', () => {
  assert.equal(squashTitle(log('Fix blocked tasks'), TITLE), 'Fix blocked tasks');
});

test('localMergeMessage: of several commits the first one names the change', () => {
  assert.equal(squashTitle(log('Fix blocked tasks', 'Address review', 'Fix the build'), TITLE), 'Fix blocked tasks');
});

test('localMergeMessage: a subject that names no change is passed over', () => {
  assert.equal(squashTitle(log('', 'WIP', '[wip] try', 'wip: try', 'fixup! Start', 'Fix blocked tasks'), TITLE), 'Fix blocked tasks');
  for (const s of ['Wipe old caches', 'WIP limits for the board', '진행 중(WIP) 카드 고치기']) assert.equal(squashTitle(log(s, 'Address review'), TITLE), s);
});

test('localMergeMessage: the task message of a local-only repository says that the first commit names the merge', () => {
  assert.match(localTaskLines({ defaultBranch: 'main' }, 'agent/t-1').at(-1)!, /with the subject of your first commit there as the commit's title/);
});

test('localMergeMessage: with no usable subject, or a log that was not read, the task title stands in', () => {
  for (const out of ['', log('wip', '  '), 'fatal: bad revision']) assert.equal(squashTitle(out, TITLE), TITLE);
});

test('localMergeMessage: a follow-up on its merged parent\'s branch is not named after the parent\'s commits', () => {
  const x = { id: 'T-2', repo: 'demo', branch: 'agent/t-1' };
  const parent = { ...x, id: 'T-1', mergeCommit: 'abc', mergedAt: '2026-12-28T01:01:00.700Z' };
  const tasks = [parent, { ...parent, id: 'T-0', mergedAt: '2026-12-27T01:00:00.000Z' }, { ...parent, id: 'T-3', repo: 'other', mergedAt: '2026-12-29T01:00:00.000Z' }, { ...x, mergeCommit: null, mergedAt: null }];
  const after = mergedBefore(x, tasks);
  assert.equal(after, parent.mergedAt);
  assert.equal(mergedBefore({ ...x, branch: 'agent/t-2' }, tasks), null);
  // Made in the same second as the merge: git keeps no fraction.
  assert.equal(squashTitle(log('Fix blocked tasks', 'Add a filter'), TITLE, after), 'Add a filter');
  assert.equal(squashTitle(log('Fix blocked tasks'), TITLE, after), TITLE);
});

test('localMergeMessage: the task is still found by the message, whatever the title', () => {
  const body = squashMessage({ title: 'Fix blocked tasks', subjects: '* Fix blocked tasks\n* Address review', taskId: 'T-1' });
  assert.equal(body, 'Fix blocked tasks\n\n* Fix blocked tasks\n* Address review\n\nTask: T-1\n');
  const at = '2026-12-28T10:00:00+09:00';
  assert.deepEqual(queueCommitOf(`${'a'.repeat(40)}\x1f${at}\x1f${body}\x1e`, 'T-1', '2026-12-28T00:00:00.000Z'), { commit: 'a'.repeat(40), at });
});
