import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holdAnswer, holdAsked, holdHeard, holdLive, mergeAnyway, mergedNote, staleHolds, tryAgain } from '../src/shared/mergeHold';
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
  assert.equal(holdAnswer(hold, 'Merge anyway', ['Merge anyway'], held, task(1)), 'merge');
  assert.equal(holdAnswer(hold, 'Keep held', ['Merge anyway'], held, task(1)), 'held');
  assert.equal(holdAnswer(hold, 'yes, go on', ['Merge anyway'], held, task(1)), 'held');
  assert.equal(holdAnswer(hold, 'Merge anyway', ['Merge anyway'], held, task(1, 'MERGED')), 'gone');
  assert.equal(holdAnswer(hold, 'Merge anyway', ['Merge anyway'], held, null), 'gone');
  // The task opened another PR since: the answer was not about that one.
  assert.equal(holdAnswer(hold, 'Merge anyway', ['Merge anyway'], held, { ...task(1), prUrl: pr(7) }), 'gone');
  assert.equal(holdAnswer(hold, 'Merge anyway', ['Merge anyway'], [entry(1)], task(1)), 'gone');
  assert.match(holdHeard('Merge anyway', 'merge'), /back in the merge queue and merges without the screen check/);
  assert.match(holdHeard('Keep held', 'held'), /stays out of the merge queue/);
  assert.match(holdHeard('Merge anyway', 'gone'), /nothing done/);
  assert.match(holdHeard('Merge anyway', 'words'), /not done yet: .*stays out of the merge queue.*compares its screens again/);
  assert.match(holdHeard('Try again', 'words', 'unfinished'), /not done yet: .*the merge stays out.*runs its checks again/);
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
  assert.match(mergedNote(task(1), { buildOnly: true })!, /^T-1 "Change 1" was merged; its tests, e2e files and screens were not checked on what merged \(the merge policy is build only\)\.$/);
  assert.match(mergedNote(task(1), { noVisual: false, fresh: ['menu-dark', 'menu-light'] })!, /was merged; new screens with no baseline picture: menu-dark, menu-light/);
});

test('merge hold: a PR whose e2e files could not be run is held the same way, and merges without them on the user\'s word', () => {
  const e2e = { ...hold, kind: 'e2e' as const };
  const heldE2e = leave([entry(1), entry(2)], 'T-1', 'e2eError', NOW, 'the build failed');
  // A hold asks about its own reason only.
  assert.equal(holdLive(e2e, heldE2e), true);
  assert.equal(holdLive(hold, heldE2e), false);
  assert.equal(holdLive(e2e, held), false);
  assert.equal(holdAsked([card('a')], e2e), false);
  assert.equal(holdAsked([card('a', { mergeHold: e2e })], e2e), true);
  assert.deepEqual(staleHolds([card('a', { mergeHold: e2e })], held), ['a']);
  const q = mergeAnyway(heldE2e, [task(1), task(2)], 'T-1', NOW, 'e2e');
  assert.deepEqual(q.map((e) => `${e.taskId}${e.noVisual ? ':noVisual' : ''}${e.noE2e ? ':noE2e' : ''}`), ['T-2', 'T-1:noE2e']);
  // Held next because its screens could not be compared: what the user allowed before stays allowed.
  const again = mergeAnyway(leave(q, 'T-1', 'visualError', NOW), [task(1), task(2)], 'T-1', NOW);
  assert.deepEqual(again.map((e) => `${e.taskId}${e.noVisual ? ':noVisual' : ''}${e.noE2e ? ':noE2e' : ''}`), ['T-2', 'T-1:noVisual:noE2e']);
  assert.match(holdHeard('Merge anyway', 'merge', 'e2e'), /merges without its e2e files; its other checks still run/);
  assert.match(holdHeard('Keep held', 'held', 'e2e'), /runs its e2e files again/);
  assert.match(mergedNote(task(1), { noVisual: false, noE2e: true, fresh: [] })!, /was merged; its e2e files were not run on what merged \(the user said to merge it anyway\)\.$/);
  // The queue leaves on it, like on tests that could not run.
  const facts = { state: 'OPEN' as const, headSha: 'a', behind: 0, mergeable: 'MERGEABLE', checks: { ci: 'passing' as const, failed: [], conflicts: false, review: null }, names: [], busy: false, tests: { state: 'e2eError' as const } };
  assert.deepEqual(nextStep(entry(1), facts, Date.parse(NOW)), { do: 'leave', why: 'e2eError' });
});

test('merge hold: a merge whose checks did not finish twice asks to try again or hand it over, for a PR and a local-only branch', () => {
  const labels = ['Try again', 'Hand to its Worker'];
  const twice = (e: MergeQueueEntry) => leave([{ ...e, unfinished: 2 }, entry(2)], 'T-1', 'testsError', NOW, 'npm test did not finish');
  const heldPr = twice(entry(1));
  const stuck = { ...hold, kind: 'unfinished' as const };
  assert.equal(holdLive(stuck, heldPr), true);
  assert.equal(holdLive(stuck, leave([{ ...entry(1), unfinished: 1 }], 'T-1', 'testsError', NOW)), false);
  assert.equal(holdAnswer(stuck, 'Try again', labels, heldPr, task(1)), 'again');
  assert.equal(holdAnswer(stuck, 'Hand to its Worker', labels, heldPr, task(1)), 'worker');
  assert.equal(holdAnswer(stuck, 'later', labels, heldPr, task(1)), 'held');
  assert.equal(holdAnswer(stuck, 'Try again', labels, heldPr, task(1, 'MERGED')), 'gone');
  // Back at the end of the line, its tries counted from the start, and the card is over.
  const q = tryAgain(heldPr, [task(1), task(2)], 'T-1', NOW);
  assert.deepEqual(q.map((e) => [e.taskId, !!e.left, e.unfinished]), [['T-2', false, undefined], ['T-1', false, undefined]]);
  assert.deepEqual(staleHolds([card('a', { mergeHold: stuck })], q), ['a']);

  const local = { taskId: 'T-1', prUrl: '', branch: 'agent/t-1', repo: 'demo' };
  const heldLocal = twice({ ...local, phase: 'waiting', since: NOW });
  const mine = { prUrl: null, prState: null, branch: 'agent/t-1', status: 'done' as const };
  assert.equal(holdAnswer({ ...local, kind: 'unfinished' }, 'Try again', labels, heldLocal, mine), 'again');
  assert.equal(holdAnswer({ ...local, kind: 'unfinished' }, 'Try again', labels, heldLocal, { ...mine, mergeCommit: 'abc' }), 'gone');
  const back = tryAgain(heldLocal, [], 'T-1', NOW).find((e) => e.taskId === 'T-1')!;
  assert.deepEqual([back.branch, back.repo, back.left, back.unfinished], ['agent/t-1', 'demo', undefined, undefined]);
});
