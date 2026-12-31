// The merge queue: ready PRs are merged one at a time, each on the base the merge before it produced (decision 210).
// The rules only; src/main/prmonitor.ts reads GitHub and carries out each step.

import type { Key } from './i18n';
import { ACTIVE } from './taskStatus';
import type { MergeQueueEntry, MergeQueueLeft, MergeQueuePhase, PrChecks, Repo, Task } from './types';
import { baseRef } from './localRepo';
import { busyPrs, conflictBody, gateCi, mayQueue, mergeWait, ownChecks, readyToMerge, type CheckedBy } from './prMerge';
import { prId } from './prOwner';
import { protectedBranchWhy } from './taskBranch';
import { stripAnsi } from './runOutput';

export const MERGE_QUEUE = {
  /** How often the PR at the front is read while it waits. */
  tick: 15_000,
  /** The same while GitHub is about to answer: the branch is being updated, or it still works out whether the PR merges. */
  tickSoon: 3_000,
  /** How long into a phase the short tick is used; an answer that takes longer is asked for at the usual pace. */
  soonFor: 60_000,
  /** Longest wait for a PR's checks to end. */
  checksMax: 60 * 60_000,
  /** Longest wait for checks to show up on a head the base was just taken into. */
  checksAppear: 3 * 60_000,
  /** Longest wait for the branch to move after the base was asked into it. */
  headMoves: 3 * 60_000,
  /** Times the base is taken into one PR before the queue gives up on it (the base keeps moving). */
  maxUpdates: 3,
  /** Times in a row GitHub may refuse to take the base in (not for a conflict) before the PR leaves. */
  maxFails: 3,
};

type QueueTask = Pick<Task, 'id' | 'prUrl' | 'prState'> & Partial<Pick<Task, 'status' | 'mergeCommit'>>;

const key = (url: string) => url.toLowerCase();
const active = (e: MergeQueueEntry) => !e.left;

/** What an entry merges: its PR, or a local-only repository's branch. */
export const entryKey = (e: Pick<MergeQueueEntry, 'prUrl' | 'branch' | 'repo'>) => (e.prUrl ? key(e.prUrl) : `local:${e.repo ?? ''}/${e.branch ?? ''}`);

/**
 * An entry its Worker asked for (request_merge) while that Worker's turn on the task goes on: it keeps its place,
 * and the entries behind it go first until the turn ends (T-0522).
 */
export function heldInTurn(e: MergeQueueEntry, tasks: readonly Pick<Task, 'id' | 'status'>[]): boolean {
  if (!e.requested || e.left) return false;
  const status = tasks.find((x) => x.id === e.taskId)?.status;
  return !!status && ACTIVE.has(status);
}

/**
 * Entries held by a new turn of their Worker go back to waiting: a phase's clock (taking the base, the checks) must
 * not run on while the turn holds them. The same array comes back when nothing changed.
 */
export function releaseHeld(queue: readonly MergeQueueEntry[], tasks: readonly Pick<Task, 'id' | 'status'>[], now: string): readonly MergeQueueEntry[] {
  if (!queue.some((e) => e.phase !== 'waiting' && heldInTurn(e, tasks))) return queue;
  return queue.map((e) => (e.phase !== 'waiting' && heldInTurn(e, tasks) ? { ...e, phase: 'waiting', since: now, updatedFrom: null } : e));
}

type TurnTask = Pick<Task, 'id' | 'status' | 'prUrl'> & { repo?: string | null; branch?: string | null };

/**
 * Who is at work on the entry now, read again after a step's awaits (T-0537): 'held' when its own Worker asked for the
 * merge and is in a turn on the task again (it keeps its place, the next one goes first), 'busy' when another turn is
 * at work on its PR or branch (it leaves), null when no one is. A merge its Worker asked for is never taken out of
 * the queue by that Worker's own next turn.
 */
export function turnOn(e: MergeQueueEntry, tasks: readonly TurnTask[]): 'held' | 'busy' | null {
  if (heldInTurn(e, tasks)) return 'held';
  const same = (x: TurnTask) => (e.branch ? x.repo === e.repo && x.branch === e.branch : !!x.prUrl && key(x.prUrl) === key(e.prUrl));
  return tasks.some((x) => ACTIVE.has(x.status) && same(x)) ? 'busy' : null;
}

/** The entry whose turn it is: the first still in the queue that is not held by its Worker's turn. */
export function headEntry(queue: readonly MergeQueueEntry[], tasks: readonly Pick<Task, 'id' | 'status'>[] = []): MergeQueueEntry | null {
  return queue.find((e) => active(e) && !heldInTurn(e, tasks)) ?? null;
}

/** The PRs (lower-cased URLs) in the queue now; ones that left do not count. */
export function queuedPrs(queue: readonly MergeQueueEntry[]): Set<string> {
  return new Set(queue.filter((e) => active(e) && e.prUrl).map((e) => key(e.prUrl)));
}

/** The PRs (lower-cased URLs) the queue's list shows: the ones in line and the ones that left. */
export const queuedOrLeft = (queue: readonly MergeQueueEntry[]): Set<string> => new Set(queue.filter((e) => e.prUrl).map((e) => key(e.prUrl)));

/**
 * A PR's place in the queue, from 1; null when it is not in line (T-0546). Only the entries still in it count, and
 * not one held by its Worker's turn ahead of it, which the queue passes over (headEntry).
 */
export function queuePlace(queue: readonly MergeQueueEntry[], prUrl: string, tasks: readonly Pick<Task, 'id' | 'status'>[] = []): number | null {
  const mine = (e: MergeQueueEntry) => !!e.prUrl && key(e.prUrl) === key(prUrl);
  const i = queue.filter((e) => active(e) && (mine(e) || !heldInTurn(e, tasks))).findIndex(mine);
  return i < 0 ? null : i + 1;
}

/** What request_merge asks to merge: the task's open PR, or its branch in a local-only repository. */
export type MergeRequest = { taskId: string; prUrl: string } | { taskId: string; branch: string; repo: string };

/**
 * request_merge (T-0522): the task's PR or branch joins the back of the queue, asked for by its Worker. One already
 * in line keeps its place; one that left comes back at the back. `pos`: its place in line, from 1.
 * `by: 'user'`: a local branch put back from its row (T-0543). Like a PR the user adds, it is not marked as asked for,
 * so the failed turn of its task that it was put back after does not prune it.
 */
export function requestEntry(queue: readonly MergeQueueEntry[], req: MergeRequest, now: string, by: 'worker' | 'user' = 'worker'): { queue: MergeQueueEntry[]; pos: number } {
  const what = 'prUrl' in req ? { prUrl: req.prUrl } : { prUrl: '', branch: req.branch, repo: req.repo };
  const k = entryKey(what);
  let out: MergeQueueEntry[];
  if (queue.some((e) => active(e) && entryKey(e) === k)) {
    out = by === 'user' ? queue.slice() : queue.map((e) => (active(e) && entryKey(e) === k ? { ...e, requested: true } : e));
  } else {
    out = queue.filter((e) => e.taskId !== req.taskId && entryKey(e) !== k);
    out.push({ taskId: req.taskId, ...what, ...(by === 'worker' ? { requested: true } : {}), phase: 'waiting', since: now });
  }
  return { queue: out, pos: out.filter(active).findIndex((e) => entryKey(e) === k) + 1 };
}

/** How long a Merge just confirmed shows as in line while the queue it was sent to has not come back yet. */
export const MERGE_SENT_MS = 10_000;

/**
 * What a PR's Merge button says once it was confirmed: its phase in the queue, or "in line" from the click until the
 * queue shows it (a confirmed merge never falls back to a plain "Merge" while it is on its way). Null: not merging.
 */
export function mergeGoing(queue: readonly MergeQueueEntry[], prUrl: string, sentAt: number | undefined, now: number): MergeQueuePhase | null {
  const e = queue.find((x) => active(x) && key(x.prUrl) === key(prUrl));
  if (e) return e.phase;
  if (sentAt === undefined || now - sentAt >= MERGE_SENT_MS) return null;
  // It already left again (refused at once): the button is back to what it waits for.
  return queue.some((x) => x.left && key(x.prUrl) === key(prUrl) && Date.parse(x.left.at) >= sentAt) ? null : 'waiting';
}

/** What "Merge N" adds: the PRs that can be merged now and are not in the queue yet, one task per PR. */
export function readyToQueue<T extends Parameters<typeof readyToMerge>[0][number]>(tasks: readonly T[], queue: readonly MergeQueueEntry[]): T[] {
  const queued = queuedPrs(queue);
  return readyToMerge(tasks).filter((x) => !queued.has(key(x.prUrl!)));
}

/**
 * Add tasks' open PRs at the back, in the order given, each PR once. One that left the queue comes back at the back.
 */
export function enqueue(queue: readonly MergeQueueEntry[], tasks: readonly QueueTask[], ids: readonly string[], now: string): MergeQueueEntry[] {
  let out = queue.slice();
  for (const id of ids) {
    const task = tasks.find((x) => x.id === id);
    if (!task?.prUrl || task.prState !== 'OPEN') continue;
    const k = key(task.prUrl);
    if (out.some((e) => active(e) && entryKey(e) === k)) continue;
    out = out.filter((e) => entryKey(e) !== k);
    out.push({ taskId: task.id, prUrl: task.prUrl, phase: 'waiting', since: now });
  }
  return out;
}

/** The PR leaves the queue and keeps saying why; the rest go on. */
export function leave(queue: readonly MergeQueueEntry[], taskId: string, why: MergeQueueLeft, now: string, detail?: string): MergeQueueEntry[] {
  const i = queue.findIndex((e) => e.taskId === taskId && active(e));
  if (i < 0) return queue.slice();
  return queue.map((e, n) => (n === i ? { ...e, left: { why, at: now, ...(detail ? { detail } : {}) } } : e));
}

/** The user takes a PR out, or clears the line of one that left. */
export function removeEntry(queue: readonly MergeQueueEntry[], taskId: string): MergeQueueEntry[] {
  return queue.filter((e) => e.taskId !== taskId);
}

/** The PR was merged: its entry goes, and nothing else changes. */
export function merged(queue: readonly MergeQueueEntry[], taskId: string): MergeQueueEntry[] {
  return queue.filter((e) => e.taskId !== taskId);
}

/**
 * Drop what no longer belongs: a merged PR's entry, and one whose PR was closed or whose task is gone; a local-only
 * branch once its task is merged or cancelled; a merge its Worker asked for in a turn that then failed or was stopped
 * (the work may not be what it asked to merge). The same array comes back when nothing changed.
 */
export function prune(queue: readonly MergeQueueEntry[], tasks: readonly QueueTask[]): readonly MergeQueueEntry[] {
  const out = queue.filter((e) => {
    const x = tasks.find((y) => y.id === e.taskId);
    if (!x) return false;
    if (e.requested && !e.left && x.status === 'failed') return false;
    return e.branch ? !x.mergeCommit && x.status !== 'cancelled' : x.prState === 'OPEN';
  });
  return out.length === queue.length ? queue : out;
}

/**
 * The saved queue without the lines of PRs that left for a reason this version no longer has (an earlier PR of its
 * bundle left, before T-0437 removed bundles). The same array comes back when nothing is dropped.
 */
export function knownQueue(queue: readonly MergeQueueEntry[]): readonly MergeQueueEntry[] {
  const out = queue.filter((e) => !e.left || Object.hasOwn(LEFT_KEY, e.left.why));
  return out.length === queue.length ? queue : out;
}

/** What GitHub says about the PR at the front, read fresh for every step. */
export interface QueueFacts {
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  headSha: string;
  /** Commits on the base that the branch does not have; null when that could not be read. */
  behind: number | null;
  /** GitHub's own word: MERGEABLE, CONFLICTING, or UNKNOWN while it still works it out. */
  mergeable: string;
  checks: PrChecks;
  /** The checks on the head, by name, whatever their state. */
  names: readonly string[];
  /** A Worker is at work on the PR, so its head is about to change. */
  busy: boolean;
  /**
   * The screen check of this head (T-0427, shared/visualGate.ts): to start, running, or what it found. Absent when
   * the PR is not checked (nothing in it moves the look, or the repository has no check).
   */
  visual?: { state: 'todo' | 'running' | 'pass' | 'diff' | 'error' } | null;
  /** The repository's tests and build on this head (T-0522); absent when it has none to run. buildOnly: without the tests (T-0659). */
  tests?: { state: TestState; buildOnly?: boolean } | null;
}

/**
 * The repository's tests and build on what would merge: to start, running, or what they found. e2eError: they passed,
 * and the e2e files of what the branch changes could not be run (T-0570).
 */
export type TestState = 'todo' | 'running' | 'pass' | 'fail' | 'error' | 'e2eError' | 'conflict';

export type QueueStep =
  /** Merged already: the entry goes and the next PR has its turn. */
  | { do: 'done' }
  /** Closed without merging: the entry goes. */
  | { do: 'gone' }
  | { do: 'wait'; phase: MergeQueuePhase }
  /** Take the base into the branch. */
  | { do: 'update' }
  /** Run the repository's tests and build on what would merge (T-0522). */
  | { do: 'test' }
  /** Compare the screens of the head on its base before the merge (T-0427). */
  | { do: 'visual' }
  | { do: 'merge' }
  | { do: 'leave'; why: MergeQueueLeft };

/**
 * The next step for the PR at the front. Nothing is remembered between steps but what the entry holds, so the
 * queue goes on from the same place after a restart.
 */
export function nextStep(entry: MergeQueueEntry, f: QueueFacts, now: number): QueueStep {
  if (f.state === 'MERGED') return { do: 'done' };
  if (f.state === 'CLOSED') return { do: 'gone' };
  if (f.busy) return { do: 'leave', why: 'worker' };
  if (f.checks.conflicts) return { do: 'leave', why: 'conflict' };
  // Time spent in a phase counts only while the entry is in it: a phase it is about to enter starts now.
  const spent = (p: MergeQueuePhase) => (entry.phase === p ? now - Date.parse(entry.since) : 0);
  const waitChecks = (max: number): QueueStep => (spent('checks') > max ? { do: 'leave', why: 'timeout' } : { do: 'wait', phase: 'checks' });
  // The base was asked into the branch and the branch has not moved yet: what is read is still the old head.
  if (entry.phase === 'updating' && entry.updatedFrom && f.headSha === entry.updatedFrom) {
    return spent('updating') > MERGE_QUEUE.headMoves ? { do: 'leave', why: 'updateFailed' } : { do: 'wait', phase: 'updating' };
  }
  if (f.checks.review === 'changes') return { do: 'leave', why: 'changes' };
  if (f.checks.review === 'required') return { do: 'leave', why: 'review' };
  // A failure main has too does not stop it (T-0424): gateCi.
  const ci = gateCi(f.checks);
  if (ci === 'failing') return { do: 'leave', why: 'ciFailed' };
  if (f.mergeable !== 'MERGEABLE' || f.behind === null) return waitChecks(MERGE_QUEUE.checksMax);
  if (f.behind > 0) return (entry.updates ?? 0) >= MERGE_QUEUE.maxUpdates ? { do: 'leave', why: 'baseMoved' } : { do: 'update' };
  if (ci === 'pending') return waitChecks(MERGE_QUEUE.checksMax);
  if (entry.expectChecks && entry.updatedFrom) {
    // Right after the base was taken, the new head has no checks yet: "none" there means "not started", not "nothing to pass".
    if (f.checks.ci === 'none') return waitChecks(MERGE_QUEUE.checksAppear);
    // They start one by one: a quick one has passed while another the old head had is not there yet. Those get the
    // same time to show up; after it, the ones that ran decide (a check the base dropped never comes).
    const missing = (entry.expectNames ?? []).some((n) => !f.names.includes(n));
    if (missing && spent('checks') <= MERGE_QUEUE.checksAppear) return { do: 'wait', phase: 'checks' };
  }
  // On the head that would merge: the repository's own tests and build, as there is no CI to run them (T-0522).
  const tested = testStep(f.tests);
  if (tested) return tested;
  // Last: a screen the PR does not mean to change stops it (T-0427), and so does a check that could not compare
  // (T-0569), like tests that could not run, unless the user said to merge it anyway.
  const v = entry.noVisual ? undefined : f.visual?.state;
  if (v === 'todo') return { do: 'visual' };
  if (v === 'running') return { do: 'wait', phase: 'visual' };
  if (v === 'diff') return { do: 'leave', why: 'visual' };
  if (v === 'error') return { do: 'leave', why: 'visualError' };
  return { do: 'merge' };
}

/** The step a test run's state calls for, or null when it lets the merge go on (passed, or nothing to run). */
function testStep(tests: { state: TestState; buildOnly?: boolean } | null | undefined): QueueStep | null {
  const build = !!tests?.buildOnly;
  switch (tests?.state) {
    case 'todo': return { do: 'test' };
    case 'running': return { do: 'wait', phase: testPhase(build) };
    case 'conflict': return { do: 'leave', why: 'conflict' };
    case 'fail': return { do: 'leave', why: build ? 'build' : 'tests' };
    case 'error': return { do: 'leave', why: build ? 'buildError' : 'testsError' };
    case 'e2eError': return { do: 'leave', why: 'e2eError' };
    default: return null;
  }
}

/** The phase of an entry while the repository's commands run on it: with the tests, or build only (T-0659). */
export const testPhase = (buildOnly: boolean): MergeQueuePhase => (buildOnly ? 'building' : 'testing');

/** What git says about a local-only repository's branch at the front (T-0522). */
export interface LocalFacts {
  /** Its work is on the default branch already: its task has a merge commit, or the branch has nothing ahead of it. */
  merged: boolean;
  /** Another task of the branch is in a turn, so the branch is about to change. */
  busy: boolean;
  /** The branch squashed onto the default branch's tip, then its tests and build there; an error says what went wrong. */
  tests: { state: TestState; detail?: string; buildOnly?: boolean };
}

/** How the squash says that it changes nothing: every change of the branch is on the default branch already. */
export const NOTHING_TO_MERGE = 'nothing to merge';

/**
 * The next step for a local-only branch at the front: squashed onto the default branch in a scratch worktree, tested
 * there, then the default branch moves to that commit. The same steps and reasons to leave as a PR's.
 */
export function localStep(f: LocalFacts): QueueStep {
  if (f.merged) return { do: 'done' };
  // Commits of its own, but no change left in them: a merge made by hand, not tests that could not run (T-0601).
  if (!f.busy && f.tests.state === 'error' && f.tests.detail?.startsWith(NOTHING_TO_MERGE)) return { do: 'done' };
  if (f.busy) return { do: 'leave', why: 'worker' };
  return testStep(f.tests) ?? { do: 'merge' };
}

/**
 * How long until the PR at the front is read again: soon while GitHub is in the middle of something short (the
 * branch is being updated, or it still works out whether the PR merges), for the first minute of the phase.
 */
export function tickAfter(entry: MergeQueueEntry, mergeable: string, now: number): number {
  const short = entry.phase === 'updating' || (mergeable !== 'MERGEABLE' && mergeable !== 'CONFLICTING');
  return short && now - Date.parse(entry.since) < MERGE_QUEUE.soonFor ? MERGE_QUEUE.tickSoon : MERGE_QUEUE.tick;
}

/** The entry once the base was asked into its branch: it waits for the branch to move off the head read just now. */
export function updating(entry: MergeQueueEntry, f: Pick<QueueFacts, 'headSha' | 'checks' | 'names'>, now: string): MergeQueueEntry {
  return {
    ...entry, phase: 'updating', since: now, updatedFrom: f.headSha, updates: (entry.updates ?? 0) + 1, fails: 0,
    expectChecks: !!entry.expectChecks || f.checks.ci !== 'none',
    expectNames: f.names.length ? [...f.names] : entry.expectNames ?? [],
  };
}

/**
 * GitHub refused to take the base in, and not for a conflict (the head moved under the request, a short outage):
 * the entry to try again with at the next read, or null once it has been refused too often.
 */
export function updateRefused(entry: MergeQueueEntry): MergeQueueEntry | null {
  const fails = (entry.fails ?? 0) + 1;
  return fails >= MERGE_QUEUE.maxFails ? null : { ...entry, fails };
}

/** The entries that left between two states of the queue: what the user and the Dispatcher are told about. */
export function newlyLeft(before: readonly MergeQueueEntry[], after: readonly MergeQueueEntry[]): MergeQueueEntry[] {
  return after.filter((e) => e.left && !before.find((b) => b.taskId === e.taskId)?.left);
}

/** The entry in a phase; the phase's clock starts only when it enters it. */
export function inPhase(entry: MergeQueueEntry, phase: MergeQueuePhase, now: string): MergeQueueEntry {
  return entry.phase === phase ? entry : { ...entry, phase, since: now };
}

type RowTask = Pick<Task, 'id' | 'title' | 'repo' | 'workerId' | 'prUrl' | 'prState' | 'status'> & { prChecks?: PrChecks | null; mergeCommit?: string | null };

/** What will run on it, noted on the entry (T-0839), and what needed no run (T-0880); the same entry comes back when it said so already. */
export const withPlan = (entry: MergeQueueEntry, p: Pick<MergeQueueEntry, 'screens' | 'runs' | 'reused'>): MergeQueueEntry =>
  (!!entry.screens === !!p.screens && entry.runs === p.runs && !!entry.reused?.tests === !!p.reused?.tests && !!entry.reused?.screens === !!p.reused?.screens
    ? entry : { ...entry, screens: !!p.screens, runs: p.runs, reused: p.reused });

/** One line of the queue as the sidebar shows it. */
export interface QueueRow {
  taskId: string;
  prUrl: string;
  /** The PR's number, from its URL; '' for a local-only branch. */
  num: string;
  /** A local-only repository's branch, merged without a PR. */
  branch: string | null;
  title: string;
  repo: string | null;
  workerId: string | null;
  /** Its place in line, from 1; null once it left. */
  pos: number | null;
  state: MergeQueuePhase | 'left';
  why: MergeQueueLeft | null;
  detail: string | null;
  /** When its phase began; in line, when it joined. */
  since: string;
  /** When it left. */
  leftAt: string | null;
  /** Its PR gets its screens compared. */
  screens: boolean;
  /** What runs in place of its tests. */
  runs: 'build' | 'none' | null;
  /** Its tests or its screens were not run: the same content had passed (T-0880). */
  reused: { tests: boolean; screens: boolean };
  /** It left, and can be merged again now: it can be put back. */
  again: boolean;
}

/** The queue for the screen: the PRs in line in their order, then the ones that left. */
export function queueRows(queue: readonly MergeQueueEntry[], tasks: readonly RowTask[]): QueueRow[] {
  const busy = busyPrs(tasks);
  const rows: QueueRow[] = [];
  let pos = 0;
  for (const e of queue) {
    const task = tasks.find((x) => x.id === e.taskId);
    if (!task) continue;
    const left = e.left ?? null;
    rows.push({
      taskId: e.taskId, prUrl: e.prUrl, num: e.prUrl.match(/\/pull\/(\d+)/)?.[1] ?? '', branch: e.branch ?? null, title: task.title, repo: task.repo ?? null, workerId: task.workerId ?? null,
      pos: left ? null : ++pos, state: left ? 'left' : e.phase, why: left?.why ?? null, detail: left?.detail ?? null, since: e.since, leftAt: left?.at ?? null, screens: !!e.screens, runs: e.runs ?? null, reused: { tests: !!e.reused?.tests, screens: !!e.reused?.screens },
      again: !!left && mayQueue(task, busy, !!e.branch),
    });
  }
  return [...rows.filter((r) => r.pos !== null), ...rows.filter((r) => r.pos === null)];
}

const PHASE_KEY: Record<MergeQueuePhase, Key> = { waiting: 'mq.waiting', updating: 'mq.updating', checks: 'mq.checks', testing: 'mq.testing', building: 'mq.building', visual: 'mq.visual', merging: 'mq.merging' };
const LEFT_KEY: Record<MergeQueueLeft, Key> = {
  ciFailed: 'mq.left.ciFailed', conflict: 'mq.left.conflict', changes: 'mq.left.changes', review: 'mq.left.review', worker: 'mq.left.worker',
  timeout: 'mq.left.timeout', baseMoved: 'mq.left.baseMoved', updateFailed: 'mq.left.updateFailed', mergeFailed: 'mq.left.mergeFailed',
  visual: 'mq.left.visual', visualError: 'mq.left.visualError', tests: 'mq.left.tests', testsError: 'mq.left.testsError', e2eError: 'mq.left.e2eError',
  build: 'mq.left.build', buildError: 'mq.left.buildError',
};

/** The text (its key) for where a PR is in the queue, and for why one left. */
export const phaseKey = (phase: MergeQueuePhase): Key => PHASE_KEY[phase];

/** A PR's state in one word and the tone of its icon: held up by a fault (bad) or by its reviewer (warn), else open. */
export interface PrMark { tone: 'bad' | 'warn' | 'open'; key: Key }

/**
 * An open PR's state where there is room for one word, the sidebar's row (T-0646), by the rules of the result card's
 * badges and Merge button (mergeGoing, mergeWait): where its merge is, else what holds it up, else "in review". A
 * conflict comes first, since it stays when the checks end.
 */
export function prMark(x: Pick<Task, 'prUrl' | 'prChecks'>, queue: readonly MergeQueueEntry[], sentAt: number | undefined, now: number): PrMark {
  const going = x.prUrl ? mergeGoing(queue, x.prUrl, sentAt, now) : null;
  if (going) return { tone: 'open', key: phaseKey(going) };
  const c = x.prChecks;
  switch (c?.conflicts ? 'conflicts' : c && mergeWait(c)) {
    case 'conflicts': return { tone: 'bad', key: 'pr.conflicts' };
    case 'ciFailed': return { tone: 'bad', key: 'pr.ciFailing' };
    case 'changes': return { tone: 'warn', key: 'pr.changes' };
    case 'ci': return { tone: 'open', key: 'pr.ciPending' };
    default: return { tone: 'open', key: 'st.inReview' };
  }
}
export const leftKey = (why: MergeQueueLeft): Key => LEFT_KEY[why];

const LEFT_NOTE: Record<MergeQueueLeft, string> = {
  ciFailed: 'its checks failed',
  conflict: 'it conflicts with its base, and its Worker was told to merge the base in',
  changes: 'a review asks for changes',
  review: 'it still needs a review',
  worker: 'a Worker is at work on it',
  timeout: 'its checks did not finish in time',
  baseMoved: 'its base kept moving while it waited',
  updateFailed: 'the base could not be taken into its branch',
  mergeFailed: 'GitHub refused the merge',
  visual: 'on the new base, screens it does not change look different (local visual check)',
  visualError: 'its screens could not be compared (local visual check), and a card asks the user whether to merge it anyway; it stays held until they answer',
  tests: 'the repository\'s tests or build failed on what would merge, and its Worker was told to fix them',
  testsError: 'the repository\'s tests and build could not be run',
  build: 'the repository\'s typecheck, lint or build failed on what would merge, and its Worker was told to fix them',
  buildError: 'the repository\'s typecheck, lint and build could not be run',
  e2eError: 'the e2e files of what it changes could not be run on what would merge, and a card asks the user whether to merge it anyway; it stays held until they answer',
};

/**
 * What the Dispatcher hears when a PR leaves the queue, or a local-only repository's branch: no GitHub in that one.
 * `instead`: said in place of the reason's own words (checks that did not finish, shared/mergeRetry.ts).
 */
export function leftNote(task: Pick<Task, 'id' | 'title' | 'prUrl'> & { branch?: string | null }, why: MergeQueueLeft, detail?: string | null, instead?: string): string {
  const note = instead ?? (why === 'mergeFailed' && !task.prUrl ? 'the app could not merge its branch' : LEFT_NOTE[why]);
  return `${task.id} "${task.title}" left the merge queue without being merged: ${note}${detail ? ` (${detail})` : ''}. ${task.prUrl ?? task.branch ?? ''}`.trim();
}

/** The npm scripts the queue runs, in this order, when the repository has them: its checks and its build. */
const CHECK_SCRIPTS = ['typecheck', 'lint', 'test', 'build'] as const;

/**
 * The script that runs the e2e files of what a checkout changes (T-0570), and its command. A repository that has it
 * says by its exit code what happened: 0 they passed (or the change calls for none), 1 a flow failed, anything else it
 * could not run them.
 */
export const E2E_SCRIPT = 'e2e:affected';
export const E2E_COMMAND = `npm run ${E2E_SCRIPT}`;
/** The longest the e2e files of one change may take: a full run is about 6 minutes, and other runs may hold the PC's slots. */
export const E2E_MS = 15 * 60_000;

/**
 * How much of a checkout's checks one run takes: all of them, all but the e2e files (the user said to merge without
 * them, T-0570), or build only (the merge policy, T-0659): typecheck, lint and build.
 */
export type RunMode = 'full' | 'noE2e' | 'build';
export const runMode = (e: Pick<MergeQueueEntry, 'noE2e'>, buildOnly: boolean): RunMode => (buildOnly ? 'build' : e.noE2e ? 'noE2e' : 'full');

/**
 * The commands that test and build a checkout, from its package.json scripts (T-0522). The full e2e run is left out:
 * it takes long. Last, after the build, the e2e files of what the checkout changes when the repository has a script
 * for them (T-0570). `mode` leaves some of them out. None: nothing to run.
 */
export function checkCommands(scripts: Record<string, unknown> | null | undefined, mode: RunMode = 'full'): string[] {
  if (!scripts) return [];
  const has = (n: string) => {
    const s = scripts[n];
    // npm init's placeholder test fails by design: it is not a test.
    return typeof s === 'string' && !!s.trim() && !/no test specified/i.test(s);
  };
  return [...CHECK_SCRIPTS.filter((n) => has(n) && (n !== 'test' || mode !== 'build')).map((n) => (n === 'test' ? 'npm test' : `npm run ${n}`)), ...(mode === 'full' && has(E2E_SCRIPT) ? [E2E_COMMAND] : [])];
}

/**
 * What the end of the e2e command means: `pass`, `fail` (a flow failed: to the Worker, like a failing test), or
 * `error` (it did not finish in time, or ended in a way that says it could not run them).
 */
export function e2eEnd(r: { code: number | null; timedOut: boolean }): 'pass' | 'fail' | 'error' {
  if (r.timedOut || r.code === null) return 'error';
  return r.code === 0 ? 'pass' : r.code === 1 ? 'fail' : 'error';
}

const INSTALLS = /\b(?:npm\s+(?:ci|i|install|add|ic|install-clean)|yarn\s+(?:install|add)|yarn(?=\s*(?:$|&&|;|\||-))|pnpm\s+(?:i|install|ci|add)|bun\s+(?:i|install|add))\b/;

/**
 * Whether the checks checkCommands runs install packages (npm ci, npm install, yarn, pnpm install), with their pre
 * and post scripts and the scripts they `npm run`: run in a checkout whose node_modules is a link to the main
 * checkout's, npm ci empties the main checkout's own folder through the link (T-0542). Other scripts do not count.
 */
export function installsPackages(scripts: Record<string, unknown> | null | undefined, mode: RunMode = 'full'): boolean {
  if (!scripts) return false;
  const seen = new Set<string>();
  const todo = checkCommands(scripts, mode).map((c) => (c === 'npm test' ? 'test' : c.slice('npm run '.length)));
  while (todo.length) {
    const n = todo.pop()!;
    if (seen.has(n)) continue;
    seen.add(n);
    const s = scripts[n];
    if (typeof s !== 'string') continue;
    if (INSTALLS.test(s)) return true;
    todo.push(`pre${n}`, `post${n}`, ...[...s.matchAll(/\b(?:npm|pnpm|yarn)\s+run\s+([\w:.-]+)/g)].map((x) => x[1]));
  }
  return false;
}

/** The last lines of a command's output, for the Worker to read. */
export function outputTail(out: string, lines = 40): string {
  return stripAnsi(out).trimEnd().split(/\r?\n/).slice(-lines).join('\n');
}

/** The last line of what a Worker is sent about checks to fix before its merge is asked for again. */
export function askAgain(a: { base: string; local: boolean; by?: CheckedBy }): string {
  return `Merge \`${baseRef({ local: a.local, defaultBranch: a.base })}\` into your branch, fix it, run ${ownChecks(a.by)}, ${a.local ? 'commit' : 'push'}, and call request_merge again.`;
}

/** At most this many lines are listed by name. */
const MAX_LISTED = 40;
export const listed = (lines: readonly string[]): string[] => (lines.length > MAX_LISTED ? [...lines.slice(0, MAX_LISTED), `- and ${lines.length - MAX_LISTED} more`] : [...lines]);
/** The failing tests by name, for a Worker to read (T-0675, T-0857); no line when none is known. */
export const failingTests = (tests: readonly string[]): string[] => (tests.length ? ['Failing tests:', ...listed(tests.map((x) => `- ${x}`))] : []);

/** What the Worker is sent when its merge left the queue because the tests or build failed on what would merge. */
export function testsBody(a: { cmd: string; tail: string; tests?: readonly string[]; base: string; local: boolean; by?: CheckedBy }): string {
  return [
    `[Merge queue] \`${a.cmd}\` failed on your branch with ${a.base} taken in, so it was not merged.`,
    ...failingTests(a.tests ?? []),
    'Last lines of its output:',
    '```', a.tail, '```',
    askAgain(a),
  ].join('\n');
}

/**
 * Whether an entry left only because of a check that build only leaves out (T-0659): the tests, the e2e files or the
 * screen comparison, failed or not run. It can be put back once its repository is build only.
 */
export function leftOnTests(e: Pick<MergeQueueEntry, 'left'>): boolean {
  const l = e.left;
  if (!l) return false;
  if (l.why === 'visual' || l.why === 'visualError' || l.why === 'e2eError') return true;
  return (l.why === 'tests' || l.why === 'testsError') && ['npm test', E2E_COMMAND].some((c) => l.detail?.startsWith(c));
}

/** What the Dispatcher is told when the queue turns build only: what left it on a check that is skipped now. Null: nothing. */
export function putBackNote(queue: readonly MergeQueueEntry[], tasks: readonly Pick<Task, 'id' | 'title' | 'repo'>[], buildOnly: (repo: string | null) => boolean): string | null {
  const out = queue.filter(leftOnTests).flatMap((e) => tasks.find((x) => x.id === e.taskId) ?? []).filter((x) => buildOnly(x.repo));
  if (!out.length) return null;
  return `Left the queue only on a check that is skipped now: ${out.map((x) => `${x.id} "${x.title}"`).join(', ')}. Each goes back in line from its row in the Workers view, or when its Worker calls request_merge.`;
}

/** How a finished test run ended (main/mergeTests.ts), as far as a merge that leaves the queue is told of it. */
type Ended = { state: string; cmd?: string; tail?: string; tests?: string[]; detail?: string; files?: string[] };

/** What stopped a merge in its test run, shown with why it left: the command, git's or the runner's words, the files. */
export function leftDetail(r: Ended | null): string {
  if (r?.state === 'fail') return r.cmd ?? '';
  if (r?.state === 'conflict') return (r.files ?? []).join(', ').slice(0, 200);
  return r?.detail ?? '';
}

/**
 * The output of a command that failed where the failure was not handed to the Worker (its dependencies differ from the
 * main checkout's), for the Dispatcher to judge and pass on (T-0659). Null: there is none.
 */
export function keptOutput(task: Pick<Task, 'id' | 'workerId'>, r: Ended | null): string | null {
  if (!r?.tail || (r.state !== 'error' && r.state !== 'e2eError')) return null;
  return `${task.id}: ${r.detail ?? 'a command failed'}, so the failure was not sent to ${task.workerId ?? 'its Worker'}. If it is the branch's own, pass it on. Last lines of its output:\n${outputTail(r.tail, 20)}`;
}

/** What its Worker is sent when the test run stopped the merge; null when that is nothing for the Worker to fix. */
export function handBackBody(r: Ended | null, a: { base: string; local: boolean; by?: CheckedBy }): string | null {
  if (r?.state === 'fail') return testsBody({ cmd: r.cmd ?? '', tail: r.tail ?? '', tests: r.tests, ...a });
  return r?.state === 'conflict' ? conflictBody(a.base, a.local, a.by) : null;
}

/**
 * Why request_merge cannot queue the task, or null: only a code task on a branch of its own in a registered repository.
 * One whose local-only branch was merged already is not merged twice (T-0601): the queue drops it, and commits made
 * after the merge would stay on the branch with nobody told.
 */
export function mergeRefusal(task: Pick<Task, 'kind' | 'branch'> & Partial<Pick<Task, 'id' | 'mergeCommit'>> | null, repo: Pick<Repo, 'defaultBranch'> | null): string | null {
  if (!task) return 'Refused: you have no task in progress.';
  if (task.kind !== 'code' || !task.branch) return 'Refused: only a code task with a branch of its own is merged.';
  if (!repo) return 'Refused: the task\'s repository is not registered.';
  if (task.branch === repo.defaultBranch) return `Refused: the task works on ${repo.defaultBranch} itself; there is nothing to merge into it.`;
  if (task.mergeCommit) {
    return `Refused: ${task.id ?? 'this task'} was merged into ${repo.defaultBranch} already (${task.mergeCommit.slice(0, 8)}), so its branch is not merged again. New commits need a task of their own: ask the Dispatcher for a follow-up task (tell_dispatcher, kind "request") and make them on its branch, from ${repo.defaultBranch}.`;
  }
  const why = protectedBranchWhy(task.branch, repo.defaultBranch);
  return why ? `Refused: expected a task branch of its own, found ${why}.` : null;
}

/**
 * Why a Worker's own PR merge command (gh pr merge, the merge API) is refused (T-0537): a task request_merge can queue
 * merges only through the queue, which runs the tests, the build and the screen check first. Null: not such a task, so
 * the command goes by the always-ask merge rule as before.
 */
export function selfMergeRefusal(task: Pick<Task, 'kind' | 'branch'> | null, repo: Pick<Repo, 'defaultBranch'> | null): string | null {
  if (mergeRefusal(task && { kind: task.kind, branch: task.branch }, repo)) return null;
  return 'Refused: merges go through the app\'s merge queue, which runs its checks before it squash-merges. Do not run gh pr merge or the merge API: once the PR is open and your checks pass, call request_merge, then finish your report.';
}

/**
 * Whether a merge's target (awayMode.ts prMergeTargets) is the task's own PR: the branch checked out ('') or its
 * branch by name, or its PR's number or URL. Without the PR's URL a number or URL is not known to be its own. The same
 * PR on another host is another one, but with the session's host not known (`anyHost`, T-0728) it may be its own.
 */
export function ownMergeTarget(target: string, branch: string, prUrl: string | null, anyHost = false): boolean {
  if (target === '' || target === branch) return true;
  const own = prId(prUrl);
  if (!own) return false;
  if (/^\d+$/.test(target)) return Number(target) === own.n;
  const x = prId(target);
  return !!x && x.repo === own.repo && x.n === own.n && (anyHost || x.host === own.host);
}

/** request_merge's answer once the merge is in line. */
export function requestedText(a: { pos: number; of: number; local: boolean; base: string; runs: { by: CheckedBy; cmds: readonly string[] } }): string {
  const cmds = a.runs.cmds.join(', ') || 'no checks (the repository has none it can run)';
  const runs = a.runs.by === 'build' ? `${cmds} (no tests: the merge policy is build only)` : cmds;
  return [
    `Queued for merge: ${a.pos} of ${a.of} in line.`,
    a.local
      ? `After this turn, when its turn comes, the app squashes your branch onto ${a.base}, runs ${runs} there and moves ${a.base} to that commit.`
      : `After this turn, when its turn comes, the app takes ${a.base} into the PR if it is behind, runs ${runs} on it and squash-merges it.`,
    `A conflict or a failing check comes back to you as a message. Do not merge yourself; finish your report now.`,
  ].join(' ');
}
