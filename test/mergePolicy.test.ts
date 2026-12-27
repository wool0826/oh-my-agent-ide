import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checksFor, ciWaivers, clearPolicy, dispatcherPolicyNote, endOfDay, forgetRepo, livePolicies, localPolicyLine, setChecks, setPolicy, waiverFor, waivers, withWaiver, workerPolicyLine, type MergePolicy } from '../src/shared/mergePolicy';
import type { CiWaiver, MergeChecks, PrChecks } from '../src/shared/types';

const NOW = new Date(2026, 11, 17, 10, 0).getTime();
const today: CiWaiver = { scope: 'today', until: endOfDay(new Date(NOW)), by: 'dispatcher', at: new Date(NOW).toISOString() };
const task: CiWaiver = { scope: 'task', taskId: 'T-0001', until: new Date(NOW + 7 * 864e5).toISOString(), by: 'user', at: new Date(NOW).toISOString() };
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

// ── the queue's own checks: full or build only (T-0659) ──

const checks = (ps: MergePolicy[], value: MergeChecks, repo: string | null) => setChecks(ps, { repo, checks: value, by: 'dispatcher', at: new Date(NOW).toISOString() });

test('mergePolicy: the queue runs every check until it is told otherwise', () => {
  assert.equal(checksFor([], 'demo'), 'full');
  assert.equal(checksFor([today, task], 'demo'), 'full');
  assert.equal(checksFor([], null), 'full');
});

test('mergePolicy: build only holds for one repository or for all, and full takes it off again', () => {
  const one = checks([today], 'build', 'demo');
  assert.deepEqual([checksFor(one, 'demo'), checksFor(one, 'other'), checksFor(one, null)], ['build', 'full', 'full']);
  assert.deepEqual(checks(one, 'full', 'demo'), [today], 'nothing is left of it');
  const all = checks(one, 'build', null);
  assert.deepEqual([checksFor(all, 'demo'), checksFor(all, 'other')], ['build', 'build']);
  // One repository tested again while the rest is not; then all of them at once.
  const but = checks(all, 'full', 'demo');
  assert.deepEqual([checksFor(but, 'demo'), checksFor(but, 'other')], ['full', 'build']);
  assert.deepEqual(checks(but, 'full', null), [today]);
  assert.deepEqual(checks(one, 'full', null), [today], 'full for all takes a repository\'s own build only off too');
});

test('mergePolicy: build only has no end of its own, and is no CI waiver', () => {
  const ps = checks([today], 'build', null);
  assert.equal(checksFor(livePolicies(ps, NOW + 60 * 864e5, []), 'demo'), 'build');
  assert.deepEqual(ciWaivers(ps), [today]);
  assert.equal(waiverFor(checks([], 'build', null), 'T-0001'), null);
  assert.deepEqual(clearPolicy(ps, 'today').map((p) => p.scope), ['checks']);
  assert.equal(setPolicy(ps, today).length, 2);
});

test('mergePolicy: the Worker hears that no tests run at the merge, and which checks do', () => {
  const ps = checks([], 'build', 'demo');
  const line = workerPolicyLine(ps, 'T-0001', 'demo');
  assert.match(line, /CI is not waived/);
  assert.match(line, /call request_merge once typecheck, lint and build pass/);
  assert.match(line, /npm test, the e2e files and the screen comparison are NOT run at the merge/);
  assert.doesNotMatch(line, /local tests and build pass/);
  assert.equal(workerPolicyLine(ps, 'T-0001', 'other'), workerPolicyLine([], 'T-0001'));
  assert.match(localPolicyLine(ps, 'demo')!, /NOT run at the merge/);
  assert.equal(localPolicyLine(ps, 'other'), null);
});

test('mergePolicy: the Dispatcher reads under each turn where the queue is build only, since when, and that the app ends it', () => {
  const one = dispatcherPolicyNote(checks([], 'build', 'demo'), tasks)!;
  assert.match(one, /^\[Merge policy\] The merge queue is BUILD ONLY for demo \(since 2026-12-17\): .*the app runs every check once on the default branch, sets it back to full/);
  assert.doesNotMatch(one, /remind/);
  const but = dispatcherPolicyNote(checks(checks([today], 'build', null), 'full', 'demo'), tasks)!;
  assert.match(but, /CI is waived for every PR until 23:59 today\. The merge queue is BUILD ONLY for every repository \(since 2026-12-17\) except demo:/);
  assert.equal(dispatcherPolicyNote(checks(checks([], 'build', 'demo'), 'full', 'demo'), tasks), null);
});

test('mergePolicy: a repository is meant in any case, and a removed one leaves nothing behind', () => {
  const ps = checks([today], 'build', 'solo');
  assert.equal(checksFor(ps, 'Solo'), 'build');
  assert.deepEqual(checks(ps, 'full', 'SOLO'), [today]);
  assert.deepEqual(forgetRepo(ps, 'Solo'), [today]);
  assert.equal(forgetRepo(ps, 'other').length, 2);
  assert.equal(checksFor(forgetRepo(checks([], 'build', null), 'solo'), 'solo'), 'build', 'the one for all stays');
});
