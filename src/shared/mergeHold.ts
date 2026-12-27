// A merge held for the user's word. Its screens could not be compared (T-0569): the screen check ran twice and said
// nothing of the look, so the PR left the queue (`visualError`) and a card asks the user whether to merge it anyway. The
// same for a PR whose e2e files could not be run on what would merge (`e2eError`, T-0570; the hold's kind is 'e2e'). Or
// its checks did not finish, twice (T-0674, shared/mergeRetry.ts; 'unfinished', PRs and local-only branches): the card
// asks whether to try again or hand it to its Worker. Only the user's own answer on the card settles it; while they are
// away it stays held. The rules only; main/mergeHoldCard.ts posts the card, main/prmonitor.ts carries out the answer.

import type { Decision, MergeHold, MergeQueueEntry, Task } from './types';
import { enqueue, entryKey, requestEntry } from './mergeQueue';
import { leftUnfinished } from './mergeRetry';

/** Whether the entry left for what a hold of this kind asks about. */
function leftFor(hold: Pick<MergeHold, 'kind'>, e: MergeQueueEntry): boolean {
  if (hold.kind === 'unfinished') return leftUnfinished(e);
  return e.left?.why === (hold.kind === 'e2e' ? 'e2eError' : 'visualError') && !leftUnfinished(e);
}

/** Whether a hold's card still asks about something: the merge's entry is still the one that left for that reason. */
export function holdLive(hold: MergeHold, queue: readonly MergeQueueEntry[]): boolean {
  return queue.some((e) => e.taskId === hold.taskId && leftFor(hold, e) && entryKey(e) === entryKey(hold));
}

/** The open cards whose hold is over (the merge was put back, taken out, made or closed): they are withdrawn. */
export function staleHolds(decisions: readonly Pick<Decision, 'id' | 'status' | 'mergeHold'>[], queue: readonly MergeQueueEntry[]): string[] {
  return decisions.filter((d) => d.status === 'pending' && d.mergeHold && !holdLive(d.mergeHold, queue)).map((d) => d.id);
}

/** Whether a held merge already has its card: one hold, one card. */
export function holdAsked(decisions: readonly Pick<Decision, 'status' | 'mergeHold'>[], hold: MergeHold): boolean {
  return decisions.some((d) => d.status === 'pending' && d.mergeHold?.taskId === hold.taskId && (d.mergeHold.kind ?? null) === (hold.kind ?? null) && entryKey(d.mergeHold) === entryKey(hold));
}

export type HoldAct = 'merge' | 'again' | 'worker';
/** What a card's options do, in their order. The last one of 'unfinished' is offered only where it can be done (canSkip). */
export const holdActs = (kind: MergeHold['kind']): readonly HoldAct[] => (kind === 'unfinished' ? ['again', 'worker', 'merge'] : ['merge']);

/** What this answer does on a hold's card, whose options are `labels`; undefined when it does nothing. */
export const holdActOf = (hold: Pick<MergeHold, 'kind'>, answer: string, labels: readonly string[]): HoldAct | undefined => holdActs(hold.kind)[labels.indexOf(answer)];

type HeldTask = Pick<Task, 'prUrl' | 'prState'> & Partial<Pick<Task, 'branch' | 'mergeCommit' | 'status'>>;

/** The task still has what the hold is about, unmerged: it may have opened another PR, or changed its branch, since. */
function stillTheirs(hold: MergeHold, task: HeldTask | null | undefined): boolean {
  if (!task) return false;
  if (hold.branch) return task.branch === hold.branch && !task.mergeCommit && task.status !== 'cancelled';
  return !!task.prUrl && entryKey({ prUrl: task.prUrl }) === entryKey(hold) && task.prState === 'OPEN';
}

/**
 * What the answer on the card does. `merge`: back in the queue, without the check that could not run. `again`: back in
 * the queue, every check again. `worker`: handed to its Worker. `held`: any other answer, it stays out. `gone`: the
 * merge is no longer held, no longer open or no longer the task's. `labels`: the card's options.
 */
export function holdAnswer(hold: MergeHold, answer: string, labels: readonly string[], queue: readonly MergeQueueEntry[], task: HeldTask | null | undefined): HoldAct | 'held' | 'gone' {
  const act = holdActOf(hold, answer, labels);
  if (!act) return 'held';
  return holdLive(hold, queue) && stillTheirs(hold, task) ? act : 'gone';
}

type QueueTasks = Parameters<typeof enqueue>[1];

/** The held merge back at the end of the line, its tries counted from the start. What the user allowed before for it stays allowed. */
function backInLine(queue: readonly MergeQueueEntry[], tasks: QueueTasks, taskId: string, now: string, allow: Pick<MergeQueueEntry, 'noVisual' | 'noE2e'>): MergeQueueEntry[] {
  const was = queue.find((e) => e.taskId === taskId && e.left);
  const allowed = { ...(was?.noVisual || allow.noVisual ? { noVisual: true } : {}), ...(was?.noE2e || allow.noE2e ? { noE2e: true } : {}) };
  const next = was?.branch ? requestEntry(queue, { taskId, branch: was.branch, repo: was.repo ?? '' }, now, 'user').queue : enqueue(queue, tasks, [taskId], now);
  return next.map((e) => (e.taskId === taskId && !e.left ? { ...e, ...allowed } : e));
}

/**
 * The queue with the held PR back at the end of the line, marked to merge without the check that could not run (the
 * screen check, or the e2e files): its other checks (the base taken in, CI, the repository's tests and build) still run.
 */
export const mergeAnyway = (queue: readonly MergeQueueEntry[], tasks: QueueTasks, taskId: string, now: string, kind?: MergeHold['kind']): MergeQueueEntry[] =>
  backInLine(queue, tasks, taskId, now, kind ? { noE2e: true } : { noVisual: true });

/** The queue with the held merge back at the end of the line, to run all its checks again (T-0674). */
export const tryAgain = (queue: readonly MergeQueueEntry[], tasks: QueueTasks, taskId: string, now: string): MergeQueueEntry[] => backInLine(queue, tasks, taskId, now, {});

/** The answer as the Dispatcher hears it; `words`: one held back because the user wrote words with it (T-0682). */
export function holdHeard(answer: string, v: ReturnType<typeof holdAnswer> | 'words', kind?: MergeHold['kind']): string {
  switch (v) {
    case 'merge': return `${answer} (the PR is back in the merge queue and merges without ${kind ? 'its e2e files' : 'the screen check'}; its other checks still run)`;
    case 'again': return `${answer} (the merge is back in the merge queue and its checks run again)`;
    case 'worker': return `${answer} (its Worker was told what did not finish, and asks for the merge again once it is fixed)`;
    case 'gone': return `${answer} (nothing done: the PR is no longer held, or no longer open)`;
  }
  const again = kind === 'unfinished' ? 'runs its checks' : kind === 'e2e' ? 'runs its e2e files' : 'compares its screens';
  if (v === 'words') return `${answer} (not done yet: the user wrote words with it, so the ${kind === 'unfinished' ? 'merge' : 'PR'} stays out of the merge queue and its Worker was not told; follow the words, then tell the user it goes back in from its row in the Workers view, which ${again} again)`;
  return `${answer} (the ${kind === 'unfinished' ? 'merge' : 'PR'} stays out of the merge queue; it can be put back from its row in the Workers view, which ${again} again)`;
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
