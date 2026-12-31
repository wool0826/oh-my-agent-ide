// The Dispatcher's board tools for Workers and accounts: list, message, ask, read, stop (split from dispatcher.ts, T-0523).
import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { cachedModels } from '../../models';
import { workers } from '../workers';
import { accounts } from '../../accounts';
import { store } from '../../store';
import { loadSettings } from '../../settings';
import { t } from '../../i18n';
import { type Task } from '../../../shared/types';
import { BOARD_FILTERS, type Reached, broadcastTargets, broadcastText, deliveryOf, messageBlock } from '../../../shared/taskBoard';
import { accountListText, matchAccount } from '../../../shared/accountPin';
import { ASSIGN_MODES, assignMode, type AssignMode } from '../../../shared/accountPause';
import { archiveWorker } from '../../workerArchive';
import { ok, fail } from './reply';
import { attempt, needsWord, userSaid } from './word';
import { clock, workerLine, readWorker, accountsOffLines, unassignedLines, heldNote, wayNote } from '../dispatcher/lines';
import type { Dispatcher } from '../dispatcher';

export function workersTools(d: Dispatcher) {
  return [
    tool('list_workers', 'List Workers, their status and past tasks. Check for a Worker with relevant context before assigning new work.', {
      include_archived: z.boolean().optional(),
    }, async (a) => {
      const ws = store.data.workers.filter((w) => a.include_archived || w.status !== 'archived');
      const list = ws.length ? ws.map((w) => workerLine(w.id)).join('\n') : 'No Workers.';
      return ok(`${list}${unassignedLines()}${accountsOffLines(accounts.views())}`);
    }),
    tool('list_accounts', 'List the accounts (label, provider, on or off, usage limit, usage, the Workers on each; for an Ollama server its models and its permission setting instead of usage) and the model ids, for create_task\'s account, model_id and permission.', {}, async () => {
      const s = loadSettings();
      return ok(accountListText({
        accounts: accounts.views(), workers: store.data.workers, models: cachedModels().models,
        defaults: { worker: s.workerModel, design: s.designModel }, time: (ms) => clock(new Date(ms).toISOString()),
      }));
    }),
    tool('set_account', 'Switch an account on, off, or off for an hour, or rename it, when the user asks. Off: nothing new starts on it and its Workers move to another account. Adding, removing and signing in stay with the user, in Settings.', {
      account: z.string().describe('Its label (list_accounts).'),
      state: z.enum(ASSIGN_MODES as [AssignMode, ...AssignMode[]]).optional(),
      label: z.string().optional().describe('A new label.'),
      user_said: userSaid,
    }, async (a) => {
      const no = needsWord(d, a.user_said, 'changing an account');
      if (no) return fail(no);
      const list = accounts.list();
      const x = matchAccount(list, a.account);
      if (!x) return fail(`No account "${a.account}". The accounts: ${list.map((y) => y.label).join(', ') || 'none'}.`);
      const label = a.label?.trim();
      if (!a.state && !label) return fail('Nothing to change: give state or label.');
      const taken = label ? matchAccount(list, label) : null;
      if (taken && taken.id !== x.id) return fail(`Another account is named "${taken.label}".`);
      const said: string[] = [];
      if (a.state) {
        const was = assignMode(x);
        accounts.setAssign(x.id, a.state);
        said.push(`${x.label}: ${was} → ${a.state}.`);
      }
      if (label) {
        const was = x.label;
        accounts.rename(x.id, label);
        said.push(`Label: ${was} → ${label}.`);
      }
      return ok(said.join(' '));
    }),
    tool('archive_worker', 'Archive an idle Worker (its session closes and its worktree is removed; one with uncommitted changes or an open PR stays), or bring an archived one back. Only when the user asks; idle Workers are archived by themselves after a while.', {
      worker_id: z.string(),
      restore: z.boolean().optional().describe('true brings an archived Worker back.'),
      user_said: userSaid,
    }, async (a) => {
      const no = needsWord(d, a.user_said, 'archiving a Worker');
      if (no) return fail(no);
      const w = store.worker(a.worker_id);
      if (!w) return fail(t('err.noWorker', { id: a.worker_id }));
      if ((w.status === 'archived') !== !!a.restore) return ok(`${w.id} is ${a.restore ? 'not archived' : 'archived already'}.`);
      return attempt(async () => {
        if (a.restore) {
          await workers.unarchive(w);
          return `${w.id} is back.`;
        }
        const { kept } = await archiveWorker(w.id);
        return `Archived ${w.id}.${kept === 'dirty' ? ' Its folder stayed: it holds uncommitted changes.' : kept === 'task' ? ' Its folder stayed: a task still needs it.' : ''}`;
      });
    }),
    tool('send_to_worker', 'Send further instructions to a running or idle Worker. It is also how you answer what a Worker asked you for. To get an answer from a Worker, use ask_worker instead. Instructions to a Worker whose last code task is over (PR merged or closed, or done with no PR) do not reopen it: if they bring new commits, the app opens a follow-up task linked to it, titled `title`. A PR still open is fixed in place.', {
      worker_id: z.string(),
      message: z.string(),
      title: z.string().optional().describe('Short title for the follow-up task new commits would open; default: the first line of message'),
    }, async (a) => {
      try {
        const w = store.worker(a.worker_id);
        const no = w && d.mayWrite(w.id);
        if (no) return fail(no);
        const how = await workers.send(a.worker_id, 'dispatcher', a.message, false, a.title ?? null);
        d.wrote(a.worker_id);
        return ok(how === 'sent' ? `Sent. ${await wayNote(w!)}`.trim() : heldNote(how, w!));
      } catch (e) {
        return fail((e as Error).message);
      }
    }),
    tool('broadcast_instruction', 'Give one instruction to many tasks in one call, each the way its state takes it: running or waiting, a message to its Worker (as send_to_worker); paused, a message that goes with the resume; queued, blocked or held, added to its prompt (as update_task append), so a task with no Worker yet gets it too. Default: every open task but those whose PR only waits to merge (pr_open: name it in status or task_ids). The result lists each task and how it was reached.', {
      message: z.string().describe('The instruction, complete on its own'),
      status: z.array(z.enum(BOARD_FILTERS)).optional().describe('Only tasks in these states'),
      repo: z.string().optional(),
      topic: z.string().optional(),
      task_ids: z.array(z.string()).optional().describe('Only these tasks (any state, unless status is given too)'),
    }, async (a) => {
      const { targets, unknown, filtered } = broadcastTargets(store.data.tasks, { status: a.status, repo: a.repo, topic: a.topic, task_ids: a.task_ids });
      const out: Reached[] = [];
      // A message reaches a Worker once, for the task it is on.
      const toWorker = async (task: Task): Promise<Reached> => {
        const base = { id: task.id, title: task.title, worker: task.workerId };
        const w = task.workerId ? store.worker(task.workerId) : null;
        const block = messageBlock(task, w ? workers.currentTask(w)?.id : null, !!w?.request);
        if (!w || block) return { ...base, how: 'failed', why: block ?? 'no Worker yet' };
        const no = d.mayWrite(w.id);
        if (no) return { ...base, how: 'failed', why: no };
        const how = await workers.send(w.id, 'dispatcher', a.message, false, null);
        d.wrote(w.id);
        return how === 'sent' ? { ...base, how: 'message', why: await wayNote(w) } : how === 'paused' ? { ...base, how: 'onResume' } : { ...base, how: 'message', why: heldNote(how, w) };
      };
      for (const task of targets) {
        const way = deliveryOf(task);
        try {
          if (way === 'finished') out.push({ id: task.id, title: task.title, how: 'finished' });
          else if (way !== 'prompt') out.push(await toWorker(task));
          else {
            try {
              const { changed } = workers.amendTask(task.id, { append: a.message }, 'dispatcher');
              if (changed.length) d.acted();
              out.push({ id: task.id, title: task.title, how: 'prompt' });
            } catch (e) {
              // Queued again after it started (a usage limit): its Worker holds the message until it goes on.
              const r = task.workerId && /already started/.test((e as Error).message) ? await toWorker(task) : null;
              out.push(r && r.how !== 'failed' ? r : { id: task.id, title: task.title, how: 'failed', why: [(e as Error).message, r?.why].filter(Boolean).join('; ') });
            }
          }
        } catch (e) {
          out.push({ id: task.id, title: task.title, how: 'failed', why: (e as Error).message });
        }
      }
      return ok(broadcastText(out, unknown, filtered));
    }),
    tool('ask_worker', 'Ask a Worker a question: what it found, where it stands, why it chose something. It answers from its own context without stopping its work, and no task is opened or reopened for it. The answer is not in this tool\'s result: it arrives by itself in a "[Worker updates]" message, which starts a turn of yours. Check read_worker first; what the Worker already said needs no question.', {
      worker_id: z.string(),
      question: z.string().describe('Complete on its own: say what you need back and why.'),
    }, async (a) => {
      try {
        const w = store.worker(a.worker_id);
        const no = w && d.mayWrite(w.id);
        if (no) return fail(no);
        const how = await workers.ask(a.worker_id, a.question);
        d.wrote(a.worker_id);
        const later = 'The answer arrives by itself in a "[Worker updates]" message. Tell the user in one line that you asked, and end your turn; do not ask again or check for it.';
        if (how !== 'sent') return ok(`${heldNote(how, w!)} ${later}`);
        return ok(w!.status === 'waiting'
          ? `Asked. ${w!.id} is waiting for the user to decide something, so it reads the question after that. ${later}`
          : ['Asked.', await wayNote(w!), later].filter(Boolean).join(' '));
      } catch (e) {
        return fail((e as Error).message);
      }
    }),
    tool('read_worker', "Read a Worker's side without disturbing it: its status, what it is doing now, what is unanswered between you, and the latest messages of its conversation (what it was told and what it said). Costs the Worker nothing, so look here before asking it.", {
      worker_id: z.string(),
      last: z.number().int().min(1).max(40).optional().describe('How many of the latest messages to show. Default 10.'),
    }, async (a) => {
      const view = await readWorker(a.worker_id, a.last);
      return view ? ok(view) : fail(t('err.noWorker', { id: a.worker_id }));
    }),
    tool('stop_worker', 'Stop what a Worker is doing (the session stays, so it can continue later).', { worker_id: z.string() }, async (a) => {
      if (!store.worker(a.worker_id)) return fail(t('err.noWorker', { id: a.worker_id }));
      const how = await workers.stop(a.worker_id, 'dispatcher');
      if (how === 'interrupted') return ok('Stopped.');
      if (how === 'stopped') return ok(`Stopped: ${a.worker_id} was between turns, so its open task is stopped and its slot is free. A message to ${a.worker_id} continues it.`);
      return ok(`Nothing was stopped: ${a.worker_id} has no turn under way and no open task.`);
    }),
  ];
}
