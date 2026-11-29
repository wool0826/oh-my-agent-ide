// What the search_history tool answers: the palette's search of what was said (decision 134), opened to the
// Dispatcher and Workers. Excerpts only, no summary; a few short lines, each with its date and task, so an old
// line is read as history and not as how things are now. Secrets are taken out with the diagnostics rules.
import { redact } from './diagnostics';
import type { TextHit } from './textSearch';

/** Hits when the caller names no limit, and the most it may ask for. */
export const HISTORY_DEFAULT = 6;
export const HISTORY_MAX = 10;
/** Characters of context on each side of the first word found, and the most one excerpt may hold. */
export const HISTORY_RADIUS = 110;
export const HISTORY_EXCERPT_MAX = 240;
/** The whole answer stays under this, whatever the hits are. */
export const HISTORY_TEXT_MAX = 2400;

/** The number of hits to return: the default for anything that is not a positive number, never above the cap. */
export function historyLimit(v: unknown): number {
  const n = typeof v === 'number' ? Math.floor(v) : NaN;
  return Number.isFinite(n) && n >= 1 ? Math.min(n, HISTORY_MAX) : HISTORY_DEFAULT;
}

const TASK_ID = /\bT-\d{3,}\b/;

/** The first task id named in a text, or null. */
export function taskIn(text: string | null | undefined): string | null {
  return text?.match(TASK_ID)?.[0] ?? null;
}

/** The task a chat item belongs to: a result card's or a task report's, else the first one it names. */
export function chatTask(c: { ref?: string; replyTo?: string; text: string }): string | null {
  return taskIn(c.ref) ?? taskIn(c.replyTo) ?? taskIn(c.text);
}

/** The Worker's task running at `ts`: the last one it started (or was given) at or before then. */
export function taskAt(ts: string, tasks: readonly { id: string; createdAt: string; startedAt?: string | null }[]): string | null {
  let best: { id: string; at: string } | null = null;
  for (const t of tasks) {
    const at = t.startedAt || t.createdAt;
    if (at && at <= ts && (!best || at > best.at)) best = { id: t.id, at };
  }
  return best?.id ?? null;
}

/** 'today', '1d ago', '12d ago'. */
export function age(ts: string, now: number): string {
  const days = Math.floor((now - Date.parse(ts)) / 86_400_000);
  return Number.isFinite(days) && days > 0 ? `${days}d ago` : 'today';
}

/** A backstop only: the search already cut the excerpt from redacted text (Store.searchText). */
function excerpt(text: string): string {
  const flat = redact(text).replace(/\s+/g, ' ').trim();
  return flat.length > HISTORY_EXCERPT_MAX ? `${flat.slice(0, HISTORY_EXCERPT_MAX - 1)}…` : flat;
}

/** A Worker's open task, whose lines in its own log are already in its context. */
export interface OwnTask { id: string; workerId: string | null; createdAt: string }

/**
 * Whether a hit is from the caller's own open task: a line of its own log of that task, or written since the task
 * was created (a task started again gets a new startedAt, so taskAt can give its earlier lines to the task before).
 */
export function isOwn(h: TextHit, own: OwnTask | null): boolean {
  return !!own && h.where === own.workerId && (h.task === own.id || h.ts >= own.createdAt);
}

/**
 * The answer: newest first, one line per hit ("2026-11-21 (8d ago) T-0146 W-17: …"), at most `limit` lines and
 * HISTORY_TEXT_MAX characters, without the caller's own task (isOwn).
 */
export function historyText(hits: readonly TextHit[], limit: number, now: number, own: OwnTask | null = null): string {
  const shown = hits.filter((h) => !isOwn(h, own))
    .sort((a, b) => b.ts.localeCompare(a.ts))
    .slice(0, historyLimit(limit));
  if (!shown.length) return 'Nothing found in past conversations.';
  const head = (n: number) => `${n} excerpt(s) from past conversations, newest first. Each is dated history: check the current code or state before relying on it.`;
  const lines: string[] = [];
  let size = head(HISTORY_MAX).length;
  for (const h of shown) {
    const where = h.where === 'chat' ? 'Dispatcher chat' : h.where;
    const line = `- ${h.ts.slice(0, 10)} (${age(h.ts, now)})${h.task ? ` ${h.task}` : ''} ${where}: ${excerpt(h.snippet)}`;
    if (size + line.length + 1 > HISTORY_TEXT_MAX) break;
    lines.push(line);
    size += line.length + 1;
  }
  return [head(lines.length), ...lines].join('\n');
}
