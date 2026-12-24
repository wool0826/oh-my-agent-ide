import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holdAnswer, holdAsked, holdHeard, holdLive, mergeAnyway, mergedNote, staleHolds } from '../src/shared/mergeHold';
import { headEntry, leave, nextStep, removeEntry } from '../src/shared/mergeQueue';
import { awayVerdict } from '../src/shared/awayMode';
import type { MergeQueueEntry, Task } from '../src/shared/types';

const NOW = '2026-12-24T10:00:00.000Z';
const pr = (n: number) => `https://github.com/o/demo/pull/${n}`;
const task = (n: number, prState: Task['prState'] = 'OPEN') => ({ id: `T-${n}`, title: `Change ${n}`, prUrl: pr(n), prState, status: 'pr_open' as Task['status'] });
const entry = (n: number): MergeQueueEntry => ({ taskId: `T-${n}`, prUrl: pr(n), phase: 'waiting', since: NOW });
const hold = { taskId: 'T-1', prUrl: pr(1) };
/** T-1 held because its screens could not be compared, T-2 still in line. */
const held = leave([entry(1), entry(2)], 'T-1', 'visualError', NOW, 'failed before comparing');
const card = (id: string, more: Record<string, unknown> = {}) => ({ id, status: 'pending' as const, mergeHold: hold, ...more });

test('merge hold: a held PR does not block the others in the queue', () => {
  assert.equal(headEntry(held)?.taskId, 'T-2');
  assert.equal(held[0]!.left?.detail, 'failed before comparing');
});

test('merge hold: one card per held PR, withdrawn once the PR is no longer held', () => {
  assert.equal(holdLive(hold, held), true);
  assert.equal(holdAsked([card('a')], hold), true);
  assert.equal(holdAsked([card('a', { status: 'answered' })], hold), false);
  assert.equal(holdAsked([card('a')], { taskId: 'T-2', prUrl: pr(2) }), false);
  // The task's later PR is another hold: the card of the earlier one does not stand for it.
  assert.equal(holdAsked([card('a')], { taskId: 'T-1', prUrl: pr(7) }), false);
  assert.deepEqual(staleHolds([card('a')], held), []);
  // Taken out of the queue, put back from its row, or out for another reason: the card asks nothing any more.
  assert.deepEqual(staleHolds([card('a')], removeEntry(held, 'T-1')), ['a']);
  assert.deepEqual(staleHolds([card('a')], [entry(1), entry(2)]), ['a']);
  assert.deepEqual(staleHolds([card('a')], leave([entry(1)], 'T-1', 'conflict', NOW)), ['a']);
  // An answered card and one of another kind are left alone.
  assert.deepEqual(staleHolds([card('a', { status: 'answered' }), { id: 'b', status: 'pending' as const }], []), []);
});

test('merge hold: only the first option merges, and only a PR still held and open', () => {
  assert.equal(holdAnswer(hold, 'Merge anyway', 'Merge anyway', held, task(1)), 'merge');
  assert.equal(holdAnswer(hold, 'Keep held', 'Merge anyway', held, task(1)), 'held');
  assert.equal(holdAnswer(hold, 'yes, go on', 'Merge anyway', held, task(1)), 'held');
  assert.equal(holdAnswer(hold, 'Merge anyway', 'Merge anyway', held, task(1, 'MERGED')), 'gone');
  assert.equal(holdAnswer(hold, 'Merge anyway', 'Merge anyway', held, null), 'gone');
  // The task opened another PR since: the answer was not about that one.
  assert.equal(holdAnswer(hold, 'Merge anyway', 'Merge anyway', held, { ...task(1), prUrl: pr(7) }), 'gone');
  assert.equal(holdAnswer(hold, 'Merge anyway', 'Merge anyway', [entry(1)], task(1)), 'gone');
  assert.match(holdHeard('Merge anyway', 'merge'), /back in the merge queue and merges without the screen check/);
  assert.match(holdHeard('Keep held', 'held'), /stays out of the merge queue/);
  assert.match(holdHeard('Merge anyway', 'gone'), /nothing done/);
});

test('merge hold: "merge anyway" puts the PR at the back, to merge without the screen check', () => {
  const q = mergeAnyway(held, [task(1), task(2)], 'T-1', NOW);
  assert.deepEqual(q.map((e) => `${e.taskId}${e.left ? ':left' : ''}${e.noVisual ? ':noVisual' : ''}`), ['T-2', 'T-1:noVisual']);
  const facts = { state: 'OPEN' as const, headSha: 'a', behind: 0, mergeable: 'MERGEABLE', checks: { ci: 'passing' as const, failed: [], conflicts: false, review: null }, names: [], busy: false, visual: { state: 'error' as const } };
  assert.deepEqual(nextStep(q[1]!, facts, Date.parse(NOW)), { do: 'merge' });
  assert.deepEqual(nextStep(q[0]!, facts, Date.parse(NOW)), { do: 'leave', why: 'visualError' });
  // A PR that is not open does not come back.
  assert.deepEqual(mergeAnyway(held, [task(1, 'CLOSED')], 'T-1', NOW), held);
});

test('merge hold: while the user is away the card waits for them', () => {
  const d = { source: 'dispatcher' as const, title: 'Screens of #1 "Change 1" could not be compared. Merge anyway?', userOnly: true, options: [{ label: 'Merge anyway' }, { label: 'Keep held' }] };
  assert.deepEqual(awayVerdict(d, { limited: false } as Parameters<typeof awayVerdict>[1]), { kind: 'wait', why: 'user' });
});

test('merge hold: the Dispatcher hears of a merge that was not compared, or has new screens, only once it merged', () => {
  assert.equal(mergedNote(task(1), { noVisual: false, fresh: [] }), null);
  assert.match(mergedNote(task(1), { noVisual: true, fresh: [] })!, /^T-1 "Change 1" was merged; its screens were not compared \(the user said to merge it anyway\)\.$/);
  assert.match(mergedNote(task(1), { noVisual: false, fresh: ['menu-dark', 'menu-light'] })!, /was merged; new screens with no baseline picture: menu-dark, menu-light/);
});
