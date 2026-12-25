// Chains in a local-only repository (T-0601): a task waiting on another (after_task_id) starts once that one's branch
// is merged, as with a PR. There is no PR to read there, so git says whether a finished task left commits to merge.
// Main runs git (main/agents/workers/localChain.ts); the rules and the Dispatcher's texts are here.

import { afterDependency } from './queue';
import type { Task } from './types';

type Dep = Pick<Task, 'id' | 'title' | 'kind' | 'status' | 'branch' | 'prUrl' | 'prState' | 'finishedAt'> & Partial<Pick<Task, 'mergeCommit' | 'toMerge'>>;
type Waiter = Pick<Task, 'id' | 'title' | 'status' | 'afterTaskId'> & Partial<Pick<Task, 'held'>>;

/**
 * Only git tells what its followers do: a finished code task of a local-only repository, on a branch not known merged.
 * One that finished before and whose later fix failed counts too: its earlier work may still be to merge.
 */
export function needsLook(dep: Dep, local: boolean): boolean {
  const ended = dep.status === 'done' || (dep.status === 'failed' && !!dep.finishedAt);
  return local && ended && dep.kind === 'code' && !!dep.branch && !dep.prUrl && !dep.mergeCommit;
}

/** What git read: the default branch's tip, the branch's tip (null: no such branch), its commits past the default
 *  branch, and whether merging them would change nothing there (null: git could not tell). */
export interface BranchFacts { base: string | null; tip: string | null; ahead: number | null; same: boolean | null }

/**
 * Whether the branch still has work to merge; null when git could not tell. A branch that was never made, or was
 * deleted after a merge by hand, has none.
 */
export function leftToMerge(f: BranchFacts): boolean | null {
  if (!f.base) return null;
  if (!f.tip || f.ahead === 0) return false;
  if (f.ahead === null) return null;
  return f.same !== true;
}

/**
 * A task an older version let go when the one before it finished, though that one's branch is not merged: it is in the
 * queue and never started, and no look was made (toMerge unset). It waits again, and git is asked.
 */
export function letGoEarly(x: Pick<Task, 'status' | 'afterTaskId'>, dep: Dep | null, local: boolean, started: boolean): boolean {
  return !!dep && x.status === 'queued' && !started && dep.toMerge === undefined && needsLook(dep, local);
}

const names = (xs: readonly Waiter[]) => xs.map((x) => `${x.id} "${x.title}"`).join(', ');

/** Who goes on waiting for the merge of a local-only branch, and what lets them start. Empty when nobody waits. */
export function waitersNote(waiting: readonly Waiter[], base: string): string {
  if (!waiting.length) return '';
  const one = waiting.length === 1;
  return `Waiting for its merge (after_task_id): ${names(waiting)}. ${one ? 'It goes' : 'They go'} on waiting and ${one ? 'starts' : 'start'} once it is merged into ${base}; if the user says to start ${one ? 'it' : 'one'} without that merge, call start_task with its id (it then starts from ${base}, without that work).`;
}

/** The Dispatcher's news when the task before them finished unmerged and nothing is merging it. */
export function unmergedNote(dep: Pick<Task, 'id' | 'title' | 'branch' | 'status'>, waiting: readonly Waiter[], base: string): string {
  return `${dep.id} "${dep.title}" ${dep.status === 'failed' ? 'failed after it had finished once' : 'finished'}, and its branch ${dep.branch} is not merged into ${base} yet. ${waitersNote(waiting, base)}`;
}

/** The Dispatcher's news when the user takes the branch out of the merge queue while others wait for its merge. */
export function unqueuedNote(dep: Pick<Task, 'id' | 'title' | 'branch'>, waiting: readonly Waiter[], base: string): string {
  return `The user took ${dep.id} "${dep.title}" (${dep.branch}) out of the merge queue; it is not merged. ${waitersNote(waiting, base)}`;
}

/**
 * Whether start_task may start a task without the merge it waits for: only when the one before it finished on a
 * local-only branch nothing is merging. An error says why not; null when the task does not wait for such a merge.
 */
export function startWithoutMerge(x: Waiter, dep: Dep | null, o: { local: boolean; merging: boolean }): { ok: true } | { error: string } | null {
  if (x.status !== 'blocked' || x.held || !dep || !o.local || afterDependency(dep) !== 'wait') return null;
  if (dep.status !== 'done' && dep.status !== 'failed') return { error: `${x.id} waits for ${dep.id}, which is still in progress (${dep.status}): it starts by itself once ${dep.id} is merged.` };
  if (o.merging) return { error: `${dep.id} is in the merge queue: ${x.id} starts by itself once it is merged.` };
  return { ok: true };
}
