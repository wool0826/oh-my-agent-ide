// A Worker's tasks as a list (T-0287): the group each one is under, its glyph, and how long one took.

import { phaseGlyph, taskPhase, type PhaseTask } from './taskPhase';
import type { Task } from './types';

/** Still going, ended without a result (failed, stopped or cancelled), or finished. */
export type TaskGroup = 'open' | 'stopped' | 'done';

/** The groups in the order they are listed: what is still going comes first. */
export const TASK_GROUPS: readonly TaskGroup[] = ['open', 'stopped', 'done'];

export function taskGroup(x: Pick<Task, 'status'>): TaskGroup {
  if (x.status === 'done' || x.status === 'pr_open') return 'done';
  return x.status === 'failed' || x.status === 'cancelled' ? 'stopped' : 'open';
}

export type TaskGlyph = 'run' | 'ask' | 'wait' | 'pr' | 'done' | 'err' | 'pause' | 'idle';

/** The state icon in front of a task's title, by its phase (shared/taskPhase.ts); one the user stopped is not drawn as an error. */
export function taskGlyph(x: PhaseTask): TaskGlyph {
  return phaseGlyph(taskPhase(x));
}

/** The tasks, given oldest first, under their groups, newest first in each; a group with none is left out. */
export function groupTasks<T extends Pick<Task, 'status'>>(tasks: readonly T[]): { group: TaskGroup; tasks: T[] }[] {
  const newest = tasks.slice().reverse();
  return TASK_GROUPS.map((group) => ({ group, tasks: newest.filter((x) => taskGroup(x) === group) })).filter((g) => g.tasks.length);
}

/**
 * How long a task took, in minutes: from when it reached the Worker to when it finished (or to `now` while it
 * runs). Null when it never started.
 */
export function taskMinutes(x: Pick<Task, 'startedAt' | 'finishedAt' | 'status'>, now = Date.now()): number | null {
  if (!x.startedAt) return null;
  const end = x.finishedAt ? Date.parse(x.finishedAt) : x.status === 'running' || x.status === 'waiting' ? now : NaN;
  const mins = Math.round((end - Date.parse(x.startedAt)) / 60_000);
  return Number.isFinite(mins) && mins >= 0 ? mins : null;
}
