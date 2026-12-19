import { t } from '../../i18n';
import { store } from '../../store';
import { nowIso } from '../../util';
import { taskStarted } from '../workerPrompt';
import type { WorkerManager } from '../workers';
import { type AmendField, type AmendInput, amendRefusal, applyAmend } from '../../../shared/amend';
import { evAbout } from '../../../shared/chatEvents';
import type { Task } from '../../../shared/types';
import { inProgress } from './cancel';

/** Whether its Worker already got the task message (it may be queued again after a usage limit paused it). */
export function hasStarted(m: WorkerManager, task: Task) {
  const w = task.workerId ? store.worker(task.workerId) : null;
  return !!task.startedAt || inProgress(m, task) || (!!w && task.startedAt === undefined && taskStarted(w, task));
}

/**
 * Amend a task that has not started (queued, blocked or held) in place (T-0482): it keeps its id, queue place, pins
 * and chain, and its Worker gets the amended task message when it starts. Throws why when it cannot.
 */
export function amendTask(m: WorkerManager, id: string, a: AmendInput, by: 'user' | 'dispatcher'): { task: Task; changed: AmendField[] } {
  const task = store.task(id);
  if (!task) throw new Error(t('err.noTask', { id }));
  const no = amendRefusal(task, hasStarted(m, task));
  if (no) throw new Error(no);
  if (a.model && task.workerId && a.model !== task.model) {
    throw new Error(`${task.id} already has ${task.workerId}, which runs its own model. Leave out the model, or cancel_task it and create it again on that model.`);
  }
  const changed = applyAmend(task, a, nowIso(), by);
  if (!changed.length) return { task, changed };
  const added = task.amends?.at(-1)?.added;
  store.event(t('ev.amended', { title: task.title }), { k: 'amended', ...evAbout(task) });
  if (task.workerId) store.log(task.workerId, 'event', added ? t('log.amendedText', { text: added }) : t('log.amended', { fields: changed.join(', ') }));
  store.changed();
  return { task, changed };
}
