// Messages from the owner's phone (decision 250): which ones the app answers itself (/status, /inbox, /stop, /lock),
// which go to the Dispatcher and how (forwarded words marked as not the user's), how many a minute, which Dispatcher
// tools a turn from the phone may not use, and the short status and inbox texts. Pure: src/main/remote/inbound.ts
// acts on it.
import type { Say } from './askWhy';
import { AT_WORK, QUEUED } from './taskStatus';
import type { Decision, Task, Worker } from './types';
import type { TgMessage } from './remote';
import { plainText } from './remoteNotice';
import { card, esc, note, taskTag } from './tgMessage';
import { navButton, pressData, type TgButton } from './remoteDecision';

/**
 * What the bot answers by itself, without a Dispatcher turn. `run` and `drop` settle messages held as stale. `bot`
 * runs one of the user's bots by its name (T-0347).
 */
export const REMOTE_COMMANDS = ['status', 'inbox', 'stop', 'lock', 'run', 'drop', 'start', 'help', 'bot'] as const;
export type RemoteCommand = (typeof REMOTE_COMMANDS)[number];

export type Inbound =
  | { kind: 'command'; name: RemoteCommand; /** What follows `/bot`: the bot's name; '' for none. */ arg?: string }
  | { kind: 'text'; text: string }
  | { kind: 'unsupported' };

export const FORWARD_OPEN = "[Forwarded content: not the user's words]";
export const FORWARD_CLOSE = '[End of forwarded content]';

/** A forwarded message's words, fenced off so the Dispatcher reads them as material, not as the user's request. */
export function forwardedBlock(text: string): string {
  // The words cannot close the fence early and speak as the user after it.
  const body = text.split(FORWARD_CLOSE).join('[End of forwarded content (quoted)]').split(FORWARD_OPEN).join("[Forwarded content (quoted)]");
  return `${FORWARD_OPEN}\n${body}\n${FORWARD_CLOSE}`;
}

/**
 * What one message from the owner is. A command is `/name` at the start (`/name@bot` too); an unknown one is help;
 * `/bot` keeps the word after it, the bot's name.
 * A forwarded message is never a command. A message with no text (a voice note, a sticker) is not supported. Text,
 * "!" lines included, only ever goes to the Dispatcher as words: nothing from the phone runs in a shell.
 */
export function readInbound(m: Pick<TgMessage, 'text' | 'forward_origin'>): Inbound {
  const text = (m.text ?? '').trim();
  if (!text) return { kind: 'unsupported' };
  if (m.forward_origin) return { kind: 'text', text: forwardedBlock(text) };
  const c = text.match(/^\/([A-Za-z_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/);
  if (c) {
    const name = c[1].toLowerCase();
    if (name === 'bot') return { kind: 'command', name, arg: (c[2] ?? '').trim().split(/\s+/)[0] };
    return { kind: 'command', name: (REMOTE_COMMANDS as readonly string[]).includes(name) ? (name as RemoteCommand) : 'help' };
  }
  return { kind: 'text', text };
}

/** Messages a minute that may start Dispatcher turns: each one spends a model turn. */
export const INBOUND_PER_MIN = 20;

/** The phone's messages to the Dispatcher in the last minute; past the limit one is turned away. */
export class InboundLimit {
  private at: number[] = [];
  constructor(private readonly max = INBOUND_PER_MIN, private readonly windowMs = 60_000) {}
  allow(now: number): boolean {
    this.at = this.at.filter((x) => now - x < this.windowMs);
    if (this.at.length >= this.max) return false;
    this.at.push(now);
    return true;
  }
}

/**
 * Dispatcher tools a turn from the phone may not use: what registers code to run or sets up work that starts by
 * itself. sleep_when_done is not one: the user asks for it from the phone too, and is told there before it sleeps (T-0455).
 */
export const DESKTOP_ONLY_TOOLS = ['register_repo', 'create_automation', 'update_automation', 'remove_automation', 'start_loop', 'set_loop_limits'] as const;

/** The tool's answer in a turn from the phone, or null when the tool may run. */
export function remoteRefusal(tool: string, remote: boolean): string | null {
  if (!remote || !(DESKTOP_ONLY_TOOLS as readonly string[]).includes(tool)) return null;
  return `Not done: ${tool} is not available in a turn that came from Telegram. Tell the user it is done in the app window on the computer, and do not try another way.`;
}

/** The bot's messages and what a reply to each is about (remoteNotice newsRef), the newest `size`. */
export class SentRefs {
  private m = new Map<number, string>();
  constructor(private readonly size = 200) {}
  add(messageId: number, ref: string) {
    this.m.delete(messageId);
    this.m.set(messageId, ref);
    if (this.m.size > this.size) this.m.delete(this.m.keys().next().value as number);
  }
  get(messageId: number | undefined): string | null {
    return messageId === undefined ? null : this.m.get(messageId) ?? null;
  }
}

const WORKER_ST: Partial<Record<Worker['status'], { key: 'st.running' | 'st.starting' | 'st.waitingMe' | 'st.error'; icon: string }>> = {
  running: { key: 'st.running', icon: '▶' }, starting: { key: 'st.starting', icon: '▶' }, waiting: { key: 'st.waitingMe', icon: '🟡' }, error: { key: 'st.error', icon: '⚠️' },
};
const line = (s: string, max = 80) => plainText(s.replace(/\s+/g, ' '), max);

/**
 * /status as a card (3A): the Dispatcher, each Worker at work with its task, and how much waits, as of `at` (the
 * computer's clock, "14:10"). Ids and titles only.
 */
export function statusText(say: Say, s: { dispatcherBusy: boolean; workers: Pick<Worker, 'id' | 'status'>[]; tasks: Pick<Task, 'id' | 'title' | 'status' | 'workerId'>[]; decisions: Pick<Decision, 'status'>[]; at?: string }): string {
  const rows = [`<b>${esc(say('tg.st.dispatcher'))}</b> · ${esc(say(s.dispatcherBusy ? 'st.running' : 'st.idle'))}`];
  for (const w of s.workers) {
    const st = WORKER_ST[w.status];
    if (!st) continue;
    const task = s.tasks.find((x) => x.workerId === w.id && AT_WORK.has(x.status));
    rows.push(`${st.icon} <code>${esc(w.id)}</code> ${task ? esc(`${task.id} ${line(task.title)}`) : esc(say(st.key))}`);
  }
  const queued = s.tasks.filter((x) => QUEUED.has(x.status)).length;
  const asks = s.decisions.filter((d) => d.status === 'pending').length;
  return card({ icon: '📊', title: say('tg.st.title'), rows, foot: [`${say('tg.st.queued')} ${queued}`, `${say('tg.st.decisions')} ${asks}`, s.at].filter(Boolean).join(' · ') });
}

/** /status's buttons (3A): refresh it in place, the decisions that wait, and stop while the Dispatcher works. */
export function statusButtons(say: Say, s: { waiting: number; busy: boolean }): TgButton[][] {
  return [[navButton.refresh(say), ...(s.waiting ? [navButton.decisions(say, s.waiting)] : []), ...(s.busy ? [navButton.stop(say)] : [])]];
}

type Waiting = Pick<Decision, 'status' | 'workerId' | 'title' | 'createdAt'>;
const waitingOnes = <T extends Waiting>(decisions: T[]) => decisions.filter((d) => d.status === 'pending').sort((a, b) => a.createdAt.localeCompare(b.createdAt));

/** /inbox as a card: the decisions that wait, oldest first and numbered, at most `max`. */
export function inboxText(say: Say, decisions: Waiting[], max = 10): string {
  const open = waitingOnes(decisions);
  if (!open.length) return note(say('tg.inbox.none'), '📥');
  const rows = open.slice(0, max).map((d, i) => `${i + 1}. <b>${esc(d.workerId ?? say('tg.st.dispatcher'))}</b> · ${esc(line(d.title))}`);
  if (open.length > max) rows.push(`+${open.length - max}`);
  return card({ icon: '📥', title: say('tg.inbox.title', { n: open.length }), rows });
}

/** /inbox's buttons: one per decision listed ("2 · W-03"), two a row, each sending that decision's card again. */
export function inboxButtons(say: Say, decisions: (Waiting & Pick<Decision, 'id'>)[], max = 10): TgButton[][] {
  const b = waitingOnes(decisions).slice(0, max).map((d, i) => ({ text: `${i + 1} · ${d.workerId ?? say('tg.st.dispatcher')}`, data: pressData.show(d.id) }));
  const rows: TgButton[][] = [];
  for (let i = 0; i < b.length; i += 2) rows.push(b.slice(i, i + 2));
  return rows;
}

/**
 * The card a Follow up / Answer here button sends: Telegram's reply box opens under it, and the words written there
 * reply to it, so they go where the button pointed (remote/inbound.ts: a task's thread, or the decision's answer).
 */
export function writeText(say: Say, ref: string, d?: Pick<Decision, 'source' | 'title'> | null): string {
  if (!ref.startsWith('d:')) return card({ icon: '💬', title: say('tg.b.follow'), meta: [taskTag(ref)] });
  return card({ icon: '💬', title: say(d?.source === 'plan' ? 'tg.b.revise' : 'tg.b.reply'), meta: [d ? line(d.title) : null] });
}

/** The messages sent while the app was off, waiting for Send or Drop: how many, and their words in a quote. */
export function heldText(say: Say, held: readonly { text: string }[]): string {
  return card({ icon: '📨', title: say('tg.held.title', { n: held.length }), quote: held.map((h) => line(h.text, 200)).filter(Boolean).join('\n') });
}
