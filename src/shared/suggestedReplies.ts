// Suggested replies (T-0871): short answers the Dispatcher puts as buttons under its own message (suggest_replies), kept
// with the chat item (`replies`) while they can be pressed and taken off it for good once they cannot. One press is a reply
// to that message, sent the way the Reply button's is.
import type { ChatItem } from './types';
import { chatWords, openList } from './chatAnswer';
import { replyExcerpt } from './reply';

export interface SuggestedReply { label: string; /** What is sent, when it says more than the label. */ text?: string }

/** The buttons one message may have, and the messages that may have open ones at a time: a newer one closes the oldest. */
export const REPLIES_MAX = 3;
export const OPEN_REPLIES_MAX = 3;
export const REPLY_LABEL_MAX = 30;
export const REPLY_TEXT_MAX = 300;
/** Buttons left alone this long go: what they answer is out of date by then. */
export const REPLIES_TTL_MS = 24 * 60 * 60_000;

type Line = Pick<ChatItem, 'id' | 'ts' | 'kind' | 'text' | 'replies'>;

/** What goes on the buttons, or why nothing does. One line each, so a reply cannot carry an "[Attached files]" block. */
export function cleanReplies(raw: readonly SuggestedReply[]): SuggestedReply[] | string {
  const line = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const out: SuggestedReply[] = [];
  for (const r of raw) {
    const label = line(r.label), text = line(r.text);
    if (!label || out.some((x) => x.label === label)) continue;
    if (label.length > REPLY_LABEL_MAX) return `"${label}" is longer than ${REPLY_LABEL_MAX} characters.`;
    if (text.length > REPLY_TEXT_MAX) return `The text of "${label}" is longer than ${REPLY_TEXT_MAX} characters.`;
    out.push(text && text !== label ? { label, text } : { label });
  }
  if (!out.length) return 'No reply has a label.';
  return out.length > REPLIES_MAX ? `At most ${REPLIES_MAX} replies.` : out;
}

export const replyWords = (r: SuggestedReply) => r.text ?? r.label;

/** Its buttons can be pressed now. */
export function repliesOpen(c: Line, now: number): boolean {
  return c.kind === 'dispatcher' && !!c.replies?.length && now - Date.parse(c.ts) < REPLIES_TTL_MS;
}

const labels = (c: Line) => c.replies!.map((r) => r.label).join(' / ');

/** The messages whose buttons go by themselves: too old, one asked again with the same buttons, or one too many. */
export function outdatedReplies<T extends Line>(chat: readonly T[], now: number): T[] {
  const kept: T[] = [], gone: T[] = [];
  for (const c of [...chat].reverse()) {
    if (!c.replies) continue;
    if (repliesOpen(c, now) && kept.length < OPEN_REPLIES_MAX && !kept.some((k) => labels(k) === labels(c))) kept.push(c);
    else gone.push(c);
  }
  return gone;
}

/** The Dispatcher's messages with open buttons, newest first, as the lines on a user message; '' when there are none. */
export function openRepliesNote(chat: readonly Line[], now: number): string {
  return openList('[Open reply buttons]', chat.filter((c) => repliesOpen(c, now)), (c) => ({ id: c.id, what: replyExcerpt(c.text, 160), choices: c.replies!.map((r) => r.label) }));
}

/**
 * The user's own message that answered `id` in words: the newest after it that says `words`, those of the message the
 * turn answers. Null when there is none, as for one sent before the buttons.
 */
export function answeringMessage<T extends Pick<ChatItem, 'id' | 'kind' | 'text' | 'by'>>(chat: readonly T[], id: string, words: string): T | null {
  const from = chat.findIndex((c) => c.id === id);
  if (from < 0 || !words) return null;
  return chat.slice(from + 1).reverse().find((c) => c.kind === 'user' && !c.by && chatWords(c.text) === words) ?? null;
}

/** What the chat's drawing depends on beyond its newest lines: which buttons are open, and which messages hang as replies. */
export function repliesKey(chat: readonly (Line & Pick<ChatItem, 'replyTo'>)[], now: number): string {
  return `${chat.filter((c) => repliesOpen(c, now)).map((c) => c.id).join()}/${chat.filter((c) => c.kind === 'user' && c.replyTo).length}`;
}
