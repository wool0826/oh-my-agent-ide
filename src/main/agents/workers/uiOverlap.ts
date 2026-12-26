import { t } from '../../i18n';
import { store } from '../../store';
import { addTold, partsLine, dispatcherMergedNote, dispatcherOverlapNote, earlierOf, mergedOverlapNote, newOverlaps, uiOverlaps, workerOverlapNote } from '../../../shared/uiOverlap';
import { inProgress } from '../../../shared/overlap';
import { isLocalRepo } from '../../../shared/localRepo';
import type { Task } from '../../../shared/types';
import type { WorkerManager } from '../workers';
import { post } from './messages';

/**
 * Tell a task's Worker about an overlap, while that task is the one it works on; a Worker on another task, or one
 * whose task waits for its PR, is not woken for it (the Dispatcher hears it in any case). Whether it was told.
 */
function tellWorker(m: WorkerManager, task: Task, text: string): boolean {
  const w = task.workerId ? store.worker(task.workerId) : null;
  if (!w || w.status === 'archived' || m.currentTask(w)?.id !== task.id) return false;
  // A task waiting on an answer is not woken for it: the answer comes first.
  if (task.status !== 'running') return false;
  post(m, w, text);
  return true;
}

/**
 * After a task's UI parts were read again (T-0427): each task in progress that now shares a part with it, not told of
 * before, is told on both sides, and the Dispatcher hears which one should go first.
 */
export function checkUiOverlap(m: WorkerManager, task: Task) {
  const fresh = newOverlaps(task.uiOverlaps, uiOverlaps(task, store.data.tasks));
  const local = isLocalRepo(task.repo ? store.repo(task.repo) : null);
  for (const o of fresh) {
    const other = store.task(o.taskId);
    if (!other) continue;
    task.uiOverlaps = addTold(task.uiOverlaps, [o]);
    other.uiOverlaps = addTold(other.uiOverlaps, [{ taskId: task.id, parts: o.parts }]);
    const first = earlierOf(task, other);
    tellWorker(m, task, workerOverlapNote(other, o.parts, first === other, local));
    tellWorker(m, other, workerOverlapNote(task, o.parts, first === task, local));
    const later = first === task ? other : task;
    store.pushUpdate(dispatcherOverlapNote(first, later, o.parts, local));
    store.event(t('ev.uiOverlap', { later: later.id, first: first.id, parts: partsLine(o.parts) }), { k: 'uiOverlap', task: later.id, worker: later.workerId ?? undefined, title: later.title });
  }
  if (fresh.length) store.changed();
}

/**
 * The tasks of one merge (a PR, or a local-only branch): each task still in progress that shares UI parts with them
 * rebases on it now, and hears it once. Its Worker is told while it works on it; otherwise the Dispatcher is woken to
 * pass it on.
 */
export function uiMerged(m: WorkerManager, tasks: readonly Task[]) {
  const heard = new Set(tasks.map((x) => x.id));
  for (const [merged, o] of tasks.flatMap((x) => (x.uiOverlaps ?? []).map((o) => [x, o] as const))) {
    const later = store.task(o.taskId);
    if (!later || later.repo !== merged.repo || !inProgress(later) || heard.has(later.id)) continue;
    heard.add(later.id);
    const told = tellWorker(m, later, mergedOverlapNote(merged, o.parts));
    // Waiting for its PR, no one would act on it: the Dispatcher is woken. A task waiting on an answer or a slot
    // has the Dispatcher's attention already.
    store.pushUpdate(dispatcherMergedNote(merged, later, o.parts, told), !told && later.status === 'pr_open');
    store.event(t('ev.uiRebase', { later: later.id, first: merged.id, parts: partsLine(o.parts) }), { k: 'uiOverlap', task: later.id, worker: later.workerId ?? undefined, title: later.title });
  }
}
