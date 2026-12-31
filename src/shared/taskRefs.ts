// A task named by its id in the app's text (T-0487): a status line, a chat message, a result, a card. Each known id
// becomes a chip whose card says the task's title, state, Worker and repository and whose press goes to the task;
// a status line also gives the title after it. An id the app does not know stays plain text.
import { chipNames, mapHtmlText, NO_LINK } from './htmlText';
import { isHeld } from './queue';
import type { Task } from './types';

/**
 * A task id in running text: not inside a word, a path or a branch (`agent/T-0482`, `docs/T-0470-fold.md`), nor a
 * longer number.
 */
const TASK_ID = /(?<![\w/\\.#-])T-\d{4,6}(?![\w-])/g;

/** The task ids a plain text names, once each and in order. */
export function taskIds(text: string): string[] {
  return [...new Set(String(text ?? '').match(TASK_ID) ?? [])];
}

/**
 * HTML with each task id in its text (not in a tag, nor inside code, a link or a control) given to `chip`; an id
 * `chip` answers null for stays as it is. Elements marked `data-tref` are skipped too, so a second pass changes nothing.
 * `keep`: a chip in running text stays with the marks around it (`chipNames`).
 */
export function linkTaskIds(html: string, chip: (id: string) => string | null, keep = false): string {
  if (!html.includes('T-')) return html;
  return mapHtmlText(html, NO_LINK, (text) => chipNames(text, TASK_ID, chip, keep));
}

/** What a task's chip card says it is doing. */
export type RefState = 'running' | 'queued' | 'blocked' | 'held' | 'review' | 'done' | 'merged' | 'failed' | 'cancelled';

type RefTask = Pick<Task, 'status' | 'prState'> & Partial<Pick<Task, 'held' | 'mergedAt'>>;

export function refState(x: RefTask): RefState {
  if (isHeld(x)) return 'held';
  const merged = x.prState === 'MERGED' || !!x.mergedAt;
  switch (x.status) {
    case 'blocked': return 'blocked';
    case 'queued': return 'queued';
    case 'running': case 'waiting': return 'running';
    case 'pr_open': return merged ? 'merged' : 'review';
    case 'done': return merged ? 'merged' : 'done';
    case 'failed': return 'failed';
    default: return 'cancelled';
  }
}

/** The tone of a state's pill, from the tones the app already gives these states. */
export const REF_TONE: Record<RefState, string> = {
  running: 'accent', queued: 'warning', blocked: 'warning', held: 'warning', review: 'pr-open',
  done: 'success', merged: 'review', failed: 'danger', cancelled: '',
};

/**
 * Where a press on the chip goes: a task with a Worker to that Worker (its conversation and report, finished or not,
 * as Today's task links did); one that waits with no Worker yet to its own waiting card (T-0146).
 */
export type RefJump = { to: 'queued'; id: string } | { to: 'worker'; id: string } | null;

export function refJump(x: RefTask & Pick<Task, 'id' | 'workerId'>): RefJump {
  if (x.workerId) return { to: 'worker', id: x.workerId };
  const st = refState(x);
  // Ended before a Worker took it (cancelled while waiting): nothing to go to; its card says it all.
  return st === 'queued' || st === 'blocked' || st === 'held' ? { to: 'queued', id: x.id } : null;
}
