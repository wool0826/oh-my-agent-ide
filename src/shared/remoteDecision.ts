// Decisions answered from the phone (decision 251): which ones get buttons and what each button answers, and what a
// button carries back. Pure: the bridge sends the buttons, remote/inbound.ts reads the presses.
import type { Say } from './askWhy';
import { notifyActions } from './notifyActions';
import type { RemoteLevel } from './remoteNotice';
import { ALLOW, ALLOW_TASK, DENY, type Decision } from './types';

/** One inline button: its label and what Telegram sends back when it is pressed (1 to 64 bytes), or a link it opens. */
export type TgButton = { text: string; data: string; url?: undefined } | { text: string; url: string; data?: undefined };

/** What a button answers: its label on the phone and the answer the inbox card's button would send. */
export interface Choice { label: string; answer: string }

type Asked = Pick<Decision, 'source' | 'options'>;

/**
 * The answers a decision offers on the phone. A permission offers none: what runs on the computer is allowed there
 * (the T-0148 report, 2.2). A plan offers Approve and Deny, sent after the plan itself. A question offers its
 * options when the OS notification would (few, short, nothing to read first); anything else is answered by a reply.
 */
export function remoteChoices(say: Say, d: Asked): Choice[] {
  if (d.source === 'permission' || d.source === 'bot') return [];
  if (d.source === 'plan') return [{ label: say('plan.approve'), answer: ALLOW }, { label: say('deny'), answer: DENY }];
  return notifyActions(d).map((a) => ({ label: 'key' in a.label ? say(a.label.key) : a.label.text, answer: a.answer }));
}

/**
 * May a reply on the phone to this decision's message answer it? Not a permission, not at the title level (the
 * phone never showed what was asked: free words to a plan would revise it unseen), and not one written while the
 * app was not reading the chat.
 */
export function answersByReply(d: Pick<Decision, 'source'>, o: { level: RemoteLevel; stale: boolean }): boolean {
  return d.source !== 'permission' && d.source !== 'bot' && o.level === 'summary' && !o.stale;
}

/** The held messages' buttons (remote/inbound.ts): send them, or drop them. */
export const HELD_RUN = 'h:run';
export const HELD_DROP = 'h:drop';

/** A decision's buttons, one row: `d:<id>:<n>`, n the choice's place. A uuid keeps it well under 64 bytes. */
export function decisionButtons(id: string, choices: Choice[]): TgButton[][] {
  if (!choices.length) return [];
  // Approve and Deny carry their mark (a plan's buttons, 3A); a question's options are its own words.
  const mark = (a: string) => (a === ALLOW ? '✅ ' : a === DENY ? '✖ ' : '');
  return [choices.map((c, i) => ({ text: `${mark(c.answer)}${c.label}`, data: `d:${id}:${i}` }))];
}

/** A command a button runs as its slash command would; `refresh` redraws the /status card it is on. */
export type PressCommand = 'status' | 'inbox' | 'help' | 'stop' | 'refresh';
const COMMANDS: readonly PressCommand[] = ['status', 'inbox', 'help', 'stop', 'refresh'];

export type Press =
  | { kind: 'decision'; id: string; n: number }
  | { kind: 'held'; run: boolean }
  /** Show the window on the computer, at a task's result when `ref` is a task. */
  | { kind: 'open'; ref: string | null }
  /** Ask for words in reply (Telegram's reply box): to a task's thread, or answering a decision (`d:<id>`). */
  | { kind: 'write'; ref: string }
  /** Run a failed task again. */
  | { kind: 'retry'; task: string }
  | { kind: 'command'; name: PressCommand }
  /** Send a waiting decision's card again (from /inbox). */
  | { kind: 'show'; id: string }
  /** Switch an automation off (under its result). */
  | { kind: 'autoOff'; id: string }
  | null;

/**
 * The data of the buttons that are not answers (3A's second row), each well under Telegram's 64 bytes: `o:` open,
 * `w:` write, `r:` retry, `c:` command, `i:` show a decision, `a:` switch an automation off. A ref is a task id or
 * `d:<decision id>`.
 */
export const pressData = {
  open: (ref: string | null) => `o:${ref ?? '-'}`,
  write: (ref: string) => `w:${ref}`,
  retry: (task: string) => `r:${task}`,
  command: (name: PressCommand) => `c:${name}`,
  show: (id: string) => `i:${id}`,
  autoOff: (id: string) => `a:${id}`,
};

const REF = /^(?:d:)?[\w-]{1,48}$/;

/** What a pressed button means; anything the app did not send is null. */
export function readPress(data: string | undefined): Press {
  if (data === HELD_RUN || data === HELD_DROP) return { kind: 'held', run: data === HELD_RUN };
  const d = data ?? '';
  const m = /^d:([\w-]{1,48}):(\d{1,2})$/.exec(d);
  if (m) return { kind: 'decision', id: m[1], n: Number(m[2]) };
  const k = d.slice(0, 2);
  const v = d.slice(2);
  if (k === 'o:') return v === '-' ? { kind: 'open', ref: null } : REF.test(v) ? { kind: 'open', ref: v } : null;
  if (k === 'w:') return REF.test(v) ? { kind: 'write', ref: v } : null;
  if (k === 'r:') return /^[\w-]{1,48}$/.test(v) ? { kind: 'retry', task: v } : null;
  if (k === 'i:') return /^[\w-]{1,48}$/.test(v) ? { kind: 'show', id: v } : null;
  if (k === 'a:') return /^[\w-]{1,48}$/.test(v) ? { kind: 'autoOff', id: v } : null;
  if (k === 'c:') return (COMMANDS as readonly string[]).includes(v) ? { kind: 'command', name: v as PressCommand } : null;
  return null;
}

/** An answer as the user would read it: the app's words for allow, allow for the task and deny, else as it is. */
export function shownAnswer(say: Say, d: Pick<Decision, 'source'>, ans: string): string {
  if (ans === ALLOW) return say(d.source === 'plan' ? 'plan.approve' : d.source === 'bot' ? 'bot.approve' : 'allow');
  if (ans === ALLOW_TASK) return say('allowTask');
  if (ans === DENY) return say('deny');
  return ans;
}

type B = { text: string; data: string };

/** 3A's second-row buttons, in the app's language, each with its icon. */
export const navButton = {
  open: (say: Say, ref: string | null): B => ({ text: `🖥 ${say('tg.b.open')}`, data: pressData.open(ref) }),
  follow: (say: Say, task: string): B => ({ text: `💬 ${say('tg.b.follow')}`, data: pressData.write(task) }),
  reply: (say: Say, id: string): B => ({ text: `💬 ${say('tg.b.reply')}`, data: pressData.write(`d:${id}`) }),
  revise: (say: Say, id: string): B => ({ text: `💬 ${say('tg.b.revise')}`, data: pressData.write(`d:${id}`) }),
  retry: (say: Say, task: string): B => ({ text: `🔁 ${say('tg.b.retry')}`, data: pressData.retry(task) }),
  refresh: (say: Say): B => ({ text: `🔄 ${say('tg.b.refresh')}`, data: pressData.command('refresh') }),
  decisions: (say: Say, n: number): B => ({ text: `📥 ${say('tg.b.decisions', { n })}`, data: pressData.command('inbox') }),
  stop: (say: Say): B => ({ text: `⏹ ${say('tg.b.stop')}`, data: pressData.command('stop') }),
  status: (say: Say): B => ({ text: `📊 ${say('tg.b.status')}`, data: pressData.command('status') }),
  inbox: (say: Say): B => ({ text: `📥 ${say('tg.b.inbox')}`, data: pressData.command('inbox') }),
  help: (say: Say): B => ({ text: `❔ ${say('tg.b.help')}`, data: pressData.command('help') }),
  /** An automation's result: the chat on the computer, where its whole answer is. */
  result: (say: Say): B => ({ text: `📄 ${say('tg.b.result')}`, data: pressData.open(null) }),
  autoOff: (say: Say, id: string): B => ({ text: `⏸ ${say('tg.b.autoOff')}`, data: pressData.autoOff(id) }),
};
