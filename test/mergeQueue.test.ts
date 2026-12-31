import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keptOutput, leftOnTests, putBackNote, runMode, E2E_COMMAND, E2E_MS, MERGE_QUEUE, MERGE_SENT_MS, checkCommands, e2eEnd, enqueue, installsPackages, headEntry, heldInTurn, releaseHeld, leftDetail, handBackBody, localStep, mergeRefusal, ownMergeTarget, selfMergeRefusal, turnOn, outputTail, requestEntry, requestedText, testsBody, inPhase, knownQueue, leave, leftKey, leftNote, merged, mergeGoing, newlyLeft, nextStep, phaseKey, prMark, prune, queueRows, queuedPrs, queuePlace, readyToQueue, removeEntry, tickAfter, updateRefused, updating, type QueueFacts } from '../src/shared/mergeQueue';
import { tr } from '../src/shared/i18n';
import type { MergeQueueEntry, PrChecks, Task } from '../src/shared/types';

const NOW = '2026-11-26T10:00:00.000Z';
const at = (ms: number) => Date.parse(NOW) + ms;
const ok: PrChecks = { ci: 'passing', failed: [], conflicts: false, review: null };
const pr = (n: number, repo = 'demo') => `https://github.com/o/${repo}/pull/${n}`;
const task = (n: number, more: Record<string, unknown> = {}) => ({
  id: `T-${n}`, title: `Change ${n}`, repo: 'demo', workerId: `W-${n}`, prUrl: pr(n) as string | null, prState: 'OPEN' as Task['prState'], status: 'pr_open' as Task['status'],
  createdAt: `2026-11-26T09:0${n}:00.000Z`, prChecks: ok as PrChecks | null, ...more,
});
const tasks = [task(1), task(2), task(3)];
const entry = (more: Partial<MergeQueueEntry> = {}): MergeQueueEntry => ({ taskId: 'T-1', prUrl: pr(1), phase: 'waiting', since: NOW, ...more });
const facts = (more: Partial<QueueFacts> = {}): QueueFacts => ({ state: 'OPEN', headSha: 'aaa', behind: 0, mergeable: 'MERGEABLE', checks: ok, names: ['test'], busy: false, ...more });
const ids = (q: readonly MergeQueueEntry[]) => q.map((e) => `${e.taskId}${e.left ? `:${e.left.why}` : ''}`);

test('mergeQueue: PRs join at the back in the order given, each PR once', () => {
  const q = enqueue([], tasks, ['T-2', 'T-1', 'T-2'], NOW);
  assert.deepEqual(ids(q), ['T-2', 'T-1']);
  assert.deepEqual(q[0], { taskId: 'T-2', prUrl: pr(2), phase: 'waiting', since: NOW });
  assert.deepEqual(ids(enqueue(q, tasks, ['T-1', 'T-3'], NOW)), ['T-2', 'T-1', 'T-3']);
});

test('mergeQueue: a task without an open PR, or unknown, does not join', () => {
  const list = [task(1, { prState: 'MERGED' }), task(2, { prUrl: null }), task(3)];
  assert.deepEqual(ids(enqueue([], list, ['T-1', 'T-2', 'T-9', 'T-3'], NOW)), ['T-3']);
});

test('mergeQueue: a follow-up task on a PR already in line does not add it twice', () => {
  const list = [task(1), task(2, { prUrl: pr(1).toUpperCase() })];
  assert.deepEqual(ids(enqueue([], list, ['T-1', 'T-2'], NOW)), ['T-1']);
});

test('mergeQueue: a PR that left comes back at the back when added again', () => {
  const q = leave(enqueue([], tasks, ['T-1', 'T-2'], NOW), 'T-1', 'ciFailed', NOW);
  assert.deepEqual(ids(q), ['T-1:ciFailed', 'T-2']);
  const again = enqueue(q, tasks, ['T-1'], NOW);
  assert.deepEqual(ids(again), ['T-2', 'T-1']);
  assert.equal(again[1].left, undefined);
});

test('mergeQueue: a confirmed Merge says its phase in the queue, or in line until the queue shows it', () => {
  const q = [entry({ phase: 'checks' }), entry({ taskId: 'T-2', prUrl: pr(2), left: { why: 'ciFailed', at: NOW } })];
  assert.equal(mergeGoing(q, pr(1).toUpperCase(), undefined, at(0)), 'checks');
  assert.equal(mergeGoing(q, pr(2), undefined, at(0)), null);
  assert.equal(mergeGoing(q, pr(3), at(0), at(MERGE_SENT_MS - 1)), 'waiting');
  assert.equal(mergeGoing(q, pr(3), at(0), at(MERGE_SENT_MS)), null);
  assert.equal(mergeGoing(q, pr(2), at(-5), at(0)), null);
});

test('mergeQueue: a PR row says where its merge is, else what holds it up, a conflict first, else in review (T-0646)', () => {
  const mark = (prChecks: PrChecks | null, q: MergeQueueEntry[] = []) => { const m = prMark({ prUrl: pr(1), prChecks }, q, undefined, at(0)); return `${m.tone} ${m.key}`; };
  const c = (more: Partial<PrChecks>): PrChecks => ({ ...ok, ...more });
  assert.equal(mark(null), 'open st.inReview');
  assert.equal(mark(ok), 'open st.inReview');
  assert.equal(mark(c({ review: 'required' })), 'open st.inReview');
  assert.equal(mark(c({ ci: 'pending' })), 'open pr.ciPending');
  assert.equal(mark(c({ ci: 'pending', conflicts: true })), 'bad pr.conflicts');
  assert.equal(mark(c({ ci: 'failing', failed: ['test'] })), 'bad pr.ciFailing');
  assert.equal(mark(c({ ci: 'failing', failed: ['test'], onMain: ['test'] })), 'open st.inReview');
  assert.equal(mark(c({ review: 'changes' })), 'warn pr.changes');
  assert.equal(mark(c({ ci: 'pending' }), [entry({ phase: 'checks' })]), 'open mq.checks');
});

test('mergeQueue: the front is the first PR still in line', () => {
  const q = leave(enqueue([], tasks, ['T-1', 'T-2'], NOW), 'T-1', 'conflict', NOW);
  assert.equal(headEntry(q)?.taskId, 'T-2');
  assert.deepEqual([...queuedPrs(q)], [pr(2)]);
  assert.equal(headEntry(leave(q, 'T-2', 'ciFailed', NOW)), null);
});

test('mergeQueue: a PR that leaves keeps its reason, and the rest stay in line', () => {
  const q = leave(enqueue([], tasks, ['T-1', 'T-2', 'T-3'], NOW), 'T-2', 'mergeFailed', NOW, 'not allowed');
  assert.deepEqual(ids(q), ['T-1', 'T-2:mergeFailed', 'T-3']);
  assert.deepEqual(q[1].left, { why: 'mergeFailed', at: NOW, detail: 'not allowed' });
});

test('mergeQueue: taking a PR out removes it and leaves the rest in line', () => {
  const q = enqueue([], tasks, ['T-1', 'T-2', 'T-3'], NOW);
  assert.deepEqual(ids(removeEntry(q, 'T-1')), ['T-2', 'T-3']);
  assert.deepEqual(ids(removeEntry(q, 'T-3')), ['T-1', 'T-2']);
});

test('mergeQueue: clearing the line of a PR that left changes nothing else', () => {
  const q = leave(enqueue([], tasks, ['T-1'], NOW), 'T-1', 'ciFailed', NOW);
  const later = enqueue(q, tasks, ['T-2'], NOW);
  assert.deepEqual(ids(removeEntry(later, 'T-1')), ['T-2']);
});

test('mergeQueue: a merged PR\'s entry goes, and so does a closed one', () => {
  const q = enqueue([], tasks, ['T-1', 'T-2', 'T-3'], NOW);
  assert.equal(prune(q, tasks), q);
  assert.deepEqual(ids(merged(q, 'T-1')), ['T-2', 'T-3']);
  assert.deepEqual(ids(prune(q, [task(1, { prState: 'MERGED' }), tasks[1], tasks[2]])), ['T-2', 'T-3']);
  assert.deepEqual(ids(prune(q, [task(1, { prState: 'CLOSED' }), tasks[1], tasks[2]])), ['T-2', 'T-3']);
  assert.deepEqual(ids(prune(q, [tasks[0], tasks[2]])), ['T-1', 'T-3']);
});

test('mergeQueue: a saved entry that left for a reason this version no longer has is dropped on load', () => {
  const q = [entry(), entry({ taskId: 'T-2', prUrl: pr(2), left: { why: 'bundle', at: NOW } as unknown as MergeQueueEntry['left'] }), entry({ taskId: 'T-3', prUrl: pr(3), left: { why: 'ciFailed', at: NOW } })];
  assert.deepEqual(ids(knownQueue(q)), ['T-1', 'T-3:ciFailed']);
  const kept = [entry()];
  assert.equal(knownQueue(kept), kept);
});

test('mergeQueue: a PR on its base with passing checks is merged', () => {
  assert.deepEqual(nextStep(entry(), facts(), at(0)), { do: 'merge' });
  // A repository with no checks at all has nothing to wait for.
  assert.deepEqual(nextStep(entry(), facts({ checks: { ...ok, ci: 'none' } }), at(0)), { do: 'merge' });
});

test('mergeQueue: a PR behind its base takes the base first', () => {
  assert.deepEqual(nextStep(entry(), facts({ behind: 2 }), at(0)), { do: 'update' });
});

test('mergeQueue: after the base was asked in, it waits for the branch to move, then for the new head\'s checks', () => {
  const e = updating(entry(), facts(), NOW);
  assert.deepEqual(e, { taskId: 'T-1', prUrl: pr(1), phase: 'updating', since: NOW, updatedFrom: 'aaa', updates: 1, fails: 0, expectChecks: true, expectNames: ['test'] });
  // Still the old head: its passing checks do not count.
  assert.deepEqual(nextStep(e, facts({ behind: 1 }), at(1000)), { do: 'wait', phase: 'updating' });
  assert.deepEqual(nextStep(e, facts({ behind: 1 }), at(MERGE_QUEUE.headMoves + 1)), { do: 'leave', why: 'updateFailed' });
  // The new head, before its checks were registered: not "nothing to pass".
  const none = facts({ headSha: 'bbb', checks: { ...ok, ci: 'none' } });
  assert.deepEqual(nextStep(e, none, at(1000)), { do: 'wait', phase: 'checks' });
  const waiting = inPhase(e, 'checks', NOW);
  assert.deepEqual(nextStep(waiting, none, at(MERGE_QUEUE.checksAppear + 1)), { do: 'leave', why: 'timeout' });
  assert.deepEqual(nextStep(waiting, facts({ headSha: 'bbb', checks: { ...ok, ci: 'pending' } }), at(MERGE_QUEUE.checksAppear + 1)), { do: 'wait', phase: 'checks' });
  assert.deepEqual(nextStep(waiting, facts({ headSha: 'bbb' }), at(2000)), { do: 'merge' });
});

test('mergeQueue: a PR that never had checks is merged as soon as the base is in', () => {
  const e = updating(entry(), facts({ checks: { ...ok, ci: 'none' } }), NOW);
  assert.equal(e.expectChecks, false);
  assert.deepEqual(nextStep(e, facts({ headSha: 'bbb', checks: { ...ok, ci: 'none' } }), at(1000)), { do: 'merge' });
});

test('mergeQueue: a time limit counts from when its phase began, not from an earlier one', () => {
  // The update took long (the app was closed); the wait for checks starts when the new head is seen.
  const e = updating(entry(), facts(), NOW);
  const late = at(MERGE_QUEUE.checksMax * 2);
  assert.deepEqual(nextStep(e, facts({ headSha: 'bbb', checks: { ...ok, ci: 'pending' } }), late), { do: 'wait', phase: 'checks' });
  assert.equal(inPhase(e, 'checks', '2026-11-26T12:00:00.000Z').since, '2026-11-26T12:00:00.000Z');
  assert.equal(inPhase(e, 'updating', '2026-11-26T12:00:00.000Z'), e);
});

test('mergeQueue: checks that fail after the base was taken put the PR out', () => {
  const e = inPhase(updating(entry(), facts(), NOW), 'checks', NOW);
  assert.deepEqual(nextStep(e, facts({ headSha: 'bbb', checks: { ...ok, ci: 'failing', failed: ['test'] } }), at(1000)), { do: 'leave', why: 'ciFailed' });
});

test('mergeQueue: a PR failing only where main fails too is merged; a new failure puts it out', () => {
  const failing = { ...ok, ci: 'failing' as const, failed: ['CI / e2e (windows-latest, 2/4)'] };
  assert.deepEqual(nextStep(entry(), facts({ checks: { ...failing, onMain: failing.failed } }), at(0)), { do: 'merge' });
  assert.deepEqual(nextStep(entry(), facts({ checks: { ...failing, onMain: [] } }), at(0)), { do: 'leave', why: 'ciFailed' });
});

test('mergeQueue: a failure not compared with main yet is waited for', () => {
  const checks: PrChecks = { ...ok, ci: 'failing', failed: ['CI / e2e'], onMain: [], reading: ['CI / e2e'] };
  assert.deepEqual(nextStep(entry({ phase: 'checks' }), facts({ checks }), at(1000)), { do: 'wait', phase: 'checks' });
});

test('mergeQueue: a PR with CI waived is merged with failing or running checks', () => {
  assert.deepEqual(nextStep(entry(), facts({ checks: { ...ok, ci: 'failing', failed: ['test'], waived: 'task' } }), at(0)), { do: 'merge' });
  assert.deepEqual(nextStep(entry(), facts({ checks: { ...ok, ci: 'pending', waived: 'today' } }), at(0)), { do: 'merge' });
});

test('mergeQueue: a PR that moves the look has its screens compared last, and only a diff outside its intent stops it', () => {
  const v = (state: 'todo' | 'running' | 'pass' | 'diff' | 'error') => facts({ visual: { state } });
  assert.deepEqual(nextStep(entry(), v('todo'), at(0)), { do: 'visual' });
  assert.deepEqual(nextStep(entry({ phase: 'visual' }), v('running'), at(1000)), { do: 'wait', phase: 'visual' });
  assert.deepEqual(nextStep(entry({ phase: 'visual' }), v('diff'), at(1000)), { do: 'leave', why: 'visual' });
  assert.deepEqual(nextStep(entry({ phase: 'visual' }), v('pass'), at(1000)), { do: 'merge' });
  // The check could not compare: the PR is held like one whose tests could not run (T-0569), and the user is asked.
  assert.deepEqual(nextStep(entry({ phase: 'visual' }), v('error'), at(1000)), { do: 'leave', why: 'visualError' });
  assert.deepEqual(nextStep(entry(), facts({ tests: { state: 'error' } }), at(0)), { do: 'leave', why: 'testsError' });
  // The user said to merge it anyway: this entry has no screen check, whatever the check would say.
  for (const state of ['todo', 'running', 'diff', 'error'] as const) assert.deepEqual(nextStep(entry({ noVisual: true }), v(state), at(0)), { do: 'merge' });
  // Its other checks still count.
  assert.deepEqual(nextStep(entry({ noVisual: true }), facts({ tests: { state: 'fail' }, visual: { state: 'error' } }), at(0)), { do: 'leave', why: 'tests' });
  assert.equal(tr('en', leftKey('visualError')), 'screens not compared');
  assert.match(leftNote(task(1), 'visualError', 'failed before comparing'), /could not be compared .*asks the user.*\(failed before comparing\)/);
  // Not before the branch is on its base and its checks passed.
  assert.deepEqual(nextStep(entry(), facts({ behind: 1, visual: { state: 'todo' } }), at(0)), { do: 'update' });
  assert.deepEqual(nextStep(entry({ phase: 'checks' }), facts({ checks: { ...ok, ci: 'pending' }, visual: { state: 'todo' } }), at(0)), { do: 'wait', phase: 'checks' });
});

test('mergeQueue: running checks are waited for, up to the limit', () => {
  const e = entry({ phase: 'checks' });
  const pending = facts({ checks: { ...ok, ci: 'pending' } });
  assert.deepEqual(nextStep(e, pending, at(60_000)), { do: 'wait', phase: 'checks' });
  assert.deepEqual(nextStep(e, pending, at(MERGE_QUEUE.checksMax + 1)), { do: 'leave', why: 'timeout' });
});

test('mergeQueue: a conflict, a review, or a Worker at work puts the PR out', () => {
  assert.deepEqual(nextStep(entry(), facts({ mergeable: 'CONFLICTING', checks: { ...ok, conflicts: true } }), at(0)), { do: 'leave', why: 'conflict' });
  assert.deepEqual(nextStep(entry(), facts({ checks: { ...ok, review: 'changes' } }), at(0)), { do: 'leave', why: 'changes' });
  assert.deepEqual(nextStep(entry(), facts({ checks: { ...ok, review: 'required' } }), at(0)), { do: 'leave', why: 'review' });
  assert.deepEqual(nextStep(entry(), facts({ busy: true }), at(0)), { do: 'leave', why: 'worker' });
});

test('mergeQueue: while GitHub works out whether it merges, or the base could not be read, it waits', () => {
  assert.deepEqual(nextStep(entry(), facts({ mergeable: 'UNKNOWN' }), at(0)), { do: 'wait', phase: 'checks' });
  assert.deepEqual(nextStep(entry(), facts({ behind: null }), at(0)), { do: 'wait', phase: 'checks' });
});

test('mergeQueue: a base that keeps moving is taken a few times, then the PR is put out', () => {
  assert.deepEqual(nextStep(entry({ phase: 'checks', updates: MERGE_QUEUE.maxUpdates - 1 }), facts({ behind: 1 }), at(0)), { do: 'update' });
  assert.deepEqual(nextStep(entry({ phase: 'checks', updates: MERGE_QUEUE.maxUpdates }), facts({ behind: 1 }), at(0)), { do: 'leave', why: 'baseMoved' });
});

test('mergeQueue: a PR already merged or closed is not acted on', () => {
  assert.deepEqual(nextStep(entry({ phase: 'merging' }), facts({ state: 'MERGED' }), at(0)), { do: 'done' });
  assert.deepEqual(nextStep(entry(), facts({ state: 'CLOSED' }), at(0)), { do: 'gone' });
});

test('mergeQueue: after a restart the step comes from what GitHub says now, whatever phase was saved', () => {
  // Stopped in the middle of the merge, and it did not go through: the same check, then the merge again.
  assert.deepEqual(nextStep(entry({ phase: 'merging' }), facts(), at(0)), { do: 'merge' });
  assert.deepEqual(nextStep(entry({ phase: 'merging' }), facts({ behind: 1 }), at(0)), { do: 'update' });
  // Stopped while the base was being taken, and the branch did move meanwhile.
  assert.deepEqual(nextStep(updating(entry(), facts(), NOW), facts({ headSha: 'bbb', checks: { ...ok, ci: 'pending' } }), at(0)), { do: 'wait', phase: 'checks' });
});

test('mergeQueue: the rows are the PRs in line, numbered, then the ones that left', () => {
  const list = [task(1), task(2, { prChecks: { ...ok, ci: 'failing' } }), task(3)];
  const q = leave(inPhaseAt(enqueue([], list, ['T-2', 'T-1', 'T-3'], NOW), 'T-1', 'checks'), 'T-2', 'ciFailed', NOW, 'test');
  const rows = queueRows(q, list);
  assert.deepEqual(rows.map((r) => [r.taskId, r.pos, r.state, r.why, r.again]), [['T-1', 1, 'checks', null, false], ['T-3', 2, 'waiting', null, false], ['T-2', null, 'left', 'ciFailed', false]]);
  assert.deepEqual([rows[0].num, rows[0].title, rows[0].repo, rows[0].workerId, rows[2].detail], ['1', 'Change 1', 'demo', 'W-1', 'test']);
});

test('mergeQueue: a PR that left can be put back once it can be merged again', () => {
  const q = leave(enqueue([], tasks, ['T-1'], NOW), 'T-1', 'ciFailed', NOW);
  assert.equal(queueRows(q, tasks)[0].again, true);
  assert.equal(queueRows(q, [task(1, { prChecks: { ...ok, ci: 'pending' } })])[0].again, false);
  // Its Worker is still fixing it.
  assert.equal(queueRows(q, [task(1), task(4, { prUrl: pr(1), status: 'running' })])[0].again, false);
});

test('mergeQueue: "Merge N" adds the ready PRs that are not in line yet', () => {
  const list = [task(1), task(2, { prChecks: { ...ok, ci: 'pending' } }), task(3)];
  assert.deepEqual(readyToQueue(list, []).map((x) => x.id), ['T-1', 'T-3']);
  const q = leave(enqueue([], list, ['T-1', 'T-3'], NOW), 'T-3', 'ciFailed', NOW);
  // One that left can be added again; one in line is not offered a second time.
  assert.deepEqual(readyToQueue(list, q).map((x) => x.id), ['T-3']);
});

test('mergeQueue: the PR is read again soon while GitHub is in the middle of something short', () => {
  assert.equal(tickAfter(entry({ phase: 'updating' }), 'MERGEABLE', at(0)), MERGE_QUEUE.tickSoon);
  assert.equal(tickAfter(entry({ phase: 'checks' }), 'UNKNOWN', at(0)), MERGE_QUEUE.tickSoon);
  assert.equal(tickAfter(entry({ phase: 'checks' }), 'MERGEABLE', at(0)), MERGE_QUEUE.tick);
  // An answer that takes longer than a minute is asked for at the usual pace.
  assert.equal(tickAfter(entry({ phase: 'checks' }), 'UNKNOWN', at(MERGE_QUEUE.soonFor)), MERGE_QUEUE.tick);
  assert.equal(tickAfter(entry({ phase: 'updating' }), 'MERGEABLE', at(MERGE_QUEUE.soonFor)), MERGE_QUEUE.tick);
});

test('mergeQueue: the new head is not merged on its first check while another the old head had has not started', () => {
  const e = inPhase(updating(entry(), facts({ names: ['windows', 'macos'] }), NOW), 'checks', NOW);
  assert.deepEqual(e.expectNames, ['windows', 'macos']);
  const quick = facts({ headSha: 'bbb', names: ['windows'] });
  assert.deepEqual(nextStep(e, quick, at(1000)), { do: 'wait', phase: 'checks' });
  assert.deepEqual(nextStep(e, facts({ headSha: 'bbb', names: ['macos', 'windows'] }), at(1000)), { do: 'merge' });
  // A check the base dropped never comes: after the time checks get to show up, the ones that ran decide.
  assert.deepEqual(nextStep(e, quick, at(MERGE_QUEUE.checksAppear + 1)), { do: 'merge' });
  // A second update keeps the names when the head it was asked on had none yet.
  assert.deepEqual(updating(e, facts({ headSha: 'bbb', names: [], checks: { ...ok, ci: 'none' } }), NOW).expectNames, ['windows', 'macos']);
});

test('mergeQueue: a refused update is tried again, and the PR leaves after three in a row', () => {
  const once = updateRefused(entry());
  assert.equal(once?.fails, 1);
  const twice = updateRefused(once!);
  assert.equal(twice?.fails, 2);
  assert.equal(updateRefused(twice!), null);
  // An update that went through starts the count again.
  assert.equal(updating(twice!, facts(), NOW).fails, 0);
});

test('mergeQueue: the entries that left between two states are the ones to tell about', () => {
  const q = enqueue([], tasks, ['T-1', 'T-2', 'T-3'], NOW);
  // Taken out by the user: no entry left on its own, so nothing is news.
  assert.deepEqual(newlyLeft(q, removeEntry(q, 'T-1')), []);
  const left = leave(q, 'T-3', 'ciFailed', NOW);
  assert.deepEqual(newlyLeft(left, leave(left, 'T-1', 'conflict', NOW)).map((e) => e.taskId), ['T-1']);
  assert.deepEqual(newlyLeft(q, q), []);
});

test('mergeQueue: every phase and every reason has its text in both languages', () => {
  assert.equal(tr('en', phaseKey('checks')), 'Waiting for checks');
  assert.equal(tr('ko', phaseKey('updating')), '브랜치 갱신 중');
  assert.equal(tr('en', 'mq.left', { why: tr('en', leftKey('ciFailed')) }), 'Left: checks failed');
  assert.equal(tr('ko', 'mq.left', { why: tr('ko', leftKey('mergeFailed')) }), '빠짐: 머지가 거절됨');
});

test('mergeQueue: the Dispatcher is told which PR left and why', () => {
  assert.equal(leftNote(tasks[1], 'ciFailed', 'test'), `T-2 "Change 2" left the merge queue without being merged: its checks failed (test). ${pr(2)}`);
});

function inPhaseAt(q: MergeQueueEntry[], taskId: string, phase: MergeQueueEntry['phase']) {
  return q.map((e) => (e.taskId === taskId ? inPhase(e, phase, NOW) : e));
}

// ── request_merge (T-0522) ──

const local = (n: number, more: Partial<MergeQueueEntry> = {}): MergeQueueEntry => ({ taskId: `T-${n}`, prUrl: '', branch: `agent/t-${n}`, repo: 'demo', requested: true, phase: 'waiting', since: NOW, ...more });

test('mergeQueue: request_merge puts PRs and local branches in line in the order asked, each once', () => {
  let r = requestEntry([], { taskId: 'T-2', prUrl: pr(2) }, NOW);
  assert.equal(r.pos, 1);
  assert.deepEqual(r.queue[0], { taskId: 'T-2', prUrl: pr(2), requested: true, phase: 'waiting', since: NOW });
  r = requestEntry(r.queue, { taskId: 'T-1', branch: 'agent/t-1', repo: 'demo' }, NOW);
  assert.equal(r.pos, 2);
  assert.deepEqual(r.queue[1], { taskId: 'T-1', prUrl: '', branch: 'agent/t-1', repo: 'demo', requested: true, phase: 'waiting', since: NOW });
  // The same branch name in another local repository is another entry.
  r = requestEntry(r.queue, { taskId: 'T-3', branch: 'agent/t-1', repo: 'other' }, NOW);
  assert.equal(r.pos, 3);
  // Asked again while in line: it keeps its place.
  r = requestEntry(r.queue, { taskId: 'T-2', prUrl: pr(2).toUpperCase() }, NOW);
  assert.deepEqual(ids(r.queue), ['T-2', 'T-1', 'T-3']);
  assert.equal(r.pos, 1);
});

test('mergeQueue: a merge asked for again after it left goes to the back', () => {
  const q = leave([entry(), local(2)], 'T-1', 'tests', NOW);
  const r = requestEntry(q, { taskId: 'T-1', prUrl: pr(1) }, NOW);
  assert.deepEqual(ids(r.queue), ['T-2', 'T-1']);
  assert.equal(r.queue[1].left, undefined);
  assert.equal(r.pos, 2);
});

test('mergeQueue: a Merge clicked for a PR its Worker already asked for adds nothing', () => {
  const r = requestEntry([], { taskId: 'T-1', prUrl: pr(1) }, NOW);
  assert.deepEqual(ids(enqueue(r.queue, tasks, ['T-1'], NOW)), ['T-1']);
  assert.deepEqual([...queuedPrs([...r.queue, local(2)])], [pr(1)]);
});

test('mergeQueue: an entry whose Worker is still in the turn that asked waits, and the ones behind it go first', () => {
  const list = [task(1, { status: 'running' }), task(2), task(3, { status: 'pr_open' })];
  const q = [entry({ requested: true }), entry({ taskId: 'T-2', prUrl: pr(2) }), local(3)];
  assert.equal(heldInTurn(q[0], list), true);
  assert.equal(headEntry(q, list)?.taskId, 'T-2');
  // The turn ended: it is first again.
  assert.equal(headEntry(q, [task(1), task(2)])?.taskId, 'T-1');
  // One the user added is never held: a busy PR leaves as before.
  assert.equal(headEntry([entry()], list)?.taskId, 'T-1');
  assert.equal(heldInTurn(entry({ requested: true, left: { why: 'tests', at: NOW } }), list), false);
  // Without tasks (the old call), nothing is held.
  assert.equal(headEntry(q)?.taskId, 'T-1');
});

test('mergeQueue: a merge its Worker asked for is held, not dropped, when that Worker\'s next turn starts (T-0537)', () => {
  const asked = entry({ requested: true });
  // The turn began while the step read GitHub: it waits in place.
  assert.equal(turnOn(asked, [task(1, { status: 'running' })]), 'held');
  assert.equal(turnOn(asked, [task(1)]), null);
  // Another task at work on the same PR still takes it out, and so does its own turn for one the user added.
  assert.equal(turnOn(asked, [task(1), task(9, { prUrl: pr(1).toUpperCase(), status: 'queued' })]), 'busy');
  assert.equal(turnOn(entry(), [task(1, { status: 'running' })]), 'busy');
  // A local-only branch reads the same, by repository and branch.
  assert.equal(turnOn(local(2), [task(2, { prUrl: null, branch: 'agent/t-2', status: 'waiting' })]), 'held');
  assert.equal(turnOn(local(2), [task(2, { prUrl: null, branch: 'agent/t-2' }), task(5, { prUrl: null, branch: 'agent/t-2', status: 'running' })]), 'busy');
  assert.equal(turnOn(local(2), [task(2, { prUrl: null, branch: 'agent/t-2' }), task(5, { prUrl: null, repo: 'other', branch: 'agent/t-2', status: 'running' })]), null);
});

test('mergeQueue: a held entry goes back to waiting, so its phase clock does not run on during the turn', () => {
  const list = [task(1, { status: 'running' }), task(2)];
  const q = [entry({ requested: true, phase: 'updating', updatedFrom: 'aaa', since: '2026-11-26T09:00:00.000Z' }), entry({ taskId: 'T-2', prUrl: pr(2), phase: 'checks' })];
  const out = releaseHeld(q, list, NOW);
  assert.deepEqual([out[0].phase, out[0].since, out[0].updatedFrom], ['waiting', NOW, null]);
  assert.equal(out[1], q[1]);
  assert.equal(releaseHeld(out, list, NOW), out);
});

test('mergeQueue: a merge asked for in a turn that failed or was stopped leaves the queue', () => {
  const list = [task(1, { status: 'failed' }), task(2, { status: 'failed' })];
  assert.deepEqual(ids(prune([entry({ requested: true }), entry({ taskId: 'T-2', prUrl: pr(2) })], list)), ['T-2']);
});

test('mergeQueue: a failed task\'s local branch put back from its row stays in line (T-0543)', () => {
  const list = [task(1, { prUrl: null, prState: null, status: 'failed' }), task(2)];
  const q = leave([local(1), local(2)], 'T-1', 'tests', NOW);
  const r = requestEntry(q, { taskId: 'T-1', branch: 'agent/t-1', repo: 'demo' }, NOW, 'user');
  assert.deepEqual(ids(r.queue), ['T-2', 'T-1']);
  assert.equal(r.queue[1].requested, undefined);
  assert.deepEqual(ids(prune(r.queue, list)), ['T-2', 'T-1']);
  // Put back while in line, it is left as it is: still asked for by its Worker.
  assert.equal(requestEntry([local(1)], { taskId: 'T-1', branch: 'agent/t-1', repo: 'demo' }, NOW, 'user').queue[0].requested, true);
  // Asked for by its Worker, the failed turn still takes it out.
  assert.deepEqual(ids(prune(requestEntry(q, { taskId: 'T-1', branch: 'agent/t-1', repo: 'demo' }, NOW).queue, list)), ['T-2']);
});

test('mergeQueue: a local branch stays in line until its task is merged or cancelled', () => {
  const list = [task(1, { prUrl: null, prState: null, status: 'done' }), task(2, { prUrl: null, prState: null, mergeCommit: 'abc' }), task(3, { prUrl: null, prState: null, status: 'cancelled' })];
  assert.deepEqual(ids(prune([local(1), local(2), local(3), local(4)], list)), ['T-1']);
});

test('mergeQueue: the tests run on the head that would merge, after the checks and before the screens', () => {
  assert.deepEqual(nextStep(entry(), facts({ tests: { state: 'todo' }, visual: { state: 'todo' } }), at(0)), { do: 'test' });
  assert.deepEqual(nextStep(entry(), facts({ tests: { state: 'running' } }), at(0)), { do: 'wait', phase: 'testing' });
  assert.deepEqual(nextStep(entry(), facts({ tests: { state: 'pass' }, visual: { state: 'todo' } }), at(0)), { do: 'visual' });
  assert.deepEqual(nextStep(entry(), facts({ tests: { state: 'pass' } }), at(0)), { do: 'merge' });
  assert.deepEqual(nextStep(entry(), facts({ tests: null }), at(0)), { do: 'merge' });
  assert.deepEqual(nextStep(entry(), facts({ tests: { state: 'fail' } }), at(0)), { do: 'leave', why: 'tests' });
  assert.deepEqual(nextStep(entry(), facts({ tests: { state: 'error' } }), at(0)), { do: 'leave', why: 'testsError' });
  // Behind its base: the base is taken in first, and the new head is tested.
  assert.deepEqual(nextStep(entry(), facts({ behind: 2, tests: { state: 'todo' } }), at(0)), { do: 'update' });
  // Failing checks stop it before any test run.
  assert.deepEqual(nextStep(entry(), facts({ checks: { ...ok, ci: 'failing', failed: ['x'] }, tests: { state: 'todo' } }), at(0)), { do: 'leave', why: 'ciFailed' });
});

test('mergeQueue: a local branch is squashed and tested, then merged; a conflict or failure leaves', () => {
  const f = (state: Parameters<typeof localStep>[0]['tests']['state'], more = {}) => localStep({ merged: false, busy: false, tests: { state }, ...more });
  assert.deepEqual(f('todo'), { do: 'test' });
  assert.deepEqual(f('running'), { do: 'wait', phase: 'testing' });
  assert.deepEqual(f('pass'), { do: 'merge' });
  assert.deepEqual(f('conflict'), { do: 'leave', why: 'conflict' });
  assert.deepEqual(f('fail'), { do: 'leave', why: 'tests' });
  assert.deepEqual(f('error'), { do: 'leave', why: 'testsError' });
  assert.deepEqual(f('pass', { merged: true }), { do: 'done' });
  assert.deepEqual(f('todo', { busy: true }), { do: 'leave', why: 'worker' });
});

test('mergeQueue: a local branch that changes nothing on the default branch is done, not a failed test run (T-0601)', () => {
  const f = (detail: string, busy = false) => localStep({ merged: false, busy, tests: { state: 'error', detail } });
  assert.deepEqual(f('nothing to merge: its changes are on main already'), { do: 'done' });
  assert.deepEqual(f('nothing to merge: its changes are on main already', true), { do: 'leave', why: 'worker' });
  assert.deepEqual(f('the worktree could not be made'), { do: 'leave', why: 'testsError' });
});

test('mergeQueue: GitHub is not named when a local-only branch could not be merged (T-0601)', () => {
  const x = task(1, { prUrl: null, prState: null, status: 'done' });
  assert.match(leftNote({ ...x, branch: 'agent/t-1' }, 'mergeFailed', 'main not found'), /without being merged: the app could not merge its branch \(main not found\)\. agent\/t-1$/);
  assert.match(leftNote(task(1), 'mergeFailed'), /GitHub refused the merge/);
});

test('mergeQueue: a conflict or failing test goes back to the Worker with what to do next', () => {
  const tests = testsBody({ cmd: 'npm test', tail: 'not ok 3 - x', base: 'main', local: false });
  assert.match(tests, /`npm test` failed on your branch with main taken in/);
  assert.match(tests, /not ok 3 - x/);
  assert.match(tests, /origin\/main.*push, and call request_merge again/);
  const localTests = testsBody({ cmd: 'npm run build', tail: 'x', base: 'master', local: true });
  assert.match(localTests, /Merge `master` into your branch/);
  assert.doesNotMatch(localTests, /push|origin/);
  const conflict = handBackBody({ state: 'conflict', files: ['a.ts'] }, { base: 'master', local: true })!;
  assert.match(conflict, /conflicts with master/);
  assert.match(conflict, /call request_merge again/);
  assert.doesNotMatch(conflict, /push|origin/);
  assert.equal(handBackBody({ state: 'fail', cmd: 'npm test', tail: 'not ok 3 - x' }, { base: 'main', local: false }), tests);
  // The failing tests by name, which the last lines may not hold (T-0857).
  assert.match(handBackBody({ state: 'fail', cmd: 'npm test', tail: 'x', tests: ['a: b', 'c: d'] }, { base: 'main', local: false })!, /not merged\.\nFailing tests:\n- a: b\n- c: d\nLast lines of its output:\n```\nx/);
  assert.doesNotMatch(tests, /Failing tests/);
  // Nothing for the Worker to fix: git or the runner failed, or no test ran.
  for (const r of [{ state: 'error', detail: 'no disk' }, { state: 'e2eError', detail: 'no Electron' }, null]) assert.equal(handBackBody(r, { base: 'main', local: false }), null);
});

test('mergeQueue: what stopped a merge in its tests is named the same for a PR and a local-only branch', () => {
  assert.equal(leftDetail({ state: 'fail', cmd: 'npm test', tail: 'x' }), 'npm test');
  assert.equal(leftDetail({ state: 'error', detail: 'no disk' }), 'no disk');
  assert.equal(leftDetail({ state: 'e2eError', detail: 'no Electron' }), 'no Electron');
  assert.equal(leftDetail({ state: 'conflict', files: ['a.ts', 'b.ts'] }), 'a.ts, b.ts');
  assert.equal(leftDetail(null), '');
});

test('mergeQueue: a local branch shows by its branch in the queue, and can be put back once its Worker is done', () => {
  const list = [task(1, { prUrl: null, prState: null, status: 'done' }), task(2, { prUrl: null, prState: null, status: 'running' })];
  const rows = queueRows([local(1, { left: { why: 'conflict', at: NOW } }), local(2, { left: { why: 'tests', at: NOW } })], list);
  assert.deepEqual(rows.map((r) => [r.num, r.branch, r.again]), [['', 'agent/t-1', true], ['', 'agent/t-2', false]]);
  assert.match(leftNote({ ...list[0], branch: 'agent/t-1' }, 'tests'), /tests or build failed.*agent\/t-1$/);
});

test('mergeQueue: the tests and build come from the package.json scripts there are', () => {
  assert.deepEqual(checkCommands({ build: 'node build.mjs', test: 'node --test', lint: 'eslint .', typecheck: 'tsc', e2e: 'x', start: 'y' }), ['npm run typecheck', 'npm run lint', 'npm test', 'npm run build']);
  assert.deepEqual(checkCommands({ test: 'echo "Error: no test specified" && exit 1', build: 'tsc' }), ['npm run build']);
  assert.deepEqual(checkCommands({ start: 'node .' }), []);
  assert.deepEqual(checkCommands(null), []);
  assert.equal(outputTail('\x1b[31ma\x1b[0m\nb\nc\n', 2), 'b\nc');
});

test('mergeQueue: the output a Worker reads has no cursor codes, and loses no line to them (T-0643)', () => {
  assert.equal(outputTail('\x1b[2K\x1b[1Gok\n\x1b[?25l\x1b[31mfail\x1b[0m\x1b[?25h\n'), 'ok\nfail');
  // A link ends with ESC \ here; the BEL two lines on is not its end.
  assert.equal(outputTail('\x1b]8;;http://a\x1b\\link\x1b]8;;\x1b\\\nkept\n\x1b]0;title\x07end\n'), 'link\nkept\nend');
});

test('mergeQueue: request_merge takes only a code task on a branch of its own', () => {
  const repo = { defaultBranch: 'main' };
  assert.equal(mergeRefusal({ kind: 'code', branch: 'agent/t-1' }, repo), null);
  assert.match(mergeRefusal(null, repo)!, /no task in progress/);
  assert.match(mergeRefusal({ kind: 'other', branch: null }, repo)!, /only a code task/);
  assert.match(mergeRefusal({ kind: 'code', branch: 'agent/t-1' }, null)!, /not registered/);
  assert.match(mergeRefusal({ kind: 'code', branch: 'main' }, repo)!, /works on main itself/);
  // A branch the Worker named is merged; a protected or invalid one is not (T-0557).
  assert.equal(mergeRefusal({ kind: 'code', branch: 'feature/login' }, repo), null);
  assert.match(mergeRefusal({ kind: 'code', branch: 'master' }, repo)!, /expected a task branch of its own, found master is a protected branch name/);
  assert.match(mergeRefusal({ kind: 'code', branch: 'a..b' }, repo)!, /not a valid branch name/);
  // Merged already in a local-only repository (T-0601): the queue would drop it without a word.
  assert.match(mergeRefusal({ id: 'T-1', kind: 'code', branch: 'agent/t-1', mergeCommit: 'fcea9bcf1e128d96' }, repo)!, /^Refused: T-1 was merged into main already \(fcea9bcf\).*follow-up task/);
  assert.match(requestedText({ pos: 2, of: 3, local: true, base: 'master', runs: { by: 'queue', cmds: ['npm test'] } }), /^Queued for merge: 2 of 3 in line\..*squashes your branch onto master/);
});

test('mergeQueue: a task the queue can take may not merge its PR itself; others go by the merge rule (T-0537)', () => {
  const repo = { defaultBranch: 'main' };
  assert.match(selfMergeRefusal({ kind: 'code', branch: 'agent/t-1' }, repo)!, /^Refused: merges go through the app's merge queue.*call request_merge/);
  assert.equal(selfMergeRefusal(null, repo), null);
  assert.equal(selfMergeRefusal({ kind: 'other', branch: null }, repo), null);
  assert.equal(selfMergeRefusal({ kind: 'code', branch: 'agent/t-1' }, null), null);
});

test('mergeQueue: a merge names the task\'s own PR by its branch, number or URL (T-0537)', () => {
  const url = 'https://github.com/o/r/pull/12';
  assert.equal(ownMergeTarget('', 'agent/t-1', null), true);
  assert.equal(ownMergeTarget('agent/t-1', 'agent/t-1', null), true);
  assert.equal(ownMergeTarget('12', 'agent/t-1', null), false);
  assert.equal(ownMergeTarget('12', 'agent/t-1', url), true);
  assert.equal(ownMergeTarget('https://GitHub.com/o/r/pull/12/', 'agent/t-1', url), true);
  assert.equal(ownMergeTarget('99', 'agent/t-1', url), false);
  assert.equal(ownMergeTarget('https://github.com/o/r/pull/99', 'agent/t-1', url), false);
});

test('mergeQueue: the same PR on another host is not the task\'s own, unless the host is not known (T-0728)', () => {
  const at = (host: string, n = 12) => `https://${host}/o/r/pull/${n}`;
  for (const [own, other] of [['github.com', 'git.example.com'], ['git.example.com', 'github.com']]) {
    assert.equal(ownMergeTarget(at(own), 'agent/t-1', at(own)), true);
    assert.equal(ownMergeTarget(at(other), 'agent/t-1', at(own)), false);
    assert.equal(ownMergeTarget(at(other), 'agent/t-1', at(own), true), true);
    assert.equal(ownMergeTarget(at(other, 99), 'agent/t-1', at(own), true), false);
  }
});

test('mergeQueue: the test phase and the new reasons have their words', () => {
  assert.equal(tr('en', phaseKey('testing')), 'Running tests');
  assert.equal(tr('en', leftKey('tests')), 'tests failed, sent to its Worker');
  assert.equal(tr('ko', leftKey('testsError')), '테스트를 실행하지 못함');
});

test('mergeQueue: scripts that install packages are named, so the test checkout gets no linked node_modules', () => {
  assert.equal(installsPackages({ build: 'npm ci && node build.mjs' }), true);
  assert.equal(installsPackages({ pretest: 'npm install', test: 'node --test' }), true);
  assert.equal(installsPackages({ build: 'pnpm i' }), true);
  assert.equal(installsPackages({ build: 'yarn build' }), false);
  assert.equal(installsPackages({ build: 'yarn && tsc' }), true);
  assert.equal(installsPackages({ build: 'node build.mjs', test: 'node --test', postinstall: 'node scripts/pty-helper.mjs' }), false);
  assert.equal(installsPackages(null), false);
  // Only what the checks run counts: their own scripts, pre/post scripts and the scripts they npm run.
  assert.equal(installsPackages({ setup: 'npm ci', reinstall: 'npm install', test: 'node --test' }), false);
  assert.equal(installsPackages({ build: 'npm run deps && tsc', deps: 'yarn --frozen-lockfile' }), true);
  for (const s of ['pnpm ci', 'pnpm add x', 'yarn add x', 'npm ic', 'yarn --immutable']) assert.equal(installsPackages({ test: s }), true, s);
});

test("mergeQueue: a PR's place in line counts only the entries still in it", () => {
  const q = [
    entry({ phase: 'checks' }),
    entry({ taskId: 'T-2', prUrl: pr(2), left: { why: 'ciFailed', at: NOW } }),
    entry({ taskId: 'T-4', prUrl: '', branch: 'agent/t-4', repo: 'local' }),
    entry({ taskId: 'T-3', prUrl: pr(3) }),
  ];
  assert.equal(queuePlace(q, pr(1)), 1);
  assert.equal(queuePlace(q, pr(3).toUpperCase()), 3);
  assert.equal(queuePlace(q, pr(2)), null);
  assert.equal(queuePlace(q, pr(9)), null);
});

test('mergeQueue: an entry held by its Worker\'s turn ahead does not count toward a place in line', () => {
  const q = [entry({ requested: true }), entry({ taskId: 'T-2', prUrl: pr(2) })];
  assert.equal(queuePlace(q, pr(2), [{ id: 'T-1', status: 'running' }]), 1);
  assert.equal(queuePlace(q, pr(2), [{ id: 'T-1', status: 'pr_open' }]), 2);
  assert.equal(queuePlace(q, pr(1), [{ id: 'T-1', status: 'running' }]), 1);
});

test('mergeQueue: the e2e files of the change run last, when the repository has a script for them', () => {
  const scripts = { build: 'node build.mjs', test: 'node --test', e2e: 'x', 'e2e:affected': 'node test/e2e/affected.mjs' };
  assert.deepEqual(checkCommands(scripts), ['npm test', 'npm run build', 'npm run e2e:affected']);
  // The user said to merge without them: the tests and the build only.
  assert.deepEqual(checkCommands(scripts, 'noE2e'), ['npm test', 'npm run build']);
  assert.deepEqual(checkCommands({ 'e2e:affected': ' ' }), []);
  assert.equal(E2E_COMMAND, 'npm run e2e:affected');
  // 0: passed or nothing to run; 1: a flow failed (to the Worker); anything else, or no end in time: it could not run.
  assert.equal(e2eEnd({ code: 0, timedOut: false }), 'pass');
  assert.equal(e2eEnd({ code: 1, timedOut: false }), 'fail');
  assert.deepEqual([3, 2, 127].map((code) => e2eEnd({ code, timedOut: false })), ['error', 'error', 'error']);
  assert.equal(e2eEnd({ code: 1, timedOut: true }), 'error');
  assert.equal(e2eEnd({ code: null, timedOut: false }), 'error');
  assert.ok(E2E_MS >= 10 * 60_000 && E2E_MS <= 20 * 60_000);
  assert.match(leftNote({ id: 'T-1', title: 'Change', prUrl: 'https://github.com/o/demo/pull/1' }, 'e2eError', 'the build failed'), /e2e files of what it changes could not be run.*a card asks the user.*\(the build failed\)/);
});

// ── build only (T-0659) ──

test('mergeQueue: build only skips npm test, the e2e files and nothing else of the repository\'s commands', () => {
  const scripts = { typecheck: 'tsc', lint: 'eslint .', test: 'node --test', build: 'node build.mjs', 'e2e:affected': 'node affected.mjs' };
  const full = checkCommands(scripts);
  const build = checkCommands(scripts, 'build');
  assert.deepEqual(full.filter((c) => !build.includes(c)), ['npm test', E2E_COMMAND]);
  assert.deepEqual(build, ['npm run typecheck', 'npm run lint', 'npm run build']);
  // None of the kept scripts: nothing to run.
  assert.deepEqual(checkCommands({ test: 'node --test', 'e2e:affected': 'x' }, 'build'), []);
  // Only what runs decides whether the checkout gets the linked node_modules.
  assert.equal(installsPackages({ pretest: 'npm ci', test: 'x', build: 'y' }), true);
  assert.equal(installsPackages({ pretest: 'npm ci', test: 'x', build: 'y' }, 'build'), false);
  assert.deepEqual([runMode({}, false), runMode({ noE2e: true }, false), runMode({ noE2e: true }, true)], ['full', 'noE2e', 'build']);
});

test('mergeQueue: a build-only run has its own phase and reasons, and its texts name no tests', () => {
  const step = (state: 'todo' | 'running' | 'fail' | 'error' | 'pass') => nextStep(entry(), facts({ tests: { state, buildOnly: true } }), at(0));
  assert.deepEqual(step('todo'), { do: 'test' });
  assert.deepEqual(step('running'), { do: 'wait', phase: 'building' });
  assert.deepEqual(step('fail'), { do: 'leave', why: 'build' });
  assert.deepEqual(step('error'), { do: 'leave', why: 'buildError' });
  assert.deepEqual(step('pass'), { do: 'merge' });
  assert.deepEqual(localStep({ merged: false, busy: false, tests: { state: 'fail', buildOnly: true } }), { do: 'leave', why: 'build' });
  assert.deepEqual(nextStep(entry(), facts({ tests: { state: 'fail' } }), at(0)), { do: 'leave', why: 'tests' });
  assert.deepEqual(nextStep(entry(), facts({ tests: { state: 'running' } }), at(0)), { do: 'wait', phase: 'testing' });
  for (const why of ['build', 'buildError'] as const) {
    assert.doesNotMatch(leftNote({ id: 'T-1', title: 'Change', prUrl: pr(1) }, why), /tests/);
    assert.doesNotMatch(tr('en', leftKey(why)), /tests/);
  }
  assert.doesNotMatch(tr('en', phaseKey('building')), /tests/i);
  assert.match(testsBody({ cmd: 'npm run build', tail: 'x', base: 'main', local: false, by: 'build' }), /run typecheck, lint and the tests related to the change \(no tests are run at the merge now\), push/);
  assert.match(requestedText({ pos: 1, of: 1, local: false, base: 'main', runs: { by: 'build', cmds: ['npm run lint', 'npm run build'] } }), /runs npm run lint, npm run build \(no tests: the merge policy is build only\)/);
});

test('mergeQueue: what left on a check that build only skips can be put back, and is named', () => {
  const left = (why: 'tests' | 'testsError' | 'visual' | 'visualError' | 'e2eError' | 'conflict' | 'ciFailed', detail?: string) => entry({ left: { why, at: NOW, ...(detail ? { detail } : {}) } });
  for (const e of [left('tests', 'npm test'), left('tests', E2E_COMMAND), left('testsError', 'npm test did not finish in 20 minutes'), left('visual'), left('visualError'), left('e2eError')]) assert.equal(leftOnTests(e), true, e.left!.why);
  for (const e of [entry(), left('tests', 'npm run build'), left('testsError', 'worktree not made'), left('conflict'), left('ciFailed')]) assert.equal(leftOnTests(e), false, e.left?.why ?? 'in line');
  const q = [left('tests', 'npm test'), { ...left('visual'), taskId: 'T-2', prUrl: pr(2) }, { ...left('conflict'), taskId: 'T-3', prUrl: pr(3) }];
  assert.match(putBackNote(q, tasks, () => true)!, /skipped now: T-1 "Change 1", T-2 "Change 2"\. /);
  assert.equal(putBackNote(q, tasks, () => false), null);
});

test('mergeQueue: the output of a failure that was not sent to its Worker is kept for the Dispatcher', () => {
  const r = { state: 'error', detail: 'npm test failed, and its dependencies differ from the main checkout\'s node_modules', tail: 'not ok 3 - x' };
  assert.match(keptOutput(task(1), r)!, /^T-1: npm test failed, and its dependencies differ.*not sent to W-1.*\nnot ok 3 - x$/s);
  assert.equal(keptOutput(task(1), { state: 'error', detail: 'worktree not made' }), null);
  assert.equal(keptOutput(task(1), { state: 'fail', cmd: 'npm test', tail: 'x' }), null);
});
