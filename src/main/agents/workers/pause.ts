// Pause and resume a task in progress (T-0494; the rules are in shared/pause.ts). Paused, its Worker runs no turn:
// messages, PR feedback and held work wait for the resume, and its PR leaves the merge queue (shared/prMerge.ts busyPrs).

import { t } from '../../i18n';
import { loadSettings } from '../../settings';
import { store } from '../../store';
import { nowIso } from '../../util';
import { PAUSE_RESUME_MSG } from '../workerText';
import type { WorkerManager } from '../workers';
import { clearPause, isPaused, markPaused, pauseRefusal, resumeRefusal, type PauseRefusal } from '../../../shared/pause';
import { setStatus } from '../../../shared/taskStatus';
import type { Task } from '../../../shared/types';
import { restoreWorker } from './archive';
import { deliver } from './messages';
import { hasSlot, pause as waitForAccount, waitForSlot } from './queue';
import { unanswered } from './questions';

const refused = (why: PauseRefusal, id: string) => new Error(t(`err.pause.${why}`, { id }));

/** Pauses still waiting for their turn to stop: a resume of the same task waits for it, or it would reopen the session being closed. */
const pausing = new Map<string, Promise<unknown>>();

/**
 * Stop the task's Worker and keep the task for later: its turn is interrupted and its session closed (background
 * shells and subagents go with the process, or one would start a turn when it ends); the conversation and the branch
 * stay. The slot is given back when the setting says so, and the queue moves.
 */
export async function pauseTask(m: WorkerManager, id: string, by: 'user' | 'dispatcher'): Promise<Task> {
  const task = store.task(id);
  const why = pauseRefusal(task);
  const w = task?.workerId ? store.worker(task.workerId) : null;
  if (why || !task || !w) throw refused(why ?? 'none', id);
  // Paused first: what the closing session reports (the cut turn's end, its error, messages it sends again) finds the
  // task paused and leaves it so.
  markPaused(task, loadSettings().pauseFreesSlot);
  const s = m.sessions.get(w.id);
  if (s) {
    if (s.busy) {
      const cut = s.interrupt().catch(() => {});
      pausing.set(task.id, cut);
      await cut;
      pausing.delete(task.id);
    }
    // What it was given but had not run waits for the resume with the rest.
    const left = 'takeQueued' in s ? s.takeQueued() : [];
    if (left.length) m.held.set(w.id, [...left, ...(m.held.get(w.id) ?? [])]);
    if ('stopCommands' in s) s.stopCommands();
    s.close();
    m.sessions.delete(w.id);
  }
  // The Dispatcher's question went with the session: it is told so instead of waiting for an answer.
  if (w.ask) unanswered(m, w, 'the task was paused', false);
  m.said.delete(w.id);
  m.stallNudged.delete(task.id);
  m.resultReminded.delete(task.id);
  m.compactReminded.delete(task.id);
  m.requestWakes.delete(task.id);
  // What it waited for from the Dispatcher is moot now; an answer that still comes waits for the resume.
  w.request = null;
  w.compactingSince = null;
  w.stalledAt = null;
  w.status = 'idle';
  w.statusText = '';
  store.log(w.id, 'event', t(by === 'user' ? 'log.pausedUser' : 'log.pausedDispatcher'));
  if (by === 'user') store.pushUpdate(`The user paused ${task.id} "${task.title}" on ${w.id}. It runs nothing and its PR is not merged until it is resumed (resume_task, or the user's Resume).`);
  m.touch(w);
  m.fillSlots();
  return task;
}

/**
 * Stop a paused task for good, as Stop does with one at work: it ends as stopped, and its branch and PR stay. What was
 * held for the resume goes, or it would open the task again.
 */
export async function stopPaused(m: WorkerManager, id: string, by: 'user' | 'dispatcher'): Promise<void> {
  await pausing.get(id);
  const task = store.task(id);
  const w = task?.workerId ? store.worker(task.workerId) : null;
  if (!task || !w || !isPaused(task)) return;
  m.held.delete(w.id);
  clearPause(task);
  setStatus(task, 'running');
  await m.stop(w.id, by);
}

/**
 * Go on with a paused task in the same session, from where it stopped: now when its Worker has a slot, otherwise it
 * waits in the queue for one like any task (the queue's order is kept). What reached the Worker while it was paused
 * goes with the resume.
 */
export async function resumeTask(m: WorkerManager, id: string, by: 'user' | 'dispatcher'): Promise<'running' | 'slot' | 'limit'> {
  await pausing.get(id);
  const task = store.task(id);
  const why = resumeRefusal(task);
  const w = task?.workerId ? store.worker(task.workerId) : null;
  if (why || !task || !w) throw refused(why ?? 'none', id);
  if (w.status === 'archived') {
    const err = await restoreWorker(m, w);
    if (err) throw new Error(err);
  }
  // Before the pause is cleared: a task that kept its slot while paused still has it.
  const slot = hasSlot(m, w, task);
  clearPause(task);
  const msgs = [PAUSE_RESUME_MSG, ...(m.held.get(w.id) ?? [])];
  m.held.delete(w.id);
  store.log(w.id, 'event', t(by === 'user' ? 'log.resumedUser' : 'log.resumedDispatcher'));
  if (by === 'user') store.pushUpdate(`The user resumed ${task.id} "${task.title}" on ${w.id}.`);
  if (!slot) {
    m.held.set(w.id, msgs);
    waitForSlot(m, w, task);
    return 'slot';
  }
  setStatus(task, 'running');
  task.updatedAt = nowIso();
  const s = m.ensureSession(w);
  if (!s) {
    // No account can take it now: it waits for one as a task a usage limit paused, and the messages wait with it.
    m.held.set(w.id, msgs);
    waitForAccount(m, w, task);
    return 'limit';
  }
  deliver(m, w, s, msgs, task);
  return 'running';
}
