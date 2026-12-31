import { test } from 'node:test';
import assert from 'node:assert/strict';
import { queueRows, withPlan, type QueueRow } from '../src/shared/mergeQueue';
import { mergeParts, mergeRail, mergeSteps, prsOutsideQueue, recentMerges, RECENT_MERGES } from '../src/shared/mergeSide';
import type { MergeQueueEntry, Task } from '../src/shared/types';

const NOW = '2026-12-31T10:00:00.000Z';
const pr = (n: number) => `https://github.com/o/demo/pull/${n}`;
const entry = (n: number, more: Partial<MergeQueueEntry> = {}): MergeQueueEntry => ({ taskId: `T-${n}`, prUrl: pr(n), phase: 'waiting', since: NOW, ...more });
const tasks = [1, 2, 3].map((n) => ({ id: `T-${n}`, title: `Change ${n}`, repo: 'demo', workerId: `W-${n}`, prUrl: pr(n), prState: 'OPEN' as const, status: 'pr_open' as const }));
const rows = (...q: MergeQueueEntry[]) => queueRows(q, tasks);
const steps = (r: QueueRow) => mergeSteps(r).map((s) => `${s.step}:${s.seg}`).join(' ');

test('mergeSide: a PR goes through its base, CI, tests and merge; the screens only when they are compared', () => {
  assert.equal(steps(rows(entry(1, { phase: 'checks' }))[0]), 'updating:done checks:cur testing:todo merging:todo');
  assert.equal(steps(rows(entry(1, { phase: 'checks', screens: true }))[0]), 'updating:done checks:cur testing:todo visual:todo merging:todo');
  // Compared though its first read did not say so.
  assert.equal(steps(rows(entry(1, { phase: 'visual' }))[0]), 'updating:done checks:done testing:done visual:cur merging:todo');
});

test('mergeSide: a local-only branch has its tests, or its build, then the merge', () => {
  const local = (phase: MergeQueueEntry['phase']) => rows(entry(1, { prUrl: '', branch: 'agent/t-1', repo: 'demo', phase }))[0];
  assert.equal(steps(local('testing')), 'testing:cur merging:todo');
  assert.equal(steps(local('building')), 'building:cur merging:todo');
});

test('mergeSide: tests that do not run are no step: the build in their place, or nothing', () => {
  assert.equal(steps(rows(entry(1, { phase: 'checks', runs: 'build' }))[0]), 'updating:done checks:cur building:todo merging:todo');
  assert.equal(steps(rows(entry(1, { phase: 'merging', runs: 'build' }))[0]), 'updating:done checks:done building:done merging:cur');
  assert.equal(steps(rows(entry(1, { phase: 'merging', runs: 'none' }))[0]), 'updating:done checks:done merging:cur');
});

test('mergeSide: the one being merged heads the section, also behind an entry its Worker holds; none between merges', () => {
  const p = mergeParts(rows(entry(1), entry(2, { phase: 'testing' }), entry(3, { left: { why: 'tests', at: NOW } })));
  assert.deepEqual([p.head?.taskId, p.line.map((r) => r.pos), p.left.map((r) => r.leftAt)], ['T-2', [1], [NOW]]);
  assert.equal(mergeParts(rows(entry(1), entry(2))).head, null);
});

test('mergeSide: the rail counts the line in grey, what left it first and in red, and nothing when empty', () => {
  assert.deepEqual(mergeRail(rows(entry(1, { phase: 'testing' }), entry(2))), { kind: 'run', n: 2, badge: 'plain' });
  assert.deepEqual(mergeRail(rows(entry(1), entry(2), entry(3, { left: { why: 'tests', at: NOW } }))), { kind: 'wait', n: 1, badge: 'err' });
  assert.deepEqual(mergeRail([]), { kind: 'wait', n: 0, badge: null });
});

test('mergeSide: a PR the queue lists, in line or left, is not among the PRs in review', () => {
  const q = [entry(1), entry(2, { prUrl: pr(2).toUpperCase(), left: { why: 'conflict', at: NOW } })];
  assert.deepEqual(prsOutsideQueue(tasks, q).map((x) => x.id), ['T-3']);
});

test('mergeSide: the last merges come newest first, a PR once, PRs and branches alike', () => {
  const done = (n: number, more: Partial<Task>) => ({ id: `T-${n}`, prUrl: null, prState: null, mergeCommit: null, mergedAt: `2026-12-31T0${n}:00:00.000Z`, ...more }) as Task;
  const list = [done(1, { prUrl: pr(1), prState: 'MERGED' }), done(2, { mergeCommit: 'abc' }), done(3, { prUrl: pr(1), prState: 'MERGED' }), done(4, { mergedAt: null }), done(5, { prUrl: pr(5), prState: 'OPEN' })];
  assert.deepEqual(recentMerges(list).map((x) => x.id), ['T-3', 'T-2']);
  assert.equal(recentMerges(Array.from({ length: 9 }, (_, i) => done(i + 1, { mergeCommit: `c${i}` }))).length, RECENT_MERGES);
});

test('mergeSide: the entry notes what will run on it once, and is the same object when nothing changed', () => {
  const e = entry(1), on = withPlan(e, { screens: true, runs: 'build' });
  assert.deepEqual([on.screens, on.runs], [true, 'build']);
  assert.equal(withPlan(on, { screens: true, runs: 'build' }), on);
  assert.equal(withPlan(e, {}), e);
  assert.deepEqual([withPlan(on, {}).screens, withPlan(on, {}).runs], [false, undefined]);
});

test('mergeSide: a step that is done without a run says so, one that ran or is not done yet does not (T-0880)', () => {
  const reused = (e: MergeQueueEntry) => mergeSteps(rows(e)[0]).filter((s) => s.reused).map((s) => s.step);
  const e = withPlan(entry(1, { phase: 'visual' }), { screens: true, reused: { tests: true, screens: true } });
  assert.deepEqual(reused(e), ['testing']);
  assert.deepEqual(reused({ ...e, phase: 'merging' }), ['testing', 'visual']);
  assert.deepEqual(reused({ ...e, phase: 'testing' }), []);
  assert.deepEqual(reused(entry(1, { phase: 'merging', screens: true })), []);
  assert.equal(withPlan(e, { screens: true, reused: { tests: true, screens: true } }), e);
});
