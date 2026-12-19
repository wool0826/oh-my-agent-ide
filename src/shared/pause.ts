// Pausing a task in progress (T-0494). The user or the Dispatcher stops its Worker and keeps its session and branch:
// a paused task runs no turn, merges nothing and takes no turn in the queue until it is resumed, and then it goes on in
// the same session. It stays its Worker's open task (shared/currentTask.ts), so the Worker takes no other task meanwhile.

import { canStop } from './canStop';
import { setStatus } from './taskStatus';
import type { Task, Worker } from './types';

type Paused = Pick<Task, 'status'>;

export const isPaused = (t: Paused | null | undefined): boolean => t?.status === 'paused';

/** A task its Worker is on (running, or waiting for an answer) can be paused; one that has not started cannot. */
export function canPause(t: Pick<Task, 'status' | 'workerId'> | null | undefined): boolean {
  return !!t?.workerId && (t.status === 'running' || t.status === 'waiting');
}

/** Listed with the work in progress (the sidebar's Running, the Board's column): at work, or paused until resumed. */
export function inProgressRow(w: Pick<Worker, 'status' | 'request'>, cur: Pick<Task, 'status'> | null | undefined): boolean {
  return canStop(w, cur) || isPaused(cur);
}

/** The button a Worker's row, card or inspector shows for its open task: Pause while it is at work, Resume once paused. */
export function pauseAction(w: Pick<Worker, 'status' | 'request'>, cur: Pick<Task, 'status' | 'workerId'> | null | undefined): 'pause' | 'resume' | null {
  if (isPaused(cur)) return 'resume';
  return canStop(w, cur) && canPause(cur) ? 'pause' : null;
}

export type PauseRefusal = 'none' | 'already' | 'notStarted' | 'over' | 'notPaused';

/** Why a task cannot be paused, or null when it can. */
export function pauseRefusal(t: Pick<Task, 'status' | 'workerId'> | null | undefined): PauseRefusal | null {
  if (!t) return 'none';
  if (t.status === 'paused') return 'already';
  if (canPause(t)) return null;
  return t.status === 'queued' || t.status === 'blocked' ? 'notStarted' : 'over';
}

/** Why a task cannot be resumed, or null when it can. */
export function resumeRefusal(t: Paused | null | undefined): PauseRefusal | null {
  if (!t) return 'none';
  return isPaused(t) ? null : 'notPaused';
}

/**
 * The task as paused: whatever it waited for is dropped with the session, and it gives its Worker slot back when
 * `freesSlot` (Settings > Workers), so a queued task can start meanwhile.
 */
export function markPaused(task: Task, freesSlot: boolean, now = new Date().toISOString()) {
  setStatus(task, 'paused', null, now);
  task.pausedAt = now;
  task.slotReleased = freesSlot;
  task.updatedAt = now;
}

/** The pause is over: the task holds a slot again as any task in progress does. Its status is set by the caller. */
export function clearPause(task: Task) {
  task.pausedAt = null;
  task.slotReleased = false;
}
