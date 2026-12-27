import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keptNotice, nextNotices, noticeVerdict, queuedNotices, solvedNote } from '../src/shared/notices';
import type { Notice } from '../src/shared/types';

const note = (id: string, more: Partial<Notice> = {}): Notice => ({ id, workerId: 'W-1', taskId: 'T-1', kind: 'ci', body: id, at: '2026-12-27T10:00:00.000Z', ...more });
const facts = (open: boolean | null, conflicts: boolean | null, queued = false) => ({ open, conflicts, queued });

test('notices: the same notice is kept once while it waits', () => {
  const list = keptNotice([], note('a'))!;
  assert.equal(list.length, 1);
  assert.equal(keptNotice(list, note('b', { body: 'a' })), null);
  assert.equal(keptNotice(list, note('b', { body: 'a', taskId: 'T-2' }))?.length, 2);
  assert.equal(keptNotice(list, note('b', { body: 'a', kind: 'queue' }))?.length, 2);
});

test('notices: a Worker gets all of one task together, the oldest one\'s first', () => {
  const list = [note('x', { workerId: 'W-2' }), note('a'), note('b', { taskId: 'T-2' }), note('c')];
  assert.deepEqual(nextNotices(list, 'W-1').map((n) => n.id), ['a', 'c']);
  assert.deepEqual(nextNotices(list, 'W-9'), []);
});

test('notices: only those the task was queued for leave with it', () => {
  assert.deepEqual(queuedNotices([note('a'), note('b', { from: 'pr_open' })], 'T-1').map((n) => n.id), ['b']);
});

test('notices: one whose work is merged, closed or gone is over', () => {
  for (const kind of ['review', 'ci', 'conflict', 'queue'] as const) assert.equal(noticeVerdict({ kind }, facts(false, null)), 'over');
  assert.equal(noticeVerdict({ kind: 'ci' }, facts(true, null)), 'holds');
});

test('notices: a conflict that is gone is solved, one that is there still holds', () => {
  assert.equal(noticeVerdict({ kind: 'conflict' }, facts(true, true)), 'holds');
  assert.equal(noticeVerdict({ kind: 'conflict' }, facts(true, false)), 'solved');
  assert.equal(noticeVerdict({ kind: 'queue', conflict: true }, facts(true, false)), 'solved');
  assert.equal(noticeVerdict({ kind: 'queue' }, facts(true, false)), 'holds', 'a failed test is not a conflict');
  assert.equal(noticeVerdict({ kind: 'queue' }, facts(true, true, true)), 'solved', 'the queue has it again');
});

test('notices: what cannot be read is unknown, not over', () => {
  assert.equal(noticeVerdict({ kind: 'ci' }, facts(null, null)), 'unknown');
  assert.equal(noticeVerdict({ kind: 'conflict' }, facts(true, null)), 'unknown');
});

test('notices: the Dispatcher hears of a conflict that solved itself, unless the queue has the merge', () => {
  const task = { id: 'T-1', title: 'Change', branch: 'agent/t-1' };
  assert.match(solvedNote(task, { queued: false })!, /conflict of T-1 "Change" \(agent\/t-1\).*still unmerged/);
  assert.equal(solvedNote(task, { queued: true }), null);
});
