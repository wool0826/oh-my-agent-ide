// The merge queue in the left sidebar (T-0839, option A of T-0838): which entry is being merged and through which steps,
// the line behind it, the ones that left, the last merges, and the rail's button. The queue's own rules and its rows are
// in shared/mergeQueue.ts; ui/mergeSide.ts draws this.

import type { Key } from './i18n';
import { queuedOrLeft, testPhase, type QueueRow } from './mergeQueue';
import { isMerged } from './taskStatus';
import type { MergeQueueEntry, MergeQueuePhase, Task } from './types';

/** The phases a merge goes through; an entry in line is in none of them. */
export type MergeStep = Exclude<MergeQueuePhase, 'waiting'>;

const STEP_KEY: Record<MergeStep, Key> = {
  updating: 'mq.step.updating', checks: 'mq.step.checks', testing: 'mq.step.testing', building: 'mq.step.building', visual: 'mq.step.visual', merging: 'mq.step.merging',
};

/**
 * The steps of the merge under way, each done, current or to come. A PR takes its base in and waits for its CI first; a
 * local-only branch is squashed and tested at once. The screens are a step only for a PR that gets them compared, and
 * the tests only where there are some to run: the build alone while the merge policy says so. `reused`: done without a
 * run, by an earlier pass of the same content (T-0880).
 */
export function mergeSteps(r: Pick<QueueRow, 'num' | 'state' | 'screens' | 'runs' | 'reused'>): { step: MergeStep; key: Key; seg: 'done' | 'cur' | 'todo'; reused: boolean }[] {
  const run = testPhase(r.state === 'building' || (r.runs === 'build' && r.state !== 'testing')) as MergeStep;
  const list: MergeStep[] = r.num ? ['updating', 'checks', ...(r.runs === 'none' && r.state !== run ? [] : [run]), ...(r.screens || r.state === 'visual' ? ['visual' as const] : []), 'merging'] : [run, 'merging'];
  const at = list.indexOf(r.state as MergeStep);
  return list.map((step, i) => ({ step, key: STEP_KEY[step], seg: i < at ? 'done' : i === at ? 'cur' : 'todo', reused: i < at && ((step === run && r.reused.tests) || (step === 'visual' && r.reused.screens)) }));
}

/**
 * The queue's rows by their place in the section. `head` is the one being merged: not always the first, which keeps its
 * place while its Worker's turn holds it; null between two merges.
 */
export function mergeParts(rows: readonly QueueRow[]): { head: QueueRow | null; line: QueueRow[]; left: QueueRow[] } {
  const going = rows.filter((r) => r.pos !== null);
  const head = going.find((r) => r.state !== 'waiting') ?? null;
  return { head, line: going.filter((r) => r !== head), left: rows.filter((r) => r.pos === null) };
}

/** How many of the last merges the section folds away. */
export const RECENT_MERGES = 5;

/** The last merges, newest first: PRs and local-only branches, one a PR even when a follow-up task recorded the same. */
export function recentMerges<T extends Pick<Task, 'prUrl' | 'prState' | 'mergeCommit' | 'mergedAt'>>(tasks: readonly T[]): T[] {
  const seen = new Set<string>();
  return tasks.filter((x) => x.mergedAt && isMerged(x)).sort((a, b) => b.mergedAt!.localeCompare(a.mergedAt!)).filter((x) => {
    const pr = x.prUrl?.toLowerCase();
    if (!pr) return true;
    return !seen.has(pr) && !!seen.add(pr);
  }).slice(0, RECENT_MERGES);
}

/** The PRs in review the sidebar still lists as such: one the queue shows, in line or left, is in its section only. */
export function prsOutsideQueue<T extends Pick<Task, 'prUrl'>>(prs: readonly T[], queue: readonly MergeQueueEntry[]): T[] {
  const shown = queuedOrLeft(queue);
  return prs.filter((x) => !x.prUrl || !shown.has(x.prUrl.toLowerCase()));
}

/** The rail's button: blue while something is merged; the count of those that left, in red, before the count in line. */
export function mergeRail(rows: readonly QueueRow[]): { kind: 'run' | 'wait'; n: number; badge: 'err' | 'plain' | null } {
  const { head, line, left } = mergeParts(rows);
  const n = left.length || line.length + (head ? 1 : 0);
  return { kind: head ? 'run' : 'wait', n, badge: left.length ? 'err' : n ? 'plain' : null };
}
