// The Dispatcher's board tools for tasks: list, spend, create, read, summaries, similar, revert, compare (split from dispatcher.ts, T-0523).
import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { cachedModels } from '../../models';
import { providerOf } from '../../../shared/models';
import { comparePicks } from '../../../shared/preset';
import { NOTES_KEPT_DAYS, cleanNotes, dayKey, dayStep } from '../../../shared/today';
import { dayWork } from '../../../shared/todayLoops';
import { editNote, editSummary, editText } from '../../../shared/summaryEdit';
import { TOP_DEFAULT, TOP_MAX, USAGE_GROUPS, USAGE_PERIODS, usageText } from '../../../shared/usageReport';
import { readUsage } from '../../usageRead';
import { automations } from '../../automations';
import { dayNotes } from '../../today';
import { modelLabel } from '../workers';
import { accounts } from '../../accounts';
import { store } from '../../store';
import { COMPARE_NOTE, compareModels } from '../../../shared/compare';
import { loadSettings } from '../../settings';
import { uid } from '../../util';
import { spendUnsure } from '../../../shared/spend';
import { BOARD_FILTERS, PAGE_MAX, PAGE_SIZE, SIMILAR_MAX, filterTasks, similarTasks, similarText, taskPage } from '../../../shared/taskBoard';
import { editFirst } from '../../../shared/taskLine';
import { pickAttempt } from '../../compare';
import { rerunTask } from '../../rerun';
import { ok, fail } from './reply';
import { attempt, needsWord, userSaid } from './word';
import { clock, readResult } from '../dispatcher/lines';
import { assignedEvent, createTask, revertTask, undoAttempt } from '../dispatcher/tasks';
import type { Dispatcher } from '../dispatcher';
import { handOut, taskFields } from './handOut';

/** Spend is shown and recorded only; nothing is held back because of it. */
const SPEND_NOTE = 'API-equivalent estimate at list prices, summed over every turn including subagents. The accounts are subscriptions, so this is not what is billed. Use it to compare tasks, not to hold work back.';
const UNSURE_NOTE = 'Counted before T-0495 fixed resumed sessions: it may hold the usage of the whole session, not only this task.';

export function tasksTools(d: Dispatcher) {
  return [
    tool('list_tasks', 'List tasks one line each (id, state, title, Worker, repository, topic, PR, when merged or finished), newest first, a page at a time. Filters combine; open is every task not done, failed or cancelled.', {
      status: z.array(z.enum(BOARD_FILTERS)).optional().describe('Any of these states'),
      repo: z.string().optional(),
      topic: z.string().optional(),
      worker_id: z.string().optional(),
      date: z.enum(['created', 'finished']).optional().describe('Which date from and to bound. Default created'),
      from: z.string().optional().describe('YYYY-MM-DD or an ISO time'),
      to: z.string().optional().describe('YYYY-MM-DD (the whole day) or an ISO time'),
      query: z.string().optional().describe('Words that must all be in the title'),
      page: z.number().int().min(1).optional(),
      page_size: z.number().int().min(1).max(PAGE_MAX).optional().describe(`Default ${PAGE_SIZE}`),
    }, async (a) => {
      try {
        const xs = filterTasks(store.data.tasks, { status: a.status, repo: a.repo, topic: a.topic, worker: a.worker_id, date: a.date, from: a.from, to: a.to, query: a.query });
        return ok(taskPage(xs, a.page ?? 1, a.page_size ?? PAGE_SIZE, clock));
      } catch (e) {
        return fail((e as Error).message);
      }
    }),
    tool('usage_report', 'What tasks cost over a period, read only (an API-equivalent estimate): the total and tokens, grouped by topic, repo, worker, model or account, the costliest tasks, and the task and daily budgets passed. A task counts with its whole spend in each period it ran in; today also has the exact day meter. The Dispatcher\'s own spend is listed by month, apart.', {
      period: z.enum(USAGE_PERIODS).optional().describe('today (default), week (from Monday), 7d or 30d (the last 7 or 30 days, today included)'),
      from: z.string().optional().describe('Instead of period: YYYY-MM-DD or an ISO time'),
      to: z.string().optional().describe('YYYY-MM-DD (the whole day) or an ISO time. Default now'),
      group: z.enum(USAGE_GROUPS).optional().describe('Default repo'),
      top: z.number().int().min(1).max(TOP_MAX).optional().describe(`How many of the costliest tasks to list. Default ${TOP_DEFAULT}`),
    }, async (a) => {
      try {
        return ok(usageText(readUsage(a), a.group, a.top));
      } catch (e) {
        return fail((e as Error).message);
      }
    }),
    tool('create_task', 'Create a task and hand it to a Worker. Without worker_id it goes to the idle Worker that best knows the code (same repository, related past tasks, then the smaller context, same model), and a new Worker is created only when none fits; the result says which. With worker_id that Worker continues with its context; a Worker that still has an open task (running, waiting for an answer, or queued) takes a new task only with after_task_id on that task (or on one already chained after it), otherwise the call fails. A task that cannot start yet (after_task_id, no free Worker slot, a usage limit) waits with no Worker unless worker_id is given; its Worker is picked when it starts (with after_task_id, the Worker of that task first if it is idle and fits), and you are told which. With after_task_id the task waits until that task\'s PR (in a local-only repository: its branch) is merged, then starts automatically; if that task finishes without a PR (local-only: with nothing to merge) it starts then, and if it fails or its PR is closed unmerged the waiting task is cancelled and you are told.', taskFields, async (a) => {
      try {
        return ok((await handOut(d, a)).text);
      } catch (e) {
        return fail(`Could not create the task: ${(e as Error).message}`);
      }
    }),
    tool('task_detail', 'Show one task\'s instructions, status, result and spend.', { task_id: z.string() }, async (a) => {
      const task = store.task(a.task_id);
      if (!task) return fail('No such task.');
      const spend = task.spend ? { ...task.spend, note: spendUnsure(task) ? `${SPEND_NOTE} ${UNSURE_NOTE}` : SPEND_NOTE } : undefined;
      // The approved plan as its parsed steps; its whole text stays in the Worker's log.
      const plan = task.plan ? { ...task.plan, text: undefined } : undefined;
      return ok(JSON.stringify({ ...task, seenCommentIds: undefined, ownCommentRefs: undefined, commentReads: undefined, request: undefined, spend, plan }, null, 2));
    }),
    tool('read_result', 'Read a task\'s whole final report as its Worker wrote it, with nothing cut (read_worker and task_detail cut long messages), and its FILE: and LINK: lines. A very long report comes in pages: pass the offset the result names to read on. Use it when a summary or a cut message leaves out what you need (a recommendation, a list of findings).', {
      task_id: z.string(),
      offset: z.number().int().min(0).optional().describe('Character offset to read on from, as the previous page named. Default 0.'),
    }, async (a) => {
      const v = await readResult(a.task_id, a.offset);
      if (!v) return fail(`No such task: ${a.task_id}`);
      return v.error ? fail(v.text) : ok(v.text);
    }),
    tool('edit_summary', 'Correct a summary that is wrong or stale (for example it still says a branch waits to merge after the merge): a finished task\'s result summary, or a topic\'s summary in the Today digest. Nothing else changes, the text before is kept, the edit is marked as yours, and undo puts the text before back. A corrected task summary has its Today topic written again from it.', {
      task_id: z.string().optional().describe('A finished task: its result summary'),
      topic: z.string().optional().describe('A topic of the Today digest, by its name (a task with no topic: its title or id): its summary that day'),
      day: z.string().optional().describe('With topic: YYYY-MM-DD. Default today'),
      text: z.string().optional().describe('The corrected text, one line. Not with undo'),
      undo: z.boolean().optional().describe('Put back the text before the last edit'),
    }, async (a) => {
      if (!!a.task_id === !!a.topic) return fail('Give task_id or topic, one of them.');
      if (a.undo && a.text !== undefined) return fail('Give text or undo, not both.');
      let text: string | null = null;
      if (!a.undo) {
        const v = editText(a.text);
        if ('error' in v) return fail(v.error);
        text = v.text;
      }
      const now = new Date();
      const at = now.toISOString();
      const undo = a.undo ? '' : ' Undo with edit_summary undo.';
      if (a.task_id) {
        const task = store.task(a.task_id);
        if (!task) return fail(`No such task: ${a.task_id}`);
        const r = editSummary(task, text, at);
        if ('error' in r) return fail(r.error);
        editFirst(task, r.was, r.summary);
        task.summary = r.summary;
        if (r.edits) task.summaryEdits = r.edits;
        else delete task.summaryEdits;
        store.changed();
        d.acted();
        return ok(`${task.id}'s summary now reads: ${r.summary ?? '(none)'}\nBefore: ${r.was ?? '(none)'}\nIts Today topic is written again from it.${undo}`);
      }
      const day = a.day?.trim() || dayKey(now);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return fail('day takes YYYY-MM-DD.');
      if (day < dayStep(dayKey(now), -NOTES_KEPT_DAYS) || day > dayKey(now)) return fail(`Today keeps the summaries of the last ${NOTES_KEPT_DAYS} days only.`);
      const r = editNote(dayWork(store.data.tasks, day, now, automations.loops()), dayNotes(day), a.topic!, text, at);
      if ('error' in r) return fail(r.error);
      store.data.today = { ...cleanNotes(store.data.today, now), [day]: r.notes };
      store.data.todayEdited = at;
      store.changed();
      d.acted();
      return ok(`The Today summary of "${r.name}" on ${day} now reads: ${r.now ?? '(none: its tasks stand in)'}\nBefore: ${r.was ?? '(none)'}\nIt stays until its tasks change.${undo}`);
    }),
    tool('find_similar_tasks', 'Before creating work, find the past and open tasks closest to it, to avoid a duplicate or to continue on the Worker that did it: each with why (shared words of its title, topic, scope or prompt, and files both name or its branch changed).', {
      description: z.string().describe('The work in words, with the files it names'),
      repo: z.string().optional(),
      limit: z.number().int().min(1).max(SIMILAR_MAX).optional(),
    }, async (a) => ok(similarText(similarTasks(a.description, store.data.tasks, { repo: a.repo, limit: a.limit }), clock))),
    tool('revert_task', 'Revert a merged task: a new tracked task whose Worker reverts the squash commit of that task on a branch, resolves conflicts where later commits changed the same lines (or stops and reports when it cannot cleanly), runs the tests and build, and merges it like any task (a PR squash-merged on GitHub; merged into the default branch in a local-only repository). Both tasks link to each other. Use it when the user asks to revert, undo or back out merged work, instead of writing a revert task by hand. Refused for a task that is not merged or is already reverted.', {
      task_id: z.string().describe('The merged task to revert'),
      reason: z.string().describe('Why, in the words of the user; it goes into the revert task and its PR'),
    }, async (a) => {
      try {
        const { task, worker, commit, conflicts } = await revertTask(a.task_id, a.reason, 'dispatcher', d.turnLoop(), d.request.now);
        d.acted();
        store.handout(assignedEvent(task, worker, false), task.id);
        const trial = conflicts === null ? '' : conflicts.length ? ` A trial revert conflicts in ${conflicts.join(', ')}: its Worker resolves them or reports that it cannot.` : ' A trial revert is clean.';
        return ok(`${task.id} reverts ${a.task_id}${commit ? ` (commit ${commit.slice(0, 8)})` : ''}${worker ? `, on ${worker.id}` : ', queued until a Worker can take it'}.${trial}`);
      } catch (e) {
        return fail(`Could not revert: ${(e as Error).message}`);
      }
    }),
    tool('rerun_task', 'Run an ended task (done, failed or cancelled) again as a new task with the same request, when the user asks.', {
      task_id: z.string(),
      new_worker: z.boolean().optional().describe('true: on a new Worker; left out, its own again.'),
      request: z.string().optional().describe('A changed request in place of the old one, whole.'),
      user_said: userSaid,
    }, async (a) => {
      const no = needsWord(d, a.user_said, 'running a task again');
      if (no) return fail(no);
      return attempt(async () => {
        const r = await rerunTask(a.task_id, a.new_worker ? 'copy' : 'again', a.request, [], null);
        d.acted();
        return `${a.task_id} runs again as ${r.id}${r.worker ? ` on ${r.worker}` : ', waiting for a Worker'}.`;
      });
    }),
    tool('pick_attempt', 'Pass on which of compare_task\'s two attempts the user picked in their message: its Worker then opens the PR. Never your own choice, also while the user is away.', {
      task_id: z.string().describe('The picked attempt.'),
      user_said: userSaid,
    }, async (a) => {
      const no = needsWord(d, a.user_said, 'picking an attempt');
      if (no) return fail(no);
      return attempt(async () => {
        if (!await pickAttempt(a.task_id)) throw new Error(`${a.task_id} cannot be picked: it is no finished attempt of a comparison still open.`);
        d.acted();
        return `Picked ${a.task_id}; its Worker goes on to the PR.`;
      });
    }),
    tool('compare_task','Give one code task to two new Workers on different models, so the user can compare the two attempts and pick one. Each attempt commits on its own branch without pushing or opening a PR; the user picks in the inbox, and only the picked one opens a PR. It uses twice the usage, so use it only when the user asks to compare approaches or models, or for a design question with more than one reasonable answer.', {
      title: z.string().describe('Short task name'),
      prompt: z.string().describe('Instructions, the same for both attempts: background, desired result, definition of done.'),
      repo: z.string().describe('Repository name'),
      skills: z.array(z.string()).optional().describe('Skills both Workers must use, by name without "/". Always pass every skill the user picked ("[Skills the user picked: ...]"), as for create_task.'),
    }, async (a) => {
      try {
        // A bot's turn makes the bot's tasks, which plan first when the bot does.
        const owner = d.taskBot(undefined);
        if ('error' in owner) return fail(`Could not start the comparison: ${owner.error}`);
        // The user's skills reach both attempts as they reach create_task's task (shared/preset.ts comparePicks).
        const picked_skills = comparePicks(d.preset, a.skills, d.userSkills);
        const st = loadSettings();
        const pair = compareModels(st.workerModel, st.designModel, cachedModels().models.map((m) => ({ id: m.id, provider: providerOf(m.id, cachedModels().models) })), [...new Set(accounts.list().map((x) => x.provider))]);
        if (!pair) return fail('A comparison needs two different models, and only one is available.');
        const compare = { group: uid() };
        const made: Awaited<ReturnType<typeof createTask>>[] = [];
        for (const model_id of pair) {
          try {
            made.push(await createTask({ title: `${a.title} (${modelLabel(model_id)})`, prompt: `${a.prompt}\n\n${COMPARE_NOTE}`, kind: 'code', repo: a.repo, new_worker: true, model_id, compare, skills: a.skills, picked_skills, bot_id: owner.bot, loop_turn: d.turnLoop(), turn_request: d.request.now }));
          } catch (e) {
            // One attempt alone compares nothing: the one that started is called off too.
            const undone = await Promise.all(made.map((m) => undoAttempt(m.task)));
            return fail(`Could not start the comparison: ${(e as Error).message}${undone.length ? ` ${undone.join(' ')}` : ''}`);
          }
        }
        d.acted();
        for (const m of made) store.handout(assignedEvent(m.task, m.worker, false), m.task.id);
        return ok(`Two attempts started: ${made.map((m) => `${m.task.id} on ${m.worker?.id} (${m.worker ? modelLabel(m.worker.model) : ''})`).join(' and ')}. Neither opens a PR. The user picks one in the inbox once they finish; do not pick for them.`);
      } catch (e) {
        return fail(`Could not start the comparison: ${(e as Error).message}`);
      }
    }),
  ];
}
