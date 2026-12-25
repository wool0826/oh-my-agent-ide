// create_task's fields and hand-out, shared with schedule_task and create_chain (split from dispatcher.ts, T-0523).
import { z } from 'zod';
import { OLLAMA_PERMITS, type OllamaPermit } from '../../../shared/ollamaPermit';
import { cachedModels } from '../../models';
import { providerOf } from '../../../shared/models';
import { applyPreset } from '../../../shared/preset';
import { accounts } from '../../accounts';
import { store } from '../../store';
import { loadSettings } from '../../settings';
import { EFFORTS, type Effort, type Task } from '../../../shared/types';
import { isLocalRepo } from '../../../shared/localRepo';
import { EFFORT_FIELD } from '../../../shared/taskEffort';
import { waitsForSlot } from '../../../shared/slots';
import { isUsageHeld } from '../../../shared/usageHold';
import { scheduledText } from '../workers/schedule';
import { overlapNote } from '../../../shared/overlap';
import { userPicks } from '../../../shared/skills';
import { buildFrom, mockupTaskOf } from '../../../shared/mockupPick';
import { pinWaitNote, usageHoldNote } from '../dispatcher/lines';
import { assignedEvent, createTask } from '../dispatcher/tasks';
import type { Dispatcher } from '../dispatcher';

/** create_task's fields; schedule_task takes them for a new task, create_chain most of them per task (T-0484). */
export const taskFields = {
  title: z.string().describe('Short task name'),
  prompt: z.string().describe('Instructions for the Worker: background, desired result, definition of done. Include any attached file paths.'),
  scope: z.object({
    target: z.string().describe('What the request is about, as specific as you can: the screen element, feature or task (e.g. "the resource chip in the top bar")'),
    change: z.string().optional().describe('What changes'),
    keep: z.string().optional().describe('What stays as it is (e.g. "other screens; no element added or removed")'),
  }).optional().describe('Pin it for every task made from a user request: the chat shows it as one line before the handout and the Worker reads it first. Go ahead without asking.'),
  kind: z.enum(['code', 'other']).describe('code: change a repository and open a PR. other: research, documents, reports, UI mock-ups. A code task that adds a screen or changes a screen\'s structure comes only after a mock-up task (other) and the user\'s pick in the decision inbox, made with mockup_task_id, which adds the chosen option and its link to its prompt; small fixes (wording, spacing, colours, a bug) go straight to code.'),
  repo: z.string().optional().describe('Repository name for code tasks'),
  topic: z.string().optional().describe('The feature or area it belongs to, in 1 to 3 words (e.g. "Today view", "CI removal"): the Today view groups the tasks of a day by it. Give one to every task. Reuse the exact label of earlier tasks on the same feature (list_workers shows it in brackets after their titles); a mock-up and the code task built from it share one. Follow-ups, reruns and tasks chained with after_task_id keep the label of their task when you leave it out.'),
  area: z.string().optional().describe('The part of the product it changes, in 1 to 3 words (a screen, panel or subsystem, e.g. "Today view", "Merge queue"), when you know it: the Today view tags the task with it. Reuse the exact name earlier tasks of the repository used. Left out, the Today summary names it.'),
  worker_id: z.string().optional(),
  new_worker: z.boolean().optional().describe('Always start a new Worker, even if an idle one knows the code. Only when the user asks for a fresh Worker.'),
  model: z.enum(['opus', 'fable']).optional().describe('Default opus. fable only for deep design work'),
  model_id: z.string().optional().describe('An exact model id from list_accounts (e.g. claude-opus-5-5, or an Ollama model such as qwen3-coder:30b), when the user names a model or version ("opus 5.5", "qwen on Ollama"). Wins over model.'),
  account: z.string().optional().describe('Only when the user names an account: its label from list_accounts (case does not matter). The task then runs only on that account: an idle Worker is reused only if its session is on it, else a new Worker starts there; while that account is off or at its limit the task waits in the queue for it and never moves to another account. An unknown account or one whose provider cannot run the model fails the call.'),
  permission: z.enum(OLLAMA_PERMITS as [OllamaPermit, ...OllamaPermit[]]).optional().describe('Only for a task on an Ollama model or account, when the user asks for it: what its Worker runs without a permission card. ask: every shell or other call Claude Code asks about raises a card. safe: reads, and shell lines that only read or run the project tests, lint or build, go ahead; the rest asks. all: everything goes ahead without asking (no safety net; only when the user says so). Omitted: the setting of the account (list_accounts). Ignored on Claude and ChatGPT accounts.'),
  after_task_id: z.string().optional().describe('Start only after this task\'s PR is merged, or its branch in a local-only repository (e.g. a follow-up that needs the merged change)'),
  mockup_task_id: z.string().optional().describe('For a code task built from a mock-up: the mock-up task\'s id. The app adds the mock-up and the option the user picked on its decision card (with that option\'s link) to the prompt, takes the mock-up\'s repo, topic, area and scope when you leave them out, and links the two tasks. Fails while that card is still open.'),
  hold: z.boolean().optional().describe('Queue it held: it takes no Worker or slot and nothing starts it until the user starts it from the queue or tells you to (start_task). Only when the user says to queue it for later, on their go ("queue it, I\'ll say when", "don\'t start yet"). With after_task_id it starts once both happened: released and that PR merged. Not with worker_id or new_worker.'),
  effort: z.enum(EFFORTS as [Effort, ...Effort[]]).optional().describe(EFFORT_FIELD),
  plan_first: z.boolean().optional().describe('The Worker investigates read-only and proposes a plan; the user approves it in the decision inbox before any change, and the same Worker then carries it out. Use when the user asks to see a plan first, or the change is large, risky, or ambiguous. Write the prompt for the whole job, not "plan only".'),
  budget_usd: z.number().positive().optional().describe('Spend budget for this task in USD (API-equivalent estimate), only when the user names one; omit for the default from settings. Passing it marks the task and tells the user once; the task keeps going.'),
  skills: z.array(z.string()).optional().describe('Skills the Worker must use, by name without "/". Always pass every skill the user picked ("[Skills the user picked: ...]"). You may add a skill list_repos names for that repository when it clearly fits the task; the user sees which ones you added. The repository\'s "always added" skills are added by the app.'),
  bot: z.string().optional().describe('In a "[Bot: name]" turn, the bot\'s name; left out, the task is the turn\'s bot\'s. Ignored in other turns.'),
  role: z.enum(['bot-builder']).optional().describe('bot-builder: the user wants a bot that checks or fetches something by itself on a timer (a script), or wants such a bot\'s script changed. Use kind other, the bot\'s repository as repo, and the user\'s request as the prompt; the Worker gets the builder\'s rules and tools and proposes the bot for the user\'s approval.'),
};
/** What a task waiting on another waits for: that one's PR, or its branch in a local-only repository (T-0601). */
export const mergeOf = (task: Task) => {
  const dep = store.task(task.afterTaskId ?? '');
  return isLocalRepo(dep?.repo ? store.repo(dep.repo) : null) ? `${task.afterTaskId}'s branch` : `${task.afterTaskId}'s PR`;
};
/** create_task's hand-out, shared by schedule_task and create_chain: the task, its Worker if it has one, and the text for the Dispatcher. Throws why it could not. */
export const handOut = async (d: Dispatcher, a: z.infer<z.ZodObject<typeof taskFields>> & { start_at?: string }) => {
  const owner = d.taskBot(a.bot);
  if ('error' in owner) throw new Error(owner.error);
  // The skill chips the user sent the message with (shared/preset.ts) go to the task with the Dispatcher's;
  // a skill the user picked earlier counts as theirs when the Dispatcher passes it on in a later turn.
  const given = applyPreset(a, d.preset);
  // A code task built from a mock-up (T-0520): the pick on its card goes into the prompt, and the two tasks link.
  const mockId = a.mockup_task_id ? mockupTaskOf(a.mockup_task_id, [], store.data.tasks) : null;
  if (a.mockup_task_id && !mockId) throw new Error(`No such task: ${a.mockup_task_id}`);
  const mock = mockId ? store.task(mockId) ?? null : null;
  const args = mock ? buildFrom(given, mock, store.data.decisions) : given;
  if ('error' in args) throw new Error(args.error);
  const { task, worker: w, reused } = await createTask({ ...args, by_kind: true, picked_skills: userPicks(args.picked_skills, a.skills, d.userSkills), bot_id: owner.bot, ...(mock ? { mockup_of: mock.id } : {}) }, (x) => d.sayScope(x.scope ?? null));
  d.acted();
  store.handout(assignedEvent(task, w, !!a.worker_id || !!reused), task.id);
  const wait = task.held && task.startAt ? ` ${scheduledText(task)}`
    : task.held
    ? ` It is held: nothing starts it until the user starts it from the queue or tells you to (start_task)${task.status === 'blocked' ? `, and ${mergeOf(task)} is merged` : ''}.`
    : isUsageHeld(task) ? usageHoldNote(task)
    : waitsForSlot(task)
    ? ` All ${loadSettings().maxWorkers} Worker slots are in use; it waits in the queue and starts by itself when one frees up.`
    : task.status === 'queued' && task.account ? pinWaitNote(task)
    : task.status === 'queued' ? (accounts.wait(providerOf(task.model ?? loadSettings().workerModel, cachedModels().models))?.kind === 'off' || accounts.allPaused()
      ? ' Every account is switched off in Settings; it waits in the queue and starts when the user switches one on.'
      : ' Every account is held by a usage limit or switched off; it starts when the first one can take it.')
    : task.status === 'blocked' ? ` It starts when ${mergeOf(task)} is merged.` : '';
  const on = task.account ? ` It runs only on ${accounts.labelOf(task.account)}.` : '';
  const perm = task.ollamaPermit ? ` On an Ollama account it runs with permission ${task.ollamaPermit}.` : '';
  const dropped = a.effort && !task.effort ? ` Effort ${a.effort} was not applied: the user fixed effort in Settings (${loadSettings().workerEffort}).` : '';
  // The effort the app set by the kind of task (T-0528), so the Dispatcher can amend it while the task waits.
  const byKind = !a.effort && task.effort ? ` Effort ${task.effort}: the default for this kind of task${w ? '' : '; amend it with update_task if it needs more'}.` : '';
  const from = mock ? ` Built from mock-up ${mock.id}: the pick is in its prompt and the two tasks link to each other.` : '';
  const notes = `${from}${on}${perm}${wait}${dropped}${byKind}${overlapNote(task, task.overlaps ?? [], store.data.tasks)}`;
  if (!w) return { task, worker: null, text: `${task.id} is queued with no Worker yet: one is picked when it can start${task.afterTaskId ? ` (the Worker of ${task.afterTaskId} if it is free then)` : ''}, and you are told which.${notes}` };
  const how = reused ? ` Reused ${w.id}: ${reused}.` : a.worker_id ? '' : ` ${w.id} is a new Worker: no idle Worker${task.repo ? ` on ${task.repo}` : ''}${task.account ? ` and on ${accounts.labelOf(task.account)}` : ''} fit (busy, compacting, or none yet).`;
  return { task, worker: w, text: `${task.id} assigned to ${w.id}.${how}${notes}` };
};
