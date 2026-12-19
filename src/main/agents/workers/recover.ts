// A Worker session ended from outside while the app is up (T-0496); the rules are in shared/crashRecovery.ts. The
// next start handles the same leftovers in queue.ts resumeAfterRestart.
import { t } from '../../i18n';
import { store } from '../../store';
import { log } from '../../log';
import { nowIso } from '../../util';
import { taskStarted } from '../workerPrompt';
import type { WorkerManager } from '../workers';
import { CRASH_SETTLE_MS, leftover, recoveredNote, type Recovered } from '../../../shared/crashRecovery';
import { setStatus } from '../../../shared/taskStatus';
import type { Task, Worker } from '../../../shared/types';
import { resumeText } from './carry';
import { pause, startTask } from './queue';
import { unanswered } from './questions';
import { fail } from './results';

const underWay = (task: Task | null): task is Task => !!task && (task.status === 'running' || task.status === 'waiting');

/** A task ended from outside a second time in a row: stopped as interrupted, a message to its Worker continues it. */
export function interrupt(m: WorkerManager, w: Worker, task: Task) {
  task.crashes = 0;
  w.status = 'idle';
  w.statusText = '';
  fail(m, w, task, t('task.interrupted'));
}

/**
 * The session's process died with `text`. Returns false for an error of the task's own (it fails as before). Ended
 * from outside, the Worker keeps its task: it is resumed CRASH_SETTLE_MS later if the app is still up, and by the
 * next start if the app went down with it. `held`: messages that waited for a compaction the process took with it.
 */
export function sessionEnded(m: WorkerManager, w: Worker, text: string, held: string[]): boolean {
  const task = m.currentTask(w);
  const what = leftover(text, underWay(task), task?.crashes ?? 0);
  if (what === 'error') return false;
  log.warn(`[${w.id}] session ended from outside (${what}):`, text);
  store.log(w.id, 'event', t('log.endedOutside', { msg: text }));
  if (what === 'interrupt') { interrupt(m, w, task!); return true; }
  if (held.length) m.crashHeld.set(w.id, [...(m.crashHeld.get(w.id) ?? []), ...held]);
  if (what === 'idle') {
    w.status = 'idle';
    w.statusText = '';
    if (!held.length) return true;
  } else {
    // Its turn had ended and the task waits for the Dispatcher's answer: nothing was cut short, the answer goes to a
    // new process as any message does.
    if (w.request && !w.ask && task!.status === 'waiting' && !held.length) return true;
    task!.crashes = (task!.crashes ?? 0) + 1;
    // Still at work: saved so, a start after the app went down resumes it as any interrupted task.
    if (w.status !== 'waiting') w.status = 'running';
    w.statusText = '';
  }
  m.crashed.add(w.id);
  if (!m.crashTimer) {
    m.crashTimer = setTimeout(() => recoverCrashed(m), CRASH_SETTLE_MS);
    m.crashTimer.unref?.();
  }
  return true;
}

/** The app outlived the sessions ended from outside: each is opened again on its session id and told to go on. */
export function recoverCrashed(m: WorkerManager) {
  if (m.crashTimer) clearTimeout(m.crashTimer);
  m.crashTimer = null;
  const r: Recovered = { resumed: [], idle: [], interrupted: [] };
  for (const id of [...m.crashed]) {
    m.crashed.delete(id);
    const held = m.crashHeld.get(id) ?? [];
    m.crashHeld.delete(id);
    const w = store.worker(id);
    // Archived, or written to since: that message opened the session again and carries on.
    if (!w || w.status === 'archived' || m.sessions.get(id)?.busy) continue;
    const task = m.currentTask(w);
    const open = underWay(task);
    if (!open && !held.length) continue;
    // The turn that would have answered is gone with the process.
    if (w.ask) unanswered(m, w, 'its session ended', false);
    const s = m.ensureSession(w);
    if (!s) { if (open) pause(m, w, task); continue; }
    store.log(w.id, 'event', t('log.recovered'));
    if (open) { setStatus(task, 'running'); task.updatedAt = nowIso(); }
    // What the dead process never got goes first and alone: it is where the work stood (a task message held for a
    // compaction before the task).
    if (held.length) held.forEach((x) => s.send(x));
    else if (open && taskStarted(w, task)) s.send(resumeText(m, w));
    else if (open) startTask(m, w, s, task);
    if (open) r.resumed.push(`${w.id} ${task.id}`);
  }
  const note = recoveredNote(r, false);
  if (note) store.pushUpdate(note);
  store.changed();
}
