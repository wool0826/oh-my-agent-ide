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

/** Messages a dead process held go out with the Worker's next message instead (they start no turn by themselves). */
function keepHeld(m: WorkerManager, w: Worker, held: string[]) {
  if (held.length) m.held.set(w.id, [...(m.held.get(w.id) ?? []), ...held]);
}

/** A task ended from outside a second time in a row: stopped as interrupted, a message to its Worker continues it. */
export function interrupt(m: WorkerManager, w: Worker, task: Task) {
  task.crashes = 0;
  w.status = 'idle';
  w.statusText = '';
  fail(m, w, task, t('task.interrupted'));
}

/**
 * The session's process died with `text`. Returns false for an error of the task's own (it fails as before). Ended
 * from outside, the Worker keeps its task: it is resumed CRASH_SETTLE_MS after the last such end if the app is still
 * up, and by the next start if the app went down with it. `held`: messages that waited for a compaction the process
 * took with it.
 */
export function sessionEnded(m: WorkerManager, w: Worker, text: string, held: string[]): boolean {
  const task = m.currentTask(w);
  const what = leftover(text, underWay(task), task?.crashes ?? 0);
  if (what === 'error') return false;
  log.warn(`[${w.id}] session ended from outside (${what}):`, text);
  store.log(w.id, 'event', t('log.endedOutside', { msg: text }));
  // The task message waited for the compaction before the task: the task never reached the Worker, so it starts
  // again rather than resumes, also after a start that lost what was held.
  if (task && held.some((x) => x.includes(`[Task ${task.id}] `))) {
    task.startedAt = null;
    held = held.filter((x) => !x.includes(`[Task ${task.id}] `));
  }
  if (what === 'interrupt') {
    keepHeld(m, w, held);
    interrupt(m, w, task!);
    return true;
  }
  if (what === 'idle') {
    w.status = 'idle';
    w.statusText = '';
    keepHeld(m, w, held);
    return true;
  }
  if (held.length) m.crashHeld.set(w.id, [...(m.crashHeld.get(w.id) ?? []), ...held]);
  // Its turn had ended and the task waits for the Dispatcher's answer: nothing was cut short, the answer goes to a
  // new process as any message does.
  if (w.request && !w.ask && task!.status === 'waiting' && taskStarted(w, task!)) return true;
  task!.crashes = (task!.crashes ?? 0) + 1;
  // Still at work: saved so, a start after the app went down resumes it as any interrupted task.
  if (w.status !== 'waiting') w.status = 'running';
  w.statusText = '';
  m.crashed.add(w.id);
  // Counted from the last end: processes of a logoff or a shutdown end over a few seconds.
  if (m.crashTimer) clearTimeout(m.crashTimer);
  m.crashTimer = setTimeout(() => recoverCrashed(m), CRASH_SETTLE_MS);
  m.crashTimer.unref?.();
  return true;
}

/**
 * Opens a Worker whose session ended from outside again, on its session id, and tells it to go on: by the timer, or
 * first thing when a message goes to it before that (messages.ts deliver). Returns the task it goes on with.
 */
export function recoverOne(m: WorkerManager, w: Worker): Task | null {
  if (!m.crashed.delete(w.id)) return null;
  const held = m.crashHeld.get(w.id) ?? [];
  m.crashHeld.delete(w.id);
  if (w.status === 'archived') return null;
  const task = m.currentTask(w);
  // Stopped, or settled since: nothing to go on with; what was held goes with the next message.
  if (!underWay(task)) { keepHeld(m, w, held); return null; }
  // The turn that would have answered is gone with the process.
  if (w.ask) unanswered(m, w, 'its session ended', false);
  const s = m.ensureSession(w);
  if (!s) { keepHeld(m, w, held); pause(m, w, task); return null; }
  store.log(w.id, 'event', t('log.recovered'));
  w.status = 'running';
  setStatus(task, 'running');
  task.updatedAt = nowIso();
  if (!taskStarted(w, task)) startTask(m, w, s, task, held);
  // What the dead process never got goes first and alone: it is where the work stood.
  else if (held.length) held.forEach((x) => s.send(x));
  else s.send(resumeText(m, w));
  return task;
}

/** The app outlived the sessions ended from outside: each goes on, and the Dispatcher hears it in one line. */
export function recoverCrashed(m: WorkerManager) {
  if (m.crashTimer) clearTimeout(m.crashTimer);
  m.crashTimer = null;
  const r: Recovered = { resumed: [], idle: [], interrupted: [] };
  for (const id of [...m.crashed]) {
    const w = store.worker(id);
    if (!w) { m.crashed.delete(id); m.crashHeld.delete(id); continue; }
    const task = recoverOne(m, w);
    if (task) r.resumed.push(`${w.id} ${task.id}`);
  }
  const note = recoveredNote(r, false);
  if (note) store.pushUpdate(note);
  store.changed();
}
