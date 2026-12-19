// A task named by its id in the app's text (T-0487): a status line, a chat message, a result, a card. Each known id
// becomes a chip whose card says the task's title, state, Worker and repository and whose press goes to the task;
// a status line also gives the title after it. An id the app does not know stays plain text.
import { isHeld } from './queue';
import type { Task } from './types';

/**
 * A task id in running text: not inside a word, a path or a branch (`agent/T-0482`, `docs/T-0470-fold.md`), nor a
 * longer number.
 */
const TASK_ID = /(?<![\w/\\.#-])T-\d{4,6}(?![\w-])/g;

/** Elements whose text is never linked: code, links and controls (a chip in them would be a control in a control). */
const SKIP = new Set(['code', 'pre', 'a', 'button', 'textarea', 'select', 'option', 'kbd', 'script', 'style', 'svg']);
/** Elements with no end tag. */
const VOID = new Set(['br', 'hr', 'img', 'input', 'wbr', 'col', 'area', 'base', 'link', 'meta', 'source', 'track', 'embed', 'param']);

/** The task ids a plain text names, once each and in order. */
export function taskIds(text: string): string[] {
  return [...new Set(String(text ?? '').match(TASK_ID) ?? [])];
}

/**
 * HTML with each task id in its text (not in a tag, nor inside code, a link or a control) given to `chip`; an id
 * `chip` answers null for stays as it is. Elements marked `data-tref` are skipped too, so a second pass changes nothing.
 */
export function linkTaskIds(html: string, chip: (id: string) => string | null): string {
  if (!html.includes('T-')) return html;
  const stack: boolean[] = [];
  let skip = 0;
  return html.replace(/(<[^>]*>)|([^<]+)/g, (all, tag: string | undefined, text: string | undefined) => {
    if (tag) {
      const m = /^<(\/?)([a-zA-Z][\w-]*)/.exec(tag);
      if (!m) return all;
      const name = m[2].toLowerCase();
      if (m[1]) {
        if (!VOID.has(name) && stack.length && stack.pop()) skip--;
      } else if (!VOID.has(name) && !tag.endsWith('/>')) {
        const s = SKIP.has(name) || /\sdata-tref[\s=>]/.test(tag);
        stack.push(s);
        if (s) skip++;
      }
      return all;
    }
    if (skip > 0 || !text) return all;
    return text.replace(TASK_ID, (id) => chip(id) ?? id);
  });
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
 * Where a press on the chip goes: a task that waits with no Worker yet has its own waiting card (T-0146); a finished
 * one its result card (which falls back to its Worker); one in progress its Worker.
 */
export type RefJump = { to: 'queued'; id: string } | { to: 'result'; id: string } | { to: 'worker'; id: string } | null;

export function refJump(x: RefTask & Pick<Task, 'id' | 'workerId'>): RefJump {
  const st = refState(x);
  if (!x.workerId) return st === 'queued' || st === 'blocked' || st === 'held' ? { to: 'queued', id: x.id } : { to: 'result', id: x.id };
  if (st === 'running' || st === 'queued' || st === 'blocked' || st === 'held') return { to: 'worker', id: x.workerId };
  return { to: 'result', id: x.id };
}
