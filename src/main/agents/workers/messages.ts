import path from 'node:path';
import { automations } from '../../automations';
import { t } from '../../i18n';
import { loadSettings } from '../../settings';
import { log } from '../../log';
import { outputRoot } from '../../paths';
import { store } from '../../store';
import { nowIso, oneLine } from '../../util';
import { selfReviewLine } from '../selfReview';
import { policies } from '../../ciGate';
import { localPolicyLine, workerPolicyLine } from '../../../shared/mergePolicy';
import { STEPS_TASK_LINE, followUpStepsLine } from '../stepsReminder';
import { needsPlan, taskStarted } from '../workerPrompt';
import { LIMIT_RESET_MSG, QUESTION_TAG, RESUME_MSG, SLOT_FREE_MSG, planFormatRule, planSummaryRule } from '../workerText';
import { resumeText } from './carry';
import { recoverOne } from './recover';
import type { FeedbackKind, WorkerManager, WorkerSession } from '../workers';
import { lastTask } from '../../../shared/currentTask';
import { directAfter } from '../../../shared/directTurn';
import { baseRef, isLocalRepo, localTaskLines } from '../../../shared/localRepo';
import { SHELL_RESULT_TAG } from '../../../shared/shellRelay';
import { shellOf } from '../../../shared/shellWords';
import { waitsForSlot } from '../../../shared/slots';
import { isUsageHeld } from '../../../shared/usageHold';
import { isPaused } from '../../../shared/pause';
import { reopenNote, reopenSteps, stepView } from '../../../shared/steps';
import { answerResumes, setStatus, takesFeedback } from '../../../shared/taskStatus';
import { joinLoop } from '../../../shared/loops';
import { followUpLine, followUpTask, followUpTitle, isCommit, isOver, lastWay } from '../../../shared/followUp';
import { adoptBranch, branchNow, branchRead } from '../../taskBranch';
import { defaultTaskBranch } from '../../../shared/taskBranch';
import type { ShellRelayLog, Task, Worker } from '../../../shared/types';
import { skillsTaskLine } from '../../../shared/skills';
import { skillsWhere } from '../../skills';
import { restoreWorker } from './archive';
import { hasSlot, hold, startTask, waitForSlot } from './queue';
import { checkpoint } from './results';
import { WORKER_MARK, noteCommentUse, type GhCommentUse } from '../../../shared/prComments';
import { scopePrompt } from '../../../shared/requestScope';
import { localRevertMergeLine } from '../../../shared/revert';
import type { CommandInWay } from '../../../shared/longCommand';

/** A question from the Dispatcher, or a "!" result passed on: a note, not a follow-up, so it reopens no task. */
const isNote = (msg: string) => msg.startsWith(QUESTION_TAG) || msg.startsWith(SHELL_RESULT_TAG);

export function taskMessage(m: WorkerManager, w: Worker, task: Task) {
  const repo = task.repo ? store.repo(task.repo) : null;
  const head = [`[Task ${task.id}] ${task.title}`];
  if (task.kind === 'code' && repo) {
    head.push(`Repository: ${repo.name} (default branch ${repo.defaultBranch})`);
    // A revert (T-0493) merges its own branch: the user merged the work it takes back.
    if (isLocalRepo(repo)) head.push(...localTaskLines(repo, task.branch!).slice(0, task.revertOf ? -1 : undefined), ...(task.revertOf ? [localRevertMergeLine(repo, task.branch!)] : []));
    else head.push(`Branch: ${task.branch}. Start with \`git fetch origin\` then \`git switch -c ${task.branch} origin/${repo.defaultBranch}\`. If you are already on that branch, continue there.`);
    const review = selfReviewLine(loadSettings().selfReview, repo.defaultBranch, isLocalRepo(repo));
    if (review) head.push(review);
    // What it may merge, from the app's merge policy rather than words in the prompt (T-0424).
    const policy = isLocalRepo(repo) ? localPolicyLine(policies(), repo.name) : workerPolicyLine(policies(), task.id, repo.name);
    if (policy) head.push(policy);
  } else if (task.readOnly) {
    // T-0345: its tools refuse every write (shared/readOnly.ts), so it is told what it may do instead of an output folder.
    head.push(`Report only: this task's bot may only read. Read files, git history and GitHub (git log/diff/show, gh pr/issue/run view and list, gh api GET), then give your findings in your final message. Every write is refused: no file edits, branch, commit, push, PR, comment or label, and no FILE lines.${repo ? ` Repository: ${repo.name}.` : ''}`);
  } else {
    head.push(`Output folder: ${path.join(outputRoot(w.id), task.id)}`);
  }
  if (needsPlan(task)) head.push(`Plan first: you are in plan mode (read-only). Investigate, then present your plan with ExitPlanMode. ${planSummaryRule()} ${planFormatRule()} The user approves it before you change anything; if they ask for changes, revise and present it again. Once it is approved, carry out the plan in this session and report the finished work.`);
  if (task.afterTaskId) {
    const dep = store.task(task.afterTaskId);
    if (dep?.prUrl && dep.prState === 'MERGED') head.push(`This task builds on ${dep.prUrl}, which has been merged into the default branch.`);
    // It waited for the merge in a local-only repository too (T-0601), so the default branch has that work.
    else if (dep?.mergeCommit) head.push(`This task builds on ${dep.id} "${dep.title}", which has been merged into ${store.repo(dep.repo ?? '')?.defaultBranch ?? 'the default branch'}${dep.repo === task.repo ? '' : ` of ${dep.repo}`} (${dep.mergeCommit.slice(0, 8)}).`);
    else if (dep?.status === 'done') head.push(`This task waited for ${dep.id} "${dep.title}", which finished ${dep.toMerge === false ? 'with nothing to merge' : 'without a PR'}: ${dep.summary ?? ''}${dep.files.length ? ` Files: ${dep.files.join(', ')}` : ''}`);
  }
  // The skills the user picked, the repository's defaults and the Dispatcher's (shared/skills.ts).
  if (task.skills?.length) head.push(skillsTaskLine(skillsWhere(task.skills, task.repo)));
  // What the Dispatcher pinned the task to (T-0423): read before the details.
  if (task.scope) head.push(scopePrompt(task.scope));
  head.push(STEPS_TASK_LINE);
  return `${head.join('\n')}\n\n${task.prompt}`;
}

/**
 * Send to a Worker whose session is open. Messages held while a usage limit lasted, or while its task waited
 * for a slot, go first. A queued task runs again: it starts if the Worker never got it, and is told to continue
 * when there is nothing else to send. Otherwise a follow-up may reopen the last task (reopenLast);
 * a question from the Dispatcher is no follow-up and reopens nothing.
 */
export function deliver(m: WorkerManager, w: Worker, s: WorkerSession, msgs: string[], task = m.currentTask(w)) {
  // Its session was ended from outside and not opened again yet: it goes on first, and this message follows (T-0496).
  if (m.crashed.has(w.id)) recoverOne(m, w);
  const out = [...(m.held.get(w.id) ?? []), ...msgs];
  // A paused task (T-0494) runs nothing until it is resumed: what would go now waits for the resume.
  if (isPaused(task)) return holdPaused(m, w, out);
  // Held messages that reopen the last task start work, as post() says: past the Worker limit they wait for a slot.
  if (!task && out.some((msg) => !isNote(msg)) && !hasSlot(m, w)) {
    const reopens = reopenLast(m, w);
    if (reopens) {
      m.held.set(w.id, out);
      waitForSlot(m, w, reopens);
      return;
    }
  }
  checkpoint(m, w, out[0] ?? task?.title ?? '');
  const paused = task?.status === 'queued';
  const slot = !!task && waitsForSlot(task);
  if (paused || m.held.has(w.id)) {
    m.held.delete(w.id);
    w.statusText = '';
    store.log(w.id, 'event', t(slot ? 'log.slotFree' : 'log.limitCleared'));
  }
  if (task && paused) {
    task.status = 'running';
    task.queueReason = null;
    task.updatedAt = nowIso();
    if (!taskStarted(w, task)) {
      startTask(m, w, s, task, out);
      return m.touch(w);
    }
    if (!out.length) out.push(slot ? SLOT_FREE_MSG : LIMIT_RESET_MSG);
  }
  if (out.some((msg) => !isNote(msg))) reopenLast(m, w);
  // A resume held for a slot gets its task's record now, as it is when sent.
  const sent = out.map((msg) => (msg === RESUME_MSG ? resumeText(m, w) : msg));
  sent.forEach((msg, i) => s.send(i ? msg : withNotes(m, w, msg)));
  m.touch(w);
}

/**
 * Instructions for a Worker. Says where the message is now: sent, or held for a slot or a usage limit. The user's
 * message reaches the Worker only, unless `forward`: then the Dispatcher hears it and the turn's end (T-0219).
 */
export async function send(m: WorkerManager, workerId: string, from: 'user' | 'dispatcher', text: string, forward = false, title: string | null = null) {
  const w = store.worker(workerId);
  if (!w) throw new Error(t('err.noWorker', { id: workerId }));
  if (w.status === 'archived') await m.unarchive(w);
  const fwd = from === 'user' && forward;
  if (directAfter({ from, forward, busy: !!m.sessions.get(w.id)?.busy, already: m.direct.has(w.id) })) m.direct.add(w.id);
  else m.direct.delete(w.id);
  store.log(w.id, from, text, undefined, fwd);
  if (fwd) store.pushUpdate(`The user wrote to ${w.id} directly and passed it on to you: ${oneLine(text, 200)}`);
  // From either one, it answers what the Worker asked the Dispatcher for: a task that waited for that goes on.
  if (w.request) {
    const cur = m.currentTask(w);
    w.request = null;
    // What it asks with no task open is counted per Worker, from one answer to the next.
    m.requestWakes.delete(w.id);
    if (cur && answerResumes(cur, !!m.sessions.get(w.id)?.busy)) {
      setStatus(cur, 'running');
      cur.updatedAt = nowIso();
      w.statusText = '';
    }
  }
  // A Dispatcher follow-up that reopens the last task asks for progress steps as a task message does. A user's
  // message goes as written (decision 230).
  const reopens = from === 'dispatcher' && !text.startsWith(QUESTION_TAG) ? reopenable(m, w) : null;
  // Its last code task is over: commits this brings open a follow-up task (commitSeen, T-0426). The app's note says
  // so, for the steps, the RESULT lines and the branch; also under the user's own words, which it does not change.
  const over = !text.startsWith(QUESTION_TAG) ? overTask(m, w) : null;
  if (over) m.followUpAsk.set(w.id, { parentId: over.id, title, text });
  const base = baseRef((over?.repo ? store.repo(over.repo) : null) ?? { defaultBranch: 'main' });
  const tail = reopens ? `\n\n${followUpStepsLine(reopens)}` : over ? `\n\n${followUpLine(over, base)}` : '';
  const how = post(m, w, `${from === 'user' ? '[User message]' : '[Dispatcher]'} ${text}${tail}`);
  if (how === 'sent') makeWay(m, w);
  // With no task to report on, what the turn says goes back to the Dispatcher as an update.
  if (from === 'dispatcher' && how === 'sent' && !m.currentTask(w)) m.replyOwed.add(w.id);
  return how;
}

/**
 * A "!" run's result the Dispatcher passes on (T-0314; the text is shared/shellRelay.ts relayMessage). A Worker
 * archived or removed meanwhile is not brought back for it: `gone`, and the Dispatcher alone has it. One with no task
 * open is not woken for it (no session, no slot): it goes with its next message (`later`, T-0320). A busy Worker gets
 * it after its turn, as any message; one waiting for a slot or a usage limit has it held (`held`). The Dispatcher
 * already has the result, so what the turn says does not go back to it.
 */
export function relayShell(m: WorkerManager, workerId: string, text: string, shell: ShellRelayLog): 'sent' | 'held' | 'later' | 'gone' {
  const w = store.worker(workerId);
  if (!w || w.status === 'archived') return 'gone';
  // What the turn makes of it is the Dispatcher's to hear, not the user's alone.
  m.direct.delete(w.id);
  store.log(w.id, 'dispatcher', text, undefined, false, shell);
  if (!m.currentTask(w)) {
    m.shellNotes.set(w.id, [...(m.shellNotes.get(w.id) ?? []), text]);
    store.changed();
    return 'later';
  }
  const how = post(m, w, text);
  store.changed();
  return how === 'sent' ? 'sent' : 'held';
}

/** Messages for a Worker whose task is paused: they go with its resume (workers/pause.ts). */
function holdPaused(m: WorkerManager, w: Worker, msgs: string[]) {
  m.held.set(w.id, msgs);
  store.log(w.id, 'event', t('log.pausedHeld'));
  store.changed();
}

/** Route a message to a Worker: now, or held until its task gets a slot, a usage limit resets or it is resumed. */
export function post(m: WorkerManager, w: Worker, msg: string): 'sent' | 'slot' | 'limit' | 'paused' {
  // Its task waits for a slot: the message goes out when the task starts. Work in progress is never held for one.
  const cur = m.currentTask(w);
  if (isPaused(cur)) {
    holdPaused(m, w, [...(m.held.get(w.id) ?? []), msg]);
    return 'paused';
  }
  // A follow-up that reopens the last task starts work like a new task does, so it needs a free slot as well.
  const reopens = !cur && !isNote(msg) && !hasSlot(m, w) ? reopenLast(m, w) : null;
  if (reopens) {
    waitForSlot(m, w, reopens, msg);
    return 'slot';
  }
  if (cur && waitsForSlot(cur)) {
    m.held.set(w.id, [...(m.held.get(w.id) ?? []), msg]);
    store.log(w.id, 'event', t('log.slotHeld'));
    store.changed();
    return 'slot';
  }
  // Its task is held near the usage limit (T-0579): a message does not start it; it goes out when the hold ends.
  if (cur && isUsageHeld(cur)) {
    m.held.set(w.id, [...(m.held.get(w.id) ?? []), msg]);
    store.log(w.id, 'event', t('log.nearHeld'));
    store.changed();
    return 'limit';
  }
  // Paused for a usage limit: going on needs a slot like any other resume.
  if (cur?.status === 'queued' && !hasSlot(m, w, cur)) {
    waitForSlot(m, w, cur, msg);
    return 'slot';
  }
  const s = m.ensureSession(w);
  if (!s) {
    hold(m, w, msg);
    return 'limit';
  }
  deliver(m, w, s, [msg], cur);
  return 'sent';
}

/** What the user or the Dispatcher just sent is to be read now, not when a long command ends (T-0604); a Codex turn takes it as it always did. */
export function makeWay(m: WorkerManager, w: Worker) {
  const s = m.sessions.get(w.id);
  if (s && 'makeWay' in s) void s.makeWay();
}

/** The commands the last message sent to the Worker found running, and whether they moved out of its way. */
export async function commandsInWay(m: WorkerManager, workerId: string): Promise<CommandInWay[]> {
  const s = m.sessions.get(workerId);
  return s && 'commandsInWay' in s ? s.commandsInWay() : [];
}

/** New review comments on a PR (`n` of them), its failed CI checks, or a conflict with its base. */
export function sendReview(m: WorkerManager, task: Task, body: string, kind: FeedbackKind = 'review', n = 0) {
  const w = task.workerId ? store.worker(task.workerId) : null;
  if (!w) return;
  // The Worker is on another task: the turn that handled this would settle that one. It waits until that is settled.
  // Paused (T-0494), the task itself waits: the feedback goes once it is resumed and settled.
  const other = m.currentTask(w);
  if (other && (other.id !== task.id || isPaused(other))) {
    const list = m.feedback.get(w.id) ?? [];
    if (list.some((f) => f.taskId === task.id && f.kind === kind && f.body === body)) return;
    m.feedback.set(w.id, [...list, { taskId: task.id, body, kind, n }]);
    store.log(w.id, 'event', t('log.feedbackHeld', { id: task.id, other: other.id }));
    return store.changed();
  }
  if (w.status === 'archived') {
    void restoreWorker(m, w).then((err) => {
      if (err === null) m.sendReview(task, body, kind, n);
      else store.pushUpdate(`${w.id} could not get its worktree back, so the ${kind === 'ci' ? 'CI failure' : kind === 'conflict' ? 'merge conflict' : kind === 'queue' ? 'merge queue hand-back' : 'review comments'} on ${task.id} "${task.title}" (${task.prUrl ?? task.branch}) did not reach it.`, true);
    });
    return;
  }
  if (kind === 'ci') m.ciFixing.add(task.id);
  else if (kind === 'queue') m.followups.add(task.id);
  else m.reviewing.set(task.id, (m.reviewing.get(task.id) ?? 0) + (kind === 'review' ? n : 0));
  // The app's own feedback: what the turn makes of it is the Dispatcher's to hear.
  m.direct.delete(w.id);
  store.log(w.id, 'event', t(kind === 'ci' ? 'log.ciFix' : kind === 'conflict' ? 'log.conflictFix' : kind === 'queue' ? 'log.queueFix' : 'log.review'));
  const steps = followUpStepsLine(task);
  // A new round of work, also when it waits for a slot or a usage limit first (those do not go through setStatus).
  reopenSteps(task, 'running');
  const msg = kind === 'queue'
    ? `${body}
${steps}`
    : kind === 'conflict'
    ? `[Merge conflict] ${task.prUrl} conflicts with its base branch and cannot be merged. Resolve it on the same branch (${task.branch}) and report what you resolved.\n${steps}\n\n${body}`
    : kind === 'ci'
    ? `[CI failure] Checks failed on ${task.prUrl}. Fix them on the same branch (${task.branch}), push, and report what you changed. If a failure does not come from this branch (a flaky test, CI setup, a missing secret), do not change unrelated code; say so in the report.\n${steps}\n\n${body}`
    : `[Review comments] New comments on ${task.prUrl}. Address them on the same branch (${task.branch}), push, and report what you changed. If you leave a comment unaddressed, say why in the report. A reply you post on the PR ends with the line \`${WORKER_MARK}\`.\n${steps}\n\n${body}`;
  if (!hasSlot(m, w, task)) return waitForSlot(m, w, task, msg);
  task.status = 'running';
  task.updatedAt = nowIso();
  const s = m.ensureSession(w);
  if (!s) {
    task.status = 'queued';
    task.queueReason = 'limit';
    return hold(m, w, msg);
  }
  deliver(m, w, s, [msg], task);
}

/**
 * The Worker read or posted PR comments with gh in a turn on its task: what it posted, and what was written before it
 * read them, is never handed back to it as a review comment (shared/prComments.ts, T-0364).
 */
export function notePrComments(m: WorkerManager, w: Worker, use: GhCommentUse, output: string, at: string) {
  const task = m.currentTask(w);
  if (!task) return;
  noteCommentUse(task, use, output, at);
  store.changed();
}

/**
 * PR feedback held while its Worker was on another task (sendReview), sent once that task is settled.
 * All of one task's goes out together; another task's waits until that one is settled in turn.
 */
export function sendFeedback(m: WorkerManager) {
  for (const [id, list] of [...m.feedback]) {
    const w = store.worker(id);
    if (!w) { m.feedback.delete(id); continue; }
    if (m.currentTask(w)) continue;
    const first = list[0].taskId;
    const rest = list.filter((f) => f.taskId !== first);
    if (rest.length) m.feedback.set(id, rest);
    else m.feedback.delete(id);
    const task = store.task(first);
    // Merged, closed or cancelled meanwhile: nothing is left to fix.
    if (!task || !takesFeedback(task, isLocalRepo(task.repo ? store.repo(task.repo) : null))) continue;
    for (const f of list) if (f.taskId === first) m.sendReview(task, f.body, f.kind, f.n);
  }
}

export function withNotes(m: WorkerManager, w: Worker, msg: string) {
  if (m.restored.delete(w.id)) msg = `[Files restored] The user put the files in your worktree back to an earlier checkpoint. What you remember of them may be out of date: read a file again before you edit it.\n\n${msg}`;
  // "!" results passed on while it had no task open (relayShell), oldest first.
  const shells = m.shellNotes.get(w.id);
  if (shells?.length) {
    m.shellNotes.delete(w.id);
    msg = `${shells.join('\n\n')}\n\n${msg}`;
  }
  const ids = m.notes.get(w.id);
  if (!ids?.length) return msg;
  m.notes.delete(w.id);
  return `[Cancelled] The user cancelled ${ids.join(', ')} while it was waiting; do not continue it. The app deleted its branch unless it held commits or uncommitted changes, and may have moved this worktree back to the default branch.\n\n${msg}`;
}

/**
 * A follow-up for a task that finished (or failed) less than 3 days ago reopens that task,
 * so the Worker shows as running on it and its next report settles it.
 */
export function reopenLast(m: WorkerManager, w: Worker): Task | null {
  const last = reopenable(m, w);
  if (!last) return null;
  // A task that failed before finishing just continues; its report is not a follow-up.
  if (last.finishedAt) m.followups.add(last.id);
  const from = last.status;
  const was = stepView(last);
  setStatus(last, 'running');
  last.stopped = false;
  last.updatedAt = nowIso();
  log.info(`reopen ${last.id} (${w.id}): ${from} -> running, ${reopenNote(was, stepView(last))}`);
  return last;
}

/** The Worker's last task, when a follow-up would reopen it (reopenLast). A code task that is over is not (followUp.ts). */
export function reopenable(m: WorkerManager, w: Worker): Task | null {
  if (m.currentTask(w)) return null;
  const last = lastTask(w, (id) => store.task(id));
  return last && lastWay(last) === 'reopen' ? last : null;
}

/** The Worker's last task, when it has no open one and that code task is over: new commits make a follow-up of it. */
export function overTask(m: WorkerManager, w: Worker): Task | null {
  if (m.currentTask(w)) return null;
  const last = lastTask(w, (id) => store.task(id));
  return last && isOver(last) ? last : null;
}

/**
 * A Worker's tool call: a commit may open a follow-up (commitSeen), and a code task's branch is read again (an open
 * follow-up's at every call, others' at a shell call): the Worker may make or rename its branch (T-0557).
 */
export function toolSeen(m: WorkerManager, w: Worker, tool: string, summary: string) {
  const cur = m.currentTask(w);
  if (!cur) return commitSeen(m, w, tool, summary);
  if (cur.kind === 'code' && (m.followUpBranch.has(cur.id) || shellOf(tool))) readBranch(w, cur);
}

/**
 * A Worker with no open task makes a commit after instructions about its last code task, which was over (T-0426):
 * that is new work, so it gets a follow-up task of its own, linked to the old one, running from now with its own
 * row, steps, PR and result card. A commit with no such instructions (a question's turn) opens nothing. The turn is
 * already running, so the task takes it over without waiting for a slot, as a message to an idle Worker runs.
 */
export function commitSeen(m: WorkerManager, w: Worker, tool: string, summary: string) {
  if (!isCommit(tool, summary)) return;
  const parent = overTask(m, w);
  const ask = m.followUpAsk.get(w.id);
  if (!parent || ask?.parentId !== parent.id) return;
  m.followUpAsk.delete(w.id);
  const task = followUpTask(parent, { id: store.nextTaskId(), title: followUpTitle(ask.title, ask.text, parent.title), prompt: ask.text, now: nowIso() });
  // More work on a loop's task belongs to its round (T-0686).
  const mark = joinLoop({ from: [parent] }, automations.loops(), store.data.tasks);
  if (mark && 'loop' in mark) task.loop = mark.loop;
  task.workerId = w.id;
  store.data.tasks.push(task);
  w.taskIds.push(task.id);
  w.title = task.title;
  // What the turn says now is this task's report, not a reply to pass on.
  m.replyOwed.delete(w.id);
  log.info(`follow-up ${task.id} of ${parent.id} (${w.id}): opened by a commit`);
  store.handout(t('ev.followUpOpened', { id: w.id, task: task.id, title: task.title, parent: parent.id }), task.id);
  store.log(w.id, 'event', t('log.followUpOpened', { task: task.id, parent: parent.id }), task.id);
  store.pushUpdate(`${w.id} made new commits after ${parent.id} "${parent.title}" was over, so ${task.id} "${task.title}" was opened as its follow-up; its result comes as that task's.`);
  store.changed();
  // Read now and at each later tool call: the call that commits may switch the branch first (`git switch -c x && git commit`).
  m.followUpBranch.add(task.id);
  // The branch checked out now, read at once: a report in the same turn needs it to own its PR (pickTaskPr). Detached
  // (a fake Worker, mid-rebase) or a name it may not take: the name a task's branch gets (queue.ts take), never the
  // parent's merged one.
  task.branch = defaultTaskBranch(task.id);
  adoptBranch(task, branchNow(w.cwd), 'follow-up', w.cwd);
  readBranch(w, task);
}

/** The branch checked out in the Worker's worktree becomes the task's, when the task may take it (shared/taskBranch.ts). */
function readBranch(w: Worker, task: Task) {
  void branchRead(w.cwd).then((b) => { if (store.task(task.id) === task) adoptBranch(task, b, 'worktree', w.cwd); }, () => undefined);
}
