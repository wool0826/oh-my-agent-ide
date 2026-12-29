// Making a task and handing it to a Worker, for the Dispatcher's tools and the window's buttons: create, revert,
// and the chat line that says where it went (split from dispatcher.ts, T-0588).

import { cleanPermit } from '../../../shared/ollamaPermit';
import { cachedModels } from '../../models';
import { plansFirst, providerOf } from '../../../shared/models';
import { cleanArea, cleanTopic } from '../../../shared/today';
import { cleanScope, type TaskScope } from '../../../shared/requestScope';
import { workers, modelLabel } from '../workers';
import { branchLeft } from '../workers/localChain';
import { accounts } from '../../accounts';
import { store } from '../../store';
import { automations } from '../../automations';
import { bots } from '../../bots';
import { botWatch } from '../../botWatch';
import { botTaskModel } from '../../../shared/bots';
import { joinLoop, pickedLate } from '../../../shared/loops';
import { lastBuilder, withBuilderRules } from '../../../shared/botBuild';
import { busyWith } from '../../../shared/currentTask';
import { revertFacts } from '../../revert';
import { revertPrompt, revertRefusal, revertTitle } from '../../../shared/revert';
import { claudeTaskModel, loadSettings } from '../../settings';
import { t } from '../../i18n';
import { nowIso, oneLine } from '../../util';
import { ACTIVE } from '../../../shared/taskStatus';
import { requestFor } from '../../../shared/requests';
import { type Effort, type Task, type TaskRequest, type Worker } from '../../../shared/types';
import { taskEffort } from '../../../shared/taskEffort';
import { clampBudget } from '../../../shared/budget';
import { isQueued } from '../../../shared/queue';
import { needsLook } from '../../../shared/localChain';
import { isLocalRepo } from '../../../shared/localRepo';
import { firstMarks } from '../../../shared/retro';
import { slotsUsed, waitsForSlot } from '../../../shared/slots';
import { isUsageHeld } from '../../../shared/usageHold';
import { findOverlaps, promptPaths } from '../../../shared/overlap';
import { describePick, lateBind, pickWorker, rerunWorker } from '../../../shared/routing';
import { knownModel, pinAccount } from '../../../shared/accountPin';
import { cleanRepoSkills, taskSkills } from '../../../shared/skills';
import { listSkills, repoSkills, skillKnown } from '../../skills';
import { clock } from './lines';

/**
 * The chat line for a new task: started, waiting for a merge, or waiting for a free slot, on its Worker; or waiting
 * without one (shared/routing.ts lateBind), which gets one when it starts.
 */
export function assignedEvent(task: Task, w: Worker | null, continuing: boolean) {
  if (!w) {
    if (task.held) return task.status === 'blocked' ? t('ev.queuedHeldAfter', { title: task.title, dep: task.afterTaskId ?? '' }) : t('ev.queuedHeld', { title: task.title });
    if (task.status === 'blocked') return t('ev.queuedAfter', { title: task.title, dep: task.afterTaskId ?? '' });
    if (isUsageHeld(task)) return t('ev.queuedNear', { title: task.title, time: clock(task.usageHold!) });
    if (waitsForSlot(task)) return t('ev.queuedSlot', { title: task.title, n: slotsUsed(store.data.tasks), max: loadSettings().maxWorkers });
    return t('ev.queuedLimit', { title: task.title });
  }
  if (task.status === 'blocked') return t('ev.assignedAfter', { id: w.id, title: task.title, dep: task.afterTaskId ?? '' });
  if (isUsageHeld(task)) return t('ev.assignedNear', { id: w.id, title: task.title, time: clock(task.usageHold!) });
  if (waitsForSlot(task)) return t('ev.assignedSlot', { id: w.id, title: task.title, n: slotsUsed(store.data.tasks), max: loadSettings().maxWorkers });
  return t(continuing ? 'ev.assignedCont' : 'ev.assigned', { id: w.id, title: task.title });
}

/** Create a task and hand it to a Worker. Used by the Dispatcher tool and by UI buttons. */
export async function createTask(a: { title: string; prompt: string; kind: 'code' | 'other'; repo?: string; worker_id?: string; new_worker?: boolean; model?: 'opus' | 'fable'; model_id?: string; account?: string; compare?: Task['compare']; after_task_id?: string; effort?: Effort; by_kind?: boolean; plan_first?: boolean; rerun_of?: string; loop_turn?: string | null; loop_id?: string; turn_request?: TaskRequest | null; skills?: string[]; picked_skills?: string[]; bot_id?: string | null; role?: 'bot-builder' | null; hold?: boolean; start_at?: string; permission?: string; scope?: Partial<TaskScope>; topic?: string; area?: string; budget_usd?: number; mockup_of?: string }, created?: (task: Task) => void) {
  if (a.kind === 'code' && !a.repo) throw new Error('Code tasks need a repo. Check list_repos.');
  // A held task takes no Worker until the user starts it (T-0400): one is picked then, as for any task that waited.
  if (a.hold && (a.worker_id || a.new_worker)) throw new Error('hold cannot be combined with worker_id or new_worker: a held task gets its Worker when the user starts it. Leave them out (use after_task_id to follow a Worker\'s task).');
  if (a.repo && !store.repo(a.repo)) throw new Error(`Repository is not registered: ${a.repo}`);
  let after: string | null = null;
  if (a.after_task_id) {
    const dep = store.task(a.after_task_id);
    if (!dep) throw new Error(`No such task: ${a.after_task_id}`);
    // Finished in a local-only repository (T-0601): it is waited for while its branch is not merged, as an open PR is.
    const depRepo = dep.repo ? store.repo(dep.repo) : null;
    if (depRepo && needsLook(dep, isLocalRepo(depRepo))) dep.toMerge = (await branchLeft(depRepo, dep.branch!)) ?? true;
    const unmerged = !!dep.toMerge && needsLook(dep, isLocalRepo(depRepo));
    if (!dep.prUrl && !dep.mergeCommit && !unmerged && !ACTIVE.has(dep.status)) {
      throw new Error(`${dep.id} has no PR and is not in progress, so there is nothing to wait for.`);
    }
    if (dep.prState !== 'MERGED' && !(dep.mergeCommit && dep.status === 'done')) after = dep.id;
  }
  // A Worker still on a task takes a new one only after it: started now, the new task would take over its steps and result.
  const named = a.worker_id ? store.worker(a.worker_id) : null;
  // Checked before the task is made, so a typo leaves no failed task behind (assign checks the same).
  if (a.worker_id && !named) throw new Error(t('err.noWorker', { id: a.worker_id }));
  const repoOf = a.repo ? store.repo(a.repo)?.name ?? null : null;
  if (named && a.kind === 'code' && named.repo !== repoOf) throw new Error(t('err.wrongRepo', { id: named.id, has: named.repo ?? t('general'), want: repoOf ?? a.repo ?? '' }));
  const busy = named ? busyWith(named, (id) => store.task(id), after) : null;
  if (named && busy && a.after_task_id && !after) {
    // Its PR is merged, so after_task_id waits for nothing and the same call would be refused again.
    throw new Error(`${named.id} is still on ${busy.id} (${busy.status}), and ${store.task(a.after_task_id)?.prUrl ? `the PR of ${a.after_task_id}` : a.after_task_id} is already merged, so there is nothing to wait for. Send more instructions for the current work with send_to_worker, or leave out worker_id to use another Worker.`);
  }
  if (named && busy) {
    throw new Error(`${named.id} is still on ${busy.id} (${busy.status}). Give it the new task with after_task_id: ${busy.id} (or a task already chained after it) so it starts once that one is done, send more instructions for the current work with send_to_worker, or leave out worker_id to use another Worker.`);
  }
  // A loop's task (T-0686): made in its turn, named with loop_id, or going on from one of its tasks. It counts in its round.
  const join = { turn: a.loop_turn, named: a.loop_id, from: [a.rerun_of, a.after_task_id, a.mockup_of].map((id) => (id ? store.task(id) : null)), picked: !!a.mockup_of };
  const mark = joinLoop(join, automations.loops(), store.data.tasks);
  if (mark && 'error' in mark) throw new Error(mark.error);
  const late = mark ? null : pickedLate(join, automations.loops());
  const s = loadSettings();
  const models = cachedModels().models;
  if (a.model_id && !knownModel(models, a.model_id)) throw new Error(`No model ${a.model_id}. Pass an id list_accounts lists: ${models.map((m) => m.id).join(', ')}.`);
  // A bot's task runs on the bot's model when it has one (T-0341); a model the Dispatcher names (or design) still wins.
  const botModel = a.bot_id && a.model !== 'fable' ? botTaskModel(bots.get(a.bot_id), a.role, (id) => knownModel(models, id)) : null;
  let model = a.model_id ?? botModel ?? (a.model === 'fable' ? s.designModel : s.workerModel);
  // A bot that plans first (T-0317) has every task it makes plan first. A builder writes its draft before anything
  // runs, and its dry run and proposal ask the user anyway (T-0321).
  const botPlans = a.role !== 'bot-builder' && a.bot_id ? bots.get(a.bot_id)?.permission === 'plan' : false;
  const planFirst = !!a.plan_first || botPlans;
  // The bot's plan step is the user's setting, not this call's: its task runs on a Claude model rather than fail or skip it.
  if (botPlans && !a.plan_first && !named && !plansFirst(model, cachedModels().models)) model = claudeTaskModel();
  // A bot with MCP servers (T-0344): its tasks run on Claude, the only agent its servers and their approvals are given to.
  const botMcp = a.role !== 'bot-builder' && a.bot_id ? botWatch.hasServers(a.bot_id) : false;
  if (botMcp && !named && providerOf(model, models) === 'chatgpt') model = claudeTaskModel();
  // A bot set to Report only (T-0345): its task may only read, which only a Claude session's hooks enforce.
  const readOnly = a.role !== 'bot-builder' && a.bot_id ? bots.get(a.bot_id)?.permission === 'report' : false;
  if (readOnly && !named && providerOf(model, models) === 'chatgpt') model = claudeTaskModel();
  const runs = named?.model ?? model;
  if (readOnly && providerOf(runs, models) === 'chatgpt') {
    throw new Error(`${named!.id} runs ${modelLabel(runs)}, a Codex model, which cannot be held to reading only. The bot is report only: leave out worker_id or pick a Worker on a Claude model.`);
  }
  if (planFirst && !plansFirst(runs, cachedModels().models)) {
    throw new Error(`${named ? `${named.id} runs` : 'The task would run on'} ${modelLabel(runs)}, a Codex model, which has no read-only plan step, so it cannot plan first. Pick a Claude model${named ? ' or another Worker' : ''}, or leave out plan_first.`);
  }
  // The account the Dispatcher named (T-0334): checked before the task is made, so a typo leaves nothing behind.
  const pin = a.account ? pinAccount(accounts.list(), a.account, providerOf(runs, models), runs) : null;
  if (pin && 'error' in pin) {
    const names = accounts.list().map((x) => `${x.label} (${x.provider ?? 'claude'})`).join(', ') || 'none';
    throw new Error(pin.error === 'unknown'
      ? `No account named "${a.account}". Accounts: ${names}.`
      : pin.error === 'model'
        ? `${pin.account.label} is an Ollama server without ${runs}. Its models: ${(pin.account.ollama?.models ?? []).map((m) => m.id).join(', ') || 'none'} (list_accounts).`
        : `${pin.account.label} is a ${pin.account.provider ?? 'claude'} account and cannot run ${modelLabel(runs)}. Pick a model of that provider with model_id (list_accounts), or another account.`);
  }
  // The user's picks, the repository's defaults, then what the Dispatcher added; names no skill folder has are left out.
  const repoName = a.repo ? store.repo(a.repo)?.name ?? null : null;
  const own = repoName ? repoSkills(repoName) : [];
  const sk = a.skills?.length || a.picked_skills?.length || own.length
    ? taskSkills({ picked: a.picked_skills, repoDefaults: cleanRepoSkills(store.repo(repoName ?? '')?.skills, own), dispatcher: a.skills }, skillKnown(listSkills()))
    : { skills: [], suggested: [] };
  const scope = cleanScope(a.scope);
  // A rerun keeps the topic of the task it runs again unless the Dispatcher gives one (T-0444).
  const topic = cleanTopic(a.topic) ?? (a.rerun_of ? cleanTopic(store.task(a.rerun_of)?.topic) : null);
  const task: Task = {
    // A report-only task makes no change, so it gets no branch and no PR.
    id: store.nextTaskId(), title: a.title, prompt: a.role === 'bot-builder' ? withBuilderRules(a.prompt) : a.prompt, kind: readOnly ? 'other' : a.kind,
    repo: a.repo ? store.repo(a.repo)?.name ?? null : null,
    workerId: null, status: 'queued', branch: null, prUrl: null, prState: null, summary: null, files: [],
    createdAt: nowIso(), updatedAt: nowIso(), startedAt: null, finishedAt: null, reviewSyncedAt: null, seenCommentIds: [],
    afterTaskId: after, mergedAt: null,
    ...(cleanArea(a.area) ? { area: cleanArea(a.area) } : {}),
    // A scheduled task (T-0484) is held until its start time.
    ...(a.hold ? { held: true, ...(a.start_at ? { startAt: a.start_at } : {}) } : {}),
    history: firstMarks('queued', nowIso()),
    // Named, else (create_task and revert_task) by the kind of task (T-0528, shared/taskEffort.ts); null = the Worker default.
    effort: a.by_kind ? taskEffort(a.effort, { kind: a.kind, title: a.title, role: a.role, planFirst, design: a.model === 'fable', fromMockup: !!a.mockup_of }, s).effort : s.effortPerTask && a.effort ? a.effort : null,
    // A report-only task has nothing to plan: it changes nothing.
    planFirst: planFirst && !readOnly,
    ...(clampBudget(a.budget_usd) ? { budgetUsd: clampBudget(a.budget_usd) } : {}),
    ...(readOnly ? { readOnly: true as const } : {}),
    // Used only on an Ollama account (workers/permissions.ts ollamaPasses); a Claude or ChatGPT session ignores it.
    ...(cleanPermit(a.permission) ? { ollamaPermit: cleanPermit(a.permission)! } : {}),
    ...(pin ? { account: pin.ok.id } : {}),
    ...(a.bot_id && bots.get(a.bot_id) ? { botId: a.bot_id } : {}),
    ...(a.role === 'bot-builder' ? { role: 'bot-builder' as const } : {}),
    ...(a.compare ? { compare: a.compare } : {}),
    // Kept apart from the prompt, which the queue, a rerun and routing show and read as the user's request (T-0423).
    ...(scope ? { scope } : {}),
    ...(topic ? { topic } : {}),
    ...(a.rerun_of && !a.new_worker ? { rerunOf: a.rerun_of } : {}),
    ...(a.mockup_of ? { mockupOf: a.mockup_of } : {}),
    ...(mark ? { loop: mark.loop } : {}),
    ...(late ? { loopPick: late } : {}),
    ...(sk.skills.length ? { skills: sk.skills } : {}),
    ...(sk.suggested.length ? { skillsSuggested: sk.suggested } : {}),
  };
  const known = (id: string | undefined) => (id ? store.task(id) : null);
  task.request = requestFor({
    id: task.id, loop: task.loop, loopTitle: automations.loops().find((l) => l.id === task.loop?.id)?.title,
    turn: a.turn_request, from: [known(a.mockup_of), known(a.rerun_of)], after: known(a.after_task_id),
  });
  // Work in progress already changing files the prompt names: a warning in the result, the task is still created.
  const overlaps = task.kind === 'code' ? findOverlaps({ id: task.id, repo: task.repo, paths: promptPaths(task.prompt), after: a.after_task_id, compareGroup: a.compare?.group }, store.data.tasks) : [];
  if (overlaps.length) task.overlaps = overlaps;
  store.data.tasks.push(task);
  store.changed();
  // Before a Worker is made or picked, so its line comes first in the chat.
  created?.(task);
  // Not pinned and not able to start yet: it waits without a Worker, so none is held idle for it (T-0146).
  const pinned = !!a.worker_id || !!a.new_worker;
  const how = lateBind({ pinned, after: !!after, slotFree: workers.slotFree(task), accountFree: workers.accountFree(model, task.account), held: !!a.hold, near: workers.usageHoldFor(task, model) !== null });
  if (how !== 'now') {
    task.model = model;
    workers.enqueue(task, how);
    return { task, worker: null, reused: null };
  }
  // No Worker named: reuse the idle one that best knows this code; a new Worker only when none fits.
  // A rerun (4B) goes back to the Worker that ran it when that one can take it by the same rules.
  // A builder task goes back to the last builder Worker, which knows the bots it made (T-0315).
  const prefer = a.rerun_of ? store.task(a.rerun_of)?.workerId ?? null : a.role === 'bot-builder' ? lastBuilder(store.data.tasks.filter((x) => x.id !== task.id)) : null;
  const reuse = pinned ? null : prefer ? rerunWorker(store.data.workers, store.data.tasks, task, model, prefer) : pickWorker(store.data.workers, store.data.tasks, task, model);
  try {
    const worker: Worker | null = await workers.assign(task, a.worker_id ?? reuse?.worker.id ?? null, model);
    return { task, worker, reused: reuse ? describePick(reuse, task.repo) : null };
  } catch (e) {
    workers.unassigned(task, (e as Error).message);
    throw e;
  }
}

/** A revert task and the task it reverts point at each other (a rerun of a revert takes the link over). */
export function linkRevert(revert: Task, orig: Task) {
  revert.revertOf = orig.id;
  orig.revertedBy = revert.id;
}

/**
 * Revert a merged task (T-0493, shared/revert.ts): a tracked task that reverts its commit on a branch and merges like any
 * task, linked to it both ways. `from` names who asked, for the Dispatcher's update (the button's route).
 */
export async function revertTask(id: string, reason: string, from: 'dispatcher' | 'user', loopTurn: string | null = null, request: TaskRequest | null = null) {
  const orig = store.task(String(id));
  const repo = orig?.repo ? store.repo(orig.repo) ?? null : null;
  const no = revertRefusal(orig, repo, store.data.tasks);
  if (no) throw new Error(no);
  const { commit, conflicts } = await revertFacts(orig!, repo!);
  // Checked again: a second press or call may have made one meanwhile.
  const again = revertRefusal(orig, repo, store.data.tasks);
  if (again) throw new Error(again);
  let made: string | null = null;
  const { task, worker } = await createTask({
    title: revertTitle(orig!), kind: 'code', repo: repo!.name, by_kind: true,
    prompt: revertPrompt({ task: orig!, repo: repo!, commit, conflicts, reason }),
    topic: orig!.topic ?? undefined, loop_turn: loopTurn, turn_request: request,
    scope: { target: `the merged work of ${orig!.id}`, change: `revert ${commit ? commit.slice(0, 8) : 'its commit'}`, keep: 'work merged after it' },
  }, (x) => { made = x.id; linkRevert(x, orig!); }).catch((e: Error) => {
    // Made but could not start: it failed, so the task can be reverted again.
    throw new Error(made ? `${made} was made to revert it but could not start: ${e.message}` : e.message);
  });
  store.changed();
  if (from === 'user') {
    store.handout(assignedEvent(task, worker, false), task.id);
    store.pushUpdate(`The user asked to revert ${orig!.id} "${orig!.title}"${reason.trim() ? ` (${oneLine(reason, 200)})` : ''}: ${task.id} reverts it${worker ? ` on ${worker.id}` : ', queued'}.`);
  }
  return { task, worker, commit, conflicts };
}

/** Call off one attempt of a comparison whose other attempt could not start. Says what happened to it. */
export async function undoAttempt(task: Task): Promise<string> {
  if (isQueued(task)) {
    try { await workers.cancelTask(task.id, 'dispatcher'); return `${task.id} was cancelled.`; } catch { /* it started meanwhile */ }
  }
  if (task.workerId) await workers.stop(task.workerId, 'dispatcher');
  return `${task.id} on ${task.workerId ?? '?'} was stopped.`;
}
