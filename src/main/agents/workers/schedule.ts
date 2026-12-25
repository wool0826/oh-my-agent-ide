import { store } from '../../store';
import type { WorkerManager } from '../workers';
import { isQueued } from '../../../shared/queue';
import { dueToStart, localStamp, nextScheduleIn } from '../../../shared/schedule';
import type { Task } from '../../../shared/types';
import { hasStarted } from './amend';
import { mergeOf } from './localChain';
import { startHeld } from './queue';

let timer: ReturnType<typeof setTimeout> | null = null;

/**
 * Release the scheduled tasks whose time came (T-0484), as the user's go would, and look again at the next start
 * (at most a minute later, so a sleep or a clock change is caught). Called at launch and on every schedule change.
 */
export function armSchedule(m: WorkerManager) {
  if (timer) clearTimeout(timer);
  timer = null;
  const due = dueToStart(store.data.tasks, Date.now());
  if (due.length) startHeld(m, due.map((x) => x.id), 'schedule');
  const next = nextScheduleIn(store.data.tasks, Date.now());
  if (next === null) return;
  timer = setTimeout(() => armSchedule(m), Math.max(next, 250));
  timer.unref?.();
}

/**
 * Set a task's start time (`at`, ISO) or take it off (null). A task that has not started waits held until then; one
 * whose time is taken off stays held, for the user's go. Throws why when it cannot.
 */
export function scheduleTask(m: WorkerManager, id: string, at: string | null): Task {
  const task = store.task(id);
  if (!task) throw new Error(`No such task: ${id}`);
  if (!isQueued(task)) throw new Error(`${id} is ${task.status}: only a task waiting to start can be scheduled.`);
  if (hasStarted(m, task) || task.finishedAt || task.prUrl) throw new Error(`${id} has already started once (it waits for review or CI work now), so it cannot be scheduled.`);
  // A held task has no Worker (T-0400): one already given the task would be tied up until then, and a message to it would start it.
  if (task.workerId || m.binding.has(task.id)) throw new Error(`${id} already has ${task.workerId ?? 'a Worker being set up'}, so it cannot wait held. cancel_task it and schedule it again as a new task (task), or let it start as it is.`);
  if (at === null) {
    if (!task.startAt) throw new Error(`${id} has no start time.`);
    task.startAt = null;
  } else {
    // Held takes it out of the line for a slot (shared/slots.ts); released, it joins the line again.
    task.held = true;
    task.startAt = at;
    if (task.status === 'queued') task.queueReason = null;
  }
  store.changed();
  armSchedule(m);
  return task;
}

/** One line for the Dispatcher on a scheduled task. */
export function scheduledText(x: Task): string {
  if (!x.startAt) return `${x.id} "${x.title}" has no start time now; it stays held until the user starts it (start_task on their word) or it is cancelled.`;
  const dep = x.status === 'blocked' ? ` It also waits for ${mergeOf(x)} to merge, whichever comes later.` : '';
  return `${x.id} "${x.title}" starts at ${localStamp(x.startAt)} (local time): it waits held until then, then queues for a Worker slot as usual.${dep} The user can start it early from the queue.`;
}
