// Notices to a Worker about its finished tasks, from sendReview until they are handed to its session (T-0674, rules in
// shared/notices.ts): they wait in the state, not in memory, so a restart loses none. A notice is over once its text went
// to the session; from then on the task runs and is resumed as any other.
import { t } from '../../i18n';
import { log } from '../../log';
import { flushNow, store } from '../../store';
import { nowIso, uid } from '../../util';
import { followUpStepsLine } from '../stepsReminder';
import type { WorkerManager } from '../workers';
import { isLocalRepo } from '../../../shared/localRepo';
import { NOTICE_CHECK, keptNotice, nextNotices, noticeVerdict, queuedNotices, solvedNote, type NoticeFacts } from '../../../shared/notices';
import { isPaused } from '../../../shared/pause';
import { WORKER_MARK } from '../../../shared/prComments';
import { reopenSteps } from '../../../shared/steps';
import { DELIVERED, takesFeedback } from '../../../shared/taskStatus';
import type { Notice, Task, Worker } from '../../../shared/types';
import { restoreWorker } from './archive';
import { deliver } from './messages';
import { hasSlot, hold, waitForSlot } from './queue';

const kept = () => store.data.notices ?? [];

function drop(gone: readonly Notice[]) {
  if (!gone.length) return;
  const ids = new Set(gone.map((n) => n.id));
  store.data.notices = kept().filter((n) => !ids.has(n.id));
  for (const id of ids) { goodAt.delete(id); tries.delete(id); }
  store.changed();
}

const LOG = { review: 'log.review', ci: 'log.ciFix', conflict: 'log.conflictFix', queue: 'log.queueFix' } as const;
const NAME = { review: 'review comments', ci: 'CI failure', conflict: 'merge conflict', queue: 'merge queue hand-back' } as const;

/** What the Worker reads. The steps line comes from the task as it is when the notice goes. */
function words(task: Task, n: Notice): string {
  const steps = followUpStepsLine(task);
  switch (n.kind) {
    case 'queue': return `${n.body}\n${steps}`;
    case 'conflict': return `[Merge conflict] ${task.prUrl} conflicts with its base branch and cannot be merged. Resolve it on the same branch (${task.branch}) and report what you resolved.\n${steps}\n\n${n.body}`;
    case 'ci': return `[CI failure] Checks failed on ${task.prUrl}. Fix them on the same branch (${task.branch}), push, and report what you changed. If a failure does not come from this branch (a flaky test, CI setup, a missing secret), do not change unrelated code; say so in the report.\n${steps}\n\n${n.body}`;
    case 'review': return `[Review comments] New comments on ${task.prUrl}. Address them on the same branch (${task.branch}), push, and report what you changed. If you leave a comment unaddressed, say why in the report. A reply you post on the PR ends with the line \`${WORKER_MARK}\`.\n${steps}\n\n${n.body}`;
  }
}

/** New review comments on a PR (`n` of them), its failed CI checks, a conflict, or a merge the queue handed back (`conflict`: for one). */
export function sendReview(m: WorkerManager, task: Task, body: string, kind: Notice['kind'] = 'review', n = 0, conflict = false) {
  const w = task.workerId ? store.worker(task.workerId) : null;
  if (!w) return;
  const note: Notice = { id: uid(), workerId: w.id, taskId: task.id, kind, body, ...(n ? { n } : {}), ...(conflict ? { conflict } : {}), at: nowIso() };
  const list = keptNotice(kept(), note);
  if (!list) return;
  store.data.notices = list;
  hand(m, w, task, [note]);
}

/** Hand a task's notices to its Worker now, or leave them where they wait: they stay kept until deliver() sends them. */
function hand(m: WorkerManager, w: Worker, task: Task, notes: Notice[]) {
  // The Worker is on another task: the turn that handled this would settle that one. It waits until that is settled.
  // Paused (T-0494), the task itself waits: the feedback goes once it is resumed and settled.
  const other = m.currentTask(w);
  if (other && (other.id !== task.id || isPaused(other))) {
    store.log(w.id, 'event', t('log.feedbackHeld', { id: task.id, other: other.id }));
    return store.changed();
  }
  if (w.status === 'archived') {
    void restoreWorker(m, w).then((err) => {
      // Handed over or dropped meanwhile: once is enough.
      const left = kept().filter((x) => notes.includes(x) && x.from === undefined);
      if (!left.length) return;
      if (err === null) return hand(m, w, task, left);
      drop(left);
      store.pushUpdate(`${w.id} could not get its worktree back, so the ${left.map((x) => NAME[x.kind]).join(' and ')} on ${task.id} "${task.title}" (${task.prUrl ?? task.branch}) did not reach it.`, true);
    });
    return;
  }
  // The app's own feedback: what the turn makes of it is the Dispatcher's to hear.
  m.direct.delete(w.id);
  for (const n of notes) store.log(w.id, 'event', t(LOG[n.kind]));
  const from = queuedNotices(kept(), task.id)[0]?.from ?? task.status;
  for (const n of notes) n.from = from;
  // A new round of work, also when it waits for a slot or a usage limit first (those do not go through setStatus).
  reopenSteps(task, 'running');
  if (!hasSlot(m, w, task)) return waitForSlot(m, w, task);
  task.status = 'running';
  task.updatedAt = nowIso();
  const s = m.ensureSession(w);
  if (!s) {
    task.status = 'queued';
    task.queueReason = 'limit';
    return hold(m, w);
  }
  for (const n of notes) goodAt.set(n.id, Date.now());
  deliver(m, w, s, [], task);
}

/**
 * What deliver() sends of the task's notices with everything else, and `sent`, to call once it did: never sent again.
 * One that waited and is not looked at yet stays kept, as a message that starts the task meanwhile does not wait for
 * that: it goes once the task is settled.
 */
export function takeNotices(m: WorkerManager, task: Task | null): { msgs: string[]; sent: () => void } {
  const notes = task ? queuedNotices(kept(), task.id).filter((n) => !unchecked(n)) : [];
  if (!task || !notes.length) return { msgs: [], sent: () => {} };
  for (const n of notes) {
    if (n.kind === 'ci') m.ciFixing.add(task.id);
    else if (n.kind === 'queue') m.followups.add(task.id);
    else m.reviewing.set(task.id, (m.reviewing.get(task.id) ?? 0) + (n.n ?? 0));
  }
  return {
    msgs: notes.map((n) => words(task, n)),
    // On disk at once: an app that stopped before the next save would send them a second time.
    sent: () => { drop(notes); flushNow(); },
  };
}

/** The task's place in the queue was given up (cancelled): what it waited there with goes too. */
export const dropQueued = (task: Task) => drop(queuedNotices(kept(), task.id));

/**
 * Notices kept while their Worker was on another task, sent once that task is settled. All of one task's go out
 * together; another task's wait until that one is settled in turn.
 */
export function sendFeedback(m: WorkerManager) {
  for (const id of new Set(kept().map((n) => n.workerId))) {
    const w = store.worker(id);
    if (!w) { drop(kept().filter((n) => n.workerId === id)); continue; }
    for (let notes = nextNotices(kept(), id); notes.length && !m.currentTask(w); notes = nextNotices(kept(), id)) {
      const task = store.task(notes[0].taskId);
      // Merged, closed or cancelled meanwhile: nothing is left to fix.
      if (!task || !takesFeedback(task, isLocalRepo(task.repo ? store.repo(task.repo) : null))) { drop(notes); continue; }
      // A restore under way hands them over itself when it ends.
      if (!m.unarchiving.has(id) && stillHold(m, task, notes)) hand(m, w, task, notes);
      break;
    }
  }
}

/** Reads what is true of a task's work now (main/noticeCheck.ts). Unset: what waited goes out unchecked. */
let facts: ((task: Task) => Promise<NoticeFacts>) | null = null;
/** When a notice was last found to hold, and how often its facts could not be read. */
const goodAt = new Map<string, number>();
const tries = new Map<string, number>();
/** Tasks whose facts are being read, or wait to be read again. */
const asking = new Set<string>();

export function setNoticeFacts(read: typeof facts) {
  facts = read;
  goodAt.clear();
  tries.clear();
  asking.clear();
}

/** Whether the notices a queued task waits with still hold: asked where a slot or an account is there for it. */
export const queuedHold = (m: WorkerManager, task: Task) => stillHold(m, task, queuedNotices(kept(), task.id));

const unchecked = (n: Notice) => !!facts && Date.now() - (goodAt.get(n.id) ?? 0) > NOTICE_CHECK.goodForMs;

/** True when these notices may go now. False: their facts are read first, and the queue is tried again after that. */
function stillHold(m: WorkerManager, task: Task, notes: Notice[]): boolean {
  const due = notes.filter(unchecked);
  if (!facts || !due.length) return true;
  if (asking.has(task.id)) return false;
  asking.add(task.id);
  void facts(task).catch((e): NoticeFacts => { log.warn(`notice check ${task.id}`, e); return { open: null, conflicts: null, queued: false }; }).then((f) => {
    const again = () => { asking.delete(task.id); m.retryQueued(); };
    if (judge(m, task, due, f)) return again();
    setTimeout(again, NOTICE_CHECK.retryMs).unref?.();
  });
  return false;
}

/** Drop what is over, remember what holds. False when the facts could not be read and are to be asked for again. */
function judge(m: WorkerManager, task: Task, due: Notice[], f: NoticeFacts): boolean {
  let read = true;
  let solved = false;
  for (const n of due.filter((x) => kept().includes(x))) {
    const v = noticeVerdict(n, f);
    const tried = (tries.get(n.id) ?? 0) + 1;
    if (v === 'holds' || (v === 'unknown' && tried >= NOTICE_CHECK.tries)) { goodAt.set(n.id, Date.now()); continue; }
    if (v === 'unknown') { tries.set(n.id, tried); read = false; continue; }
    log.info(`notice for ${n.workerId} on ${task.id} dropped: ${n.kind}, ${v}`);
    drop([n]);
    solved ||= v === 'solved';
    unqueue(m, task, n);
  }
  const note = solved ? solvedNote(task, f) : null;
  if (note) store.pushUpdate(note);
  return read;
}

/** The task was back in the queue only for a notice that is over: it is what it was before. */
function unqueue(m: WorkerManager, task: Task, n: Notice) {
  const w = store.worker(n.workerId);
  if (!n.from || !DELIVERED.has(n.from) || task.status !== 'queued' || queuedNotices(kept(), task.id).length || m.held.get(n.workerId)?.length) return;
  task.status = n.from;
  task.queueReason = null;
  task.updatedAt = nowIso();
  if (w) w.statusText = '';
  store.changed();
}
