import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearPolicy, dispatcherPolicyNote, endOfDay, livePolicies, setPolicy, waiverFor, waivers, withWaiver, workerPolicyLine, type MergePolicy } from '../src/shared/mergePolicy';
import type { PrChecks } from '../src/shared/types';

const NOW = new Date(2026, 11, 17, 10, 0).getTime();
const today: MergePolicy = { scope: 'today', until: endOfDay(new Date(NOW)), by: 'dispatcher', at: new Date(NOW).toISOString() };
const task: MergePolicy = { scope: 'task', taskId: 'T-0001', until: new Date(NOW + 7 * 864e5).toISOString(), by: 'user', at: new Date(NOW).toISOString() };
const tasks = [{ id: 'T-0001', prState: 'OPEN' as const, prUrl: 'https://github.com/o/r/pull/1' }, { id: 'T-0002', prState: null, prUrl: null }];

test('mergePolicy: today ends at the end of the local day', () => {
  const end = new Date(endOfDay(new Date(NOW)));
  assert.equal(end.getDate(), 17);
  assert.equal(end.getHours(), 23);
  assert.equal(end.getMinutes(), 59);
});

test('mergePolicy: a policy holds until its end, and a task\'s only while its PR is open', () => {
  assert.deepEqual(livePolicies([today, task], NOW, tasks), [today, task]);
  assert.deepEqual(livePolicies([today], Date.parse(today.until) + 1, tasks), []);
  assert.deepEqual(livePolicies([task], NOW, [{ id: 'T-0001', prState: 'MERGED' }]), []);
  assert.deepEqual(livePolicies([task], NOW, []), []);
  assert.deepEqual(livePolicies(undefined, NOW, tasks), []);
});

test('mergePolicy: one policy for today and one per task; a new one replaces the same scope\'s', () => {
  const later = { ...today, by: 'user' as const };
  assert.deepEqual(setPolicy([today, task], later), [task, later]);
  assert.deepEqual(setPolicy([task], { ...task, taskId: 'T-0002' }).length, 2);
  assert.deepEqual(clearPolicy([today, task], 'task', 'T-0001'), [today]);
  assert.deepEqual(clearPolicy([today, task], 'today'), [task]);
});

test('mergePolicy: a task\'s own waiver first, then today\'s', () => {
  assert.equal(waiverFor([today, task], 'T-0001'), 'task');
  assert.equal(waiverFor([today, task], 'T-0002'), 'today');
  assert.equal(waiverFor([task], 'T-0002'), null);
});

test('mergePolicy: a follow-up task on a waived task\'s PR is waived with it', () => {
  const list = [{ id: 'T-0001', prUrl: 'https://github.com/o/r/pull/1' }, { id: 'T-0003', prUrl: 'https://github.com/O/R/pull/1' }, { id: 'T-0004', prUrl: null }];
  assert.deepEqual([...waivers([task], list)], [['T-0001', 'task'], ['T-0003', 'task']]);
  assert.deepEqual([...waivers([today], list)], [['T-0001', 'today'], ['T-0003', 'today']]);
});

test('mergePolicy: the PR checks carry the waiver, and stay the same object when it did not change', () => {
  const c: PrChecks = { ci: 'failing', failed: ['CI / a'], conflicts: false, review: null };
  assert.equal(withWaiver(c, null), c);
  const w = withWaiver(c, 'today');
  assert.equal(w.waived, 'today');
  assert.equal(withWaiver(w, 'today'), w);
  assert.equal('waived' in withWaiver(w, null), false);
});

test('mergePolicy: the Worker hears whether it may merge with failing checks', () => {
  assert.match(workerPolicyLine([today], 'T-0002'), /CI is waived for every PR until 23:59 today/);
  assert.match(workerPolicyLine([task], 'T-0001'), /waived for this task's PR until it is merged/);
  const none = workerPolicyLine([], 'T-0001');
  assert.match(none, /CI is not waived/);
  assert.match(none, /no checks has nothing to wait for/);
  assert.match(workerPolicyLine([today], 'T-0002'), /no checks has nothing to wait for/);
  assert.match(none, /do not merge yourself/);
});

test('mergePolicy: the Dispatcher hears of a waiver, and nothing without one', () => {
  assert.equal(dispatcherPolicyNote([], tasks), null);
  const note = dispatcherPolicyNote([today, task], tasks)!;
  assert.match(note, /^\[Merge policy\] CI is waived for every PR until 23:59 today; T-0001 \(https:\/\/github.com\/o\/r\/pull\/1\)/);
});
