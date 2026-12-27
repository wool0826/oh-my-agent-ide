// A Worker named in an answer of the Dispatcher's (T-0688): a button with the state of the task that answer was about.
// A Worker goes from task to task, so an old answer is bound to its task, not to what the Worker does now.
import { byUser, isHandout, type HandoutItem, type HandoutState } from './handouts';
import { mapHtmlText, NO_LINK } from './htmlText';
import { stepView } from './steps';
import { isReport } from './thread';
import { taskIds } from './taskRefs';
import type { Task } from './types';

/** A Worker id in running text: not inside a word, a path or a branch, nor a longer number. */
const WORKER_ID = /(?<![\w/\\.#-])W-\d{2,6}(?![\w-])/g;
const SKIP: ReadonlySet<string> = new Set([...NO_LINK, 'blockquote']);

/** HTML with each Worker id in its text given to `chip`; text in code, quotes, links and controls stays as it is. */
export function linkWorkerIds(html: string, chip: (id: string) => string | null): string {
  if (!html.includes('W-')) return html;
  return mapHtmlText(html, SKIP, (text) => text.replace(WORKER_ID, (id) => chip(id) ?? id));
}

export interface AnswerItem extends HandoutItem { ts: string; text: string; replyTo?: string; ev?: { k: string } }
/** What an answer comes with: the tasks handed out around it, how many of them before it, and the report it answers. */
export interface AnswerContext { handed: string[]; before: number; report: string | null }

/**
 * The context of each of the Dispatcher's answers among `items`. The hand-outs around an answer are those between the
 * user's words and the reports next to it: what was handed out for another message or another report is not its subject.
 */
export function answerContexts(items: AnswerItem[]): Map<string, AnswerContext> {
  const out = new Map<string, AnswerContext>();
  const reports = new Map<string, string>();
  let handed: string[] = [];
  for (const c of items) {
    if (byUser(c)) { handed = []; continue; }
    if (isReport(c)) { handed = []; reports.set(c.id, c.ref!); reports.set(c.ref!, c.ref!); continue; }
    if (isHandout(c)) { if (c.ref) handed.push(c.ref); continue; }
    if (c.kind === 'dispatcher') out.set(c.id, { handed, before: handed.length, report: (c.replyTo && reports.get(c.replyTo)) || null });
  }
  return out;
}

export type AnswerTask = Pick<Task, 'id' | 'createdAt'> & Partial<Pick<Task, 'startedAt'>>;

/**
 * The task an answer was about, of the tasks of the Worker it names (`own`). The one its text names; else the one
 * handed out around it, the last before it first; else the one whose report it answers; else the one the Worker was on
 * when it was said. Null: the Worker had none then, and a later task is not taken for it.
 */
export function answerTask(c: Pick<AnswerItem, 'ts' | 'text'>, ctx: AnswerContext | undefined, own: readonly AnswerTask[]): string | null {
  const ids = taskIds(c.text);
  const named = own.filter((x) => ids.includes(x.id));
  if (named.length === 1) return named[0].id;
  const of = named.length ? named : own;
  const mine = (id: string | null | undefined) => (id && of.some((x) => x.id === id) ? id : null);
  if (ctx) {
    const near = ctx.handed.slice(0, ctx.before).filter((id) => mine(id)).pop() ?? ctx.handed.slice(ctx.before).find((id) => mine(id));
    if (near) return near;
    if (mine(ctx.report)) return ctx.report;
  }
  // Null: it waits and has not started. Unset: a task from before the start was kept.
  const start = (x: AnswerTask) => (x.startedAt === null ? Infinity : Date.parse(x.startedAt ?? x.createdAt));
  const at = Date.parse(c.ts);
  return of.filter((x) => start(x) <= at).reduce<AnswerTask | null>((a, x) => (!a || start(x) >= start(a) ? x : a), null)?.id ?? null;
}

/** What stands beside the Worker's id: the steps done while the task goes on, or when a waiting task starts. */
export function refNote(st: HandoutState, x: Pick<Task, 'steps'> & Partial<Pick<Task, 'startAt' | 'usageHold'>>): { step: string } | { at: string } | null {
  if (st === 'queued') { const at = x.startAt ?? x.usageHold; return at ? { at } : null; }
  if (st !== 'run' && st !== 'asked' && st !== 'paused') return null;
  const v = stepView(x);
  return v && !v.allDone ? { step: `${v.done}/${v.total}` } : null;
}
