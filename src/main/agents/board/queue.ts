// The Dispatcher's board tools for the queue: pause, resume, cancel, amend, start, reorder, schedule, chain, merge policy (split from dispatcher.ts, T-0523).
import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { fullRuns } from '../../fullRun';
import { cachedModels } from '../../models';
import { plansFirst, providerOf } from '../../../shared/models';
import { comparePicks } from '../../../shared/preset';
import { workers, modelLabel } from '../workers';
import { accounts } from '../../accounts';
import { store } from '../../store';
import { loadSettings } from '../../settings';
import { EFFORTS, type Effort, type Task } from '../../../shared/types';
import { describeCancel, isQueued, startHeldRefusal } from '../../../shared/queue';
import { describeAmend } from '../../../shared/amend';
import { queueOrder } from '../../../shared/slots';
import { chainRefusal, chainStepArgs, chainText, lineText, MAX_CHAIN, outOfLine, reorderMove } from '../../../shared/queueTools';
import { parseStartAt, scheduleRefusal } from '../../../shared/schedule';
import { mergeOf } from '../workers/localChain';
import { scheduledText } from '../workers/schedule';
import { overlapNote } from '../../../shared/overlap';
import { knownModel } from '../../../shared/accountPin';
import { listSkills, skillKnown } from '../../skills';
import { policies, setMergeChecks, waiveCi, unwaiveCi } from '../../ciGate';
import { forgetChecks, queueMerge, runMergeQueue, unqueueMerge } from '../../prmonitor';
import { checksFor, dispatcherPolicyNote } from '../../../shared/mergePolicy';
import { putBackNote } from '../../../shared/mergeQueue';
import { ok, fail } from './reply';
import { attempt, needsWord, userSaid } from './word';
import type { Dispatcher } from '../dispatcher';
import { handOut, taskFields } from './handOut';

/** What start_task says of a task it let go. */
const released = (x: Task) => `${x.id} "${x.title}" ${x.status === 'blocked' ? `released; it still waits for ${mergeOf(x)} to merge` : x.status === 'running' ? `started on ${x.workerId}` : 'released; it starts as soon as a Worker slot and an account are free, and you are told on which Worker'}.`;

export function queueTools(d: Dispatcher) {
  return [
    tool('pause_task', 'Pause a task its Worker is on (running, or waiting for an answer) so it can go on later: the Worker is stopped and keeps its session and branch, the task shows as paused, and it runs nothing, takes no PR feedback and is not merged until resume_task. Its Worker slot is given back unless the user turned that off in Settings. Messages sent to its Worker meanwhile wait for the resume. Use it when the user says to pause, hold or wait on work in progress; stop_worker ends the work instead.', {
      task_id: z.string(),
    }, async (a) => {
      try {
        const task = await workers.pauseTask(a.task_id, 'dispatcher');
        return ok(`Paused ${task.id} on ${task.workerId}. It stays paused until resume_task.`);
      } catch (e) {
        return fail((e as Error).message);
      }
    }),
    tool('resume_task', 'Resume a paused task: its Worker goes on in the same session from where it stopped, with the messages sent to it meanwhile. It needs a Worker slot like any task; with none free it waits in the queue for one.', {
      task_id: z.string(),
    }, async (a) => {
      try {
        const how = await workers.resumeTask(a.task_id, 'dispatcher');
        return ok(how === 'running' ? `Resumed ${a.task_id}.` : how === 'slot' ? `Resumed ${a.task_id}: it waits in the queue for a free Worker slot.` : `Resumed ${a.task_id}: it waits until an account can take it (usage limit or accounts off).`);
      } catch (e) {
        return fail((e as Error).message);
      }
    }),
    tool('cancel_task', 'Cancel a task that is waiting to start: queued (waiting for a free Worker slot, or paused until a usage limit resets) or blocked (waiting for another task\'s PR, or local-only branch, to merge). It will not start. Tasks waiting on it with after_task_id are cancelled too. Its branch is deleted (and its Worker archived if it has nothing else) unless the branch holds commits or uncommitted changes. If it has an open PR, only the queued review, CI or follow-up work is dropped and the PR stays. Running work is not affected; use stop_worker for that.', {
      task_id: z.string(),
    }, async (a) => {
      try {
        const rs = await workers.cancelTask(a.task_id, 'dispatcher');
        return ok(rs.map(describeCancel).join('\n'));
      } catch (e) {
        return fail((e as Error).message);
      }
    }),
    tool('update_task', 'Amend a task that has not started yet (queued, blocked on after_task_id, or held) in place, when the user adds to or changes its request: add to or replace its prompt, and change its title, scope, topic, effort, skills, model or plan_first. It keeps its id, place in the queue, Worker and account pin, hold and after_task_id, and the tasks chained after it; its Worker gets the amended task when it starts. Use it instead of cancel_task and create_task again. A task already started is refused: send the addition with send_to_worker.', {
      task_id: z.string(),
      append: z.string().optional().describe('Text added at the end of the prompt, under a heading that tells the Worker it was added later and wins where it differs. Most amendments are this.'),
      replace_prompt: z.string().optional().describe('A whole new prompt in place of the old one, only when the request changed throughout. append still follows it.'),
      title: z.string().optional(),
      scope: z.object({ target: z.string(), change: z.string().optional(), keep: z.string().optional() }).optional().describe('The whole new scope, as create_task takes it'),
      topic: z.string().optional(),
      effort: z.enum(EFFORTS as [Effort, ...Effort[]]).optional(),
      skills: z.array(z.string()).optional().describe('Skills to add (the ones it has stay). Pass every skill the user picked for the addition.'),
      model: z.enum(['opus', 'fable']).optional().describe('Only while it has no Worker yet'),
      model_id: z.string().optional().describe('An exact model id from list_accounts; wins over model. Only while it has no Worker yet'),
      plan_first: z.boolean().optional(),
    }, async (a) => {
      try {
        const s = loadSettings();
        const models = cachedModels().models;
        if (a.model_id && !knownModel(models, a.model_id)) return fail(`No model ${a.model_id}. Pass an id list_accounts lists: ${models.map((m) => m.id).join(', ')}.`);
        const model = a.model_id ?? (a.model === 'fable' ? s.designModel : a.model === 'opus' ? s.workerModel : undefined);
        const task = store.task(a.task_id);
        // What it will run on: the model of the Worker it has (which the amendment cannot change), else the new one.
        const has = task?.workerId ? store.worker(task.workerId)?.model : null;
        const runs = has ?? model ?? task?.model ?? s.workerModel;
        if (has && model && model !== has) return fail(`${a.task_id} already has ${task!.workerId}, which runs ${modelLabel(has)}. Leave out the model, or cancel_task it and create it again on that model.`);
        if ((a.plan_first ?? task?.planFirst) && !plansFirst(runs, models)) return fail(`${modelLabel(runs)} is a Codex model, which has no read-only plan step, so the task cannot plan first. Pick a Claude model or leave out plan_first.`);
        const pinned = model && !has && task?.account ? accounts.get(task.account) : null;
        if (pinned && (pinned.provider ?? 'claude') !== providerOf(model!, models)) return fail(`${a.task_id} runs only on ${pinned.label}, a ${pinned.provider ?? 'claude'} account, which cannot run ${modelLabel(model!)}.`);
        // The skill chips of the user's message count as theirs, as for create_task; names no skill folder has are left out.
        const known = skillKnown(listSkills());
        const picked = comparePicks(d.preset, a.skills, d.userSkills).filter(known);
        const skills = [...picked, ...(a.skills ?? []).filter(known)];
        const { task: x, changed } = workers.amendTask(a.task_id, {
          append: a.append, replace: a.replace_prompt, title: a.title, scope: a.scope, topic: a.topic,
          // The user's fixed effort in Settings wins, as for create_task.
          effort: s.effortPerTask ? a.effort : undefined,
          skills, pickedSkills: picked, model, planFirst: a.plan_first,
        }, 'dispatcher');
        if (changed.length) d.acted();
        const dropped = a.effort && !s.effortPerTask ? ` Effort ${a.effort} was not applied: the user fixed effort in Settings (${s.workerEffort}).` : '';
        const overlap = changed.includes('prompt') ? overlapNote(x, x.overlaps ?? [], store.data.tasks) : '';
        return ok(`${describeAmend(x, changed)}${dropped}${overlap}`);
      } catch (e) {
        return fail(`Could not amend the task: ${(e as Error).message}`);
      }
    }),
    tool('clear_queue', 'Cancel every queued or blocked task, as cancel_task does for each. Use it when the user asks to clear, reset or empty the queue. Running work is not affected.', {}, async () => {
      const rs = await workers.clearQueue('dispatcher');
      return ok(rs.length ? rs.map(describeCancel).join('\n') : 'The queue was already empty.');
    }),
    tool('start_task', 'Release held tasks (created with hold) when the user says to start them: each then waits for a free Worker slot as usual, or, with after_task_id still unmerged, for that merge. In a local-only repository it also starts a task (by task_id) without the merge it waits for, once the task before it finished and its branch is not in the merge queue; it then starts from the default branch, without that work. Only on the user\'s word: in a turn the user did not start (Worker news, with the user away or not) it is refused unless user_said quotes what the user told you earlier.', {
      task_id: z.string().optional().describe('The held task to start, or one waiting for a local-only branch to merge'),
      all: z.boolean().optional().describe('Start every held task, when the user says to start them all'),
      user_said: z.string().optional().describe('Only in a turn the user did not start: the user\'s earlier words telling you to start it (e.g. "start T-0012 once T-0011 merges")'),
    }, async (a) => {
      if (!a.task_id && !a.all) return fail('Name a held task in task_id, or pass all: true.');
      const no = startHeldRefusal(d.autoTurn(), a.user_said, !!store.data.away?.on, store.data.chat.filter((c) => c.kind === 'user').map((c) => c.text));
      if (no) return fail(no);
      const go = workers.startHeld(a.all ? 'all' : [a.task_id!], 'dispatcher');
      if (!go.length) {
        const x = a.task_id ? store.task(a.task_id) : null;
        // Not held but waiting for the usage forecast to clear: the user's word starts it now, as the button on its row (T-0881).
        if (x && !a.all && workers.startNow(x.id, 'dispatcher')) {
          d.acted();
          return ok(`${released(x)} It no longer waits for the usage forecast.`);
        }
        // Not held but waiting for a local-only branch nobody merges now: the user's word starts it without (T-0601).
        const un = x && !a.all ? workers.startUnmerged(x.id) : null;
        if (un && 'error' in un) return fail(un.error);
        if (un) {
          d.acted();
          return ok(`${released(un.task)} It no longer waits for ${un.dep.id}: it starts from the default branch, without the work on ${un.dep.branch}, which is not merged. Tell its Worker if it needs that work.`);
        }
        return fail(a.all ? 'No task is held.' : !x ? `No such task: ${a.task_id}` : `${x.id} is not held (${x.status}${isQueued(x) ? ', it starts by itself' : ''}).`);
      }
      d.acted();
      return ok(go.map(released).join('\n'));
    }),
    tool('reorder_queue', 'Move a task waiting to start ahead of or behind others for the next free Worker slot, when the user wants it sooner or later ("do T-0012 first", "run it after T-0010"); left alone, the longest waiting starts first. Pass one of position (1: the next to start), before_task_id, or priority (urgent: first of the whole line, ahead of every task not urgent; normal: takes urgent off). A task out of that line (waiting for its after_task_id merge, held, or waiting for a usage limit or its account) only takes priority: urgent puts it first once it joins the line. Chains and account pins stay as they are: nothing starts before what it waits for, and a task pinned to an account still waits for that account. The queue in the window shows the new order; the result lists it.', {
      task_id: z.string(),
      position: z.number().int().min(1).optional().describe('Its new place in the line for a free Worker slot, 1 = the next to start'),
      before_task_id: z.string().optional().describe('A task in that line to put it just before'),
      priority: z.enum(['urgent', 'normal']).optional(),
    }, async (a) => {
      const task = store.task(a.task_id);
      if (!task) return fail(`No such task: ${a.task_id}`);
      if (!isQueued(task)) return fail(`${task.id} is ${task.status}, not waiting to start: only queued or blocked tasks have a place in the queue.`);
      const line = queueOrder(store.data.tasks, 'slot');
      const r = reorderMove(line, task, a, mergeOf(task));
      if ('error' in r) return fail(r.error);
      const moved = workers.moveInQueue(task.id, r.move);
      // Next pins only when a pinned task was ahead; urgent is always pinned, so later tasks do not pass it.
      const pinned = r.move === 'next' && !store.task(task.id)!.queuePinned && workers.moveInQueue(task.id, 'pin');
      if (!moved && !pinned) return fail(`${task.id} is already there.\n${lineText(line)}`);
      d.acted();
      const now = store.task(task.id)!;
      const out = line.some((x) => x.id === now.id) ? ''
        : `${now.id} is ${now.queuePinned ? 'urgent' : 'back to normal'}: ${outOfLine(now, mergeOf(now))}; it ${now.queuePinned ? 'goes ahead of every task not urgent' : 'joins at the back'} once it joins the line.\n`;
      const acct = now.account ? `\n${now.id} runs only on ${accounts.labelOf(now.account)}: if that account is at its limit when a slot frees, it waits for it and the next task takes the slot.` : '';
      return ok(`${out}${lineText(queueOrder(store.data.tasks, 'slot'))}${acct}`);
    }),
    tool('schedule_task', 'Start a task once, at a local date and time the user names ("start it at 9 tomorrow", "run T-0012 tonight at 23:00"); for work that repeats, use create_automation. Pass task_id for a task waiting to start, or task (create_task\'s fields) for a new one. Until then it waits held, with no Worker or slot; at that time it queues for a Worker slot as usual (with after_task_id it also waits for that merge). The queue shows the start time, and the user can start it early there. Call again with a new start_at to reschedule, or cancel: true to take the time off (it then stays held for the user\'s go; cancel_task drops the task). Kept across restarts: a time passed while the app was closed starts it at launch. Only on the user\'s word: in a turn the user did not start it is refused unless user_said quotes them.', {
      task_id: z.string().optional().describe('A task waiting to start (queued, blocked or held)'),
      task: z.object(taskFields).omit({ worker_id: true, new_worker: true, hold: true }).optional().describe('A new task to create scheduled, as create_task takes it'),
      start_at: z.string().optional().describe('Local time of this computer: "YYYY-MM-DD HH:MM", or "HH:MM" for the next such time (today, else tomorrow)'),
      cancel: z.boolean().optional().describe('Take the start time off task_id'),
      user_said: z.string().optional().describe('Only in a turn the user did not start: their earlier words naming the time'),
    }, async (a) => {
      const no = scheduleRefusal(startHeldRefusal(d.autoTurn(), a.user_said, !!store.data.away?.on, store.data.chat.filter((c) => c.kind === 'user').map((c) => c.text)));
      if (no) return fail(no);
      if (!!a.task_id === !!a.task) return fail('Pass task_id for a task waiting to start, or task for a new one (not both).');
      if (a.cancel && (a.task || a.start_at)) return fail('cancel takes only task_id: it takes the start time off that task.');
      let at: string | null = null;
      if (!a.cancel) {
        if (!a.start_at) return fail('Pass start_at (local "YYYY-MM-DD HH:MM", or "HH:MM"), or cancel: true.');
        const when = parseStartAt(a.start_at, Date.now());
        if ('error' in when) return fail(when.error);
        at = when.at;
      }
      try {
        if (a.task) {
          const r = await handOut(d, { ...a.task, hold: true, start_at: at! });
          workers.armSchedule();
          return ok(r.text);
        }
        const x = workers.scheduleTask(a.task_id!, at);
        d.acted();
        return ok(scheduledText(x));
      } catch (e) {
        return fail(`Could not schedule it: ${(e as Error).message}`);
      }
    }),
    tool('create_chain', `Create several tasks at once, each starting only after the one before it is merged (after_task_id), when the user lays out work in steps ("A, then B on top of it, then C"): one call instead of create_task per step. The first starts as create_task would (after after_task_id, when given); a step whose task finishes without a PR (in a local-only repository: with nothing to merge) lets the next start then, and one that fails or is closed unmerged cancels the rest. With same_worker every task runs on the first one's Worker, keeping its context. repo, kind and topic given once apply to every task that leaves them out. At most ${MAX_CHAIN} tasks; if one cannot be made, the ones before it stay and you are told which.`, {
      tasks: z.array(z.object({
        title: taskFields.title, prompt: taskFields.prompt, kind: taskFields.kind.optional(), repo: taskFields.repo, topic: taskFields.topic, scope: taskFields.scope,
        effort: taskFields.effort, model: taskFields.model, model_id: taskFields.model_id, plan_first: taskFields.plan_first, skills: taskFields.skills,
      })).describe('In order: each starts after the one before it is merged'),
      repo: z.string().optional().describe('The repository of every task that names none'),
      kind: z.enum(['code', 'other']).optional().describe('The kind of every task that names none; default code with a repo, else other'),
      topic: taskFields.topic,
      after_task_id: z.string().optional().describe('The first task waits for this one\'s merge'),
      same_worker: z.boolean().optional().describe('Every task on the Worker that takes the first one'),
      worker_id: z.string().optional().describe('The Worker for the first task, as create_task takes it'),
    }, async (a) => {
      const no = chainRefusal(a, (name) => !!store.repo(name));
      if (no) return fail(no);
      const made: Task[] = [];
      let first: string | null = null;
      for (let i = 0; i < a.tasks.length; i++) {
        try {
          const r = await handOut(d, chainStepArgs(a, i, made.at(-1)?.id ?? null, first));
          if (i === 0) first = r.worker?.id ?? null;
          made.push(r.task);
        } catch (e) {
          if (!made.length) return fail(`Could not create the chain: ${(e as Error).message}`);
          return ok(chainText(made, a.tasks.length, (e as Error).message));
        }
      }
      const late = a.same_worker && !first ? `\n${made[0]!.id} has no Worker yet, so the rest are not tied to one: each goes to the Worker of the task before it when that one is free then.` : '';
      return ok(`${chainText(made, a.tasks.length, null)}${late}`);
    }),
    tool('merge_queue', 'Put a finished task\'s open PR (or local-only branch) in the app\'s merge queue, or take it out, when the user asks. The queue still runs its own checks before it merges.', {
      task_id: z.string(),
      action: z.enum(['add', 'remove']),
      user_said: userSaid,
    }, async (a) => {
      const no = needsWord(d, a.user_said, 'changing the merge queue');
      if (no) return fail(no);
      if (!store.task(a.task_id)) return fail(`No such task: ${a.task_id}`);
      const waits = () => (store.data.mergeQueue ?? []).some((e) => e.taskId === a.task_id && !e.left);
      return attempt(() => {
        if (a.action === 'remove') {
          if (!waits()) throw new Error(`${a.task_id} is not in the merge queue.`);
          unqueueMerge(a.task_id);
          return `${a.task_id} is out of the merge queue. Its PR or branch stays.`;
        }
        if (waits()) return `${a.task_id} is in the merge queue already.`;
        queueMerge([a.task_id]);
        return `${a.task_id} is in the merge queue.`;
      });
    }),
    tool('set_merge_policy', 'Set the app\'s merge policy. (1) `waive` with `scope`: waive CI for merges, or count it again: for one task\'s PR (until it is merged) or for every PR until the end of today. Without a waiver a PR merges only when every failed check also fails on the default branch the same way; new failures hold it. (2) `checks` with `repo`: what the merge queue itself runs on what it merges. full (the default): typecheck, lint, npm test, build, the e2e files of the change and the screen comparison. build: only typecheck, lint and build, for a batch whose tests run once at the end. It holds, also over restarts, until something was merged that way and no code task of the repository is open any more (held and scheduled ones aside): the app then runs every check once on the default branch by itself, sets that repository back to full (under "*" the others stay as they are) and makes one repair task when they fail. Do none of that yourself; setting full earlier ends it with no such run. (3) `recheck` with `repo`: the queue takes the pass of an earlier run when what would merge has the same content, packages and commands; true forgets those passes, so the next merge there runs every check anew. For when the user wants something checked again. Use it when the user says to ignore or stop ignoring failing CI, or to merge without tests or with them again, instead of writing such rules into task prompts: Workers read the policy in their task messages, and you see it under each turn as "[Merge policy]". Only on the user\'s word: in a turn the user did not start it is refused unless user_said quotes them.', {
      waive: z.boolean().optional().describe('With scope. true: CI does not hold the merge; false: it counts again'),
      scope: z.enum(['task', 'today']).optional().describe('With waive. task: one task\'s PR; today: every PR until the end of today'),
      task_id: z.string().optional().describe('With scope task: the task whose PR it is'),
      checks: z.enum(['full', 'build']).optional().describe('With repo. build: the merge queue runs only typecheck, lint and build; full: every check of its own again'),
      repo: z.string().optional().describe('With checks or recheck: a registered repository\'s name, or "*" for every repository (which also takes off what single repositories were set to)'),
      recheck: z.boolean().optional().describe('With repo. true: forget the queue\'s kept passes, so its checks run anew'),
      user_said: z.string().optional().describe('Only in a turn the user did not start: the user\'s earlier words about CI or the merge checks'),
    }, async (a) => {
      if ((a.waive === undefined) !== (a.scope === undefined)) return fail('Give waive and scope together.');
      if ((a.checks === undefined && !a.recheck) !== (a.repo === undefined)) return fail('Give checks (or recheck) and repo together; repo "*" is every repository.');
      if (a.scope === undefined && a.repo === undefined) return fail('Nothing to set: give waive with scope, or checks or recheck with repo.');
      const repo = a.repo === undefined || a.repo === '*' ? null : store.repo(a.repo);
      if (a.repo !== undefined && a.repo !== '*' && !repo) return fail(`No such repository: ${a.repo}`);
      if (a.scope === 'task' && !a.task_id) return fail('Name the task in task_id, or use scope today.');
      const x = a.task_id ? store.task(a.task_id) : null;
      if (a.scope === 'task' && !x) return fail(`No such task: ${a.task_id}`);
      if (startHeldRefusal(d.autoTurn(), a.user_said, !!store.data.away?.on, store.data.chat.filter((c) => c.kind === 'user').map((c) => c.text))) {
        return fail('Not set: the merge policy changes only on the user\'s word, and this turn was not started by the user. If they said so earlier, call set_merge_policy again with their exact words in user_said; otherwise leave the policy as it is.');
      }
      if (a.scope) {
        if (a.waive) waiveCi(a.scope, x?.id, 'dispatcher'); else unwaiveCi(a.scope, x?.id);
      }
      if (a.checks) setMergeChecks(a.checks, repo?.name ?? null, 'dispatcher');
      if (a.checks === 'build') fullRuns.startOver(repo?.name ?? null);
      if (a.recheck) forgetChecks(repo ?? null);
      void runMergeQueue();
      d.acted();
      const now = policies();
      const back = a.checks === 'build' ? putBackNote(store.data.mergeQueue ?? [], store.data.tasks, (name) => checksFor(now, name) === 'build') : null;
      return ok([dispatcherPolicyNote(now, store.data.tasks) ?? 'CI counts for every PR: a PR merges only when its failed checks also fail on the default branch. A PR with no checks has nothing to wait for. The merge queue runs every check of its own on what it merges.', a.recheck ? `The passes kept for ${repo?.name ?? 'every repository'} are forgotten: the next merge runs its checks anew.` : null, back].filter(Boolean).join(' '));
    }),
  ];
}
