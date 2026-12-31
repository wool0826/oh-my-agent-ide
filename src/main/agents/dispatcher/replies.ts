// Suggested reply buttons under the Dispatcher's messages (T-0871): put on by suggest_replies, pressed in the window or on
// the phone, and taken off once answered or moot. The rules are in shared/suggestedReplies.ts.
import { store } from '../../store';
import { closeRemoteReplies, tellRemote } from '../../remote/bridge';
import { answeringMessage, cleanReplies, openRepliesNote, outdatedReplies, repliesOpen, replyWords, type SuggestedReply } from '../../../shared/suggestedReplies';
import { withReply } from '../../../shared/reply';
import { threadTarget } from '../../../shared/thread';
import type { ChatItem } from '../../../shared/types';
import type { Dispatcher } from '../dispatcher';
import { noUserAnswer } from './cards';

/** The turn in progress: its last answer, the buttons it asked for, and that answer while it waits to go to the phone with them. */
export class TurnReplies {
  wanted: SuggestedReply[] | null = null;
  last: ChatItem | null = null;
  phone: ChatItem | null = null;
  /** Messages the user replied to meanwhile: answered before their buttons came. */
  answered = new Set<string>();
}

/** Takes the buttons off a message, here and on the phone. */
function close(c: ChatItem) {
  delete c.replies;
  closeRemoteReplies(c.id);
  store.changed();
}

/** Buttons that go by themselves, and those `all` of them when the conversation is cleared. */
export function tidyReplies(all = false) {
  for (const c of all ? store.data.chat.filter((x) => x.replies) : outdatedReplies(store.data.chat, Date.now())) close(c);
}

/** suggest_replies: buttons for this turn's final answer. The reason it cannot, or null. */
export function suggestReplies(disp: Dispatcher, raw: readonly SuggestedReply[]): string | null {
  if (disp.turnCards.length) return 'This turn posted a decision card, which is where the user answers.';
  const r = cleanReplies(raw);
  if (typeof r === 'string') return r;
  disp.replies.wanted = r;
  return null;
}

/** Words of the Dispatcher's went into the chat; `phone`: they go there too, with the buttons when it is the last of them. */
export function answered(disp: Dispatcher, item: ChatItem, phone: boolean) {
  const r = disp.replies;
  r.last = item;
  if (!phone) return;
  if (r.phone) toPhone(r.phone);
  r.phone = r.wanted ? item : null;
  if (!r.phone) toPhone(item);
}

const toPhone = (c: ChatItem) => tellRemote({ type: 'reply', id: c.id, text: c.text, replies: c.replies?.map((x) => x.label) });

/** The turn is over: its last answer gets the buttons, unless it was cut off or a card of it asks already. */
export function turnReplied(disp: Dispatcher, ok: boolean) {
  const { wanted, last, phone, answered: early } = disp.replies;
  disp.replies = new TurnReplies();
  if (ok && wanted && last && !disp.turnCards.length && !early.has(last.id)) {
    last.replies = wanted;
    tidyReplies();
    store.changed();
  }
  if (phone) toPhone(phone);
}

/** The user replied to message `id`: that answers it. */
export function repliedTo(disp: Dispatcher, id: string | null) {
  if (id) disp.replies.answered.add(id);
  const c = id ? store.data.chat.find((x) => x.id === id) : null;
  if (c?.replies) close(c);
}

/** A press on button `n` of message `id`. False when it can no longer be pressed, and then nothing is sent. */
export function pressReply(disp: Dispatcher, id: string, n: number, via: 'desktop' | 'telegram' = 'desktop'): boolean {
  tidyReplies();
  const c = store.data.chat.find((x) => x.id === id);
  const r = c && repliesOpen(c, Date.now()) ? c.replies![n] : undefined;
  if (!c || !r) return false;
  disp.send(withReply({ who: 'Dispatcher', quote: c.text }, replyWords(r)), [], c.id, via);
  // With no account nothing reads it, so it answered nothing and the buttons are still there.
  return !c.replies;
}

/** The open buttons, as a user message tells the Dispatcher of them. */
export function repliesNote(): string {
  tidyReplies();
  return openRepliesNote(store.data.chat, Date.now());
}

/**
 * close_replies: the buttons of one of its messages go. `answered`: the user's message in this turn answered it in their
 * own words, and is shown as the reply to it. The reason it cannot, or null.
 */
export function closeReplies(disp: Dispatcher, id: string, byAnswer: boolean): string | null {
  const { chat } = store.data;
  const c = chat.find((x) => x.id === id);
  if (!c?.replies) return `No message of yours with open reply buttons is ${id}.`;
  if (byAnswer) {
    const no = noUserAnswer(disp, 'a message');
    if (no) return no;
    const said = answeringMessage(chat, id, disp.turnWords);
    if (!said) return `The user's message in this turn was not sent after ${id}, so it does not answer it.`;
    // One that already replies to another message stays there.
    if (!said.replyTo) {
      said.replyTo = threadTarget(chat, id) ?? undefined;
      // What the turn says from here on belongs beside it, as after a reply.
      disp.replyTo ??= said.replyTo ?? null;
    }
  }
  close(c);
  return null;
}
