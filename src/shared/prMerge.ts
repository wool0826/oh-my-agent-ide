// Getting an open PR merged: handing a conflict with its base to the Worker, and merging it from the app.

import { ACTIVE } from './taskStatus';
import type { PrChecks, TaskStatus } from './types';

/**
 * A conflict to hand to the Worker: the PR conflicts with its base, and this pair of head and base commits was not
 * handed over before. Marks it on the task, so one conflict is sent once; a base that moves again is a new one.
 */
export function planConflictFix(task: { conflictSeen?: string }, conflicts: boolean, headSha: string, baseSha: string): boolean {
  if (!conflicts || !headSha || !baseSha) return false;
  const key = `${headSha.slice(0, 12)}:${baseSha.slice(0, 12)}`;
  if (task.conflictSeen === key) return false;
  task.conflictSeen = key;
  return true;
}

/**
 * Who runs a repository's tests on a merge (T-0880, shared/workerChecks.ts): the merge queue, all of them; nobody at the
 * merge itself, as it is build only (T-0659); or the Worker alone, as the queue has no tests of the repository to run.
 */
export type CheckedBy = 'queue' | 'build' | 'worker';

const OWN: Record<CheckedBy, string> = {
  queue: 'typecheck, lint and the tests related to the change (the merge queue runs the full ones)',
  build: 'typecheck, lint and the tests related to the change (no tests are run at the merge now)',
  worker: 'the repository\'s full tests and build (the merge queue has no tests of it to run)',
};
/** What a Worker runs before it asks for its merge again. */
export const ownChecks = (by: CheckedBy = 'queue') => OWN[by];

/**
 * What the Worker is told to do about a conflict, of its PR or of its local-only branch in the merge queue (`local`).
 * Merging the base in keeps the branch's history, so no force-push. `asked`: its merge was asked for, so the queue follows.
 */
export function conflictBody(base: string, local = false, by: CheckedBy = 'queue', asked = true): string {
  return [
    ...(local ? [`[Merge queue] Your branch conflicts with ${base}, so it was not merged.`] : []),
    local
      ? `Merge \`${base}\` into your branch. Do not rebase.`
      : `Run \`git fetch origin\` and merge \`origin/${base}\` into the branch. Do not rebase and do not force-push.`,
    'Resolve each conflict so that both changes keep working: read what the other side changed and why before choosing.',
    `Run ${ownChecks(by)}${asked || by === 'worker' ? '' : ', or the full tests and build when your task does not say to merge'}, commit the merge, and ${local ? 'call request_merge again' : 'push'}.`,
    'If a conflict needs a decision about which behaviour wins, ask instead of guessing.',
  ].join('\n');
}

/**
 * What CI says for the merge (T-0424): a failed check that fails on main the same way does not count, one not
 * compared yet waits, and the merge policy can waive CI for the PR. Failing only for a new failure.
 */
export function gateCi(c: PrChecks): PrChecks['ci'] {
  if (c.ci === 'passing' || c.ci === 'none') return c.ci;
  if (c.waived) return 'passing';
  if (c.ci === 'pending') return 'pending';
  // Failing with no failed check named: nothing to compare, so it holds.
  if (!c.failed.length) return 'failing';
  const fresh = c.failed.filter((n) => !(c.onMain ?? []).includes(n));
  if (!fresh.length) return c.running ? 'pending' : 'passing';
  return fresh.every((n) => (c.reading ?? []).includes(n)) ? 'pending' : 'failing';
}

/** Failed checks that hold the merge: not failing on main too. */
export const newFailures = (c: PrChecks) => c.failed.filter((n) => !(c.onMain ?? []).includes(n));

/** Can the PR be merged now: no new failed or running checks, no conflicts, and no review still asked for. */
export function canMerge(c: PrChecks | null | undefined): boolean {
  if (!c) return false;
  const ci = gateCi(c);
  return (ci === 'passing' || ci === 'none') && !c.conflicts && c.review !== 'changes' && c.review !== 'required';
}

/** What an open PR waits for before it can be merged; each names when the Merge button opens. */
export type MergeWait = 'queued' | 'worker' | 'ci' | 'ciFailed' | 'conflicts' | 'changes' | 'review';

/**
 * The first thing an open PR waits for before it can be merged, or null when it can be merged now.
 * `busy`: a Worker is still at work on the PR, so its head is about to change (as in readyToMerge).
 * `queued`: it is in the merge queue already (shared/mergeQueue.ts), which merges it when its turn comes.
 */
export function mergeWait(c: PrChecks, busy = false, queued = false): MergeWait | null {
  if (queued) return 'queued';
  if (busy) return 'worker';
  const ci = gateCi(c);
  if (ci === 'pending') return 'ci';
  if (ci === 'failing') return 'ciFailed';
  if (c.conflicts) return 'conflicts';
  if (c.review === 'changes') return 'changes';
  if (c.review === 'required') return 'review';
  return null;
}

/** The PRs (lower-cased URLs) a Worker is still at work on: queued, running, waiting or blocked, or paused (never merged until resumed). */
export function busyPrs(tasks: readonly { prUrl: string | null; status: TaskStatus }[]): Set<string> {
  return new Set(tasks.filter((x) => x.prUrl && ACTIVE.has(x.status)).map((x) => x.prUrl!.toLowerCase()));
}

type QueueTask = { prUrl: string | null; prState?: string | null; status: TaskStatus; prChecks?: PrChecks | null; mergeCommit?: string | null };

/**
 * Whether a task's work may join the merge queue on the user's word: an open PR that can be merged now and no Worker is
 * at work on (`busy`: busyPrs), or a local-only repository's branch (`local`) that is not merged and not worked on.
 */
export function mayQueue(x: QueueTask, busy: ReadonlySet<string>, local = false): boolean {
  if (local) return !x.mergeCommit && !ACTIVE.has(x.status);
  return !!x.prUrl && x.prState === 'OPEN' && canMerge(x.prChecks) && !busy.has(x.prUrl.toLowerCase());
}

export type MergeMethod = 'squash' | 'merge' | 'rebase';

/** The way to merge that the repository allows, preferring a squash, then a merge commit, then a rebase. */
export function mergeMethod(repo: { squashMergeAllowed?: boolean; mergeCommitAllowed?: boolean; rebaseMergeAllowed?: boolean } | null | undefined): MergeMethod {
  if (!repo || repo.squashMergeAllowed !== false) return 'squash';
  if (repo.mergeCommitAllowed !== false) return 'merge';
  return 'rebase';
}

/**
 * The open PRs that can be merged now, one task per PR in the order given: what "Merge N" merges.
 * A PR whose Worker is still at work on it is left out, since its head is about to change.
 */
export function readyToMerge<T extends { id: string; prUrl: string | null; prState: string | null; status: TaskStatus; prChecks?: PrChecks | null }>(tasks: readonly T[]): T[] {
  const seen = new Set<string>();
  const busy = busyPrs(tasks);
  const out: T[] = [];
  for (const x of tasks) {
    if (!mayQueue(x, busy)) continue;
    const key = x.prUrl!.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(x);
  }
  return out;
}
