// What the phone gets (decision 246): one-way notices for decisions, task results, PRs that merged or closed, and
// errors; how much of each is sent; and the queue that holds them until they go. Pure: the bridge in
// src/main/remote/bridge.ts sends what this decides.
import { deadlineClock, deadlineOption } from './decisionDeadline';
import type { Say } from './askWhy';
import type { Decision, DecisionBrief, DecisionOption, DecisionPart } from './types';
import { stepOf } from './decisionParts';
import { answered, partSaid } from './opinion';
import { BUTTON_LABEL_MAX, navButton, replyButtons, type Choice, type TgButton } from './remoteDecision';
import { TG_TEXT_MAX, card, clip, esc, linkParts, prLabel, replyHtml, taskTag } from './tgMessage';
import { refImages, type AttachFile } from './tgAttach';

export const REMOTE_EVENTS = ['decisions', 'results', 'prs', 'errors', 'replies'] as const;
export type RemoteEvent = (typeof REMOTE_EVENTS)[number];
/** `title`: who and what only. `summary`: also the result's summary, the question and links, never code or files. */
export type RemoteLevel = 'title' | 'summary';
/**
 * `requests`: messages from the phone go to the Dispatcher (decision 250). `buttons`: decisions carry buttons and a
 * reply answers them (decision 251). Off is notices only, as /lock leaves both.
 */
export interface RemotePrefs { events: Record<RemoteEvent, boolean>; level: RemoteLevel; requests: boolean; buttons: boolean; files: boolean }

export const REMOTE_PREFS_DEFAULT: RemotePrefs = { events: { decisions: true, results: true, prs: true, errors: true, replies: true }, level: 'summary', requests: true, buttons: true, files: true };

export function cleanPrefs(raw: unknown): RemotePrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { events?: unknown; level?: unknown; requests?: unknown; buttons?: unknown; files?: unknown };
  const ev = (r.events && typeof r.events === 'object' ? r.events : {}) as Record<string, unknown>;
  const events = Object.fromEntries(REMOTE_EVENTS.map((k) => [k, typeof ev[k] === 'boolean' ? ev[k] : REMOTE_PREFS_DEFAULT.events[k]])) as Record<RemoteEvent, boolean>;
  return { events, level: r.level === 'title' ? 'title' : 'summary', requests: typeof r.requests === 'boolean' ? r.requests : REMOTE_PREFS_DEFAULT.requests,
    buttons: typeof r.buttons === 'boolean' ? r.buttons : REMOTE_PREFS_DEFAULT.buttons,
    files: typeof r.files === 'boolean' ? r.files : REMOTE_PREFS_DEFAULT.files };
}

/** Something worth a message to the phone, in plain fields so the rules need no store. */
export type RemoteNews =
  /**
   * `choices`: what its buttons answer (remoteDecision.ts); `plan`: a plan's text, sent only with its buttons;
   * `brief`: the card's one-line fields; `links`: the pages its refs name.
   */
  | { type: 'decision'; id: string; source: Decision['source']; who: string | null; title: string; detail: string; options: DecisionOption[]; choices?: Choice[]; plan?: string; task?: string | null; repo?: string | null; brief?: DecisionBrief | null; links?: string[]; script?: boolean; files?: string[]; parts?: DecisionPart[]; step?: number; deadline?: { at: string; option: string | null }; command?: string }
  | { type: 'result'; task: string; who: string; title: string; summary: string; ok: boolean; label?: string; step?: ResultStep; code?: boolean; prUrl?: string | null; links?: string[]; repo?: string | null; files?: string[] }
  | { type: 'pr'; task: string; title: string; merged: boolean; prUrl: string | null }
  | { type: 'error'; text: string; who?: string | null }
  /** What the Dispatcher said in a turn the phone started (chat item `id`), with its suggested replies (T-0871). */
  | { type: 'reply'; id: string; text: string; replies?: string[] }
  /**
   * An account's window past the warning threshold (shared/usageForecast.ts newWarnings): `win` its short name,
   * `reset` and `out` (when it runs out at the recent pace) as the computer shows times; null when unknown.
   */
  | { type: 'usage'; id: string; account: string; win: string; pct: number; reset: string | null; out: string | null }
  /** Every account of a provider is at its limit (usageForecast.ts newLimits): back `until`, with `waiting` tasks held. `key`: the provider. */
  | { type: 'limit'; key: string; until: string | null; waiting: number }
  /** Spend passed a budget (shared/budget.ts): a task's (`task`, its `title`) or the day's (`day`); costs as the app shows them. */
  | { type: 'budget'; task: string | null; day: string; title: string; cost: string; budget: string }
  /** What an automation's turn said (`run`: its chat message), fired `at`; `id` the automation. */
  | { type: 'auto'; id: string; run: string; title: string; at: string; ok: boolean; text: string };

export function newsEvent(n: RemoteNews): RemoteEvent {
  switch (n.type) {
    case 'decision': return 'decisions';
    // An automation's result is one of the results; usage is told with the errors (no switch of its own).
    case 'result': case 'auto': return 'results';
    case 'pr': return 'prs';
    case 'reply': return 'replies';
    case 'error': case 'usage': case 'limit': case 'budget': return 'errors';
  }
}

/** A short stable hash, so a key names a text without holding it. */
function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** The same news told twice (a PR settled by two checks, an error said again) has the same key. */
export function newsKey(n: RemoteNews): string {
  switch (n.type) {
    case 'decision': return `decision:${n.id}`;
    case 'result': return `result:${n.task}:${n.ok ? n.label ?? 'done' : 'failed'}:${hash(n.summary)}`;
    case 'pr': return `pr:${n.task}:${n.merged ? 'merged' : 'closed'}`;
    case 'error': return `error:${hash(n.text)}`;
    case 'reply': return `reply:${n.id}`;
    case 'usage': return `usage:${n.id}:${n.win}:${n.reset ?? ''}`;
    case 'limit': return `limit:${n.key}`;
    case 'budget': return `budget:${n.task ?? n.day}`;
    case 'auto': return `auto:${n.run}`;
  }
}

/** News from one source close together is one burst (notifyRules Burst): the first rings, the rest come silent. */
export function newsGroup(n: RemoteNews): string {
  switch (n.type) {
    case 'decision': return `decision:${n.who ?? 'dispatcher'}`;
    case 'result': return n.ok ? `info:${n.who}` : `info:${n.who}:failed`;
    case 'pr': return 'pr';
    case 'error': return 'error';
    case 'reply': return 'reply';
    // The limit right after a warning still rings: a group of its own.
    case 'usage': case 'limit': case 'budget': return n.type;
    case 'auto': return `auto:${n.id}`;
  }
}

/**
 * Text that may leave the computer: code blocks and indented code are dropped, blank runs closed up, and the rest
 * cut at `max` characters.
 */
export function plainText(text: string, max = 600): string {
  const out = text
    .replace(/```[\s\S]*?(```|$)/g, '…')
    .split(/\r?\n/)
    .filter((l) => !/^( {4}|\t)/.test(l))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return out.length > max ? `${out.slice(0, max - 1).trimEnd()}…` : out;
}

const line = (s: string, max = 200) => plainText(s.replace(/\s+/g, ' '), max);

/** One message as it goes: Telegram HTML, its buttons, and whether it is worth no sound of its own (3A). */
export interface NewsMessage { text: string; buttons: TgButton[][]; quiet: boolean }

/** Which result of a task it is: a review addressed or CI fixed comes without a sound. */
export type ResultStep = 'done' | 'review' | 'ci' | 'followup';

/**
 * The message for one piece of news at the chosen level, as a card (shared/tgMessage.ts): a decision with `answers`
 * (its buttons, when it offers them), a result or a PR with its links as buttons at the summary level, and under
 * them 3A's second row (open on the computer, follow up, retry, answer in words). `waiting`: the decisions that wait,
 * a button under a Dispatcher answer.
 */
export function newsMessage(say: Say, n: RemoteNews, level: RemoteLevel, answers: TgButton[][] = [], o: { waiting?: number } = {}): NewsMessage {
  const full = level === 'summary';
  const tag = (id: string | null | undefined) => (id ? taskTag(id) : null);
  switch (n.type) {
    case 'decision': {
      // A card's deadline (T-0513): the clock time it settles at and with what, as a message stays as it was sent.
      const due = n.deadline ? say('tg.d.deadline', { time: deadlineClock(n.deadline.at, Date.now()), opt: n.deadline.option ?? say('dec.recommended') }) : null;
      const meta = [say(n.source === 'plan' ? 'tg.k.approve' : 'tg.k.decide'), n.who ?? say('tg.st.dispatcher'), tag(n.task), n.repo, due];
      const open = navButton.open(say, n.task ?? `d:${n.id}`);
      // A permission asks to run something (T-0548): with its Allow and Deny buttons, what it would run is shown
      // above them; without them, the command and its files stay on the desktop.
      if (n.source === 'permission') {
        const quote = answers.length ? permissionQuote(say, n) : null;
        return { text: card({ icon: '🔐', title: say('tg.k.perm'), meta, quote }), buttons: [...(quote ? answers : []), [open]], quiet: false };
      }
      // Words in reply answer a decision only at the summary level (answersByReply), where its text was shown.
      const nav = n.source === 'plan' ? (answers.length ? [navButton.revise(say, n.id)] : [open])
        : !n.who && full && !(n.script && !n.command) ? [navButton.reply(say, n.id)] : [open];
      // The pages to read before deciding (an artifact, a PR), named after their own address as a result's are.
      const links = full && n.source !== 'plan' ? linkParts(say, n.links ?? []) : { buttons: [], rows: [] };
      return {
        text: card({ icon: n.source === 'plan' ? '📝' : '🟡', title: decisionTitle(say, n), meta, quote: full ? decisionQuote(say, n, answers) : null, fold: n.source === 'plan', rows: [...partRows(say, n), ...links.rows] }),
        buttons: [...answers, ...links.buttons, nav],
        quiet: false,
      };
    }
    case 'result': {
      const step = n.step ?? 'done';
      const pr = prLabel(say, n.prUrl);
      const links = full ? linkParts(say, [n.prUrl, ...(n.links ?? [])]) : { buttons: [], rows: [] };
      if (!n.ok) {
        // A failed task's summary is its error text, which can quote a command or a file: only the title goes.
        return {
          text: card({ icon: '❌', title: line(n.title), meta: [say('noti.failed'), n.who, tag(n.task), n.repo] }),
          buttons: [...links.buttons, [navButton.retry(say, n.task), navButton.open(say, n.task)]],
          quiet: false,
        };
      }
      const fix = step === 'review' || step === 'ci';
      const label = n.label ?? say('res.doneLabel');
      const meta = fix ? [label, n.who, tag(n.task), pr] : [label, n.who, tag(n.task), n.repo, !pr && n.code ? say('noti.noPr') : null];
      return {
        text: card({ icon: fix ? '🔧' : '✅', title: line(n.title), meta, quote: full ? plainText(n.summary, 800) : null, rows: links.rows }),
        // A fix is a step of a task told already: its PR only.
        buttons: fix ? links.buttons : [...links.buttons, [navButton.follow(say, n.task), navButton.open(say, n.task)]],
        quiet: fix,
      };
    }
    case 'pr': {
      // No PR: a local-only repository's branch (T-0641).
      const pr = n.prUrl ? `${prLabel(say, n.prUrl) ?? 'PR'} ` : '';
      return {
        text: card({ icon: n.merged ? '🟣' : '⚪', title: line(n.title), meta: [`${pr}${say(n.merged ? 'tg.k.merged' : 'tg.k.closed')}`, tag(n.task)] }),
        buttons: full ? linkParts(say, [n.prUrl]).buttons : [],
        quiet: !n.merged,
      };
    }
    case 'error':
      // One line at either level: what follows it (stderr, output, paths) stays on the desktop.
      return { text: card({ icon: '⚠️', title: say('tg.n.error'), meta: [n.who], quote: line(plainText(n.text, 600).split(/\r?\n/)[0] ?? '', 120) }), buttons: [[navButton.open(say, null)]], quiet: false };
    case 'reply':
      // The answer the phone asked for, at either level; code blocks stay on the desktop as everywhere else.
      return { text: replyHtml(plainText(n.text, REPLY_MAX)), buttons: [...replyButtons(n.id, n.replies ?? []), ...(o.waiting ? [[navButton.decisions(say, o.waiting)]] : [])], quiet: false };
    case 'usage':
      // Worth a sound: the work may stop soon.
      return {
        text: card({ icon: '⏳', title: say('tg.k.usage', { p: Math.round(n.pct) }), meta: [say('tg.k.usageWin', { w: n.win }),
          n.reset ? say('tg.k.usageReset', { t: n.reset }) : null, n.out ? say('tg.k.usageOut', { t: n.out }) : null, n.account] }),
        buttons: [],
        quiet: false,
      };
    case 'budget':
      // The work goes on: no sound.
      return {
        text: card({ icon: '💸', title: say('tg.k.budget'), meta: [n.task ? tag(n.task) : null, line(n.title), say('tg.k.budgetOf', { cost: n.cost, budget: n.budget })] }),
        buttons: n.task ? [[navButton.open(say, n.task)]] : [],
        quiet: true,
      };
    case 'limit':
      return {
        text: card({ icon: '🛑', title: say('tg.k.limit'), meta: [n.until ? say('tg.k.limitUntil', { t: n.until }) : null, n.waiting ? say('tg.k.waiting', { n: n.waiting }) : null] }),
        buttons: [],
        quiet: false,
      };
    case 'auto':
      // A run that went as planned comes without a sound; one that failed rings, as a failed task does.
      return {
        text: card({ icon: n.ok ? '🤖' : '❌', title: line(n.title), meta: [say('tg.k.auto'), n.at, say(n.ok ? 'tg.k.autoDone' : 'tg.k.autoFailed')],
          quote: full && n.ok ? plainText(n.text, 800) : null }),
        buttons: [[navButton.result(say), navButton.autoOff(say, n.id)]],
        quiet: n.ok,
      };
  }
}

type DecisionNews = Extract<RemoteNews, { type: 'decision' }>;

function decisionTitle(say: Say, n: DecisionNews): string {
  return n.source === 'plan' ? say('tg.k.plan', { title: line(n.title) }) : line(n.title);
}

/**
 * A card with several questions on the phone (T-0500), at every level since its buttons are only the step's: each
 * question with its answer so far and the one asked now in bold, or on the summary step every answer.
 */
function partRows(say: Say, n: DecisionNews): string[] {
  const parts = n.parts ?? [];
  if (!parts.length) return [];
  const at = stepOf(n);
  const q = (p: DecisionPart) => `${esc(p.key)} ${esc(line(p.question, 120))}`;
  if (at === parts.length) return ['', `📋 <b>${esc(say('tg.d.summary'))}</b>`, ...parts.map((p) => `${answered(p) ? '✅' : '▫️'} ${q(p)}: <b>${esc(line(partSaid(p)) || '—')}</b>`)];
  return ['', ...parts.map((p, i) => (i === at ? `👉 <b>${q(p)}</b>` : `${answered(p) ? '✅' : '▫️'} ${q(p)}${answered(p) ? `: ${esc(line(partSaid(p)))}` : ''}`))];
}

/**
 * What a decision's quote holds: a plan's text (sent only with its buttons), else the card's What / Why / Risk / Result
 * lines, the question's detail and its options, each with its description and the recommended one marked, unless the
 * buttons already say all of it (T-0461). `settled`: the options are left out under the answer.
 */
function decisionQuote(say: Say, n: DecisionNews, answers: TgButton[][], settled = false): string {
  if (n.source === 'plan') return n.plan ? plainText(n.plan, PLAN_MAX) : '';
  const parts: string[] = [];
  const title = line(n.title);
  const brief = briefLines(say, n, title);
  if (brief.length) parts.push(brief.join('\n'));
  const body = plainText(n.detail, 500);
  if (body && body !== title) parts.push(body);
  // A saved script as it is, indented lines too: the user runs exactly what they read (T-0605).
  if (n.command) parts.push(n.command);
  const opts = n.options;
  const told = answers.length > 0 && !opts.some((o) => o.description?.trim() || o.label.length > BUTTON_LABEL_MAX);
  if (!settled && opts.length && !told) {
    parts.push(opts.map((o) => {
      const rec = o.recommended ? ` (${say('dec.recommended')})` : '';
      const desc = o.description?.trim() ? ` — ${line(o.description, 160)}` : '';
      return `${o.recommended ? '⭐' : '·'} ${line(o.label, 200)}${rec}${desc}`;
    }).join('\n'));
  }
  return parts.join('\n\n');
}

/** The card's What / Why / Risk / Result lines, each but one that only repeats the title. */
function briefLines(say: Say, n: DecisionNews, title: string): string[] {
  const b = n.brief;
  const fields = b ? ([['brief.what', b.what], ['brief.why', b.why], ['brief.risk', b.risk], ['brief.out', b.out]] as const) : [];
  return fields.map(([k, v]) => [k, line(v ?? '', 160)] as const).filter(([, v]) => v && v !== title).map(([k, v]) => `${say(k)}: ${v}`);
}

/** A permission's quote, sent only with its buttons (T-0548): what it asks, its card's lines, and the command or files. */
function permissionQuote(say: Say, n: DecisionNews): string {
  const title = line(n.title);
  // The command as it is, every line kept: the user allows exactly what they read.
  return [title, briefLines(say, n, title).join('\n'), n.command ?? ''].filter(Boolean).join('\n\n');
}

/**
 * The longest command a permission (T-0548) or a saved script (T-0605) shows on the phone. A longer one is answered on
 * the computer, whose card shows all of it (T-0603).
 */
export const PHONE_COMMAND_MAX = 1000;

/**
 * A decision's message once it is settled (edited in place, 3A): marked decided with the answer under it, or
 * withdrawn, and no buttons. `shown` is the answer as the user reads it; null: withdrawn.
 */
export function settledMessage(say: Say, n: RemoteNews, level: RemoteLevel, shown: string | null): string {
  if (n.type !== 'decision') return '';
  const icon = shown === null ? '⚪' : '✅';
  const meta = [say(shown === null ? 'tg.d.withdrawn' : 'tg.k.decided'), n.who ?? say('tg.st.dispatcher'), n.task ? taskTag(n.task) : null];
  const end = shown === null ? null : `→ <b>${esc(clip(shown.replace(/\s+/g, ' ').trim(), 200))}</b>`;
  if (n.source === 'permission') return card({ icon, title: say('tg.k.perm'), meta, end });
  // The options were its buttons: they are not listed again under the answer.
  return card({ icon, title: decisionTitle(say, n), meta, quote: level === 'summary' ? decisionQuote(say, n, [], true) : null, fold: n.source === 'plan', end });
}

/** The bot's hello once paired (and on /start): what it is, the computer, and how many kinds of news are on. */
export function connectedMessage(say: Say, platform: string, prefs: RemotePrefs): string {
  const kinds = REMOTE_EVENTS.filter((k) => prefs.events[k]).length;
  return card({ icon: '🟢', title: say('tg.k.connected'), meta: [platform, say('tg.k.kinds', { n: kinds })] });
}

/** The hello's buttons: /status, /inbox and the list of commands. */
export function helloButtons(say: Say): TgButton[][] {
  return [[navButton.status(say), navButton.inbox(say), navButton.help(say)]];
}

/** The computer's name in the hello. */
export function platformName(p: string): string {
  return p === 'win32' ? 'Windows' : p === 'darwin' ? 'macOS' : p === 'linux' ? 'Linux' : p;
}

/** The longest Dispatcher answer sent: three Telegram messages (tgMessage.ts messageParts). */
export const REPLY_MAX = 3 * 4000;
/** A plan's text: one card, so its buttons sit under all of it (what does not fit is cut there). */
const PLAN_MAX = TG_TEXT_MAX;

/**
 * One message waiting to go, as Telegram HTML. `urgent` ones (decisions) are the last to be dropped when the queue is full. `ref`: what
 * a reply to it on the phone is about (newsRef); `replyTo`: the phone's message it answers; `buttons` go under its
 * last part. `edit`: not a new message but a change to the bot's message with that id (its text, or with an empty
 * text only its buttons taken off).
 */
export interface Outgoing {
  key: string; group: string; text: string; silent: boolean; urgent: boolean;
  /** Goes before everything waiting and is never pushed out by a full queue (the note before the sleep). */
  first?: boolean;
  ref?: string; replyTo?: number; buttons?: TgButton[][]; edit?: number;
  /** A card with several questions: the one it shows (decisionParts.ts stepKey), so a reply to it goes there (T-0682). */
  at?: string;
  /** Sent as it is, not as HTML: the second try of a message Telegram would not parse. */
  plain?: boolean;
  /** How many of its parts already went (a retry goes on from there). */
  done?: number;
  /** Opens Telegram's reply box under it, so the words written next reply to it. */
  force?: boolean;
  /** The task it is news of: the first message of a task, the rest reply to it (one thread a task on the phone). */
  thread?: string;
  /** Files that go after it, replying to it (T-0492). */
  files?: AttachFile[];
  /** Its first part's message id, once it went: what its files reply to. */
  head?: number;
  /** Its last part's, which has the buttons. */
  last?: number;
  /** Only its `files`, sent after the message `head` (T-0492). */
  upload?: boolean;
  /** What its files are of (a task id), for the Dispatcher's line when one does not go (T-0573). */
  about?: string;
}

/**
 * What a reply on the phone to this news answers: the task for a result or a PR (its report's thread), the chat
 * item for a Dispatcher answer, and `d:<id>` for a decision. Errors have none.
 */
export function newsRef(n: RemoteNews): string | undefined {
  switch (n.type) {
    case 'decision': return `d:${n.id}`;
    case 'result': case 'pr': return n.task;
    case 'budget': return n.task ?? undefined;
    case 'reply': return n.id;
    case 'error': case 'usage': case 'limit': case 'auto': return undefined;
  }
}

export const QUEUE_MAX = 50;
export const DEDUPE_MS = 10 * 60_000;

/**
 * The messages waiting to go, oldest first, one per piece of news (3A: a burst is several cards, the first with a
 * sound). A repeat of something told within `dedupeMs` is dropped; past `max` the oldest that is not urgent goes.
 * A `first` message goes in front of the rest, and is pushed out by none.
 */
export class SendQueue {
  readonly items: Outgoing[] = [];
  private recent = new Map<string, number>();
  /** Told of each message a full queue pushed out. */
  dropped: ((o: Outgoing) => void) | null = null;
  constructor(private max = QUEUE_MAX, private dedupeMs = DEDUPE_MS) {}

  /** false when it was a repeat and dropped. */
  add(o: Outgoing, now: number): boolean {
    for (const [k, at] of this.recent) if (now - at >= this.dedupeMs) this.recent.delete(k);
    if (this.recent.has(o.key)) return false;
    this.recent.set(o.key, now);
    if (o.first) this.items.splice(this.items.filter((x) => x.first).length, 0, { ...o });
    else this.items.push({ ...o });
    while (this.items.length > this.max) {
      const i = this.items.findIndex((x) => !x.urgent && !x.first);
      const gone = this.items.splice(i >= 0 ? i : Math.max(0, this.items.findIndex((x) => !x.first)), 1)[0];
      this.forget(gone);
      this.dropped?.(gone);
    }
    return true;
  }

  /** Drops a waiting message with buttons about `ref` (a decision settled before it went); true when there was one. */
  drop(ref: string): boolean {
    const x = this.waits(ref);
    if (!x) return false;
    this.forget(this.items.splice(this.items.indexOf(x), 1)[0]);
    return true;
  }

  /** The waiting message with buttons about `ref`, if there is one. */
  waits(ref: string): Outgoing | undefined { return this.items.find((x) => x.ref === ref && !!x.buttons?.length); }

  /** A message that will not go: its news counts as untold again. */
  forget(o: Outgoing) { this.recent.delete(o.key); }

  next(): Outgoing | undefined { return this.items.shift(); }
  /** A message that could not go yet goes back to the front. */
  retry(o: Outgoing) { this.items.unshift(o); }
  clear() { for (const o of this.items) this.forget(o); this.items.length = 0; }
  get size() { return this.items.length; }
}

/**
 * A decision as news: its options with their descriptions and the recommended mark, its one-line fields, and the
 * pages its refs name (T-0461). A file on the computer is not linked: the phone cannot open it.
 */
export function decisionNews(d: Pick<Decision, 'id' | 'source' | 'workerId' | 'title' | 'detail' | 'options' | 'code'> & Partial<Pick<Decision, 'brief' | 'refs' | 'script' | 'change' | 'parts' | 'step' | 'deadline'>> & { taskId?: string | null }, choices: Choice[] = [], repo: string | null = null): RemoteNews {
  const links = [...new Set((d.refs ?? []).map((r) => r.url).filter((u): u is string => !!u))];
  // Its images on this computer go after the card as photos (T-0492).
  const files = refImages(d.refs);
  // What a permission (T-0548) or a saved script (run_script, T-0486) would run: whole, every line as it is, or not at
  // all, and then it has no buttons (offersAnswers). A change the Dispatcher proposes (T-0881) goes as a script does.
  const script = d.script || d.change;
  const command = (d.source === 'permission' || script) && d.code?.trim() && d.code.length <= PHONE_COMMAND_MAX ? d.code : null;
  // A script too long for that shows how it begins; it is run on the computer (T-0605).
  const detail = script && d.code && !command ? [d.detail, d.code].filter(Boolean).join('\n\n') : d.detail;
  return {
    type: 'decision', id: d.id, source: d.source, who: d.workerId, title: d.title, detail,
    options: d.options.map((o) => ({ label: o.label, ...(o.description ? { description: o.description } : {}), ...(o.recommended ? { recommended: true } : {}) })),
    choices, plan: d.source === 'plan' ? d.code ?? undefined : undefined, task: d.taskId ?? null, repo,
    ...(d.brief ? { brief: d.brief } : {}), ...(links.length ? { links } : {}), ...(script ? { script: true } : {}),
    ...(files.length ? { files } : {}),
    ...(d.parts?.length ? { parts: d.parts, step: d.step ?? 0 } : {}),
    ...(d.deadline && !d.deadline.hit ? { deadline: { at: d.deadline.at, option: deadlineOption(d) } } : {}),
    ...(command ? { command } : {}),
  };
}
