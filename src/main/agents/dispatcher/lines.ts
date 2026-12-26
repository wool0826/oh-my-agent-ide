// What the board tools say of Workers, tasks and accounts: the lines of list_workers, read_worker and read_result,
// and why a task or a message waits (split from dispatcher.ts, T-0588).

import { workers, modelLabel } from '../workers';
import { accounts } from '../../accounts';
import { store } from '../../store';
import { currentTask } from '../../../shared/currentTask';
import { oneLine } from '../../util';
import { CURRENT, isMerged } from '../../../shared/taskStatus';
import { type Task, type Worker } from '../../../shared/types';
import { isQueued } from '../../../shared/queue';
import { waitsForSlot } from '../../../shared/slots';
import { isUsageHeld } from '../../../shared/usageHold';
import { localStamp } from '../../../shared/schedule';
import { resultView, taskMark, taskReport } from '../../../shared/taskReport';
import { newWorkLine } from '../../../shared/routing';
import { hourMinute } from '../../../shared/clockText';
import { stepView } from '../../../shared/steps';
import { statusWord } from '../../../shared/workerState';
import { commandNote } from '../../../shared/longCommand';

/** A task's status for the Dispatcher; a queued one says what it waits for. */
function statusLine(x: Task) {
  if (x.status !== 'queued') return x.status;
  return waitsForSlot(x) ? 'queued for a free Worker slot' : 'queued until a usage limit resets';
}

/** Local time of something a Worker said, for the Dispatcher: HH:MM, with the date when it was not today. */
export function clock(iso: string) {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  const time = hourMinute(d);
  return d.toDateString() === new Date().toDateString() ? time : `${p(d.getMonth() + 1)}-${p(d.getDate())} ${time}`;
}

export function workerLine(id: string) {
  const w = store.worker(id)!;
  const tasks = w.taskIds.map((x) => store.task(x)).filter(Boolean) as Task[];
  const last = tasks[tasks.length - 1];
  const idleDays = Math.floor((Date.now() - Date.parse(w.lastActiveAt)) / 86400_000);
  // The plan of an open task; a finished task's steps are history.
  const steps = last && CURRENT.has(last.status) ? stepView(last) : null;
  // Idle between two turns of its running task is still at work (T-0348).
  const status = statusWord(w, currentTask(w, (x) => store.task(x)));
  return `- ${w.id} [${status}] ${w.repo ?? 'general'}, ${modelLabel(w.model)}${w.accountId ? `, account ${accounts.labelOf(w.accountId)}` : ''}, context ${Math.round(w.contextTokens / 1000)}K` +
    `${idleDays ? `, last active ${idleDays} day(s) ago` : ''}${w.statusText ? `\n  Now: ${oneLine(w.statusText, 120)}` : ''}` +
    `\n  Tasks: ${tasks.map((x) => `${x.id} ${x.title}${x.topic ? ` [${x.topic}]` : ''} (${statusLine(x)}${x.prUrl ? ` ${x.prUrl}` : ''}${isMerged(x) ? ' merged' : ''})`).join('; ') || 'none'}` +
    `${steps ? `\n  Steps: ${steps.done}/${steps.total} done${steps.allDone ? '' : `, now: ${steps.current}`}` : ''}` +
    `${last?.summary ? `\n  Latest result${last.summaryEdits?.length ? ' (edited by you)' : ''}: ${oneLine(last.summary, 160)}` : ''}` +
    `${last?.links?.length ? `\n  Links: ${last.links.join(' ')}` : ''}` +
    `${w.ask ? `\n  Has not answered your question yet (asked ${clock(w.ask.at)}): ${oneLine(w.ask.text, 200)}` : ''}` +
    `${w.request ? `\n  Waits for your answer (since ${clock(w.request.at)}): ${oneLine(w.request.text, 300)}` : ''}` +
    `\n  New work: ${newWorkLine(w, store.data.tasks)}`;
}

/**
 * What read_worker shows: the Worker's line, then the latest messages of its conversation, long ones cut so a look
 * stays cheap. Null when there is no such Worker.
 */
export async function readWorker(id: string, last = 10) {
  const w = store.worker(id);
  if (!w) return null;
  const { items, total } = await store.readLog(w.id, undefined, last);
  const cut = (s: string) => (s.length > 1500 ? `${s.slice(0, 1500)}… (${s.length - 1500} more characters cut)` : s);
  return `${workerLine(w.id)}\n\nConversation (latest ${items.length} of ${total} messages, oldest first)\n` +
    (items.map((i) => `[${clock(i.ts)} ${i.from}] ${cut(i.text.trim())}`).join('\n\n') || '(empty)');
}

/** Log lines read back at a time, and pages read at most, looking for a task's report. */
const REPORT_PAGE_LINES = 500;
const REPORT_PAGES = 20;

/**
 * What read_result shows (T-0483): the task's latest full report from its Worker's log, read back a page at a time
 * until one is found, from `offset`. Null when there is no such task.
 */
export async function readResult(id: string, offset = 0) {
  const task = store.task(id);
  if (!task) return null;
  let report: ReturnType<typeof taskReport> = null;
  let searched: number | null = null;
  if (task.workerId) {
    const items: Awaited<ReturnType<typeof store.readLog>>['items'] = [];
    let before: number | undefined;
    for (let n = 0; n < REPORT_PAGES; n++) {
      const page = await store.readLog(task.workerId, before, REPORT_PAGE_LINES);
      items.unshift(...page.items);
      // A report counts only once the message that handed the task over is read too.
      if (page.items.some((i) => taskMark(i) === id)) report = taskReport(items, id);
      if (report || page.start === 0 || !page.items.length) break;
      // The log goes back further than is read: the report may be older.
      if (n === REPORT_PAGES - 1) searched = items.length;
      before = page.start;
    }
  }
  return resultView(task, report, offset, searched);
}

/**
 * The accounts the user switched off in Settings, after the Workers in list_workers: nothing new starts on them, so
 * they add no capacity. Empty when every account is on.
 */
export function accountsOffLines(list: { label: string; paused: boolean; pausedUntil: string | null }[]) {
  const off = list.filter((a) => a.paused);
  if (!off.length) return '';
  const each = off.map((a) => `- ${a.label}: off${a.pausedUntil ? ` until ${clock(a.pausedUntil)}` : ' until the user switches it on'}`).join('\n');
  const all = off.length === list.length
    ? ' Every account is off: new tasks wait in the queue and start when the user switches one on. Do not promise when.'
    : ' Tasks run on the other accounts; do not count these as capacity.';
  return `\n\nAccounts switched off in Settings (no new task, Worker or Dispatcher session starts on them; work running on them moves to an account that is on, or waits for one; a task pinned to one of them waits for it):${all}\n${each}`;
}

/** Tasks waiting to start with no Worker yet (T-0146), after the Workers in list_workers; empty when there are none. */
export function unassignedLines() {
  const xs = store.data.tasks.filter((x) => isQueued(x) && !x.workerId);
  if (!xs.length) return '';
  const off = accounts.allPaused();
  const why = (x: Task) => x.held && x.startAt ? `scheduled for ${localStamp(x.startAt)}${x.status === 'blocked' ? `, and after ${x.afterTaskId}` : ''}` : x.held ? `held until the user starts it (start_task)${x.status === 'blocked' ? `, and after ${x.afterTaskId}` : ''}` : isUsageHeld(x) ? `held near the usage limit until about ${clock(x.usageHold!)} (the user can start it now from the queue)` : x.status === 'blocked' ? `starts after ${x.afterTaskId}` : waitsForSlot(x) ? 'waits for a free Worker slot' : x.account ? `waits for its account ${accounts.labelOf(x.account)}` : off ? 'waits for an account to be switched on' : 'waits for a usage limit to reset';
  return `\n\nWaiting for a Worker (one is picked when each can start; update_task and cancel_task work on them):\n${xs.map((x) => `- ${x.id} ${x.title}${x.repo ? ` (${x.repo})` : ''}: ${why(x)}`).join('\n')}`;
}

/** Why a task pinned to an account (T-0334) waits, for the Dispatcher: that account, never another. */
export function pinWaitNote(task: Task) {
  const w = accounts.pinWait(task.account!, task.model ?? null);
  const name = accounts.labelOf(task.account!);
  if (!w || w.kind === 'gone') return '';
  const why = w.kind === 'off' ? 'is switched off in Settings'
    : w.kind === 'pause' ? `is switched off until ${clock(new Date(w.at!).toISOString())}`
    : `is at its usage limit${w.at ? ` until ${clock(new Date(w.at).toISOString())}` : ''}`;
  return ` ${name} ${why}; the task waits in the queue and starts on ${name} when it can take it. It does not move to another account.`;
}

/** Why a new task is held near the usage limit (T-0579, shared/usageHold.ts) and until when, for the Dispatcher. */
export function usageHoldNote(task: Task) {
  return ` It is held near the usage limit: ${task.account ? `${accounts.labelOf(task.account)} is` : 'every account that is on is'} forecast to run out before its reset (Settings > Accounts > Usage warning). It starts by itself at about ${clock(task.usageHold!)}, when the first limit resets, or sooner if the forecast clears. Running tasks go on. The user can start it now from its queue row; reorder_queue with priority urgent starts it too.`;
}

/** Said after a message went out, when a running command was in its way (T-0604). A Worker that waits for the user reads it after that. */
export async function wayNote(w: Worker): Promise<string> {
  return w.status === 'waiting' ? '' : commandNote(w.id, await workers.commandsInWay(w.id));
}

/** What the Dispatcher is told when a message or question could not go to the Worker right away. */
export function heldNote(how: 'slot' | 'limit' | 'paused', w: Worker) {
  const cur = workers.currentTask(w);
  if (how === 'paused') return `Held: ${cur?.id ?? 'its task'} is paused, and the message goes out when it is resumed (resume_task).`;
  return how === 'slot'
    ? `Held: ${cur?.id ?? 'its task'} waits for a free Worker slot, and the message goes out when it starts.`
    : 'Held: a usage limit holds every account, and the message goes out when the first one resets.';
}
