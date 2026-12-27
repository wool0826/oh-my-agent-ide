// What a task's line says to the user (T-0694): its name, what got better, where it stands, what starts next and how many
// of its batch are done. The chat's event lines, the left list and the result cards all read it here.

import { appPr } from './buildStatus';
import { byUser, handoutRuns, runTasks, type HandoutItem } from './handouts';
import { taskPhase, type PhaseTask } from './taskPhase';
import { FELL_THROUGH, QUEUED, isMerged } from './taskStatus';
import type { AfterMerge, ShellScript, Task } from './types';

const line = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

export type NamedTask = Pick<Task, 'title'> & Partial<Pick<Task, 'scope'>>;

/** What the user calls it: what the Dispatcher wrote it is about, in their words, else its title. */
export const taskName = (x: NamedTask): string => line(x.scope?.target) || x.title;

/** Its title, when the name is another: for the tooltip and the search. */
export const otherTitle = (x: NamedTask): string | null => (taskName(x) === x.title ? null : x.title);

type ResultTask = Pick<Task, 'status' | 'finishedAt'> & Partial<Pick<Task, 'summary' | 'firstSummary' | 'history'>>;

/**
 * The summary a finished task holds, when it is a result: a failure writes its error there. Only for tasks saved before
 * the first one was kept (firstSummary); with more than one result it is the last.
 */
const lastResult = (x: ResultTask): string | null =>
  (x.finishedAt && !FELL_THROUGH.has(x.status) && !x.history?.some((h) => FELL_THROUGH.has(h.status)) ? line(x.summary) || null : null);

/** What got better: its first result, else what it was asked to change, else nothing. */
export const taskBetter = (x: ResultTask & Partial<Pick<Task, 'scope'>>): string | null =>
  line(x.firstSummary) || lastResult(x) || line(x.scope?.change) || null;

/**
 * Keep the first result of a task before its summary is written again: a merge handed back and asked for again ends with
 * the story of that fix. `next`: the result it ends with now, null for a failure.
 */
export function keepFirst(task: ResultTask, next: string | null) {
  const first = line(task.firstSummary) || lastResult(task) || line(next);
  if (first) task.firstSummary = first;
}

/** The Dispatcher corrected the summary from `was` to `now`: the first result follows when that is the one it corrected. */
export function editFirst(task: Pick<Task, 'firstSummary'>, was: string | null, now: string | null) {
  if (task.firstSummary && now && line(was).startsWith(task.firstSummary)) task.firstSummary = line(now);
}

/** What tells whether a merge reached the place it is used. */
export interface DeployFacts {
  scripts: readonly ShellScript[];
  afterMerge: Record<string, Pick<AfterMerge, 'scriptId'>>;
  /** The app's own PRs the running build does not have; null when not known. */
  appBehind: readonly number[] | null;
}

const DEPLOYS = /\bdeploy|배포/i;

/** When the newest good run of a repository's saved deploy script started; null with no such script or run. */
export function lastDeploy(repo: string, f: Pick<DeployFacts, 'scripts' | 'afterMerge'>): string | null {
  const own = f.scripts.filter((s) => (s.repo === repo || s.id === f.afterMerge[repo]?.scriptId) && (DEPLOYS.test(s.name) || DEPLOYS.test(s.cmd)));
  return own.map((s) => s.lastOkAt).filter((v): v is string => !!v).sort((a, b) => Date.parse(a) - Date.parse(b)).pop() ?? null;
}

/**
 * Merged, but not where it is used yet: the app's own work not in the running build, or a repository's work merged after
 * its last deploy started. False wherever the app cannot know (no deploy script, none that ran well yet).
 */
export function undeployed(x: Pick<Task, 'repo' | 'prUrl' | 'prState' | 'mergeCommit' | 'mergedAt'> & Partial<Pick<Task, 'landedAt'>>, f: DeployFacts): boolean {
  if (!isMerged(x)) return false;
  const pr = appPr(x.prUrl);
  if (pr) return !!f.appBehind?.includes(pr);
  const landed = x.landedAt ?? x.mergedAt;
  const at = x.repo && landed ? lastDeploy(x.repo, f) : null;
  return !!at && Date.parse(landed!) > Date.parse(at);
}

/** Where a task stands, in the words of its line. `undeployed`: finished, not yet where it is used. */
export type LineState = 'waiting' | 'running' | 'needsYou' | 'finished' | 'undeployed' | 'failed' | 'stopped';

/**
 * Finished means merged; with nothing to merge, that its result is in. An open PR, or a local branch still to merge, is
 * work going on. `asking`: a decision of the task waits for the user.
 */
export function lineState(x: PhaseTask & Partial<Pick<Task, 'toMerge'>>, asking: boolean, notDeployed: boolean): LineState {
  switch (taskPhase(x, asking)) {
    case 'queued': case 'paused': return 'waiting';
    case 'run': case 'asked': case 'review': return 'running';
    case 'ask': return 'needsYou';
    case 'failed': return 'failed';
    case 'stopped': return 'stopped';
    case 'merged': return notDeployed ? 'undeployed' : 'finished';
    case 'done': return x.prState === 'CLOSED' ? 'stopped' : x.toMerge ? 'running' : 'finished';
  }
}

/** The tasks that wait for this one's merge and have not started. */
export const nextOf = <T extends Pick<Task, 'id' | 'status' | 'afterTaskId'>>(id: string, tasks: readonly T[]): T[] =>
  tasks.filter((x) => x.afterTaskId === id && QUEUED.has(x.status));

/** When a task was finished, as lineState counts it; null when it is not. */
export function doneAt(x: PhaseTask & Partial<Pick<Task, 'toMerge' | 'mergedAt' | 'finishedAt'>>): string | null {
  if (lineState(x, false, false) !== 'finished') return null;
  return (isMerged({ prState: x.prState ?? null, mergeCommit: x.mergeCommit }) ? x.mergedAt : null) ?? x.finishedAt ?? null;
}

/**
 * The tasks handed out together with each task, by task id, for the batches of two or more. `whole`: `items` holds the
 * chat from its start; else a batch no word of the user stands before may go on above, and is left out.
 */
export function batches(items: readonly HandoutItem[], whole: boolean): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const from = whole ? 0 : items.findIndex(byUser);
  if (from < 0) return out;
  for (const run of handoutRuns(items.slice(from)).values()) {
    const ids = runTasks(run);
    if (ids.length > 1) for (const id of ids) out.set(id, ids);
  }
  return out;
}

/** How many of a batch were done at `at`, of how many (the stopped ones left out); null when fewer than two are left. */
export function batchDone(ids: readonly string[] | undefined, task: (id: string) => Parameters<typeof doneAt>[0] | null | undefined, at: string): { n: number; of: number } | null {
  const all = (ids ?? []).map(task);
  // One the app no longer keeps: the count would be a guess.
  if (all.some((x) => !x)) return null;
  const left = all.filter((x) => lineState(x!, false, false) !== 'stopped');
  if (left.length < 2) return null;
  const done = left.filter((x) => { const t = doneAt(x!); return !!t && Date.parse(t) <= Date.parse(at); });
  return { n: done.length, of: left.length };
}
