// Bookmarks of messages in the Dispatcher chat and in Workers' conversations (item 5 of the T-0215 plan, decision 322).
// Kept in bookmarks.jsonl beside state.json with an excerpt, so the list draws while the message is not loaded or is
// gone. A Worker's log lines have no id: a line is found again by its time and a hash of its text.

import { splitMentions } from './mentions';
import { parseReply } from './reply';

export const EXCERPT_MAX = 240;

export type BookmarkWho = 'user' | 'dispatcher' | 'worker' | 'result';

export interface Bookmark {
  id: string;
  /** When it was bookmarked. */
  at: string;
  box: 'chat' | 'worker';
  /** box 'worker': whose conversation. */
  workerId?: string;
  /** box 'chat': the ChatItem's id. */
  chatId?: string;
  /** box 'worker': the WorkerLogItem, by its time and a hash of its text. */
  line?: { ts: string; hash: string };
  taskId?: string;
  who: BookmarkWho;
  /** The message's text, at most EXCERPT_MAX characters. */
  excerpt: string;
  /** The message's own time. */
  ts?: string;
  note?: string;
}

/** A short, stable hash of a line's text (FNV-1a, 32 bits, hex). */
export function lineHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** The text kept with a bookmark: one line, at most EXCERPT_MAX characters. */
export function bookmarkExcerpt(text: string): string {
  const one = text.replace(/\s+/g, ' ').trim();
  const chars = [...one];
  return chars.length <= EXCERPT_MAX ? one : `${chars.slice(0, EXCERPT_MAX - 1).join('')}…`;
}

/**
 * The words of a user's message, as its bubble shows them (T-0302): without the quote it answers, the "[Mentioned]"
 * block and the "[Attached files]" list. Empty for a message of files alone, which is then not bookmarked.
 */
export function userBookmarkText(text: string): string {
  const words = splitMentions(parseReply(text)?.body ?? text).text;
  const i = words.indexOf('\n\n[Attached files]\n');
  return (i < 0 ? words : words.slice(0, i)).trim();
}

/** The message a bookmark points at, as one key: two bookmarks with one key are the same. */
export function bookmarkKey(b: Pick<Bookmark, 'box' | 'workerId' | 'chatId' | 'line'>): string {
  return b.box === 'chat' ? `chat:${b.chatId ?? ''}` : `worker:${b.workerId ?? ''}:${b.line?.ts ?? ''}:${b.line?.hash ?? ''}`;
}

/** The list with `b` added, or without it when its message is bookmarked already. */
export function toggleBookmark(list: readonly Bookmark[], b: Bookmark): Bookmark[] {
  const k = bookmarkKey(b);
  return list.some((x) => bookmarkKey(x) === k) ? list.filter((x) => bookmarkKey(x) !== k) : [...list, b];
}

/** Where a bookmarked line is in a Worker's log: the line at its time with its text; -1 when none is. */
export function findLine(items: readonly { ts: string; text: string }[], line: { ts: string; hash: string }): number {
  for (let i = items.length - 1; i >= 0; i--) if (items[i].ts === line.ts && lineHash(items[i].text) === line.hash) return i;
  return -1;
}

export interface BookmarkGroup { key: string; box: 'chat' | 'worker'; workerId?: string; items: Bookmark[] }

/** By conversation: the Dispatcher's first, then each Worker's by its newest bookmark; newest first inside each. */
export function groupBookmarks(list: readonly Bookmark[]): BookmarkGroup[] {
  const groups = new Map<string, BookmarkGroup>();
  const sorted = [...list].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  for (const b of sorted) {
    const key = b.box === 'chat' ? 'chat' : `w:${b.workerId ?? ''}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, box: b.box, ...(b.box === 'worker' ? { workerId: b.workerId } : {}), items: [] }));
    g.items.push(b);
  }
  return [...groups.values()].sort((a, b) => (a.box === b.box ? 0 : a.box === 'chat' ? -1 : 1));
}

/** The bookmarks whose excerpt, note, Worker or task holds every word of `query`. */
export function filterBookmarks(list: readonly Bookmark[], query: string): Bookmark[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...list];
  return list.filter((b) => {
    const hay = [b.excerpt, b.note, b.workerId, b.taskId].filter(Boolean).join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

const WHO: readonly BookmarkWho[] = ['user', 'dispatcher', 'worker', 'result'];
const str = (v: unknown, max = 200) => (typeof v === 'string' && v.length <= max ? v : undefined);

/** A bookmark from a line of the file or from the window, or null when it is not one. */
export function parseBookmark(v: unknown): Bookmark | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const id = str(o.id), at = str(o.at), who = WHO.find((w) => w === o.who);
  const box = o.box === 'chat' || o.box === 'worker' ? o.box : undefined;
  if (!id || !at || !who || !box || typeof o.excerpt !== 'string') return null;
  const b: Bookmark = { id, at, box, who, excerpt: bookmarkExcerpt(o.excerpt) };
  if (box === 'chat') {
    const chatId = str(o.chatId);
    if (!chatId) return null;
    b.chatId = chatId;
  } else {
    const workerId = str(o.workerId), line = o.line as Record<string, unknown> | undefined;
    const ts = str(line?.ts), hash = str(line?.hash, 16);
    if (!workerId || !ts || !hash) return null;
    b.workerId = workerId;
    b.line = { ts, hash };
  }
  const taskId = str(o.taskId), ts = str(o.ts), note = str(o.note, 500);
  if (taskId) b.taskId = taskId;
  if (ts) b.ts = ts;
  if (note) b.note = note;
  return b;
}
