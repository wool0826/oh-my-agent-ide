// A Worker's tasks as a list (T-0287): the group each one is under, its glyph, and the one whose detail is shown.

import type { Task } from './types';

/** Still going, ended without a result (failed, stopped or cancelled), or finished. */
export type TaskGroup = 'open' | 'stopped' | 'done';

/** The groups in the order they are listed: what is still going comes first. */
export const TASK_GROUPS: readonly TaskGroup[] = ['open', 'stopped', 'done'];

export function taskGroup(x: Pick<Task, 'status'>): TaskGroup {
  if (x.status === 'done' || x.status === 'pr_open') return 'done';
  return x.status === 'failed' || x.status === 'cancelled' ? 'stopped' : 'open';
}

export type TaskGlyph = 'run' | 'ask' | 'wait' | 'pr' | 'done' | 'err' | 'idle';

/** The state icon in front of a task's title; one the user stopped is not drawn as an error. */
export function taskGlyph(x: Pick<Task, 'status' | 'stopped'>): TaskGlyph {
  switch (x.status) {
    case 'running': return 'run';
    case 'waiting': return 'ask';
    case 'queued': case 'blocked': return 'wait';
    case 'pr_open': return 'pr';
    case 'done': return 'done';
    case 'failed': return x.stopped ? 'idle' : 'err';
    default: return 'idle';
  }
}

/** The tasks, given oldest first, under their groups, newest first in each; a group with none is left out. */
export function groupTasks<T extends Pick<Task, 'status'>>(tasks: readonly T[]): { group: TaskGroup; tasks: T[] }[] {
  const newest = tasks.slice().reverse();
  return TASK_GROUPS.map((group) => ({ group, tasks: newest.filter((x) => taskGroup(x) === group) })).filter((g) => g.tasks.length);
}

/** The task whose detail is shown: the one picked while the Worker still has it, else the first one listed. */
export function pickedTask<T extends Pick<Task, 'id' | 'status'>>(tasks: readonly T[], picked: string | null | undefined): T | null {
  return tasks.find((x) => x.id === picked) ?? groupTasks(tasks)[0]?.tasks[0] ?? null;
}
