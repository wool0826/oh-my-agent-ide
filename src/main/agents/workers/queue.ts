import { accounts } from '../../accounts';
import { automations } from '../../automations';
import { limitResetText, t } from '../../i18n';
import { cachedModels } from '../../models';
import { loadSettings } from '../../settings';
import { store } from '../../store';
import { log } from '../../log';
import { ghEnv } from '../../repos';
import { nowIso, oneLine, run } from '../../util';
import { fakeMode } from '../../fake';
import { needsPlan, taskStarted } from '../workerPrompt';
import { RESUME_MSG, stallMsg } from '../workerText';
import type { WorkerManager, WorkerSession } from '../workers';
import { WORKER_TASK_COMPACT } from '../../../shared/context';
import { idleCompactSkip } from '../../../shared/idleCompact';
import { nearLimit } from '../../../shared/usageForecast';
import { canHold, holdUntil, isUsageHeld } from '../../../shared/usageHold';
import { providerOf } from '../../../shared/models';
import { isLocalRepo } from '../../../shared/localRepo';
import { branchPrOwned } from '../../../shared/prOwner';
import { defaultTaskBranch } from '../../../shared/taskBranch';
import { afterDependency, branchPrDue, cancelWhy, describeCancel, heldToStart, isQueued, moveQueued, pickBranchPr, stillToTake, type QueueMove } from '../../../shared/queue';
import { describePick, rerunWorker, startWorker } from '../../../shared/routing';
import { loopGate, loopWait } from '../../../shared/loops';
import { busyElsewhere, canStart, queueOrder, slotsUsed, waitStep, waitsForLimit, waitsForSlot } from '../../../shared/slots';
import { isPaused } from '../../../shared/pause';
import { isStalled } from '../../../shared/stall';
import { leftover, recoveredNote } from '../../../shared/crashRecovery';
import { AT_WORK, isMerged, setStatus } from '../../../shared/taskStatus';
import type { Task, Worker } from '../../../shared/types';
import { restoreWorker } from './archive';
import { restoreCarries, resumeText } from './carry';
import { cancelNow, tidyCancelled } from './cancel';
import { byGit, restoreLocalWaits } from './localChain';
import { deliver, taskMessage, withNotes } from './messages';
import { queuedHold, sendFeedback } from './notices';
import { unanswered } from './questions';
import { checkpoint, fail } from './results';
import { interrupt } from './recover';

/**
 * Assign a task now. With workerId, that Worker continues with its context. While its Worker is set up, the task holds
 * a slot (m.binding), and nothing else starts it.
 */
export async function assign(m: WorkerManager, task: Task, workerId: string | null, model: string): Promise<Worker> {
  m.binding.add(task.id);
  try {
    let w = workerId ? store.worker(workerId) : null;
    if (workerId && !w) throw new Error(t('err.noWorker', { id: workerId }));
    if (w && w.repo !== task.repo && task.kind === 'code') throw new Error(t('err.wrongRepo', { id: w.id, has: w.repo ?? t('general'), want: task.repo ?? '' }));
    if (!w) w = await m.create({ title: task.title, repo: task.kind === 'code' ? task.repo : null, model });
    if (w.status === 'archived') await m.unarchive(w);
    m.binding.delete(task.id);
    // Cancelled (or given to another Worker) while this one was set up: it stays cancelled, the Worker stays idle.
    if (!stillToTake(task)) return w;
    take(m, w, task, false);
    return w;
  } finally {
    m.binding.delete(task.id);
  }
}

/**
 * The task becomes this Worker's: it starts, waits for its dependency (not `late`: one that waited unassigned
 * starts now), or waits for a slot.
 */
function take(m: WorkerManager, w: Worker, task: Task, late: boolean) {
  task.workerId = w.id;
  // A new task is no follow-up of the last one's: instructions that waited for a commit are dropped (T-0426).
  m.followUpAsk.delete(w.id);
  // The name it starts with; the Worker may give its branch another (messages.ts readBranch, T-0557).
  if (task.kind === 'code') task.branch = defaultTaskBranch(task.id);
  w.taskIds.push(task.id);
  task.updatedAt = nowIso();
  store.log(w.id, 'dispatcher', `[Task ${task.id}] ${task.title}\n\n${task.prompt}`);
  if (task.afterTaskId && !late) {
    // Wait until that PR (or local-only branch) is merged; the PR monitor starts it.
    task.status = 'blocked';
    const dep = store.task(task.afterTaskId);
    store.log(w.id, 'event', t(isLocalRepo(dep?.repo ? store.repo(dep.repo) : null) ? 'log.blockedLocal' : 'log.blocked', { id: task.afterTaskId }));
    store.changed();
    // It may have ended while this Worker was being set up.
    if (afterDependency(dep) !== 'wait') settleAllBlocked(m);
    return;
  }
  if (!hasSlot(m, w, task)) return waitForSlot(m, w, task);
  const near = usageHoldFor(task, w.model, taskStarted(w, task));
  if (near !== null) return waitNear(task, near, w);
  w.title = task.title;
  task.status = 'running';
  store.changed();
  dispatch(m, w, task);
}

/**
 * A new task that cannot start yet waits without a Worker (shared/routing.ts lateBind): for its dependency (blocked),
 * a free slot or a free account. startLate gives it one when it can start.
 */
export function enqueue(m: WorkerManager, task: Task, how: 'blocked' | 'slot' | 'limit' | 'held' | 'near') {
  task.status = how === 'blocked' ? 'blocked' : 'queued';
  task.queueReason = how === 'blocked' || how === 'held' ? null : how === 'near' ? 'limit' : how;
  // Held near the usage limit (T-0579): until the earliest reset; a forecast that cleared meanwhile starts it at the next sweep.
  task.usageHold = how === 'near' ? holdStamp(usageHoldFor(task, task.model ?? loadSettings().workerModel) ?? Date.now()) : null;
  task.updatedAt = nowIso();
  store.changed();
  // It may have ended meanwhile.
  if (how === 'blocked' && afterDependency(store.task(task.afterTaskId ?? '')) !== 'wait') settleAllBlocked(m);
}

/**
 * A task that waited unassigned can start: what it waited for ended (`dep`), a slot freed or a usage limit reset.
 * It goes to the Worker of `dep` when that one can take it, else to the best idle Worker, else to a new one. Without
 * a free slot or account it waits on, still unassigned.
 */
export function startLate(m: WorkerManager, task: Task, dep: Task | null = null) {
  // Held (T-0400): only the user's go starts it (startHeld).
  if (task.workerId || m.binding.has(task.id) || task.held) return;
  // A chained task that then waited for a slot or a limit still prefers the Worker of its dependency.
  dep ??= task.afterTaskId ? store.task(task.afterTaskId) ?? null : null;
  const model = task.model ?? loadSettings().workerModel;
  // Its account was removed while it waited: it can never start, so it fails and says why.
  if (pinGone(task)) return unassigned(m, task, pinGoneText(task));
  if (!slotFree(m, task)) return waitUnassigned(task, 'slot');
  if (!accountFree(model, task.account)) return waitUnassigned(task, 'limit');
  const near = usageHoldFor(task, model);
  if (near !== null) return waitNear(task, near);
  task.usageHold = null;
  // A rerun (4B) that waits for nothing else goes back to the Worker that ran it the first time.
  const ranOn = !dep && task.rerunOf ? store.task(task.rerunOf)?.workerId ?? null : null;
  const pick = ranOn ? rerunWorker(store.data.workers, store.data.tasks, task, model, ranOn) : startWorker(store.data.workers, store.data.tasks, task, model, dep?.workerId ?? null);
  // A Worker that is there takes it at once, before anything else can pick that Worker too.
  if (pick) return begin(m, pick.worker, task, dep, pick.worker.id === dep?.workerId ? `the Worker of ${dep.id}` : `reused: ${describePick(pick, task.repo)}`);
  m.binding.add(task.id);
  m.create({ title: task.title, repo: task.kind === 'code' ? task.repo : null, model }).then((w) => {
    m.binding.delete(task.id);
    // Cancelled while its Worker was made: that Worker stays free for other work.
    if (stillToTake(task) && store.task(task.id)) begin(m, w, task, dep, 'a new Worker: no idle one fit');
    m.fillSlots();
  }, (e: Error) => {
    m.binding.delete(task.id);
    unassigned(m, task, e.message);
  });
}

/** How a task others waited for ended: merged (its PR or its local-only branch), with nothing to merge, or without a PR. */
function endedAs(dep: Task): 'merged' | 'nothing' | 'noPr' {
  return isMerged(dep) ? 'merged' : dep.toMerge === false ? 'nothing' : 'noPr';
}
const ENDED_AS = { merged: 'was merged', nothing: 'finished with nothing to merge', noPr: 'finished without a PR' };
const START_LOG = { merged: 'log.blockedStarted', nothing: 'log.blockedStartedNothing', noPr: 'log.blockedStartedDone' } as const;
const WAIT_LOG = { merged: 'log.blockedMerged', nothing: 'log.blockedNothing', noPr: 'log.blockedDone' } as const;

/** It has its Worker: it starts there, and the chat and the Dispatcher hear on which one. */
function begin(m: WorkerManager, w: Worker, task: Task, dep: Task | null, how: string) {
  take(m, w, task, true);
  const started = task.status === 'running';
  if (started) {
    const merged = !!dep && endedAs(dep) === 'merged';
    const text = dep ? t(merged ? 'ev.blockedStarted' : 'ev.blockedStartedDone', { id: w.id, title: task.title, dep: dep.title }) : t('ev.assigned', { id: w.id, title: task.title });
    store.event(text, { k: 'started', task: task.id, worker: w.id, title: task.title, ...(dep ? { dep: dep.id } : {}) }, { ref: task.id });
    if (dep) store.log(w.id, 'event', t(START_LOG[endedAs(dep)], { id: dep.id }));
  }
  store.pushUpdate(`${task.id} "${task.title}" went to ${w.id} (${how})${started ? ' and started' : `; it waits there (${task.status})`}.`);
}

/** A task left without a Worker waits for a slot or a usage limit; a task already queued keeps its place. */
function waitUnassigned(task: Task, reason: 'slot' | 'limit') {
  const near = isUsageHeld(task);
  task.usageHold = null;
  if (task.status === 'queued' && task.queueReason === reason && !near) return;
  if (task.status !== 'queued') task.updatedAt = nowIso();
  task.status = 'queued';
  task.queueReason = reason;
  store.changed();
}

/**
 * The task could not be handed to a Worker (its worktree failed, no such Worker): it failed, with the error.
 * Left queued it would wait for nothing. The tasks waiting on it settle as for any failure (decision 92), and the
 * slot it held is free again.
 */
export function unassigned(m: WorkerManager, task: Task, msg: string) {
  if (!isQueued(task)) return;
  task.status = 'failed';
  task.summary = oneLine(msg, 200);
  delete task.summaryEdits;
  task.updatedAt = task.finishedAt = nowIso();
  store.event(t('ev.assignFailed', { title: task.title, msg: task.summary }), { k: 'startFailed', task: task.id, title: task.title }, { kind: 'error', ref: task.id });
  store.changed();
  followUp(m, task);
  m.fillSlots();
}

/** The PR that blocked tasks were waiting for was merged (or closed). */
export function onPrSettled(m: WorkerManager, doneTask: Task, merged: boolean) {
  settleBlocked(m, doneTask, merged ? 'start' : 'cancel');
}

/**
 * A task ended (or the app started): tasks waiting on it with after_task_id start or are cancelled, as
 * afterDependency says. Without this, a dependency that finished without a PR, or failed, would hold them forever.
 * In a local-only repository git says first whether its branch still has something to merge (localChain.ts, T-0601).
 */
export function followUp(m: WorkerManager, dep: Task) {
  // GitHub is being asked for its branch's PR: that answer settles what waits on it (adoptBranchPr).
  if (lookingUp.has(dep.id) || byGit(m, dep)) return;
  const waits = store.data.tasks.some((x) => x.status === 'blocked' && x.afterTaskId === dep.id);
  const repo = dep.repo ? store.repo(dep.repo) : null;
  if (waits && branchPrDue(dep, isLocalRepo(repo), m.branchChecked.has(dep.id))) return void adoptBranchPr(m, dep);
  const how = afterDependency(dep);
  if (how !== 'wait') settleBlocked(m, dep, how);
}

/** Tasks whose branch's PR GitHub is being asked for: nothing that waits on them starts meanwhile (T-0136). */
const lookingUp = new Set<string>();

/**
 * A code task finished with no PR known, and tasks wait on it: GitHub may know one its Worker opened without naming
 * it in a RESULT line (T-0136). It is recorded (an open one makes the task pr_open), then the waiting tasks settle
 * as afterDependency says. When gh cannot tell, they start as before.
 */
async function adoptBranchPr(m: WorkerManager, dep: Task) {
  m.branchChecked.add(dep.id);
  const w = dep.workerId ? store.worker(dep.workerId) : null;
  const cwd = w?.cwd ?? store.repo(dep.repo!)?.path;
  if (!cwd) return followUp(m, dep);
  const finish = dep.finishedAt;
  lookingUp.add(dep.id);
  let r: Awaited<ReturnType<typeof run>>;
  try {
    r = await run('gh', ['pr', 'list', '--head', dep.branch!, '--state', 'all', '--json', 'url,state,headRefName,isCrossRepository', '--limit', '10'], { cwd, env: ghEnv(store.repo(dep.repo!)), timeoutMs: 60_000 });
  } finally {
    lookingUp.delete(dep.id);
  }
  let list: unknown;
  try { list = r.code === 0 ? JSON.parse(r.stdout) : null; } catch { list = null; }
  const repo = store.repo(dep.repo!);
  const pr = pickBranchPr(list, (p) => branchPrOwned(p, dep, repo));
  const cur = store.task(dep.id);
  // Reopened (or finished again) meanwhile: that finish settles what waits on it.
  if (!cur || cur.finishedAt !== finish || cur.status !== 'done') return;
  if (pr && !cur.prUrl && cur.status === 'done') {
    cur.prUrl = pr.url;
    cur.prState = pr.state;
    if (pr.state === 'OPEN') setStatus(cur, 'pr_open');
    cur.reviewSyncedAt ??= nowIso();
    cur.updatedAt = nowIso();
    log.info(`[${cur.workerId}] ${cur.id} has ${pr.state === 'OPEN' ? 'open' : 'merged'} PR ${pr.url} on ${cur.branch}; its report named none`);
    store.pushUpdate(`${cur.id} "${cur.title}" finished without naming a PR, but its branch ${cur.branch} has ${pr.state === 'OPEN' ? 'open' : 'merged'} PR ${pr.url}; it is recorded${pr.state === 'OPEN' ? ' and the tasks waiting on it wait for its merge' : ''}.`);
    store.changed();
  }
  followUp(m, cur);
}

/** Every blocked task whose dependency already ended, as saved state may hold (one that ended before this check existed). */
export function settleAllBlocked(m: WorkerManager) {
  const deps = new Set(store.data.tasks.filter((x) => x.status === 'blocked' && x.afterTaskId).map((x) => x.afterTaskId!));
  for (const id of deps) {
    const dep = store.task(id);
    if (dep) followUp(m, dep);
    else settleBlocked(m, { id, title: id } as Task, 'cancel');
  }
}

export function settleBlocked(m: WorkerManager, dep: Task, how: 'start' | 'cancel') {
  // Unassigned ones too (T-0146); one whose Worker is gone has nothing to start on.
  const waiting = store.data.tasks.filter((x) => x.status === 'blocked' && x.afterTaskId === dep.id && (!x.workerId || store.worker(x.workerId)));
  if (!waiting.length) return;
  if (how === 'cancel') return cancelBlocked(m, dep, waiting);
  const ended = endedAs(dep);
  const merged = ended === 'merged';
  for (const task of waiting) {
    // Held as well (T-0400): the merge is one of its two conditions; it waits on, held, for the user's go.
    if (task.held) {
      task.status = 'queued';
      task.queueReason = null;
      task.updatedAt = nowIso();
      store.pushUpdate(`${task.id} "${task.title}" waited for ${dep.id}, which ${ENDED_AS[ended]}; it stays held until the user starts it.`);
      continue;
    }
    if (!task.workerId) {
      if (!merged && !slotFree(m, task)) store.pushUpdate(`${task.id} "${task.title}" waited for ${dep.id}, which ${ENDED_AS[ended]}; it now waits for a free Worker slot.`);
      startLate(m, task, dep);
      continue;
    }
    const w = store.worker(task.workerId!)!;
    // A Worker still on another task (a review fix, say) takes this one once that ends (fillSlots).
    const slot = hasSlot(m, w, task) && !busyElsewhere(store.data.tasks, w.id, task.id);
    // New work held near the usage limit waits on for that (T-0579).
    const near = slot ? usageHoldFor(task, w.model, taskStarted(w, task)) : null;
    if (!merged) store.pushUpdate(`${task.id} "${task.title}" (${w.id}) waited for ${dep.id}, which ${ENDED_AS[ended]}; it ${!slot ? 'now waits for a free Worker slot' : near !== null ? 'is now held near the usage limit' : 'started'}.`);
    if (near !== null) {
      store.log(w.id, 'event', t(WAIT_LOG[ended], { id: dep.id }));
      waitNear(task, near, w);
      continue;
    }
    if (!slot) {
      store.log(w.id, 'event', t(WAIT_LOG[ended], { id: dep.id }));
      waitForSlot(m, w, task);
      continue;
    }
    task.status = 'running';
    task.updatedAt = nowIso();
    w.title = task.title;
    store.event(t(merged ? 'ev.blockedStarted' : 'ev.blockedStartedDone', { id: w.id, title: task.title, dep: dep.title }), { k: 'started', task: task.id, worker: w.id, title: task.title, dep: dep.id });
    store.log(w.id, 'event', t(START_LOG[ended], { id: dep.id }));
    dispatch(m, w, task);
  }
  store.changed();
}

/**
 * What the blocked tasks build on never comes: they are cancelled, with the tasks waiting on them, like a
 * cancel from the queue. The Dispatcher hears why, so it can plan them again.
 */
export function cancelBlocked(m: WorkerManager, dep: Task, waiting: Task[]) {
  const why = cancelWhy(dep, !!store.task(dep.id));
  const reports = cancelNow(m, waiting.map((x) => x.id), dep.id, why);
  if (!reports.length) return;
  for (const r of reports) {
    if (r.followerOf !== dep.id) continue;
    const part = { task: r.id, worker: r.workerId ?? undefined, title: r.title, dep: dep.id };
    if (why === 'closed') store.event(t('ev.blockedCancelled', { title: r.title, dep: dep.title }), { k: 'depClosed', ...part }, { kind: 'error', ref: r.id });
    else store.event(t(why === 'gone' ? 'ev.cancelled' : 'ev.blockedFailed', { title: r.title, dep: dep.title }), { k: why === 'gone' ? 'cancelled' : 'depEnded', ...part }, { ref: r.id });
  }
  const reason = why === 'closed' ? 'had its PR closed without merging' : why === 'gone' ? 'no longer exists' : `ended as ${dep.status} with no PR to merge`;
  store.pushUpdate(`${dep.id}${why === 'gone' ? '' : ` "${dep.title}"`} ${reason}, so the tasks waiting for it were cancelled: ${reports.map(describeCancel).join('; ')}. If they are still wanted, create them again (with after_task_id once ${dep.id} or a replacement is in progress).`);
  store.changed();
  void tidyCancelled(m, reports);
}

export function dispatch(m: WorkerManager, w: Worker, task: Task) {
  const s = m.ensureSession(w);
  if (!s) return pause(m, w, task);
  startTask(m, w, s, task);
}

/**
 * Send the task message, with the task's effort and plan mode in place first; `after` follows it.
 * A Worker with a large context from earlier tasks is compacted first; the message waits for that.
 */
export function startTask(m: WorkerManager, w: Worker, s: WorkerSession, task: Task, after: string[] = []) {
  task.startedAt = nowIso();
  m.direct.delete(w.id);
  checkpoint(m, w, task.title);
  if ('compactFirst' in s) s.compactFirst(WORKER_TASK_COMPACT, w.contextTokens);
  s.setEffort(m.effortFor(task));
  // Plan mode must be in place before the task message arrives.
  void s.setMode(needsPlan(task) ? 'plan' : 'auto').then(() => {
    s.send(withNotes(m, w, taskMessage(m, w, task)));
    after.forEach((msg) => s.send(msg));
  });
  store.changed();
}

/**
 * What a Worker says while no account can take it: a usage limit holds every one, or every one is switched off in
 * Settings (off for an hour: until it is back on); for a task pinned to an account (T-0334), that account.
 * `held`: a message waits, not the task.
 */
function accountWaitText(w: Worker, held: boolean, task: Task | null = null) {
  const pinned = task?.account ? accounts.pinWait(task.account, w.model) : null;
  if (pinned && pinned.kind !== 'gone') {
    const name = accounts.labelOf(task!.account!);
    if (pinned.kind === 'off') return { status: t('st.pinOff', { name }), log: t('log.pinOffWait', { name }) };
    const time = limitResetText(pinned.at);
    return pinned.kind === 'pause'
      ? { status: t('st.pinPause', { name, time }), log: t('log.pinPauseWait', { name, time }) }
      : { status: t('st.pinLimit', { name, time }), log: t('log.pinLimitWait', { name, time }) };
  }
  const provider = providerOf(w.model, cachedModels().models);
  // The last one was removed (T-0604).
  if (!accounts.list().some((a) => (a.provider ?? 'claude') === provider)) return { status: t('st.noAccount'), log: t(held ? 'log.noAccountHeld' : 'log.noAccountWait') };
  const wait = accounts.wait(provider);
  const time = limitResetText(accounts.nextFreeAt(provider));
  if (wait?.kind === 'off') return { status: t('st.accountsOff'), log: t(held ? 'log.offHeld' : 'log.offWait') };
  if (wait?.kind === 'pause') return { status: t('st.pauseUntil', { time }), log: t(held ? 'log.pauseHeld' : 'log.pauseWait', { time }) };
  return { status: t('st.limitUntil', { time }), log: t(held ? 'log.limitHeld' : 'log.limitWait', { time }) };
}

/**
 * No account can take the task now (every one is held by a usage limit or switched off): it waits in the queue until
 * one can, without failing.
 */
export function pause(m: WorkerManager, w: Worker, task: Task | null) {
  if (task && pinGone(task)) return fail(m, w, task, pinGoneText(task));
  if (task) { task.status = 'queued'; task.queueReason = 'limit'; task.usageHold = null; task.updatedAt = nowIso(); }
  const say = accountWaitText(w, false, task);
  w.status = 'idle';
  w.statusText = say.status;
  store.log(w.id, 'event', say.log);
  store.changed();
}

/**
 * Until when the hold near the usage limit keeps this task (ms), or null when it does not (T-0579,
 * shared/usageHold.ts): the setting is off, the task is not new work, or an account it can run on lasts.
 */
export function usageHoldFor(task: Task, model: string, started = false, now = Date.now()): number | null {
  const s = loadSettings();
  if (!s.usageHold || !canHold(task, started)) return null;
  return holdUntil(accounts.views(), { provider: providerOf(model, cachedModels().models), account: task.account ?? null, leadMins: s.usageHoldAt }, now);
}

/** The hold's end as the task keeps it: to the minute, so a reset read a few seconds apart is the same time. */
const holdStamp = (until: number) => new Date(Math.round(until / 60_000) * 60_000).toISOString();

/** New work waits near the usage limit, on its Worker when it has one. One already waiting only takes a new time. */
function waitNear(task: Task, until: number, w: Worker | null = null) {
  const stamp = holdStamp(until);
  const was = isUsageHeld(task);
  if (was && task.usageHold === stamp) return;
  if (task.status !== 'queued') task.updatedAt = nowIso();
  task.status = 'queued';
  task.queueReason = 'limit';
  task.usageHold = stamp;
  if (w && !was) {
    const time = limitResetText(until);
    if (!busyElsewhere(store.data.tasks, w.id, task.id)) w.statusText = t('st.nearUntil', { time });
    store.log(w.id, 'event', t('log.nearWait', { time }));
  }
  store.changed();
}

/**
 * Run every half minute, and when the accounts, the settings or a task's priority change: a task held near the usage
 * limit starts once its hold is over (a reset came, the forecast cleared, the setting went off, it became urgent or
 * the user started it), by the same way as after a limit, so it still needs a slot.
 */
export function sweepNear(m: WorkerManager, now = Date.now()) {
  let freed = false;
  for (const task of store.data.tasks) {
    if (!isUsageHeld(task)) continue;
    const w = task.workerId ? store.worker(task.workerId) ?? null : null;
    const until = usageHoldFor(task, w?.model ?? task.model ?? loadSettings().workerModel, !!w && taskStarted(w, task), now);
    if (until !== null) { waitNear(task, until, w); continue; }
    task.usageHold = null;
    freed = true;
  }
  if (!freed) return;
  store.changed();
  m.retryQueued();
}

/** The user's "start now" on a row held near the usage limit, or their word to the Dispatcher: that hold does not take the task again. */
export function startNow(m: WorkerManager, id: string, by: 'user' | 'dispatcher' = 'user'): boolean {
  const task = store.task(id);
  if (!task || !isUsageHeld(task)) return false;
  task.noUsageHold = true;
  if (by === 'user') store.pushUpdate(`The user started ${task.id} "${task.title}" now; it no longer waits for the usage forecast.`);
  sweepNear(m);
  return true;
}

/** A loop's task may start (T-0686): its loop is not paused, and it leaves one slot for the user's own work. */
const loopLets = (m: WorkerManager, task: Task | undefined) =>
  !task?.loop || !loopWait(task, automations.loops().map(loopGate), store.data.tasks, loadSettings().maxWorkers, m.binding);

/** Its Worker already holds a slot, or one is free (Settings > Workers > Workers at once). Tasks given a Worker right now hold one. `task`: the one to start. */
export function hasSlot(m: WorkerManager, w: Worker, task?: Task) {
  return loopLets(m, task) && canStart(store.data.tasks, w.id, loadSettings().maxWorkers - m.binding.size);
}

/** A slot is free for a task with no Worker yet (`task`). */
export function slotFree(m: WorkerManager, task?: Task) {
  return loopLets(m, task) && slotsUsed(store.data.tasks) + m.binding.size < loadSettings().maxWorkers;
}

/**
 * An account could open a session for this model now: the one the task is pinned to (T-0334), else any of its
 * provider's. Fake agents need none, unless the test registered some.
 */
export function accountFree(model: string, account?: string | null) {
  if (account) return !accounts.pinWait(account, model);
  return (fakeMode() && !accounts.list().length) || accounts.hasFree(providerOf(model, cachedModels().models));
}

/** The account the task is pinned to was removed: it can never run. */
function pinGone(task: Task) {
  return !!task.account && !accounts.get(task.account);
}

function pinGoneText(task: Task) {
  return t('err.pinGone', { id: task.id });
}

/**
 * Every Worker slot is taken: the task waits in the queue, and `msg` (if any) waits with it.
 * A task already queued keeps its place; fillSlots starts the longest waiting first.
 */
export function waitForSlot(m: WorkerManager, w: Worker, task: Task, msg?: string) {
  if (task.status !== 'queued') task.updatedAt = nowIso();
  task.status = 'queued';
  task.queueReason = 'slot';
  task.usageHold = null;
  if (msg) m.held.set(w.id, [...(m.held.get(w.id) ?? []), msg]);
  // A Worker still on another task keeps saying what it does there.
  if (!busyElsewhere(store.data.tasks, w.id, task.id)) w.statusText = t('st.slotUntil');
  store.log(w.id, 'event', t('log.slotWait', { n: slotsUsed(store.data.tasks), max: loadSettings().maxWorkers }));
  store.changed();
}

/** A usage limit holds every account: `msg` (if any) waits for it to reset, and so does the Worker's task. */
export function hold(m: WorkerManager, w: Worker, msg?: string) {
  if (msg) m.held.set(w.id, [...(m.held.get(w.id) ?? []), msg]);
  // Its task cannot go on before the limit resets either (the session is gone), so it waits in the queue.
  const task = m.currentTask(w);
  if (task?.status === 'running') { task.status = 'queued'; task.queueReason = 'limit'; task.usageHold = null; task.updatedAt = nowIso(); }
  const say = accountWaitText(w, true, task);
  w.statusText = say.status;
  store.log(w.id, 'event', say.log);
  store.changed();
}

/**
 * Run every half minute: a task that has waited for an answer longer than the setting allows gives its slot
 * back, and the tasks queued for one start. The waiting Worker is not stopped and runs again when answered.
 */
export function sweepWaiting(m: WorkerManager, now = Date.now()) {
  const minutes = loadSettings().waitSlotMinutes;
  let changed = false;
  let released = false;
  for (const task of store.data.tasks) {
    const step = waitStep(task, now, minutes);
    if (!step) continue;
    changed = true;
    if (step === 'mark') task.waitingSince = new Date(now).toISOString();
    else if (step === 'clear') { task.waitingSince = null; task.slotReleased = false; }
    else {
      task.slotReleased = true;
      released = true;
      if (task.workerId) store.log(task.workerId, 'event', t('log.slotReleased', { n: minutes }));
    }
  }
  if (changed) store.changed();
  if (released) m.fillSlots();
}

/**
 * Open tasks that nothing runs any more (shared/stall.ts): the Worker is reminded once to go on; if it stalls again,
 * it shows as stalled and the Dispatcher is told, rather than the Worker sitting idle without a word.
 */
export function sweepStalled(m: WorkerManager, now = Date.now()) {
  // A task that settled starts afresh if a follow-up reopens it.
  for (const id of m.stallNudged) if (store.task(id)?.status !== 'running') m.stallNudged.delete(id);
  for (const w of store.data.workers) {
    const task = m.currentTask(w);
    const s = m.sessions.get(w.id) ?? null;
    if (w.stalledAt) {
      // Its task ended or moved on another way (a Stop, a cancel, a reply that started no turn).
      if (!isStalled(w, task, s, now, 0)) { w.stalledAt = null; store.changed(); }
      continue;
    }
    if (!task || !isStalled(w, task, s, now)) continue;
    const min = Math.round((now - Date.parse(w.lastActiveAt)) / 60_000);
    if (s && !s.closed && !m.stallNudged.has(task.id)) {
      m.stallNudged.add(task.id);
      store.log(w.id, 'event', t('log.stallNudge', { min }));
      s.send(stallMsg(task.id, min, !!s.shells));
      m.touch(w);
      continue;
    }
    w.stalledAt = new Date(now).toISOString();
    // Shown as running while it waited on background shells or the turn its last subagent starts; stalled is shown on
    // an idle Worker.
    if (w.status === 'running') { w.status = 'idle'; w.statusText = ''; }
    store.log(w.id, 'event', t('log.stalled', { min }));
    store.event(t('log.stalled', { min }), { k: 'stalled', task: task.id, worker: w.id, title: task.title, n: min }, { ref: task.id });
    store.pushUpdate(`${w.id} (${task.id} "${task.title}") looks stalled: its task is open, but its session has been idle for ${min} min with ${s?.shells ? `only ${s.shells} background command(s) left running (a server or a hung run?)` : 'nothing running'}${m.stallNudged.has(task.id) ? ', even after a reminder to go on' : ''}. send_to_worker to tell it how to go on, or stop it.`, true);
    store.changed();
  }
}

/**
 * Idle Workers with a large context are compacted in the background while their prompt cache is still warm (T-0521,
 * shared/idleCompact.ts), so their next task starts at once from a small context. A message sent meanwhile (a
 * follow-up, a new task) waits for the compaction, as one sent during the compaction before a task does.
 */
const idleTried = new Map<string, { task: string | null; tokens: number }>();

export function compactIdle(m: WorkerManager, now = Date.now()) {
  const warnAt = loadSettings().usageWarnAt;
  for (const w of store.data.workers) {
    const s = m.sessions.get(w.id);
    if (!s || !('compactFirst' in s)) continue;
    const a = accounts.get(w.accountId);
    const live = !('closed' in s && s.closed);
    const ctx = { live, accountFree: accounts.isFree(w.accountId, w.model), nearLimit: !!a && nearLimit(a, warnAt, now), tried: idleTried.get(w.id) };
    if (idleCompactSkip(w, store.data.tasks, ctx, now)) continue;
    if (s.compactFirst(WORKER_TASK_COMPACT, w.contextTokens, 'while idle')) idleTried.set(w.id, { task: w.taskIds.at(-1) ?? null, tokens: w.contextTokens });
  }
}

/**
 * A slot may be free: a task finished or failed, a session went idle, or the limit was raised.
 * Tasks waiting for one start, the longest waiting first. Running Workers are never stopped for a lower limit.
 */
export function fillSlots(m: WorkerManager) {
  for (const task of queueOrder(store.data.tasks, 'slot')) {
    if (!task.workerId) { if (slotFree(m, task)) startLate(m, task); continue; }
    const w = store.worker(task.workerId);
    if (!w || !waitsForSlot(task) || !hasSlot(m, w, task) || busyElsewhere(store.data.tasks, w.id, task.id)) continue;
    // Its worktree is made again first; the queue is filled again once it is there.
    if (w.status === 'archived') {
      // A restore already under way (this fill's, a message's, the user's) fills the queue again when it ends.
      const busy = m.unarchiving.get(w.id);
      if (busy) { void busy.then(() => m.fillSlots(), () => {}); continue; }
      // Without its worktree the task cannot run: it fails once, unless it was cancelled or moved meanwhile.
      void restoreWorker(m, w).then((err) => {
        if (err === null) m.fillSlots();
        else if (waitsForSlot(task) && task.workerId === w.id) fail(m, w, task, err);
      });
      continue;
    }
    const near = usageHoldFor(task, w.model, taskStarted(w, task));
    if (near !== null) { waitNear(task, near, w); continue; }
    const s = m.ensureSession(w);
    // A usage limit holds every account now: it waits for that instead.
    if (!s) { pause(m, w, task); continue; }
    if (!queuedHold(m, task)) continue;
    if (!taskStarted(w, task)) w.title = task.title;
    deliver(m, w, s, [], task);
  }
  sendFeedback(m);
}

/**
 * The user moved or pinned a waiting task (11B). The line is the tasks waiting for a slot; a task something else
 * holds can only be pinned. Says whether anything changed.
 */
export function moveInQueue(id: string, move: QueueMove): boolean {
  const task = store.task(id);
  if (!task || !isQueued(task)) return false;
  const changes = moveQueued(queueOrder(store.data.tasks, 'slot'), id, move, task);
  if (!changes) return false;
  for (const c of changes) {
    const t = store.task(c.id);
    if (t) { t.queueRank = c.queueRank; t.queuePinned = c.queuePinned; }
  }
  store.changed();
  return true;
}

/**
 * The user's go for held tasks (T-0400), the named ones or all: each joins the line for a slot at the back, as a task
 * queued now, or, with after_task_id still unmerged, waits for that merge as any blocked task. Returns the released ones.
 */
export function startHeld(m: WorkerManager, ids: string[] | 'all', by: 'user' | 'dispatcher' | 'schedule'): Task[] {
  const go = heldToStart(store.data.tasks, ids);
  if (!go.length) return go;
  for (const task of go) {
    task.held = false;
    // Started by hand before its time, or by its time (T-0484): the start time is spent either way.
    task.startAt = null;
    task.updatedAt = nowIso();
    if (task.status === 'queued') task.queueReason = 'slot';
  }
  store.changed();
  if (by === 'schedule') store.pushUpdate(`Scheduled task(s) reached their start time and were released: ${go.map((x) => `${x.id} "${x.title}"${x.status === 'blocked' ? ` (still waits for ${x.afterTaskId})` : ''}`).join('; ')}.`);
  if (by === 'user') store.pushUpdate(`The user started held task(s): ${go.map((x) => `${x.id} "${x.title}"${x.status === 'blocked' ? ` (still waits for ${x.afterTaskId})` : ''}`).join('; ')}.`);
  // Blocked ones whose dependency already ended start or are cancelled now; the rest take free slots in queue order.
  settleAllBlocked(m);
  m.fillSlots();
  return go;
}

/**
 * A usage limit reset (or an account was added): continue paused tasks and send held messages.
 * Paused tasks had a slot, so they take free ones before tasks waiting for a slot; past the limit they wait too.
 */
export function retryQueued(m: WorkerManager) {
  for (const task of queueOrder(store.data.tasks, 'limit')) {
    if (!task.workerId) { startLate(m, task); continue; }
    const w = store.worker(task.workerId);
    // Archived while it waited: its worktree comes back first, and the queue is tried again then.
    if (w?.status === 'archived') {
      const busy = m.unarchiving.get(w.id);
      if (busy) { void busy.then(() => m.retryQueued(), () => {}); continue; }
      void restoreWorker(m, w).then((err) => {
        if (err === null) m.retryQueued();
        else if (waitsForLimit(task) && task.workerId === w.id) fail(m, w, task, err);
      });
      continue;
    }
    if (w && pinGone(task)) { fail(m, w, task, pinGoneText(task)); continue; }
    // New work held near the usage limit stays held (T-0579); sweepNear lets it go.
    const near = w ? usageHoldFor(task, w.model, taskStarted(w, task)) : null;
    if (w && near !== null) { waitNear(task, near, w); continue; }
    task.usageHold = null;
    const s = w && m.ensureSession(w);
    if (!w || !s) continue;
    if (!hasSlot(m, w, task)) { waitForSlot(m, w, task); continue; }
    if (!queuedHold(m, task)) continue;
    if (!taskStarted(w, task)) w.title = task.title;
    deliver(m, w, s, [], task);
  }
  for (const id of [...m.held.keys()]) {
    const w = store.worker(id);
    // Archived since (archive drops them now; held before that change): no session is opened without a worktree.
    if (!w || w.status === 'archived') { m.held.delete(id); continue; }
    // Held for a task that waits for a slot: they go out when it starts.
    const cur = m.currentTask(w);
    // …or for one held near the usage limit (T-0579): the task loop above sends them when the hold ends.
    if (cur && (waitsForSlot(cur) || isPaused(cur) || isUsageHeld(cur))) continue;
    const s = m.ensureSession(w);
    if (s) deliver(m, w, s, []);
  }
  m.fillSlots();
}

/**
 * On app start no session is left. A Worker that was busy continues its task. A Worker that ended in an error
 * gets its unfinished task failed, as a session error does now (state saved before that rule could disagree), unless
 * its session was ended from outside (shared/crashRecovery.ts): then it is idle again and its task goes on, or is
 * interrupted after a second end in a row. The Dispatcher hears what came back in one line.
 * Paused tasks start right away when their limit reset while the app was closed.
 * Interrupted work takes the free slots first, in Worker order; past the limit (lowered meanwhile) it waits for one.
 */
export function resumeAfterRestart(m: WorkerManager) {
  const resume: { w: Worker; task: Task }[] = [];
  const failed: { w: Worker; task: Task }[] = [];
  const interrupted: { w: Worker; task: Task }[] = [];
  const idle: string[] = [];
  // Steps the saved state missed (the app stopped between a step_done and the next save) come back from the records.
  restoreCarries(store.data.workers, (id) => store.task(id) ?? null);
  restoreLocalWaits();
  for (const w of store.data.workers) {
    // The compaction went with its session.
    w.compactingSince = null;
    const task = m.currentTask(w);
    // A paused task (T-0494) stays paused across a restart: only a resume goes on with it.
    if (isPaused(task)) {
      if (w.status !== 'archived' && w.status !== 'error') w.status = 'idle';
      if (w.ask) unanswered(m, w, 'the task was paused', false);
      continue;
    }
    const inProgress = task && AT_WORK.has(task.status);
    // An older version archived Workers mid-task; nobody will finish that task, so it failed.
    if (w.status === 'archived') {
      if (inProgress) failed.push({ w, task });
      continue;
    }
    // The turn that would have answered is gone with the session, and so is a question that was held.
    if (w.ask) unanswered(m, w, 'the app restarted', false);
    if (w.status === 'error') {
      const what = leftover(w.statusText, !!inProgress, task?.crashes ?? 0);
      if (what === 'error') {
        if (inProgress) failed.push({ w, task });
        continue;
      }
      // Left in error by a session ended from outside (an older version failed its task then): nothing of its own
      // failed, so it keeps its session and its task (T-0496).
      log.info(`[${w.id}] ended from outside before the start: ${what}`);
      w.status = 'idle';
      w.statusText = '';
      if (what === 'idle') idle.push(w.id);
      else if (what === 'interrupt') interrupted.push({ w, task: task! });
      // Its turn had ended and the task waits for the Dispatcher's answer, as below.
      else if (w.request && task!.status === 'waiting') continue;
      else {
        task!.crashes = (task!.crashes ?? 0) + 1;
        resume.push({ w, task: task! });
      }
      continue;
    }
    const busy = w.status === 'running' || w.status === 'waiting' || w.status === 'starting';
    w.status = 'idle';
    // A Worker saved as busy on a paused task (an older version left them so) was really running it.
    if (!task || (!inProgress && !busy)) continue;
    // Its turn had ended and the task waits for the Dispatcher's answer: nothing was interrupted.
    if (w.request && task.status === 'waiting' && !busy) continue;
    resume.push({ w, task });
  }
  const settling = new Set([...resume, ...failed, ...interrupted].map((r) => r.task));
  let free = loadSettings().maxWorkers - slotsUsed(store.data.tasks.filter((x) => !settling.has(x)));
  for (const { w, task } of resume) {
    if (free <= 0) { waitForSlot(m, w, task, taskStarted(w, task) ? RESUME_MSG : undefined); continue; }
    free -= 1;
    const s = m.ensureSession(w);
    if (!s) { pause(m, w, task); continue; }
    setStatus(task, 'running');
    task.updatedAt = nowIso();
    store.log(w.id, 'event', t('log.restarted'));
    if (taskStarted(w, task)) s.send(resumeText(m, w));
    else startTask(m, w, s, task);
  }
  // After the resumes, so the slots these free go to tasks that waited for one, oldest first.
  for (const { w, task } of failed) fail(m, w, task, w.statusText);
  for (const { w, task } of interrupted) interrupt(m, w, task);
  // One line for the Dispatcher with all that came back.
  const note = recoveredNote({ resumed: resume.map(({ w, task }) => `${w.id} ${task.id}`), idle, interrupted: interrupted.map(({ w, task }) => `${w.id} ${task.id}`) }, true);
  if (note) store.pushUpdate(note);
  settleAllBlocked(m);
  store.changed();
  m.retryQueued();
}

/** The task's own effort when per-task effort is on, otherwise the Worker default. */
export function effortFor(m: WorkerManager, task: Task | null) {
  const st = loadSettings();
  return (st.effortPerTask && task?.effort) || st.workerEffort;
}
