// Who a chat message is from when it is neither the user nor the Dispatcher itself (T-0650): an automation or a bot.
// The Dispatcher notes it on the message as it is made (ChatItem.by); the chat draws it. A message saved before that
// has none and shows as it did: nobody is guessed from a text.
import type { ChatSender } from './types';
import type { AutoRun } from './autoRuns';

type Named = { id: string; name: string };

/** The bot of a run, by its name; a bot removed meanwhile by its id. */
const bot = (id: string, bots: readonly Named[]): ChatSender => ({ kind: 'bot', name: bots.find((b) => b.id === id)?.name ?? id });

/** Who sent an automatic run: its bot, or an automation, by its name only when it has one of its own. */
export function runSender(run: Pick<AutoRun, 'title' | 'bot' | 'named'> | null, bots: readonly Named[]): ChatSender {
  if (run?.bot) return bot(run.bot, bots);
  return run?.named ? { kind: 'auto', name: run.title } : { kind: 'auto' };
}

/** Who the Dispatcher speaks as in a turn: the bot whose run the turn answers, else itself (null). */
export function turnSender(turnBots: readonly string[], bots: readonly Named[]): ChatSender | null {
  return turnBots.length ? bot(turnBots[0], bots) : null;
}

/**
 * What an automatic run asks, as its line shows it: without the header the app puts before it for the Dispatcher
 * (automationMessage), which says what the line's name does. What set it off and a one-line request go on one line.
 */
export function senderWords(text: string): string {
  const lines = text.replace(/^\[Automation: [^\]\n]*\]\n/, '').trim().split('\n');
  return lines.length === 2 ? lines.join(' · ') : lines.join('\n');
}

/** The name goes over the first answer of a run of them: not again right under one of the same bot. */
export function namesAnswer(c: { kind: string; by?: ChatSender }, prev: { kind: string; by?: ChatSender } | undefined): boolean {
  return c.kind === 'dispatcher' && !!c.by?.name && !(prev?.kind === 'dispatcher' && prev.by?.name === c.by.name);
}
