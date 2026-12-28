// Where a task stands, in one rule (T-0545): Today, the chat's hand-out rows and the task icons of the Worker screen and
// the cards read a task's state from here, so a task waiting on a decision reads as waiting on every screen.

import type { TaskGlyph } from './taskList';
import { isMerged } from './taskStatus';
import type { Task } from './types';

/**
 * run: its Worker is on it. ask: it waits for the user (a decision). asked: it waits for the Dispatcher's answer.
 * paused: paused until resumed. queued: not started (a slot, a limit, a merge or the user's go). review: its PR is
 * open. merged: its PR or local branch is merged. done: finished with no PR. failed: stopped by an error. stopped:
 * stopped by the user or cancelled.
 */
export type TaskPhase = 'run' | 'ask' | 'asked' | 'paused' | 'queued' | 'review' | 'merged' | 'done' | 'failed' | 'stopped';

export type PhaseTask = Pick<Task, 'status'> & Partial<Pick<Task, 'stopped' | 'waitingOn' | 'prUrl' | 'prState' | 'mergeCommit'>>;

/**
 * `asking`: a decision of the task (or its Worker) is pending. It wins over every state but an end by an error or the
 * user, as the decision is what holds the task up (a CI question on an open PR too). Without the decisions at hand, a
 * `waiting` task not waiting on the Dispatcher waits for the user.
 */
export function taskPhase(x: PhaseTask, asking = false): TaskPhase {
  switch (x.status) {
    case 'failed': return x.stopped ? 'stopped' : 'failed';
    case 'cancelled': return 'stopped';
  }
  if (asking) return 'ask';
  switch (x.status) {
    case 'queued': case 'blocked': return 'queued';
    case 'paused': return 'paused';
    case 'waiting': return x.waitingOn === 'dispatcher' ? 'asked' : 'ask';
    case 'running': return 'run';
    case 'pr_open': return isMerged(x) ? 'merged' : x.prState === 'CLOSED' ? 'done' : 'review';
    case 'done': return isMerged(x) ? 'merged' : 'done';
    // A status this build does not know (a record a newer build saved): every screen still draws it, as nothing that runs,
    // waits for the user or came to a result (T-0730).
    default: x.status satisfies never; return 'stopped';
  }
}

/** Still in progress: its Worker is on it, or it waits for an answer, or it is paused. */
export const inProgress = (p: TaskPhase) => p === 'run' || p === 'ask' || p === 'asked' || p === 'paused';

/** The state icon of a phase; the Worker list's icon (sidebar.ts workerIcon) draws its Worker the same way. */
export function phaseGlyph(p: TaskPhase): TaskGlyph {
  switch (p) {
    case 'run': return 'run';
    case 'ask': return 'ask';
    case 'asked': case 'queued': return 'wait';
    case 'review': return 'pr';
    case 'merged': case 'done': return 'done';
    case 'failed': return 'err';
    case 'paused': return 'pause';
    default: return 'idle';
  }
}
