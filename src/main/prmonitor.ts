import fs from 'node:fs';
import { checkLocalMerges } from './localMerges';
import { flushNow, store } from './store';
import { afterMerge } from './afterMerge';
import { recordUntested } from './fullRun';
import { mergeKey } from '../shared/afterMerge';
import { workers } from './agents/workers';
import { cleanupBranch, ghEnv, ghTarget } from './repos';
import { notifyInfo } from './notify';
import { onTaskMerged, startMergeNews, tellSettled } from './taskMerged';
import { t } from './i18n';
import { run, nowIso } from './util';
import { adoptBranch } from './taskBranch';
import { log } from './log';
import { prSettled, setStatus } from '../shared/taskStatus';
import { closedNews, commitTold, madeSince } from '../shared/taskMerged';
import { automations } from './automations';
import { createDecision, waitFor, withdraw } from './decisions';
import { MAX_CI_FIXES, ciFixBody, failedLogTail, parseChecks, planCiFix, readiness, runsOf, type Check, type RollupItem } from './prchecks';
import { ownsPr } from '../shared/prOwner';
import { ownWords } from '../shared/opinion';
import { commentRef, reviewBody, sortComments, type PrComment } from '../shared/prComments';
import { ranCheck } from '../shared/checkResult';
import { adoptSeen, isBot, keepAfterSettle, parsePages, prBusy, prsToWatch, type PrWatch } from '../shared/prs';
import { branchTip, workSince } from './gitwork';
import { MERGE_QUEUE, enqueue, headEntry, releaseHeld, handBackBody, inPhase, keptOutput, leave, leftDetail, leftKey, leftNote, localStep, merged, newlyLeft, nextStep, prune, removeEntry, requestEntry, runMode, testPhase, tickAfter, turnOn, updateRefused, updating, type MergeRequest, type QueueStep, withPlan } from '../shared/mergeQueue';
import { ciReason } from '../shared/askWhy';
import { evAbout } from '../shared/chatEvents';
import { busyPrs, conflictBody, mayQueue, mergeMethod, planConflictFix } from '../shared/prMerge';
import { PR_POLL, eachLimited, isFullRound, isRateLimited, mergeTime, nextPollDelay, parsePrUrl, prStateQueries, readPrStates, type PrState } from '../shared/prPoll';
import { extraPrs, extrasToAsk, keepPrStates, nextMisses, type PrSt } from '../shared/taskPrs';
import { appsPr, eventWatches, freshEvents, needsLogin, parseEvents, watchArgs, watchKey } from '../shared/automations';
import { ghRepoRef } from '../shared/issues';
import { applyWaivers, buildOnly, checkMainRed, withMainCompare } from './ciGate';
import { startVisual, visualError, visualFacts, visualForget, visualForgetPasses, visualFresh, visualOutside, visualPlanned, visualReused } from './visualCheck';
import { checkedBy } from './queueRuns';
import { holdAnswer, holdHeard, mergeAnyway, mergedNote, staleHolds, tryAgain } from '../shared/mergeHold';
import { triedAgain, triesOver, unfinishedBody, unfinishedIn, unfinishedNote, unfinishedText, unfinishedWhy } from '../shared/mergeRetry';
import { askHold, askStuck } from './mergeHoldCard';
import { checksOn, endFullRun, localTestKey, moveDefault, prTestKey, runFacts, startLocalTests, startPrTests, startedMs, testFacts, testForget, testForgetPasses, testResult, undoMove } from './mergeTests';
import { forgetPasses } from './checkReuse';
import { SUBJECT_FORMAT, mergedBefore, squashMessage, squashTitle } from '../shared/localMergeMessage';
import { RECOVER_FORMAT, RECOVER_LOG, movingEntry, queueCommitOf, recoverStep, recovered } from '../shared/queueRecovery';
import { markLocalMerge } from '../shared/localMerge';
import { isLocalRepo } from '../shared/localRepo';
import { unqueuedNote, waitersNote } from '../shared/localChain';
import { waitersOf } from './agents/workers/localChain';
import type { Decision, MergeQueueEntry, MergeQueueLeft, Task } from '../shared/types';

/**
 * Watch open PRs.
 * - Merged or closed: delete the branch (local and remote), finish the task,
 *   notify, and start tasks that were waiting for this merge.
 * - Keep the merge readiness (CI, conflicts, review) on the task for the UI.
 * - New review comments, then a conflict with the base, then failed CI: hand them to the Worker that opened the PR.
 * - Each PR once, even when a follow-up task pushed to its branch and recorded the same URL.
 * - The merge queue (shared/mergeQueue.ts): the PR at the front takes its base, waits for its checks and is merged.
 */

const parsePr = parsePrUrl;

/** Tasks whose PR is theirs: a PR of another repository, or one a task without a branch cited, is never read (T-0150). */
const ownPrTasks = () => store.data.tasks.filter((x) => ownsPr(x, x.repo ? store.repo(x.repo) : null));

/**
 * A PR's comments. `inline`: why the comments on the code could not be read, and the path they are read from; the
 * general ones are still handed over, with that said (T-0572). Null: nothing could be read, try again next round.
 */
async function fetchComments(task: Task): Promise<{ list: PrComment[]; inline: { reason: string; api: string } | null } | null> {
  const p = parsePr(task.prUrl!);
  if (!p) return null;
  const api = `repos/${p.owner}/${p.repo}/pulls/${p.num}/comments`;
  const env = { ...ghEnv(), GH_HOST: p.host };
  const out: PrComment[] = [];
  const view = await run('gh', ['pr', 'view', task.prUrl!, '--json', 'comments,reviews'], { env, timeoutMs: 60_000 });
  if (view.code !== 0) return null;
  const j = JSON.parse(view.stdout);
  for (const c of j.comments ?? []) if (!isBot(c.author?.login ?? '')) out.push({ id: `c:${c.id}`, author: c.author?.login ?? '?', body: c.body ?? '', where: 'conversation', at: c.createdAt ?? null, ref: commentRef(c.url) });
  for (const r of j.reviews ?? []) if (r.body?.trim() && !isBot(r.author?.login ?? '')) out.push({ id: `r:${r.id}`, author: r.author?.login ?? '?', body: r.body, where: `review (${r.state})`, at: r.submittedAt ?? null, ref: null });
  const inline = await run('gh', ['api', api, '--paginate'], { env, timeoutMs: 60_000 });
  const read = ranCheck('gh api', inline, 'http');
  if (read.kind === 'failed') {
    log.warn('pr inline comments unreadable', task.prUrl, read.reason);
    return { list: out, inline: { reason: read.reason, api: p.host === 'github.com' ? api : `--hostname ${p.host} ${api}` } };
  }
  // With more than one page, gh prints one array per page. A page that does not parse: try again next round.
  const pages = parsePages<{ id: number; user?: { login?: string; type?: string }; body?: string; path?: string; line?: number | null; original_line?: number | null; created_at?: string; html_url?: string }>(inline.stdout);
  if (!pages) {
    log.warn('pr comments unreadable', task.prUrl, inline.stdout.slice(0, 200));
    return null;
  }
  for (const c of pages) if (!isBot(c.user?.login ?? '', c.user?.type)) out.push({ id: `i:${c.id}`, author: c.user?.login ?? '?', body: c.body ?? '', where: `${c.path}:${c.line ?? c.original_line ?? ''}`, at: c.created_at ?? null, ref: commentRef(c.html_url) });
  return { list: out, inline: null };
}

/**
 * The PR was merged or closed: finish the tasks in review or being fixed, clean up each branch once, and announce it once.
 * Every other task that recorded the PR (failed or cancelled later work, for one) gets the PR's state too.
 */
export async function settle(watch: PrWatch<Task>, state: 'MERGED' | 'CLOSED', _headRef: string, at?: string | null) {
  const merged = state === 'MERGED';
  const { tasks } = watch;
  const settling = watch.all.filter((x) => !prSettled(x));
  // Another task on the PR saw it merged already: that merge was told then.
  const told = watch.all.some((x) => x.prState === 'MERGED');
  for (const task of settling) {
    asking.get(task.id)?.abort.abort(); // the CI question no longer applies
    task.prState = state;
    task.updatedAt = nowIso();
    if (merged) {
      task.mergedAt = nowIso();
      task.landedAt = mergeTime(at, new Date());
    }
    if (tasks.includes(task)) setStatus(task, 'done'); // its plan reads done too (T-0545)
  }
  // Before the branch cleanup below, which fetches and pushes: the board and the waiting tasks should not wait for the
  // network. A follow-up started here in the same worktree puts that worktree's cleanup off (see inUse below).
  if (merged) onTaskMerged({ tasks, how: { by: 'pr' }, news: !told, settled: settling });
  else {
    if (!watch.announced) tellSettled(tasks, closedNews(tasks));
    // Tasks waiting (after_task_id) on any of them are cancelled.
    for (const task of settling) workers.onPrSettled(task, false);
    store.changed();
  }
  // The PR's branch, plus a follow-up's own branch if it made one before pushing to the PR's. Only a branch recorded
  // for the task (T-0557): the PR's head name alone may be a fork's, or a branch of the user's own.
  const cleaned = new Set<string>();
  for (const task of tasks) {
    const repo = task.repo ? store.repo(task.repo) : null;
    const branch = task.branch;
    if (!repo || !branch || cleaned.has(branch)) continue;
    cleaned.add(branch);
    const w = task.workerId ? store.worker(task.workerId) : null;
    const worktree = w?.repo === repo.name ? w.cwd : null;
    // Not under a turn in that worktree: switching its branch would pull the files from under the Worker.
    // Its tip, read before the Worker is checked: what a turn adds after it keeps the branch (cleanUpLeft).
    const tip = w && worktree ? await branchTip(repo.path, branch) : null;
    if (w && worktree && workers.inUse(w.id)) {
      cleanupLater.push({ repo: repo.name, worktree, branch, workerId: w.id, taskId: task.id, merged, tip });
      continue;
    }
    await cleanupBranch(repo, worktree, branch).catch((e) => log.warn('cleanup', e));
  }
}

/** settle() one PR at a time: PRs checked side by side must not run git in the same repository at once. */
let settleChain: Promise<unknown> = Promise.resolve();
function settleInTurn(watch: PrWatch<Task>, state: 'MERGED' | 'CLOSED', headRef: string, at?: string | null) {
  const p = settleChain.then(() => settle(watch, state, headRef, at));
  settleChain = p.catch(() => {});
  return p;
}

/**
 * Hand new review comments to the Worker. True when some were sent.
 * The Worker's own comments, and those it had read itself, are marked seen and never sent (shared/prComments.ts).
 * The round is the Worker's: the chat gets one line when it ends, not when it starts (T-0364).
 */
async function sendComments(task: Task) {
  // With no Worker to hand them to, they are not marked seen: they go to a Worker that takes the PR later.
  if (!task.workerId || !store.worker(task.workerId)) return false;
  const got = await fetchComments(task);
  if (!got) return false;
  const comments = got.list;
  const num = parsePr(task.prUrl!)?.num;
  const { fresh, quiet } = sortComments(comments, task, num != null ? String(num) : null);
  if (quiet.length) {
    task.seenCommentIds.push(...quiet.map((c) => c.id));
    log.info(`${task.id}: ${quiet.length} PR comment(s) its Worker wrote or had read, not sent`);
    store.changed();
  }
  if (!fresh.length) return false;
  task.seenCommentIds.push(...fresh.map((c) => c.id));
  task.reviewSyncedAt = nowIso();
  workers.sendReview(task, reviewBody(fresh, got.inline?.reason ?? null, got.inline?.api), 'review', fresh.length);
  return true;
}

/** Hand failed CI checks to the Worker: the end of each GitHub Actions log, or just the link for external CI. */
async function fixCi(task: Task, env: NodeJS.ProcessEnv, checks: Check[], headSha: string) {
  const plan = planCiFix(task, checks, headSha);
  if (!plan) return;
  const { failed } = plan;
  const logs = new Map<string, string | null>();
  for (const r of runsOf(failed).slice(0, 3)) {
    const out = await run('gh', ['run', 'view', r.id, '-R', r.repo, '--log-failed'], { env, timeoutMs: 120_000 });
    if (out.code !== 0) log.warn('run log failed', r.id, out.stderr.trim().slice(0, 200));
    logs.set(r.id, out.code === 0 ? failedLogTail(out.stdout) || null : null);
  }
  const body = ciFixBody(failed, logs);
  if (plan.action === 'ask') askAboutCi(task, body, failed.map((c) => c.name).join(', '));
  else sendCiFix(task, body);
  store.changed();
}

function sendCiFix(task: Task, body: string) {
  task.ciFixAttempts = (task.ciFixAttempts ?? 0) + 1;
  task.ciFixTotal = (task.ciFixTotal ?? 0) + 1;
  store.event(t('ev.ciFixing', { id: task.workerId ?? '', title: task.title, n: task.ciFixAttempts, max: MAX_CI_FIXES }), { k: 'ci', ...evPr(task), n: task.ciFixAttempts, max: MAX_CI_FIXES });
  workers.sendReview(task, body, 'ci');
}

/** Open CI decisions per task, with the latest failure to send if the user says to keep fixing. */
const asking = new Map<string, { body: string; abort: AbortController }>();

function askAboutCi(task: Task, body: string, names: string) {
  const open = asking.get(task.id);
  if (open) { open.body = body; return; }
  const entry = { body, abort: new AbortController() };
  asking.set(task.id, entry);
  const retry = t('ci.retry');
  const leave = t('ci.leave');
  store.pushUpdate(`${task.id} "${task.title}" CI still fails after ${MAX_CI_FIXES} automatic fixes (${names}); asked the user whether to keep fixing`);
  const dec = createDecision({
    source: 'question', kind: 'ci', workerId: task.workerId, taskId: task.id,
    title: t('ci.capTitle', { n: MAX_CI_FIXES }), detail: names, code: null,
    options: [{ label: retry, description: t('ci.retryDesc', { n: MAX_CI_FIXES }) }, { label: leave, description: t('ci.leaveDesc') }],
    questionKey: null,
    reason: ciReason(t, { who: task.workerId ?? 'Worker', task, prNum: task.prUrl?.match(/\/pull\/(\d+)/)?.[1] ?? '?', fixes: MAX_CI_FIXES, names }),
  });
  awaitCiAnswer(task, entry, dec);
}

/**
 * The user's answer to the CI question: keep fixing (with what they typed, if anything), or leave it; the Dispatcher
 * hears what they wrote with that (T-0682). The labels are the card's, in the language it was asked in.
 */
function awaitCiAnswer(task: Task, entry: { body: string; abort: AbortController }, d: Decision) {
  const [retry, leave] = d.options.map((o) => o.label);
  waitFor(d.id, entry.abort.signal).then((ans) => {
    asking.delete(task.id);
    if (ans === leave) {
      if (d.say) store.pushUpdate(`${task.id} "${task.title}": the user answered the question about its failing CI with "${ans}". ${ownWords(d.say)}`);
      return;
    }
    if (task.prState !== 'OPEN') return;
    task.ciFixAttempts = 0;
    const words = ans === retry ? d.say : ans;
    sendCiFix(task, words ? `${entry.body}\n\nThe user says: ${words}` : entry.body);
  }, () => asking.delete(task.id));
}

/**
 * After a restart, wait again for a CI question left open, so its answer still keeps fixing (its failed runs are
 * marked handled and would not ask again). The failure logs went with the last run; the Worker reads them itself.
 * False when it no longer applies (the task or its open PR is gone), and it should be withdrawn.
 */
export function resumeCiQuestion(d: Decision): boolean {
  const task = d.taskId ? store.task(d.taskId) : null;
  if (d.kind !== 'ci' || !task?.prUrl || task.prState !== 'OPEN' || asking.has(task.id)) return false;
  const entry = { body: `Checks still fail on ${task.prUrl}: ${d.detail}. Read their logs with \`gh run view --log-failed\`.`, abort: new AbortController() };
  asking.set(task.id, entry);
  awaitCiAnswer(task, entry, d);
  return true;
}

async function checkOne(watch: PrWatch<Task>) {
  const task = watch.tasks[0];
  const p = parsePr(task.prUrl!);
  if (!p) return;
  const env = { ...ghEnv(), GH_HOST: p.host };
  const r = await run('gh', ['pr', 'view', task.prUrl!, '--json', 'state,headRefName,headRefOid,baseRefName,baseRefOid,mergeable,reviewDecision,statusCheckRollup,isCrossRepository,mergedAt'], { env, timeoutMs: 60_000 });
  if (r.code !== 0) {
    if (isRateLimited(r.stderr)) roundFailed = true;
    log.warn('pr view failed', task.prUrl, r.stderr.trim().slice(0, 200));
    return;
  }
  const j = JSON.parse(r.stdout) as {
    state: 'OPEN' | 'MERGED' | 'CLOSED'; headRefName: string; headRefOid?: string; baseRefName?: string; baseRefOid?: string;
    mergeable?: string; reviewDecision?: string; statusCheckRollup?: RollupItem[]; isCrossRepository?: boolean; mergedAt?: string | null;
  };
  // The PR it opened names its branch (T-0557): a report read before the app saw the Worker's own name for it, or a
  // restart, leaves the start name on record. Not a fork's branch, and only one the task made (its reflog in the
  // repository says so): a PR a report merely cited cannot hand the task a user's branch to clean up.
  if (task.kind === 'code' && j.headRefName && j.isCrossRepository !== true) adoptBranch(task, j.headRefName, 'its PR');
  if (j.state !== 'OPEN') return settleInTurn(watch, j.state, j.headRefName, j.mergedAt);
  const checks = parseChecks(j.statusCheckRollup);
  // Failed checks main fails the same way, and the merge policy's waiver (T-0424).
  const ready = await withMainCompare(env, p, j.baseRefName || 'main', checks, readiness(checks, j.mergeable, j.reviewDecision), task.id);
  for (const x of watch.tasks) {
    if (JSON.stringify(ready) === JSON.stringify(x.prChecks ?? null)) continue;
    x.prChecks = ready;
    store.changed();
  }
  // A Worker is already on it: this task, or a follow-up working on the same PR.
  if (task.status !== 'pr_open' || prBusy(watch.all)) return;
  // Its repository was removed, and its Worker with it: only the merge is still noticed.
  if (task.repo && !store.repo(task.repo)) return;
  // Comments and CI go to the task that opened the PR; it is told about anything a follow-up on the PR already handled.
  adoptSeen(task, watch.all);
  if (await sendComments(task)) return;
  // A conflict comes before CI: checks on a branch that cannot merge say little, and the merge starts them again.
  if (sendConflict(task, ready.conflicts, j.headRefOid ?? '', j.baseRefOid ?? '', j.baseRefName ?? '')) return;
  // CI waived by the user: its failures are not sent to fix.
  if (ready.waived) return;
  // A failure main has too is not the Worker's to fix: the repair task of main's red spell is (ciGate.checkMainRed).
  const mine = checks.filter((c) => !(ready.onMain ?? []).includes(c.name));
  await fixCi(task, env, mine, j.headRefOid ?? '');
}

/** Hand a conflict with the base to the Worker, once per pair of head and base commits. True when it was sent. */
function sendConflict(task: Task, conflicts: boolean, headSha: string, baseSha: string, base: string, requeue = false): boolean {
  if (!planConflictFix(task, conflicts, headSha, baseSha)) return false;
  store.event(t('ev.conflictFixing', { id: task.workerId ?? '', title: task.title }), { k: 'conflict', ...evPr(task) });
  workers.sendReview(task, conflictBody(base || 'main', false, checkedBy(task.repo), requeue) + (requeue ? `\n${REQUEUE}` : ''), 'conflict');
  store.changed();
  return true;
}

/** An event about a task's PR, which another task on the same PR may take on (shared/chatRecords.ts). */
const evPr = (x: Task) => ({ ...evAbout(x), pr: Number(x.prUrl && parsePr(x.prUrl)?.num) || undefined });

const firstLine = (text: string) => text.trim().split('\n')[0];

/** The line a hand-back to a Worker that asked for its merge ends with: the merge waits for it to ask again. */
const REQUEUE = 'The PR left the merge queue: once it is fixed and pushed, call request_merge again.';

/**
 * Merge the PR the way its repository allows (squash first), and only at the commit that was checked. Null, or why
 * not; false when `wanted` says no just before the merge (while gh read the repository, the PR was taken out of the
 * queue or its checks became too few).
 */
export async function mergeNow(url: string, env: NodeJS.ProcessEnv, p: NonNullable<ReturnType<typeof parsePr>>, headSha: string, wanted: () => boolean = () => true): Promise<string | null | false> {
  const repo = await run('gh', ['repo', 'view', `${p.host}/${p.owner}/${p.repo}`, '--json', 'squashMergeAllowed,mergeCommitAllowed,rebaseMergeAllowed'], { env, timeoutMs: 60_000 });
  let allowed: Parameters<typeof mergeMethod>[0] = null;
  try { if (repo.code === 0) allowed = JSON.parse(repo.stdout); } catch { /* squash */ }
  const method = mergeMethod(allowed);
  if (!wanted()) return false;
  const r = await run('gh', ['pr', 'merge', url, `--${method}`, ...(headSha ? ['--match-head-commit', headSha] : [])], { env, timeoutMs: 120_000 });
  if (r.code !== 0) return firstLine(r.stderr) || t('pr.err.merge');
  log.info('merged from the app', url, method);
  return null;
}

/** The PR is merged, as GitHub says now; null when it could not be read. */
async function prIsMerged(url: string, env: NodeJS.ProcessEnv): Promise<boolean | null> {
  const r = await run('gh', ['pr', 'view', url, '--json', 'state'], { env, timeoutMs: 60_000 });
  try { return r.code === 0 ? JSON.parse(r.stdout).state === 'MERGED' : null; } catch { return null; }
}

// ── The merge queue: the rules are in shared/mergeQueue.ts, and nothing about it is kept outside the saved state. ──

const queue = (): readonly MergeQueueEntry[] => store.data.mergeQueue ?? [];

function setQueue(next: readonly MergeQueueEntry[]) {
  if (next === queue()) return;
  store.data.mergeQueue = next.slice();
  store.changed();
  // A held PR's card asks nothing once the PR is back in line, taken out, merged or closed (T-0569).
  for (const id of staleHolds(store.data.decisions, next)) withdraw(id);
}

/** Put one entry in the place of the one it was made from, if that one is still in line. */
function putEntry(next: MergeQueueEntry) {
  const q = queue();
  const i = q.findIndex((e) => e.taskId === next.taskId && !e.left);
  if (i < 0 || q[i] === next) return;
  setQueue(q.map((e, n) => (n === i ? next : e)));
}

/**
 * "Merge" and "Merge N": the tasks' PRs join the merge queue, which merges them one
 * at a time. Only PRs that can be merged as the window last saw them; each is read again when its turn comes.
 */
export function queueMerge(taskIds: string[]) {
  const tasks = store.data.tasks;
  const asked = taskIds.map((id) => store.task(id)).filter((x): x is Task => !!x);
  // A local-only branch that left the queue, put back from its row (T-0522).
  const local = new Set(asked.filter((x) => !x.prUrl && !!x.branch && isLocalRepo(x.repo ? store.repo(x.repo) : null)));
  if (!asked.some((x) => x.prUrl || local.has(x))) throw new Error(t('pr.err.noPr'));
  const busy = busyPrs(tasks);
  const ready = asked.filter((x) => mayQueue(x, busy, local.has(x)));
  if (!ready.length) {
    void checkPrs({ full: true });
    throw new Error(t(asked.some((x) => x.prUrl) ? 'pr.err.notReady' : 'pr.err.branchNotReady'));
  }
  for (const x of ready) if (local.has(x)) queueRequest({ taskId: x.id, branch: x.branch!, repo: x.repo! }, 'user');
  setQueue(enqueue(queue(), tasks, ready.filter((x) => !local.has(x)).map((x) => x.id), nowIso()));
  void runMergeQueue();
}

/** request_merge (T-0522): the task's PR or local-only branch joins the queue. Its place in line, from 1. */
export function queueRequest(req: MergeRequest, by: 'worker' | 'user' = 'worker'): number {
  const r = requestEntry(queue(), req, nowIso(), by);
  setQueue(r.queue);
  void runMergeQueue();
  return r.pos;
}

/** The user wants a repository's checks (or everyone's) run anew: no pass of an earlier run stands for the next (T-0880). */
export function forgetChecks(repo: Parameters<typeof forgetPasses>[0]) {
  forgetPasses(repo);
  testForgetPasses();
  visualForgetPasses();
}

/** How many are in line now. */
export const queueLength = () => queue().filter((e) => !e.left).length;

/**
 * The queue's next state when PRs may have left in it: the chat and the Dispatcher hear of each one that did.
 */
function moveQueue(after: readonly MergeQueueEntry[]) {
  const before = queue();
  setQueue(after);
  for (const e of newlyLeft(before, after)) {
    const x = store.task(e.taskId);
    if (!x) continue;
    store.event(t('ev.queueLeft', { title: x.title, why: t(leftKey(e.left!.why)) }), { k: 'queueLeft', ...evPr(x), note: t(leftKey(e.left!.why)), why: e.left!.why });
    const repo = x.repo ? store.repo(x.repo) : null;
    const waits = !x.prUrl && isLocalRepo(repo) ? waitersNote(waitersOf(x.id), repo!.defaultBranch) : '';
    store.pushUpdate(`${leftNote({ ...x, branch: e.branch ?? null }, e.left!.why, e.left!.detail, unfinishedNote(e))}${waits ? ` ${waits}` : ''}`);
  }
}

/** The user takes a PR out of the queue, or clears the line of one that left. The PR itself is not touched. */
export function unqueueMerge(taskId: string) {
  const task = store.task(taskId);
  const repo = task?.repo ? store.repo(task.repo) : null;
  const waiting = queue().some((e) => e.taskId === taskId && !e.left) && isLocalRepo(repo) ? waitersOf(taskId) : [];
  setQueue(removeEntry(queue(), taskId));
  // What waits for that merge goes on waiting; the Dispatcher hears it, and how to start it without (T-0601).
  if (task && repo && waiting.length) store.pushUpdate(unqueuedNote(task, waiting, repo.defaultBranch));
  void runMergeQueue();
}

/** A PR leaves the queue: the user and the Dispatcher hear of it. */
function leaveQueue(task: Task, why: MergeQueueLeft, detail = '') {
  const before = queue();
  const after = leave(before, task.id, why, nowIso(), detail);
  moveQueue(after);
  notifyInfo(t('noti.queueLeft'), `${task.title}: ${t(leftKey(why))}`, undefined, task.id);
}

/**
 * The merge's checks did not finish (T-0674, shared/mergeRetry.ts): it is tried once more at its place in line; when that
 * try does not finish either, it leaves and a card asks the user. False: the step is about something else.
 */
function retryOrAsk(task: Task, cur: MergeQueueEntry, step: QueueStep, testKey: string, base: string): boolean {
  const stopped = unfinishedIn(step, cur, testResult(testKey), startedMs());
  if (!stopped) return false;
  const next = triedAgain(cur, nowIso());
  log.info(`merge queue: checks of ${task.id} did not finish (try ${next.unfinished}): ${unfinishedText(stopped)}`);
  // Run again, not read again.
  testForget(testKey);
  putEntry(next);
  if (!triesOver(next)) return true;
  leaveQueue(task, unfinishedWhy(step, cur.phase), unfinishedText(stopped));
  askStuck(task, next, stopped, base);
  return true;
}

/**
 * The answer on a held merge's card (T-0569, T-0674, rules in shared/mergeHold.ts): back in the queue, without the check
 * that could not run or with all of them, or to its Worker; none of it when words came with the answer (`back`, T-0682).
 * `heard`: the answer as the Dispatcher hears it.
 */
export function answerHoldCard(d: Decision, answer: string, back = false): { heard: string } {
  const hold = d.mergeHold!;
  const task = store.task(hold.taskId);
  const v = back ? 'words' : holdAnswer(hold, answer, d.options.map((o) => o.label), queue(), task);
  log.info('merge hold', `${hold.prUrl || hold.branch}: ${v}`);
  if (v === 'merge' || v === 'again') {
    setQueue(v === 'again' ? tryAgain(queue(), store.data.tasks, hold.taskId, nowIso()) : mergeAnyway(queue(), store.data.tasks, hold.taskId, nowIso(), hold.kind));
    void runMergeQueue();
  }
  if (v === 'worker' && task && hold.stopped) handBack(task, unfinishedBody(hold.stopped, { base: hold.base ?? 'main', local: !!hold.branch, by: checkedBy(task.repo) }));
  return { heard: holdHeard(answer, v, hold.kind) };
}

/**
 * One step for the PR at the front, from what GitHub says now. Null when the queue moved on (merged, or it left),
 * so the next PR has its turn at once; otherwise how long this one waits before it is read again (ms).
 */
async function stepQueue(entry: MergeQueueEntry): Promise<number | null> {
  if (entry.branch) return stepLocal(entry);
  const task = store.task(entry.taskId);
  const p = task?.prUrl ? parsePr(task.prUrl) : null;
  if (!task || !p) { moveQueue(removeEntry(queue(), entry.taskId)); return null; }
  const url = task.prUrl!;
  const env = { ...ghEnv(), GH_HOST: p.host };
  const view = await run('gh', ['pr', 'view', url, '--json', 'state,headRefName,headRefOid,baseRefName,baseRefOid,mergeable,reviewDecision,statusCheckRollup,files'], { env, timeoutMs: 60_000 });
  if (view.code !== 0) { log.warn('merge queue: pr view failed', url, view.stderr.trim().slice(0, 200)); return MERGE_QUEUE.tick; }
  const j = JSON.parse(view.stdout) as {
    state: 'OPEN' | 'MERGED' | 'CLOSED'; headRefName?: string; headRefOid?: string; baseRefName?: string; baseRefOid?: string;
    mergeable?: string; reviewDecision?: string; statusCheckRollup?: RollupItem[]; files?: { path: string }[];
  };
  const parsed = parseChecks(j.statusCheckRollup);
  const head = j.headRefOid ?? '';
  const base = j.baseRefName || 'main';
  // Only new failures stop it; ones main has too, and CI the merge policy waives, do not (T-0424).
  const checks = await withMainCompare(env, p, base, parsed, readiness(parsed, j.mergeable, j.reviewDecision), task.id);
  const names = parsed.map((c) => c.name);
  // How far the branch is behind its base: what the merge before this one changed.
  let behind: number | null = null;
  if (j.state === 'OPEN' && head) {
    const c = await run('gh', ['api', `repos/${p.owner}/${p.repo}/compare/${base}...${head}`, '--jq', '.behind_by'], { env, timeoutMs: 60_000 });
    const n = c.code === 0 && c.stdout.trim() ? Number(c.stdout.trim()) : NaN;
    if (Number.isInteger(n)) behind = n;
    else log.warn('merge queue: compare failed', url, c.stderr.trim().slice(0, 200));
  }
  // Taken out while gh ran: nothing is done to it.
  const found = queue().find((e) => e.taskId === entry.taskId && !e.left);
  if (!found) return null;
  // Its Worker's next turn began while gh ran: it keeps its place and the next one goes first (T-0537).
  const turn = turnOn(found, store.data.tasks);
  if (turn === 'held') return null;
  const busy = turn === 'busy';
  // Its screens on the base, before it merges (T-0427).
  const files = (j.files ?? []).map((f) => f.path);
  const repo = task.repo ? store.repo(task.repo) ?? null : null;
  // Without the tests, the e2e files and the screen comparison while the merge policy is build only (T-0659).
  const build = buildOnly(task.repo);
  const mode = runMode(found, build);
  const visual = j.state === 'OPEN' && !build ? visualFacts(repo, url, head, files) : null;
  // The repository's tests and build on that head (T-0522).
  const testKey = prTestKey(url, head, mode);
  const ran = j.state === 'OPEN' && head ? testFacts(repo, testKey, mode) : null;
  const tests = ran && { ...ran, buildOnly: build };
  // What will run is on the entry from its first read, so the sidebar's steps are right (T-0839).
  const cur = withPlan(found, { screens: !build && !found.noVisual && visualPlanned(repo, url, head, files), runs: !ran ? 'none' : build ? 'build' : undefined, reused: { tests: reusedTests(testKey), screens: !!visual && !!visualReused(url, head) } });
  const step = nextStep(cur, { state: j.state, headSha: head, behind, mergeable: j.mergeable ?? 'UNKNOWN', checks, names, busy, visual, tests }, Date.now());
  if (retryOrAsk(task, cur, step, testKey, base)) return null;
  // The task the PR watch hands a conflict to, so the same conflict is not sent a second time by it.
  const conflict = () => {
    const first = prsToWatch(ownPrTasks()).find((w) => w.url.toLowerCase() === url.toLowerCase())?.tasks[0] ?? task;
    sendConflict(first, true, head, j.baseRefOid ?? '', base, !!cur.requested);
  };
  switch (step.do) {
    case 'done':
      // Merged by the queue, and the app stopped before it noted that.
      recordUntested(cur, { ...task, prState: 'MERGED' });
      setQueue(merged(queue(), task.id));
      void checkPrs();
      return null;
    case 'gone': moveQueue(removeEntry(queue(), task.id)); void checkPrs(); return null;
    case 'wait': {
      const next = inPhase(cur, waitPhase(step.phase, testKey), nowIso());
      putEntry(next);
      return tickAfter(next, j.mergeable ?? 'UNKNOWN', Date.now());
    }
    case 'update': {
      const r = await run('gh', ['api', '-X', 'PUT', `repos/${p.owner}/${p.repo}/pulls/${p.num}/update-branch`, '-f', `expected_head_sha=${head}`], { env, timeoutMs: 120_000 });
      if (r.code === 0) {
        const next = updating(cur, { headSha: head, checks, names }, nowIso());
        putEntry(next);
        return tickAfter(next, 'MERGEABLE', Date.now());
      }
      // GitHub had not worked out the conflict yet when the PR was read, and found it on the merge.
      if (/conflict/i.test(`${r.stderr}\n${r.stdout}`)) { leaveQueue(task, 'conflict'); conflict(); } else {
        // Not a conflict (the head moved under the request, a short outage): tried again at the next read, a few times.
        const again = updateRefused(cur);
        log.warn('merge queue: update refused', url, firstLine(r.stderr).slice(0, 200));
        if (again) { putEntry(again); return MERGE_QUEUE.tick; }
        leaveQueue(task, 'updateFailed', firstLine(r.stderr).slice(0, 200));
      }
      void checkPrs({ full: true });
      return null;
    }
    case 'test': {
      putEntry(inPhase(cur, testPhase(build), nowIso()));
      startPrTests(repo!, { url, head, num: Number(p.num), base, mode }, () => void runMergeQueue());
      return MERGE_QUEUE.tick;
    }
    case 'visual': {
      putEntry(inPhase(cur, 'visual', nowIso()));
      startVisual(repo!, { url, head, base, num: Number(p.num), files }, () => void runMergeQueue());
      return MERGE_QUEUE.tick;
    }
    case 'merge': {
      const into = !!repo && base === repo.defaultBranch;
      // Says that it merges on its build alone, so that is noted whatever happens before the entry goes (T-0675).
      const going = { ...inPhase(cur, 'merging', nowIso()), untestedFrom: into && build ? j.baseRefOid ?? '' : undefined };
      putEntry(going);
      // Not on its build alone when the policy was set back to full meanwhile: it is looked at again, with its tests.
      const err = await mergeNow(url, env, p, head, () => queue().some((e) => e.taskId === task.id && !e.left) && (!build || buildOnly(task.repo)));
      if (err === false) return null;
      if (err) { leaveQueue(task, 'mergeFailed', err.slice(0, 200)); testForget(testKey); visualForget(url, head); return null; }
      // Merged for certain: where the branch has GitHub's own merge queue, gh says yes when the PR only joined it.
      const landed = into && await prIsMerged(url, env);
      // Not known: it stays, and is read again.
      if (landed === null && build) return MERGE_QUEUE.tick;
      // Noted before the entry goes, which held the full run back (T-0675).
      if (landed) recordUntested(going, { ...task, prState: 'MERGED' });
      setQueue(merged(queue(), task.id));
      // The repository's after-merge script (T-0580): only for a merge the queue made itself, into the default branch.
      if (landed) afterMerge.onMerge({ repo: repo!.name, task: task.id, pr: url, key: mergeKey({ pr: url, task: task.id }) });
      // Said only of a merge that succeeded (T-0569): it was not compared, or it has screens with no baseline yet.
      const note = mergedNote(task, { buildOnly: build, noVisual: !!cur.noVisual, noE2e: !!cur.noE2e, fresh: cur.noVisual ? [] : visualFresh(url, head) });
      if (note) store.pushUpdate(note);
      // Read it at once, whenever the last round was: the task shows as merged now, not at the next round.
      void checkPrs();
      return null;
    }
    case 'leave': {
      const tested = ['tests', 'testsError', 'e2eError', 'build', 'buildError'].includes(step.why) ? testResult(testKey) : null;
      const notCompared = step.why === 'visualError' ? visualError(url, head) ?? '' : '';
      leaveQueue(task, step.why, step.why === 'visual' ? visualOutside(url, head).join(', ') : step.why === 'visualError' ? notCompared : leftDetail(tested));
      // Put back, it is compared again (on the base it has then).
      if (step.why === 'visual' || step.why === 'visualError') visualForget(url, head);
      if (step.why === 'visualError') askHold(task, notCompared);
      // The e2e files of what it changes could not be run (T-0570): the same card, about them.
      if (step.why === 'e2eError') askHold(task, leftDetail(tested), 'e2e');
      if (step.why === 'conflict') conflict();
      if (tested) {
        handBack(task, handBackBody(tested, { base, local: false, by: checkedBy(task.repo) }));
        tellKept(task, tested);
      }
      // Put back, it is looked at again: a pass comes from what is kept of the same content (T-0880).
      testForget(testKey);
      // The PR is read in full at once: the task shows what stopped it, and failed checks go to the Worker by the
      // usual way, with their logs.
      void checkPrs({ full: true });
      return null;
    }
  }
}

/** The tests of that run were not run, as the same content had passed (T-0880). */
const reusedTests = (testKey: string) => { const r = testResult(testKey); return r?.state === 'pass' && !!r.reused; };

/** The phase of a wait: in line while the checks are on another commit (T-0675), so a restart then is no try of its own. */
const waitPhase = (phase: MergeQueueEntry['phase'], testKey: string) => ((phase === 'testing' || phase === 'building') && !checksOn(testKey) ? 'waiting' : phase);

/** Hand the queue's verdict back to the task's Worker as a follow-up (T-0522), when it is one for it; the chat hears of it. */
function handBack(task: Task, body: string | null, conflict = false) {
  if (!body) return;
  store.event(t('ev.queueFixing', { id: task.workerId ?? '', title: task.title }), { k: 'conflict', ...evPr(task) });
  workers.sendReview(task, body, 'queue', 0, conflict);
  store.changed();
}

/** A failure the Worker is not sent, for its dependencies: the Dispatcher gets the output (T-0659). */
function tellKept(task: Task, r: ReturnType<typeof testResult>) {
  const kept = keptOutput(task, r);
  if (kept) store.pushUpdate(kept);
}

/**
 * One step for a local-only repository's branch at the front (T-0522): squashed onto the default branch and tested in
 * a scratch worktree, then the default branch moves to that commit. Null when the queue moved on.
 */
async function stepLocal(entry: MergeQueueEntry): Promise<number | null> {
  const task = store.task(entry.taskId);
  const repo = task?.repo ? store.repo(task.repo) ?? null : null;
  if (!task || !repo || !isLocalRepo(repo) || !entry.branch) { moveQueue(removeEntry(queue(), entry.taskId)); return null; }
  const branch = entry.branch;
  const base = repo.defaultBranch;
  const git = (args: string[]) => run('git', args, { cwd: repo.path, timeoutMs: 120_000 });
  const sha = (await git(['rev-parse', '--verify', '-q', `refs/heads/${branch}`])).stdout.trim();
  const baseSha = (await git(['rev-parse', '--verify', '-q', `refs/heads/${base}`])).stdout.trim();
  const found = queue().find((e) => e.taskId === entry.taskId && !e.left);
  if (!found) return null;
  // The app stopped while it moved the default branch, or before it recorded the move (T-0543): the squash commit is
  // on the default branch (recorded), or what the stopped git left is put back and the branch is tested again.
  if (!task.mergeCommit && baseSha && (found.moving || found.phase === 'merging')) {
    const r = recoverStep(found, startedMs(), Date.now());
    if (r === 'wait') return MERGE_QUEUE.tick;
    const latest = await git(['log', '--first-parent', `--max-count=${RECOVER_LOG}`, `--format=${RECOVER_FORMAT}`, `refs/heads/${base}`, '--']);
    const done = queueCommitOf(latest.stdout, task.id, task.createdAt);
    if (done) {
      log.info('merge queue: merge found after a restart', repo.name, branch, done.commit);
      // One an app before this news made (T-0641) stays quiet.
      const build = !!found.moving?.buildOnly;
      recordUntested({ ...found, phase: 'merging' }, { ...task, mergeCommit: done.commit });
      localMerged(task, done.commit, madeSince(done.at, store.data.mergeNewsFrom), build);
      return null;
    }
    if (r === 'recover' && found.moving) {
      const undo = await undoMove(repo, { base, moving: found.moving });
      log.info('merge queue: cut local merge looked into', repo.name, branch, ...undo.done, undo.failed ?? '');
      putEntry(recovered(found, nowIso()));
      // The checkout is left half-merged: the user hears of it now, not after the tests ran again.
      if (undo.failed) leaveQueue(task, 'mergeFailed', undo.failed);
      return null;
    }
  }
  if (!sha || !baseSha) { leaveQueue(task, 'mergeFailed', !sha ? `${branch} not found` : `${base} not found`); return null; }
  const count = await git(['rev-list', '--count', `${baseSha}..${sha}`, '--']);
  const ahead = count.code === 0 && /^\d+$/.test(count.stdout.trim()) ? Number(count.stdout.trim()) : null;
  const inLine = queue().find((e) => e.taskId === entry.taskId && !e.left);
  if (!inLine) return null;
  const turn = turnOn(inLine, store.data.tasks);
  if (turn === 'held') return null;
  const busy = turn === 'busy';
  // Read with nothing awaited before the step below: a policy just set holds for this very step (T-0659).
  const build = buildOnly(repo.name);
  const mode = runMode(inLine, build);
  const key = localTestKey(repo.name, branch, sha, baseSha, mode);
  const cur = withPlan(inLine, { runs: build ? 'build' : undefined, reused: { tests: reusedTests(key) } });
  const ran = testResult(key);
  const step = localStep({ merged: !!task.mergeCommit || ahead === 0, busy, tests: { ...runFacts(key), buildOnly: build, detail: ran?.state === 'error' ? ran.detail : undefined } });
  if (retryOrAsk(task, cur, step, key, base)) return null;
  switch (step.do) {
    case 'done':
      // Its merge was recorded from the default branch (localMerges.ts) after the app stopped in the middle of it.
      recordUntested(cur, task);
      setQueue(merged(queue(), task.id));
      testForget(key);
      // Merged already was told then; a branch with nothing left to merge is told now, as what it is (T-0601).
      if (!task.mergeCommit) {
        store.event(t('ev.queueNothing', { title: task.title }), { k: 'queueLeft', ...evAbout(task), note: t('ev.queueNothingNote'), why: 'nothing' });
        store.pushUpdate(`${task.id} "${task.title}" left the merge queue: there is nothing to merge, the changes of ${branch} are on ${base} of ${repo.name} already.`);
        store.changed();
      }
      workers.followUp(task);
      return null;
    case 'test': {
      putEntry(inPhase(cur, testPhase(build), nowIso()));
      const subjects = (await git(['log', '--reverse', '--format=* %s', `${baseSha}..${sha}`, '--'])).stdout.trim();
      const own = (await git(['log', '--first-parent', '--no-merges', '--reverse', `--format=${SUBJECT_FORMAT}`, `${baseSha}..${sha}`, '--'])).stdout;
      const message = squashMessage({ title: squashTitle(own, task.title, mergedBefore(task, store.data.tasks)), subjects, taskId: task.id });
      startLocalTests(repo, { branch, sha, base, baseSha, message, mode }, () => void runMergeQueue());
      return MERGE_QUEUE.tick;
    }
    case 'wait': putEntry(inPhase(cur, waitPhase(step.phase, key), nowIso())); return MERGE_QUEUE.tick;
    case 'merge': {
      const r = testResult(key);
      const commit = r?.state === 'pass' ? r.commit : undefined;
      if (!commit) { leaveQueue(task, 'mergeFailed', 'no commit to merge'); return null; }
      const going = movingEntry(cur, commit, nowIso(), build);
      putEntry(going);
      // On disk before git moves anything, so an app stopped in the middle knows what it was doing (T-0543).
      if (!flushNow() && !store.readOnly) return MERGE_QUEUE.tick;
      const moved = await moveDefault(repo, { base, baseSha, commit });
      putEntry({ ...going, moving: null });
      testForget(key);
      if (moved === 'moved') {
        // The default branch moved meanwhile: squashed and tested again on its new tip, a few times at most.
        const updates = (cur.updates ?? 0) + 1;
        if (updates > MERGE_QUEUE.maxUpdates) { leaveQueue(task, 'baseMoved'); return null; }
        putEntry({ ...cur, phase: 'waiting', since: nowIso(), updates });
        return null;
      }
      if (moved) { leaveQueue(task, 'mergeFailed', moved); return null; }
      log.info('merged from the queue', repo.name, branch, commit);
      // Noted before the entry goes, which held the full run back (T-0675).
      recordUntested(going, { ...task, mergeCommit: commit });
      localMerged(task, commit, true, build);
      // The after-merge script (T-0580): for the merge made here, not for one found after a restart (above).
      if (base === repo.defaultBranch) afterMerge.onMerge({ repo: repo.name, task: task.id, key: mergeKey({ task: task.id, commit }) });
      return null;
    }
    case 'leave': {
      const r = testResult(key);
      leaveQueue(task, step.why, leftDetail(r));
      handBack(task, handBackBody(r, { base, local: true, by: checkedBy(task.repo) }), r?.state === 'conflict');
      tellKept(task, r);
      testForget(key);
      return null;
    }
    default: return null;
  }
}

/** The queue merged a local-only branch as `commit`: recorded once, its entry goes, and what follows a merge happens. */
function localMerged(task: Task, commit: string, news: boolean, build: boolean) {
  // Found on the default branch by checkLocalMerges while git was still at work: recorded and told there.
  const fresh = markLocalMerge(task, commit, nowIso(), nowIso());
  setQueue(merged(queue(), task.id));
  onTaskMerged({ tasks: [task], how: { by: 'queue', commit }, news: news && fresh && !commitTold(store.data.tasks, [task], commit) });
  const note = news ? mergedNote(task, { buildOnly: build }) : null;
  if (note) store.pushUpdate(note);
}

let queueRunning = false;
let queueAgain = false;
let queueTimer: NodeJS.Timeout | null = null;

/**
 * Work through the merge queue: one PR after another until the one at the front has to wait, then again after
 * MERGE_QUEUE.tick. One run at a time; a call during a run makes one more follow it.
 */
export async function runMergeQueue(): Promise<void> {
  // A run with tests that the merge policy leaves out now does not hold the queue (T-0659).
  endFullRun(buildOnly);
  if (queueRunning) { queueAgain = true; return; }
  if (!queue().length) return;
  queueRunning = true;
  if (queueTimer) { clearTimeout(queueTimer); queueTimer = null; }
  let wait: number = MERGE_QUEUE.tick;
  try {
    for (;;) {
      const kept = prune(queue(), store.data.tasks);
      // One seen as merged before its step noted it (after a restart, or while GitHub could not be read).
      for (const e of queue()) if (!kept.includes(e)) { const x = store.task(e.taskId); if (x) recordUntested(e, x); }
      moveQueue(kept);
      setQueue(releaseHeld(queue(), store.data.tasks, nowIso()));
      const head = headEntry(queue(), store.data.tasks);
      const ms = head ? await stepQueue(head) : MERGE_QUEUE.tick;
      if (ms !== null) { wait = ms; break; }
    }
  } catch (e) {
    log.warn('merge queue', (e as Error).message);
  } finally {
    queueRunning = false;
    if (queueAgain) { queueAgain = false; void runMergeQueue(); } else if (started && headEntry(queue())) {
      queueTimer = setTimeout(() => { queueTimer = null; void runMergeQueue(); }, wait);
      queueTimer.unref();
    }
  }
}

/** Branch cleanups put off while the Worker was in a turn in that worktree; each PR round tries them again. */
type LaterCleanup = { repo: string; worktree: string; branch: string; workerId: string; taskId: string; merged: boolean; tip: string | null };
const cleanupLater: LaterCleanup[] = [];

export async function cleanUpLeft() {
  for (const c of cleanupLater.splice(0)) {
    const repo = store.repo(c.repo);
    if (!repo) continue;
    if (store.worker(c.workerId) && workers.inUse(c.workerId)) { cleanupLater.push(c); continue; }
    // The worktree may have gone meanwhile (the Worker archived): then only the branch is cleaned up.
    const worktree = fs.existsSync(c.worktree) ? c.worktree : null;
    // The turn went on with the branch after the PR ended (a review fix pushed too late): kept, and the user hears.
    const since = await workSince(repo.path, worktree, c.branch, c.tip);
    if (keepAfterSettle(since)) { keptAfterSettle(c, since); continue; }
    await cleanupBranch(repo, worktree, c.branch).catch((e) => log.warn('cleanup', e));
  }
}

function keptAfterSettle(c: LaterCleanup, since: { commits: number | null; dirty: boolean }) {
  const task = store.task(c.taskId);
  const title = task?.title ?? c.taskId;
  const text = t(c.merged ? 'ev.keptAfterMerge' : 'ev.keptAfterClose', { id: c.workerId, title, branch: c.branch });
  log.warn('branch kept after its PR ended', c.branch, JSON.stringify(since));
  store.event(text, { k: 'kept', task: c.taskId, worker: c.workerId, title, n: since.commits ?? 0, alt: !since.commits && since.dirty });
  if (store.worker(c.workerId)) store.log(c.workerId, 'event', text);
  const what = since.commits === null ? 'changes' : `${since.commits} commit(s)${since.dirty ? ' and uncommitted changes' : ''}`;
  store.pushUpdate(`${c.workerId} added ${since.commits === 0 ? 'uncommitted changes' : what} to ${c.branch} after the PR of ${c.taskId} was ${c.merged ? 'merged' : 'closed'}. That work is not in the PR, so the branch was kept, not deleted.`);
}

/** Cleanups still put off (for tests). */
export const pendingCleanups = () => cleanupLater.map((c) => c.branch);

let running = false;
/** A round was asked for while one was under way: it may have read a PR before the change, so one more follows. */
let again = false;
let lastRun = 0;
/** When the last full round (CI, conflicts, comments) ran, and whether one was asked for. */
let lastFull = 0;
let fullAsked = false;
/** Rounds in a row that failed (the state query failed, or GitHub limited the calls): the next ones wait longer. */
let failures = 0;
let roundFailed = false;
/** Rounds in a row each PR a report names could not be read (shared/taskPrs.ts nextMisses); not saved. */
let extraMisses = new Map<string, number>();
/** Rounds in a row that failed, for tests. */
export const roundFailures = () => failures;
let timer: NodeJS.Timeout | null = null;
/** When the timer is due (ms since epoch). */
let dueAt = 0;
let started = false;
/** Callers waiting for the round in progress (and the one it asked for) to end. */
const roundWaiters: (() => void)[] = [];

/**
 * The state of every watched PR, in one call per host. A PR missing from the map is unknown: its host's call
 * failed, or the answer had no state for it (deleted, no access, or a URL the query skips). `failed` is set when a
 * call for one of the `counted` PRs failed, or GitHub limited the calls: a host only other PRs a report names are on
 * (one not signed in to) does not slow the rounds down.
 */
async function readStates(urls: string[], counted: ReadonlySet<string>): Promise<{ states: Map<string, PrState>; failed: boolean }> {
  const states = new Map<string, PrState>();
  let failed = false;
  for (const q of prStateQueries(urls)) {
    const r = await run('gh', ['api', 'graphql', '-f', `query=${q.query}`], { env: { ...ghEnv(), GH_HOST: q.host }, timeoutMs: 60_000 });
    // A PR that is gone makes gh exit 1 while the others are still in the answer.
    const got = readPrStates(r.stdout, q.keys);
    if (!got) {
      if ([...q.keys.values()].some((u) => counted.has(u))) failed = true;
      log.warn('pr states failed', q.host, r.stderr.trim().slice(0, 200));
      continue;
    }
    if (isRateLimited(r.stderr)) failed = true;
    for (const [url, s] of got) states.set(url, s);
  }
  return { states, failed };
}

/**
 * One round. Every round reads all watched PRs' states in one call and settles the merged and closed ones at once.
 * A full round (asked for, or every PR_POLL.full) also reads CI, conflicts and review comments of the open ones,
 * a few PRs at a time, and checks the PRs the state call could not read (only then: not one call per PR every round).
 */
export async function checkPrs(opts: { full?: boolean } = {}): Promise<void> {
  if (opts.full) fullAsked = true;
  if (running) { again = true; return; }
  running = true;
  lastRun = Date.now();
  roundFailed = false;
  try {
    await cleanUpLeft();
    // A waiver that ended, or one set since, is on the PR checks before anything reads them.
    applyWaivers();
    // While a Worker is fixing review comments the task is "running"; still notice a merge.
    const watches = prsToWatch(ownPrTasks());
    const full = isFullRound(Date.now(), lastFull, fullAsked);
    fullAsked = false;
    if (full) lastFull = Date.now();
    // The other PRs reports name (item 2A of T-0261) are read in the same call, for their chips.
    const named = extraPrs(store.data.tasks, store.data.repos);
    const extras = extrasToAsk(named, extraMisses, full);
    const urls = [...watches.map((x) => x.url), ...extras];
    const { states, failed } = urls.length ? await readStates(urls, new Set(watches.map((x) => x.url))) : { states: new Map<string, PrState>(), failed: false };
    const read = new Map(extras.flatMap((k): [string, PrSt][] => { const s = states.get(k); return s ? [[k, s.state]] : []; }));
    extraMisses = nextMisses(extraMisses, named, extras, new Set(read.keys()));
    if (read.size && keepPrStates(store.data.tasks, read)) store.changed();
    if (failed) roundFailed = true;
    const rest: PrWatch<Task>[] = [];
    for (const watch of watches) {
      const s = states.get(watch.url);
      if (s && s.state !== 'OPEN') {
        try { await settleInTurn(watch, s.state, s.headRefName, s.mergedAt); } catch (e) { log.warn('pr settle', watch.url, (e as Error).message); }
      } else if (full) rest.push(watch);
    }
    await eachLimited(rest, PR_POLL.parallel, async (watch) => {
      try { await checkOne(watch); } catch (e) { log.warn('pr check', watch.url, (e as Error).message); }
    });
    if (full) await checkMainsRed(watches);
    // Local-only repositories have no PR: their merges are read from git (T-0514), at most once a minute.
    await checkLocalMerges().catch((e) => log.warn('local merges', (e as Error).message));
    workers.recheckLocalWaits();
  } catch (e) {
    // Not thrown on: callers fire and forget, and the round still counts as failed for the backoff.
    roundFailed = true;
    log.warn('pr round', (e as Error).message);
  } finally {
    running = false;
    failures = roundFailed ? failures + 1 : 0;
    if (again) { again = false; void checkPrs(); } else {
      for (const done of roundWaiters.splice(0)) done();
      schedule();
      // The queue reads its PR after every round too: a merge or a push the round saw may be its next step.
      void runMergeQueue();
    }
  }
}

/**
 * Main's CI of each repository with an open PR the app watches: red, it is offered for repair once per red spell
 * (ciGate.ts). One read of main's runs per repository, at most every few minutes.
 */
async function checkMainsRed(watches: PrWatch<Task>[]) {
  const seen = new Set<string>();
  for (const w of watches) {
    const task = w.tasks[0];
    const repo = task.repo ? store.repo(task.repo) : null;
    const p = parsePr(w.url);
    if (!repo || !p || seen.has(repo.name)) continue;
    seen.add(repo.name);
    try { await checkMainRed({ ...ghEnv(), GH_HOST: p.host }, p, repo.defaultBranch || 'main', repo.name); } catch (e) { log.warn('main ci', repo.name, (e as Error).message); }
  }
}

/** Set the next round: soon while a PR is watched, slowly otherwise, later after failures. */
function schedule() {
  if (!started) return;
  if (timer) clearTimeout(timer);
  const ms = nextPollDelay(prsToWatch(ownPrTasks()).length > 0, failures);
  dueAt = Date.now() + ms;
  timer = setTimeout(() => { timer = null; void checkPrs(); }, ms);
  timer.unref();
}

/** Check at once when the window comes back to the front, at most every PR_POLL.focus. */
export function checkPrsSoon() {
  if (Date.now() - lastRun > PR_POLL.focus) void checkPrs();
}

/** "Check PRs now": a full round at once, whenever the last one was. Resolves (true) once that round is over. */
export function checkPrsNow(): Promise<boolean> {
  // Clicked again right after a full round: that one is still news enough, and each full round costs calls per PR.
  if (!running && Date.now() - lastFull < PR_POLL.focus) return Promise.resolve(true);
  return new Promise((done) => {
    roundWaiters.push(() => done(true));
    void checkPrs({ full: true });
  });
}

/**
 * On every state change: a PR to watch appeared while the slow timer runs, so the next round comes at the fast
 * pace instead. A timer already due sooner is left alone (changes come often; resetting it would put it off).
 */
export function prWatchChanged() {
  if (running || !timer || failures) return;
  if (dueAt - Date.now() > PR_POLL.fast && prsToWatch(ownPrTasks()).length) schedule();
}

/** How often the automations' GitHub events are read. */
const AUTO_POLL = 3 * 60_000;
let autoTimer: NodeJS.Timeout | null = null;
let autoRunning: Promise<void> | null = null;
/** Asked for while a read was under way (an automation added): one more read follows it, so the new watch takes note now. */
let autoAgain = false;
/** The signed-in user's login on each host: a PR comment of their own sets nothing off (T-0341). Read again after
 * LOGIN_TTL, so a `gh auth switch` is picked up. */
const logins = new Map<string, { login: string; at: number }>();
const LOGIN_TTL = 15 * 60_000;

async function loginOn(host: string): Promise<string> {
  const known = logins.get(host);
  if (known && Date.now() - known.at < LOGIN_TTL) return known.login;
  const r = await run('gh', ['api', 'user', '--jq', '.login', '--hostname', host], { env: { ...ghEnv(), GH_HOST: host }, timeoutMs: 30_000 });
  const login = r.code === 0 ? r.stdout.trim() : '';
  if (login) logins.set(host, { login, at: Date.now() });
  else logins.delete(host);
  return login;
}

/**
 * The automations' GitHub events (spec 9A): failed CI runs, opened PRs, reviews asked of the user, labelled issues, and
 * (T-0341) PR comments, PRs in conflict and security alerts,
 * read once per repository and kind for the automations switched on. What is new since the last look is handed to
 * automations.onEvent, oldest first; the first look only takes note. Merges come from the PR watch (settle).
 */
export function pollAutomationEvents(): Promise<void> {
  if (autoRunning) { autoAgain = true; return autoRunning; }
  autoRunning = (async () => {
    const repos = store.data.repos.filter((r) => !r.local && ghRepoRef(r.url));
    const watches = eventWatches(automations.list(), repos.map((r) => r.name));
    const seen = (store.data.autoSeen ??= {});
    const floors = (store.data.autoFloor ??= {});
    const keys = new Set(watches.map(watchKey));
    for (const kept of [seen, floors]) for (const k of Object.keys(kept)) if (!keys.has(k)) delete kept[k];
    for (const w of watches) {
      const repo = store.repo(w.repo)!;
      const ref = await ghTarget(repo).catch((e) => { log.warn('automation events', watchKey(w), (e as Error).message); return null; });
      if (!ref) continue;
      const r = await run('gh', watchArgs(w, ref.host, ref.slug), { env: { ...ghEnv(), GH_HOST: ref.host }, timeoutMs: 60_000 });
      if (r.code !== 0) { log.warn('automation events', watchKey(w), r.stderr.trim().slice(0, 200)); continue; }
      const key = watchKey(w);
      const me = needsLogin(w) ? await loginOn(ref.host) : '';
      // Not known, the user's own comments (and their Workers', posted as them) would set the bot off: read again next time.
      if (needsLogin(w) && !me) { log.warn('automation events', watchKey(w), 'no gh login'); continue; }
      const { fresh, seen: next } = freshEvents(seen[key] && { ids: seen[key], floor: floors[key] }, parseEvents(w, r.stdout, appsPr(store.data.tasks, repo), me));
      seen[key] = next.ids;
      floors[key] = next.floor;
      store.changed();
      for (const ev of fresh.reverse()) automations.onEvent(ev);
    }
  })().catch((e) => log.warn('automation events', (e as Error).message)).finally(() => { autoRunning = null; if (autoAgain) { autoAgain = false; void pollAutomationEvents(); } });
  return autoRunning;
}

export function startPrMonitor() {
  started = true;
  startMergeNews();
  autoTimer ??= setInterval(() => void pollAutomationEvents(), AUTO_POLL);
  autoTimer.unref();
  dueAt = Date.now() + 20_000;
  timer = setTimeout(() => { timer = null; void checkPrs({ full: true }); }, 20_000);
  timer.unref();
  // A queue that was at work when the app quit goes on from what GitHub says now.
  void runMergeQueue();
}
