// A Dispatcher's decision card answered in the chat instead of on the card (T-0237). Two ways, precision first:
// 1. A reply to a Dispatcher message closes the one card still open that the same turn posted, by itself.
// 2. Anything else (a plain message, a reply to a later message about the card) is left to the Dispatcher, which
//    sees the open cards on the user's message and closes the one it clearly answers with close_decision.
import type { Decision } from './types';
import { replyExcerpt } from './reply';

type Card = Pick<Decision, 'id' | 'source' | 'status' | 'title' | 'options' | 'msgs'> & Partial<Pick<Decision, 'change'>>;

/** How much of the user's words the card keeps as its answer. */
export const ANSWER_MAX = 500;
/** How many open cards a user message lists for the Dispatcher. */
export const OPEN_MAX = 5;

/** The user's own words in a chat message: no reply quote, attached files or mentions; one line, cut at ANSWER_MAX. */
export const chatWords = (text: string) => replyExcerpt(text, ANSWER_MAX);

/** A question back ("what does B change?") answers nothing. */
export const asksBack = (words: string) => /[?？]\s*$/.test(words);

const open = (d: Card) => d.source === 'dispatcher' && d.status === 'pending';

/**
 * The card a chat message answers by itself: it replies to the Dispatcher message `to` (a chat id), that message's
 * turn posted exactly one card still open, and the message says something other than a question back. Null otherwise:
 * two such cards, or none, leave the cards open. A card that asks for a change (T-0881) is answered on the card only.
 */
export function cardForReply(cards: readonly Card[], to: string | null | undefined, text: string): string | null {
  if (!to) return null;
  const words = chatWords(text);
  if (!words || asksBack(words)) return null;
  const hits = cards.filter((d) => open(d) && d.msgs?.includes(to));
  return hits.length === 1 && !hits[0].change ? hits[0].id : null;
}

/** The note after the user's message to the Dispatcher when it answered card `d` by itself. */
export function answeredNote(d: Pick<Decision, 'title'>): string {
  return `[Decision answer] This message answered your decision card, now closed. Question: ${d.title.replace(/\s+/g, ' ').trim()}`;
}

/** What still waits for the user, newest first, as lines under `head` on their message; '' when nothing does. */
export function openList<T>(head: string, open: readonly T[], of: (x: T) => { id: string; what: string; choices: string[] }): string {
  const lines = open.slice(-OPEN_MAX).reverse().map(of).map((x) => `- ${x.id}: ${x.what.replace(/\s+/g, ' ').trim()} (${x.choices.join(' / ')})`);
  return lines.length ? [head, ...lines].join('\n') : '';
}

/** The Dispatcher's cards still open. */
export const openCardsNote = (cards: readonly Card[]) => openList('[Open decision cards]', cards.filter(open), (d) => ({ id: d.id, what: d.title, choices: d.options.map((o) => o.label) }));
