// Decisions answered from the phone (decision 251, T-0461): which ones get buttons and what each button answers, and what a
// button carries back. Pure: the bridge sends the buttons, remote/inbound.ts reads the presses.
import type { Say } from './askWhy';
import type { RemoteLevel } from './remoteNotice';
import { clip } from './tgMessage';
import { onSummary, partsNote, partsShown, stepOf } from './decisionParts';
import { answered, withWords } from './opinion';
import { recommendedOf } from './recommend';
import { ALLOW, ALLOW_TASK, DENY, type Decision, type DecisionOption } from './types';

/** One inline button: its label and what Telegram sends back when it is pressed (1 to 64 bytes), or a link it opens. */
export type TgButton = { text: string; data: string; url?: undefined } | { text: string; url: string; data?: undefined };

/** What a button answers: its label on the phone and the answer the inbox card's button would send. */
export interface Choice { label: string; answer: string; recommended?: boolean }

/** A question's options as buttons, up to this many; past it the card is read and answered on the computer or by a reply. */
export const PHONE_CHOICES = 8;
/** Telegram's limit on what a button carries back. */
export const CALLBACK_MAX = 64;

type Asked = Pick<Decision, 'source' | 'options'> & Partial<Pick<Decision, 'loopStart'>>;

/**
 * The answers a decision offers on the phone. A permission offers Allow and Deny (T-0548), as its OS notification
 * does; allowing for the whole task stays on the computer. A bot proposal and a loop's start card (T-0687)
 * offer none. A plan offers Approve and Deny,
 * sent after the plan itself. A question offers each of its options (T-0461), the recommended one marked, as the inbox
 * card's buttons answer; one with none, or too many, is answered by a reply.
 */
export function remoteChoices(say: Say, d: Asked): Choice[] {
  if (d.source === 'permission') return [{ label: say('allow'), answer: ALLOW }, { label: say('deny'), answer: DENY }];
  if (d.source === 'bot' || d.loopStart) return [];
  if (d.source === 'plan') return [{ label: say('plan.approve'), answer: ALLOW }, { label: say('deny'), answer: DENY }];
  if (d.options.length > PHONE_CHOICES) return [];
  return d.options.map((o) => ({ label: o.label, answer: o.label, ...(o.recommended ? { recommended: true } : {}) }));
}

/**
 * Does the decision's message carry its answers as buttons? Only while answering from the phone is on. A plan only
 * with its own text (the summary level). A question at the title level only when no option has a description to
 * read first (decision 251: never chosen blind), since only the summary level shows them. A permission only at the
 * summary level too, under what it would run (T-0548), and only when that is whole (decisionNews' `command`).
 */
export function offersAnswers(n: { source: Decision['source']; choices?: Choice[]; plan?: string; options?: Partial<DecisionOption>[]; script?: boolean; command?: string }, p: { buttons: boolean; level: RemoteLevel }): boolean {
  if (!p.buttons || !n.choices?.length) return false;
  if (n.source === 'plan') return p.level === 'summary' && !!n.plan;
  // A saved script (T-0486) as a permission: its Run button only under the whole command it runs (T-0605).
  if (n.source === 'permission' || n.script) return p.level === 'summary' && !!n.command;
  return p.level === 'summary' || !(n.options ?? []).some((o) => !!o.description?.trim());
}

/**
 * May a reply on the phone to this decision's message answer it? Not a permission, not at the title level (the
 * phone never showed what was asked: free words to a plan would revise it unseen), and not one written while the
 * app was not reading the chat.
 */
export function answersByReply(d: Pick<Decision, 'source'> & Partial<Pick<Decision, 'loopStart'>>, o: { level: RemoteLevel; stale: boolean }): boolean {
  return d.source !== 'permission' && d.source !== 'bot' && !d.loopStart && o.level === 'summary' && !o.stale;
}

/**
 * Would these words, in reply to a saved script's card, run it (T-0605)? They do not from the phone: the message they
 * reply to may have shown only part of the script, so it runs from its own Run button, under the whole of it. The same
 * for a change the Dispatcher proposes (T-0881).
 */
export function wordsRunScript(d: Partial<Pick<Decision, 'script' | 'change'>> & Pick<Decision, 'options'>, text: string): boolean {
  return !!(d.script || d.change) && text.trim() === d.options[0]?.label.trim();
}

/** The held messages' buttons (remote/inbound.ts): send them, or drop them. */
export const HELD_RUN = 'h:run';
export const HELD_DROP = 'h:drop';

/** A button's label: room for a short sentence, then "…" (the card then lists the option whole). */
export const BUTTON_LABEL_MAX = 60;
/** A row holds up to this many short labels side by side; otherwise each option has a row of its own. */
const ROW_MAX = 3;
const ROW_LABEL = 20;

/**
 * What a button answers, as 8 letters and digits (T-0605): the question and the answer, not the place among the options.
 * update_decision can change a card while its message still shows the old one, so a press counts only when its card
 * still asks this and offers this answer. The label is left out, as it follows the app's language.
 */
function choiceKey(title: string, answer: string): string {
  const s = `${title}\n${answer}`;
  // cyrb53: 53 bits, well mixed, of which 8 characters (41 bits) are kept.
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).padStart(KEY_LEN, '0').slice(-KEY_LEN);
}
const KEY_LEN = 8;

/** The choice a pressed button's key names on the card as it is now, wherever it stands; undefined when it is gone. */
export function choiceOf(choices: Choice[], title: string, key: string): Choice | undefined {
  return choices.find((c) => choiceKey(title, c.answer) === key);
}

/**
 * A decision's buttons: `d:<id>:<key>`, the key of what it answers (choiceKey), looked up again on the press. With the
 * decision's uuid that is 47 bytes; an id that would pass Telegram's 64 gets no buttons rather than one that reads
 * back wrong. A few short ones share a row, longer ones stack; the recommended one is starred.
 */
export function decisionButtons(id: string, choices: Choice[], title: string): TgButton[][] {
  if (!choices.length || choices.length > 99) return [];
  if (`d:${id}:`.length + KEY_LEN > CALLBACK_MAX || !/^[\w-]{1,48}$/.test(id)) return [];
  // Approve and Deny carry their mark (a plan's buttons, 3A); a question's options are its own words.
  const mark = (c: Choice) => (c.answer === ALLOW ? '✅ ' : c.answer === DENY ? '✖ ' : c.recommended ? '⭐ ' : '');
  const buttons = choices.map((c) => ({ text: `${mark(c)}${clip(c.label, BUTTON_LABEL_MAX)}`, data: `d:${id}:${choiceKey(title, c.answer)}` }));
  return inRows(buttons, choices);
}

/** A few short ones side by side; otherwise one under the other. */
function inRows(buttons: TgButton[], of: readonly { label: string }[]): TgButton[][] {
  return buttons.length <= ROW_MAX && of.every((c) => c.label.length <= ROW_LABEL) ? [buttons] : buttons.map((b) => [b]);
}

/** The suggested replies under a Dispatcher answer (T-0871): `s:<chat item>:<place>`; a message's replies never change. */
export function replyButtons(id: string, labels: readonly string[]): TgButton[][] {
  if (!labels.length || labels.length > 9 || !/^[\w-]{1,48}$/.test(id)) return [];
  return inRows(labels.map((text, n) => ({ text, data: `s:${id}:${n}` })), labels.map((label) => ({ label })));
}

/** What a step button of a card with parts does (T-0500): pick option n of question q, or move, take the recommendations, send. */
export type StepPress = { act: 'pick'; q: number; n: number } | { act: 'back' | 'next' | 'rec' | 'send' };
const STEP_CODE = { back: 'b', next: 'n', rec: 'r', send: 's' } as const;

/**
 * A card with parts on the phone (T-0500): the one message is redrawn per step. A question step has its options
 * (`q:<id>:<q>:<n>`, the recommended starred, the picked one ticked), then back, skip and "the rest as recommended";
 * the summary has back and send. Every press is read against the card as it is kept, so an old message still works.
 */
export function stepButtons(say: Say, id: string, d: Pick<Decision, 'parts' | 'step'>): TgButton[][] {
  const parts = d.parts ?? [];
  if (!parts.length || !/^[\w-]{1,48}$/.test(id) || new TextEncoder().encode(`q:${id}:9:9`).length > CALLBACK_MAX) return [];
  const at = stepOf(d);
  const nav = (k: keyof typeof STEP_CODE, text: string): TgButton => ({ text, data: `q:${id}:${STEP_CODE[k]}` });
  const back = at > 0 ? [nav('back', `◀ ${say('tg.b.back')}`)] : [];
  if (onSummary(d)) return [[...back, nav('send', `📤 ${say('tg.b.send')}`)]];
  const p = parts[at];
  const opts = p.options.slice(0, PHONE_CHOICES).map((o, n) => ({ text: `${o.label === p.answer ? '✅ ' : o.recommended ? '⭐ ' : ''}${clip(o.label, BUTTON_LABEL_MAX)}`, data: `q:${id}:${at}:${n}` }));
  const oneRow = opts.length <= ROW_MAX && p.options.every((o) => o.label.length <= ROW_LABEL);
  const rec = parts.some((x) => !answered(x) && recommendedOf(x.options)) ? [nav('rec', `⭐ ${say('tg.b.recRest')}`)] : [];
  return [...(oneRow ? [opts] : opts.map((b) => [b])), [...back, nav('next', `▶ ${say('tg.b.next')}`), ...rec]];
}

/** A command a button runs as its slash command would; `refresh` redraws the /status card it is on. */
export type PressCommand = 'status' | 'inbox' | 'help' | 'stop' | 'refresh';
const COMMANDS: readonly PressCommand[] = ['status', 'inbox', 'help', 'stop', 'refresh'];

export type Press =
  /** An answer (decisionButtons); a button from before T-0605 has the option's place as its key, which names none. */
  | { kind: 'decision'; id: string; key: string }
  /** A step of a card with parts (stepButtons). */
  | { kind: 'step'; id: string; press: StepPress }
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
  /** A suggested reply of the Dispatcher's message `id` (replyButtons). */
  | { kind: 'suggested'; id: string; n: number }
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
  const m = /^d:([\w-]{1,48}):([\da-z]{8}|\d{1,2})$/.exec(d);
  if (m) return { kind: 'decision', id: m[1], key: m[2] };
  const q = /^q:([\w-]{1,48}):(?:(\d):(\d)|([bnrs]))$/.exec(d);
  if (q) {
    const act = (Object.keys(STEP_CODE) as (keyof typeof STEP_CODE)[]).find((k) => STEP_CODE[k] === q[4]);
    return { kind: 'step', id: q[1], press: act ? { act } : { act: 'pick', q: Number(q[2]), n: Number(q[3]) } };
  }
  const s = /^s:([\w-]{1,48}):(\d)$/.exec(d);
  if (s) return { kind: 'suggested', id: s[1], n: Number(s[2]) };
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

/** An answered card's answer as the user would read it: the app's words for allow, allow for the task and deny, else as it is, with what they wrote beside it. */
export function shownAnswer(say: Say, d: Pick<Decision, 'source'> & Partial<Pick<Decision, 'parts' | 'deadline' | 'say'>>, ans: string): string {
  // Settled at its deadline (T-0513): marked so, not the user's own answer.
  if (d.deadline?.hit) return `${shownAnswer(say, { ...d, deadline: null }, ans)} · ${say('dec.ddl.auto')}`;
  // A card with several questions sent one line per question: one line for all (T-0500).
  const note = partsNote(d.parts, ans);
  if (note !== null) return `${partsShown(d.parts!)}${note ? ` · ${note.replace(/\s+/g, ' ')}` : ''}`;
  if (ans === ALLOW) return say(d.source === 'plan' ? 'plan.approve' : d.source === 'bot' ? 'bot.approve' : 'allow');
  if (ans === ALLOW_TASK) return say('allowTask');
  if (ans === DENY) return say('deny');
  return withWords(ans, d.say);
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
