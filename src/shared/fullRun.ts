// The full run after build-only merges (T-0675). While the merge policy is build only (shared/mergePolicy.ts), what merges
// is not tested. Once no code task of the repository is open any more, the app runs every check once on its default
// branch, by itself, and sets the checks back to full: with a repair task when something failed. The record outlives the
// run, so nothing is run twice for one commit and a failure gets one repair task. The rules only; main/fullRun.ts carries
// them out, and what a run that did not finish means is shared/mergeRetry.ts.

import { baseRef, isLocalRepo } from './localRepo';
import { triesOver } from './mergeRetry';
import { ACTIVE, QUEUED, isMerged } from './taskStatus';
import type { FullRun, FullRunFailure, MergeQueueEntry, Repo, Task, UnfinishedCheck, UntestedMerge } from './types';

const same = (a: string | null | undefined, b: string | null | undefined) => !!a && a.toLowerCase() === b?.toLowerCase();

/** The user's go is still to come (held, or scheduled for later), whether or not it waits for a merge as well. */
const onHold = (x: Pick<Task, 'status' | 'held'>) => !!x.held && QUEUED.has(x.status);

type WorkTask = Pick<Task, 'id' | 'kind' | 'repo' | 'status' | 'held' | 'afterTaskId'>;

/** Blocked by a task that itself waits for the user's go, over any number of tasks between: as good as held. */
function behindHeld(x: WorkTask, byId: ReadonlyMap<string, WorkTask>): boolean {
  const seen = new Set<string>();
  for (let cur: WorkTask | undefined = x; cur && cur.status === 'blocked' && !seen.has(cur.id);) {
    seen.add(cur.id);
    cur = cur.afterTaskId ? byId.get(cur.afterTaskId) : undefined;
    if (cur && onHold(cur)) return true;
  }
  return false;
}

/**
 * The tasks that hold a repository's full run back: its code tasks still to be worked on, and those in the merge queue.
 * Held and scheduled ones do not, nor what waits behind them; nor an open PR nobody asked to merge.
 */
export function openWork(repo: string, tasks: readonly WorkTask[], queue: readonly Pick<MergeQueueEntry, 'taskId' | 'left'>[]): string[] {
  const byId = new Map(tasks.map((x) => [x.id, x]));
  const merging = new Set(queue.filter((e) => !e.left).map((e) => e.taskId));
  return tasks
    .filter((x) => x.kind === 'code' && same(x.repo, repo) && (merging.has(x.id) || (ACTIVE.has(x.status) && !onHold(x) && !behindHeld(x, byId))))
    .map((x) => x.id);
}

/**
 * What a queue entry merged on its build alone, once its task shows as merged: the merge, and the default branch before
 * it. Null for every other entry. The entry itself says so, as the app may stop between the merge and its note.
 */
export function untestedMerge(e: MergeQueueEntry, x: Pick<Task, 'prState' | 'mergeCommit'>): { at: { pr: string } | { commit: string }; from: string } | null {
  if (e.left || e.phase !== 'merging') return null;
  if (e.branch) return e.moving?.buildOnly && x.mergeCommit ? { at: { commit: x.mergeCommit }, from: `${x.mergeCommit}~1` } : null;
  return e.untestedFrom !== undefined && x.prState === 'MERGED' ? { at: { pr: e.prUrl }, from: e.untestedFrom } : null;
}

/**
 * The record with a merge the queue made on its build alone. `from` is the default branch before it, kept only for the
 * first. `cardOpen`: a card still asks about the last run, so the merge waits for its answer with the others. With the
 * checks full by now (a run ended while it merged) it is left for a run of its own.
 */
export function noteMerge(r: FullRun | undefined, m: UntestedMerge, from: string, now: string, a: { cardOpen: boolean; buildOnly: boolean }): FullRun {
  const old: FullRun = r ?? { from, merges: [], phase: 'waiting', since: now };
  if (old.merges.some((x) => (m.pr ? same(x.pr, m.pr) : same(x.commit, m.commit)))) return old;
  const { left: _left, ...rest } = old;
  const next: FullRun = { ...rest, from: old.merges.length ? old.from : from, merges: [...old.merges, m], ...(a.buildOnly ? {} : { left: true as const }) };
  return next.phase === 'asked' && !a.cardOpen ? again(next, now) : next;
}

/** Back to waiting with every try open again: the user's answer, or new work after a card nobody can answer any more. */
export function again(r: FullRun, now: string): FullRun {
  const { unfinished: _u, stopped: _s, ...rest } = r;
  return { ...rest, phase: 'waiting', since: now };
}

/** Without its merges: nothing is left to test. What the last run found stays. */
export function dropped(r: FullRun, now: string): FullRun {
  const { left: _left, commit: _c, taken: _t, ...rest } = again(r, now);
  return { ...rest, merges: [] };
}

/**
 * What a repository's record calls for now. drop: someone set the checks back to full, so the run is no longer wanted.
 * A run going on is not touched by any of it: its result still counts.
 */
export function fullRunStep(r: FullRun | undefined, a: { buildOnly: boolean; open: readonly string[] }): 'none' | 'drop' | 'wait' | 'run' {
  if (!r || !r.merges.length || r.phase === 'testing') return 'none';
  if (!a.buildOnly && !r.left) return 'drop';
  if (r.phase === 'asked') return 'none';
  return a.open.length ? 'wait' : 'run';
}

/** This commit already had its run: it is not tested again. */
export const alreadyTested = (r: Pick<FullRun, 'tested'>, commit: string) => same(r.tested, commit);

/** The run starts on `commit`, for the merges so far. */
export const begun = (r: FullRun, commit: string, now: string): FullRun => ({ ...r, phase: 'testing', since: now, commit, taken: r.merges.length });

/** What a finished run says. The states of main/mergeTests.ts that a run on a commit as it is can have. */
export type FullRunResult =
  | { state: 'pass' | 'skip' }
  | { state: 'fail'; cmd: string; tail: string; tests?: string[] }
  | { state: 'error'; detail: string; cmd?: string; tail?: string; tests?: string[]; unfinished?: UnfinishedCheck };

/**
 * What follows from it. repair: a check failed, also where the linked dependencies may be why (`tail`), as nothing else
 * would ever look at it. retry: it did not finish (shared/mergeRetry.ts). ask: it could not run, and another run would say
 * the same.
 */
export function afterRun(x: FullRunResult): 'pass' | 'repair' | 'retry' | 'ask' {
  if (x.state === 'error') return x.unfinished ? 'retry' : x.tail ? 'repair' : 'ask';
  return x.state === 'fail' ? 'repair' : 'pass';
}

/** The try did not finish and was the last one, or could not run at all: the user is asked. */
export const askedFor = (r: FullRun, detail: string, now: string, unfinished?: UnfinishedCheck): FullRun =>
  ({ ...r, phase: 'asked', since: now, stopped: { detail, ...(unfinished ? { unfinished } : {}) } });

/** One more try before the user is asked: `r` has the last one counted (shared/mergeRetry.ts triedAgain). */
export const mayRetry = (r: FullRun) => !triesOver(r);

/**
 * The record once the run of its commit has a result. Merges made while it ran are left for a run of their own, though
 * the checks are full again by then. A pass forgets the last failure.
 */
export function settled(r: FullRun, now: string, failure?: FullRunFailure): FullRun {
  const rest = r.merges.slice(r.taken ?? r.merges.length);
  const commit = r.commit ?? r.from;
  const { failure: _f, ...base } = dropped(r, now);
  return { ...base, from: commit, tested: commit, merges: rest, ...(rest.length ? { left: true as const } : {}), ...(failure ? { failure } : {}) };
}

/** The lines of an output that name an error, without what differs from run to run (numbers, folders). */
export function errorLines(out: string): string[] {
  const lines = out.split(/\r?\n/).filter((l) => /error|fail|✖|×/i.test(l))
    .map((l) => l.replace(/(?<![\w.@-])(?:[A-Za-z]:)?[\\/]\S*[\\/]/g, '').replace(/\d+/g, '#').trim());
  return [...new Set(lines)].slice(0, 20);
}

/**
 * The failure is the one the last run had, whose repair task still stands for it: the same command, and no test (where
 * it names none: no error line) that was not in it. Not when that task's work was merged before this run began: then the
 * repair did not hold.
 */
export function sameFailure(prev: FullRunFailure | undefined, now: Pick<FullRunFailure, 'cmd' | 'tests' | 'lines'>, repair: Pick<Task, 'prState' | 'mergeCommit' | 'mergedAt'> | null | undefined, since: string): boolean {
  if (!prev || !repair || prev.cmd !== now.cmd) return false;
  if (isMerged(repair) && (!repair.mergedAt || Date.parse(repair.mergedAt) <= Date.parse(since))) return false;
  const names = now.tests.length ? now.tests : now.lines ?? [];
  const known = [...prev.tests, ...(prev.lines ?? [])];
  return names.length ? names.every((x) => known.includes(x)) : !known.length;
}

/** A commit as it is shown. */
export const shortSha = (sha: string) => sha.slice(0, 7);

/** The repair task's title. */
export const repairTitle = (repo: Pick<Repo, 'defaultBranch'>, commit: string) => `Fix the full test run on ${repo.defaultBranch} (${shortSha(commit)})`;

export interface RepairInput {
  repo: Pick<Repo, 'name' | 'defaultBranch' | 'local'>;
  commit: string;
  from: string;
  merges: readonly UntestedMerge[];
  /** The command that failed or did not finish; none when nothing could be run. */
  cmd?: string;
  tests: readonly string[];
  /** What is known beside the output: it did not finish, or the dependencies differ. */
  detail?: string;
  output?: string;
}

/** At most this many failing tests and merges are listed by name. */
const MAX_LISTED = 40;
const listed = (lines: string[]) => (lines.length > MAX_LISTED ? [...lines.slice(0, MAX_LISTED), `- and ${lines.length - MAX_LISTED} more`] : lines);

/** The repair task's instructions for its Worker. */
export function repairPrompt(a: RepairInput): string {
  const ref = baseRef(a.repo);
  const local = isLocalRepo(a.repo);
  return [
    `The full checks of ${a.repo.name} did not pass on ${a.repo.defaultBranch} at ${a.commit}. The app ran them by itself after the last merge: until then the merge queue was build only, so none of the merges below was tested when it merged.`,
    '',
    ...(a.cmd ? [`Command: ${a.cmd}`] : []),
    ...(a.detail ? [`What happened: ${a.detail}`] : []),
    ...(a.tests.length ? ['Failing tests:', ...listed(a.tests.map((x) => `- ${x}`))] : []),
    ...(a.output?.trim() ? ['Last lines of the output:', '```', a.output.trim(), '```'] : []),
    '',
    `Merges since the last full run (${shortSha(a.from)}..${shortSha(a.commit)}):`,
    ...listed(a.merges.map((m) => `- ${m.taskId} "${m.title}"${m.pr ?? m.commit ? ` (${m.pr ?? m.commit})` : ''}`)),
    '',
    `1. Run the command on your branch, from ${ref} as it is now, and see it fail. If it passes there, find out why before you call it done: a later merge fixed it, or it fails only sometimes.`,
    '2. Find which of the merges broke it, and repair the cause. Do not weaken a test, raise a time limit or skip a check to get past it, and do not undo what the merges were for.',
    '3. A check stops at its first failing command, so others may fail behind it: run every check of the repository (typecheck, lint, tests, build and e2e, those it has).',
    `4. ${local ? 'Commit on your branch' : 'Open the PR'}, then call request_merge once the tests and build pass. In the report, say which merge broke what.`,
  ].join('\n');
}
