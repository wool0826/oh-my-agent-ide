// A PR held because its screens could not be compared (T-0569): the screen check ran twice and said nothing of the
// look, so the PR left the queue (`visualError`) and a card asks the user whether to merge it anyway. Only the user's
// own answer on the card merges it; while they are away it stays held. The same for a PR whose e2e files could not be
// run on what would merge (`e2eError`, T-0570; the hold's kind is 'e2e'). The rules only; main/prmonitor.ts posts the
// card and carries out the answer.

import type { Decision, MergeHold, MergeQueueEntry, Task } from './types';
import { enqueue, entryKey } from './mergeQueue';

const samePr = (a: string, b: string) => entryKey({ prUrl: a }) === entryKey({ prUrl: b });
/** The reason an entry left for which a hold of this kind asks. */
const whyOf = (hold: Pick<MergeHold, 'kind'>) => (hold.kind === 'e2e' ? 'e2eError' : 'visualError');

/** Whether a hold's card still asks about something: the PR's entry is still the one that left for that reason. */
export function holdLive(hold: MergeHold, queue: readonly MergeQueueEntry[]): boolean {
  return queue.some((e) => e.taskId === hold.taskId && e.left?.why === whyOf(hold) && entryKey(e) === entryKey({ prUrl: hold.prUrl }));
}

/** The open cards whose hold is over (the PR was put back, taken out, merged or closed): they are withdrawn. */
export function staleHolds(decisions: readonly Pick<Decision, 'id' | 'status' | 'mergeHold'>[], queue: readonly MergeQueueEntry[]): string[] {
  return decisions.filter((d) => d.status === 'pending' && d.mergeHold && !holdLive(d.mergeHold, queue)).map((d) => d.id);
}

/** Whether a held PR already has its card: one hold, one card. */
export function holdAsked(decisions: readonly Pick<Decision, 'status' | 'mergeHold'>[], hold: MergeHold): boolean {
  return decisions.some((d) => d.status === 'pending' && d.mergeHold?.taskId === hold.taskId && (d.mergeHold.kind ?? null) === (hold.kind ?? null) && samePr(d.mergeHold.prUrl, hold.prUrl));
}

/**
 * What the answer on the card does: `merge` (the first option: back in the queue, without the screen check), `held`
 * (any other answer: it stays out), or `gone` when the PR is no longer held, no longer open or no longer the task's.
 */
export function holdAnswer(hold: MergeHold, answer: string, yes: string, queue: readonly MergeQueueEntry[], task: Pick<Task, 'prUrl' | 'prState'> | null | undefined): 'merge' | 'held' | 'gone' {
  if (answer !== yes) return 'held';
  // The task may have opened another PR since: the answer was about this one only.
  if (!holdLive(hold, queue) || !task?.prUrl || !samePr(task.prUrl, hold.prUrl) || task.prState !== 'OPEN') return 'gone';
  return 'merge';
}

/**
 * The queue with the held PR back at the end of the line, marked to merge without the check that could not run (the
 * screen check, or the e2e files): its other checks (the base taken in, CI, the repository's tests and build) still
 * run. What the user allowed before for this PR stays allowed.
 */
export function mergeAnyway(queue: readonly MergeQueueEntry[], tasks: readonly Pick<Task, 'id' | 'prUrl' | 'prState'>[], taskId: string, now: string, kind?: MergeHold['kind']): MergeQueueEntry[] {
  const was = queue.find((e) => e.taskId === taskId && e.left);
  const allowed = { ...(was?.noVisual || kind !== 'e2e' ? { noVisual: true } : {}), ...(was?.noE2e || kind === 'e2e' ? { noE2e: true } : {}) };
  return enqueue(queue, tasks, [taskId], now).map((e) => (e.taskId === taskId && !e.left ? { ...e, ...allowed } : e));
}

/** The answer as the Dispatcher hears it; `words`: a yes held back because the user wrote words with it (T-0682). */
export function holdHeard(answer: string, v: ReturnType<typeof holdAnswer> | 'words', kind?: MergeHold['kind']): string {
  if (v === 'merge') return `${answer} (the PR is back in the merge queue and merges without ${kind === 'e2e' ? 'its e2e files' : 'the screen check'}; its other checks still run)`;
  if (v === 'gone') return `${answer} (nothing done: the PR is no longer held, or no longer open)`;
  if (v === 'words') return `${answer} (not done yet: the user wrote words with it, so the PR stays out of the merge queue; follow the words, then tell the user it goes back in from its row in the Workers view, which ${kind === 'e2e' ? 'runs its e2e files' : 'compares its screens'} again and asks again if that cannot be done)`;
  return `${answer} (the PR stays out of the merge queue; it can be put back from its row in the Workers view, which ${kind === 'e2e' ? 'runs its e2e files' : 'compares its screens'} again)`;
}

/** What the Dispatcher hears once a PR merged that was not compared or not run through its e2e files, or that has screens with no baseline; or that merged without any tests, the merge policy being build only (T-0659). Null: nothing to say. */
export function mergedNote(task: Pick<Task, 'id' | 'title'>, a: { noVisual?: boolean; noE2e?: boolean; fresh?: readonly string[]; buildOnly?: boolean }): string | null {
  if (a.buildOnly) return `${task.id} "${task.title}" was merged; its tests, e2e files and screens were not checked on what merged (the merge policy is build only).`;
  const said: string[] = [];
  if (a.noVisual) said.push('its screens were not compared (the user said to merge it anyway)');
  if (a.noE2e) said.push('its e2e files were not run on what merged (the user said to merge it anyway)');
  if (a.fresh?.length) said.push(`new screens with no baseline picture: ${a.fresh.join(', ')} (the repository's visual update writes them)`);
  return said.length ? `${task.id} "${task.title}" was merged; ${said.join('; ')}.` : null;
}
