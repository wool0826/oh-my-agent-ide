// The app's news to the phone (decision 246): what the rules in shared/remoteNotice.ts let through goes into one
// queue, which sends a message a second at most, waits out a 429, retries a failed send with back-off and drops it
// after a few tries. Nothing waits here while Telegram is off, unpaired or its token refused.
import { log } from '../log';
import { t } from '../i18n';
import { loadSettings } from '../settings';
import { Burst, inQuietHours } from '../../shared/notifyRules';
import { backoffMs } from '../../shared/remote';
import { stepKey } from '../../shared/decisionParts';
import { SendQueue, newsEvent, newsGroup, newsKey, newsMessage, newsRef, settledMessage, type Outgoing, type RemoteLevel, type RemoteNews, type RemotePrefs } from '../../shared/remoteNotice';
import { SentRefs } from '../../shared/remoteChat';
import { decisionButtons, offersAnswers, readPress, stepButtons, type TgButton } from '../../shared/remoteDecision';
import { TG_TEXT_MAX, clip, messageParts, plainOf } from '../../shared/tgMessage';
import type { Say } from '../../shared/askWhy';
import type { SendOpts } from './telegramApi';
import { TelegramError } from './telegramApi';
import { telegram } from './telegramLink';
import type { UploadFile } from './telegramApi';
import { loadAttachments, planAttachments } from './attach';
import { notSentLine, type AttachFile, type AttachPick, type Skipped } from '../../shared/tgAttach';

/** What the outbox needs of the link; TelegramLink in the app, a stand-in in tests. */
export interface Channel {
  readonly ready: boolean;
  prefs(): RemotePrefs;
  send(text: string, o?: SendOpts): Promise<number>;
  /**
   * Takes the buttons off one of the bot's messages (or puts `buttons` there); with `text` (HTML unless `plain`),
   * changes its text too.
   */
  edit(messageId: number, text: string | null, plain?: boolean, buttons?: TgButton[][]): Promise<void>;
  /** Files after a message, replying to it (T-0492). */
  sendFiles?(files: readonly UploadFile[], o: { silent?: boolean; replyTo?: number }): Promise<number[]>;
}

export interface OutboxOpts {
  say?: Say;
  /** Do-not-disturb hours are on now: messages go without a sound. */
  quiet?: () => boolean;
  /** At least this long between two messages (Telegram allows about one a second to one chat). */
  gapMs?: number;
  /** Tries for a message that fails on the network or Telegram's side before it is dropped. */
  tries?: number;
  backoff?: (n: number) => number;
  now?: () => number;
  /** Which of a message's files go (remote/attach.ts), and the files read for sending. */
  attach?: (files: readonly string[]) => AttachPick;
  load?: (files: readonly AttachFile[]) => Promise<UploadFile[]>;
}

/** 429s in a row for one message before it is dropped. */
const RATE_TRIES = 10;

export class Outbox {
  readonly queue = new SendQueue();
  /** What each message sent is about, so a reply to it on the phone finds its thread (remote/inbound.ts). */
  readonly sent = new SentRefs();
  /** Which question each message about a card with several shows, '' for its summary (T-0682). */
  readonly steps = new SentRefs();
  /** Ids for the bot's own answers, each its own message. */
  private answers = 0;
  /** A decision's message with buttons on the phone, and the news it told, until the decision is settled. */
  private asked = new Map<string, { id: number; news: RemoteNews; level: RemoteLevel }>();
  /** What each decision with buttons told, from its queueing until its message lands (then `asked` holds it). */
  private told = new Map<string, { news: RemoteNews; level: RemoteLevel }>();
  /** The decision whose message is on its way, and how it ended if it was settled meanwhile (undefined: not yet). */
  private sending: { id: string; shown?: string | null; revised?: RemoteNews } | null = null;
  /** Each task's first message on the phone: its later news replies to it, so a task reads as one thread. */
  private firsts = new Map<string, number>();
  /** The phone's message with the suggested replies of a chat item, while they are open; and those closed with none known. */
  private offered = new Map<string, number>();
  private closedReplies = new Set<string>();
  /** The phone's message that started the Dispatcher's turn: its answers reply to it. */
  replyHint: number | undefined;
  /** How many decisions wait: a button under a Dispatcher answer (set by remote/wire.ts). */
  waiting: () => number = () => 0;
  /**
   * Files of a message that did not go to the phone (T-0573), and what they were of: told to the Dispatcher without
   * a turn of its own (set by remote/wire.ts). A note's files left out before it goes are in note()'s answer instead.
   */
  onUnsent: (skipped: readonly Skipped[], about?: string) => void = () => {};
  private bursts = new Burst();
  private running = false;
  private lastSent = 0;
  private fails = 0;
  private rates = 0;
  private timer: NodeJS.Timeout | null = null;
  /** sendNow's notes not yet gone, by key: told true once one went, false when it was given up or dropped. */
  private waits = new Map<string, (went: boolean) => void>();
  private readonly say: Say;
  private readonly quiet: () => boolean;
  private readonly gapMs: number;
  private readonly tries: number;
  private readonly backoff: (n: number) => number;
  private readonly now: () => number;
  private readonly attach: (files: readonly string[]) => AttachPick;
  private readonly load: (files: readonly AttachFile[]) => Promise<UploadFile[]>;

  constructor(private readonly ch: Channel, o: OutboxOpts = {}) {
    this.say = o.say ?? t;
    this.quiet = o.quiet ?? (() => { const s = loadSettings(); return inQuietHours(s.quietFrom, s.quietTo, new Date()); });
    this.gapMs = o.gapMs ?? 1_000;
    this.tries = o.tries ?? 5;
    this.backoff = o.backoff ?? ((n) => backoffMs(n));
    this.now = o.now ?? Date.now;
    this.attach = o.attach ?? planAttachments;
    this.load = o.load ?? loadAttachments;
    this.queue.dropped = (x) => this.settled(x.key, false);
  }

  /**
   * Queues the news as a card (3A) when the channel is paired and its kind is switched on; false when it is not sent.
   * It goes without a sound in do-not-disturb hours, after the first of a burst, and when it is of little weight
   * (a review addressed, CI fixed, a PR closed). A task's news after its first message replies to that one.
   * `again`: a waiting decision's card asked for from /inbox; it goes whatever kinds are on, and the card sent before
   * loses its buttons.
   */
  tell(n: RemoteNews, o: { again?: boolean; revised?: boolean } = {}): boolean {
    if (!this.ch.ready) return false;
    const p = this.ch.prefs();
    if (!o.again && !p.events[newsEvent(n)]) return false;
    // Asked for again while its card is still to come (two presses on an old button): that one card is enough.
    if (o.again && n.type === 'decision' && (this.sending?.id === n.id || this.queue.waits(`d:${n.id}`))) return true;
    const group = newsGroup(n);
    const at = this.now();
    // A decision carries its answers as buttons while they are on; a plan only with its text, at the summary level.
    let news = n;
    let answers: TgButton[][] = [];
    if (n.type === 'decision') {
      answers = this.answersOf(n, p);
      if (!answers.length) news = { ...n, plan: undefined };
    }
    // A press on a suggested reply is a message from the phone, so none while those are off.
    if (n.type === 'reply' && !p.requests) news = { ...n, replies: undefined };
    const m = newsMessage(this.say, news, p.level, answers, { waiting: n.type === 'reply' ? this.waiting() : 0 });
    const silent = o.again ? this.quiet() : !this.bursts.allow(group, at) || this.quiet() || m.quiet;
    const thread = n.type === 'decision' ? n.task ?? undefined : n.type === 'result' || n.type === 'pr' ? n.task : n.type === 'budget' ? n.task ?? undefined : undefined;
    const replyTo = n.type === 'reply' ? this.replyHint : undefined;
    const old = o.again && n.type === 'decision' ? this.asked.get(n.id) : undefined;
    // Its images and reports go after it (T-0492), at the summary level only, and not again with a card asked for again.
    const { files, skipped } = !o.again && p.level === 'summary' ? this.files(n) : NO_FILES;
    const about = n.type === 'result' ? n.task : n.type === 'decision' ? n.task ?? `the decision "${n.title}"` : undefined;
    const added = this.queue.add({
      key: o.again ? `${newsKey(n)}:again:${++this.answers}` : newsKey(n), group, text: withNotSent(m.text, notSentLine(this.say, skipped)), silent, urgent: n.type === 'decision', ref: newsRef(n),
      buttons: m.buttons.length ? m.buttons : undefined, replyTo, thread, ...shows(n), ...(files.length ? { files, about } : {}),
    }, at);
    // A card told again because it changed before it went: the Dispatcher has its line already.
    if (added && skipped.length && !o.revised) this.unsent(skipped, about);
    // Sent again: the card before loses its buttons, so one card answers it.
    if (added && old) this.clearButtons(old.id);
    if (added && n.type === 'decision' && answers.length) {
      this.told.set(n.id, { news, level: p.level });
      for (const old of this.told.keys()) {
        if (this.told.size <= ASKED_MAX) break;
        this.told.delete(old);
      }
    }
    if (added) this.kick();
    return added;
  }

  /** A decision's answers as buttons, when it offers them; a card with several questions has its step's (T-0500). */
  private answersOf(n: Extract<RemoteNews, { type: 'decision' }>, p: RemotePrefs): TgButton[][] {
    if (n.parts?.length) return p.buttons ? stepButtons(this.say, n.id, n) : [];
    return offersAnswers(n, p) ? decisionButtons(n.id, n.choices!, n.title) : [];
  }

  /**
   * A decision was answered (`shown`, as the user reads it) or withdrawn (null): a message about it that has not gone
   * yet is dropped, and one that went loses its buttons and says how it ended.
   */
  settle(id: string, shown: string | null) {
    if (this.queue.drop(`d:${id}`)) { this.told.delete(id); return; }
    const a = this.asked.get(id);
    if (!a) {
      // Settled while its message is being sent: the edit follows once Telegram gives the message's id.
      if (this.sending?.id === id) this.sending.shown = shown;
      else this.told.delete(id);
      return;
    }
    this.asked.delete(id);
    // The card itself changes (3A): decided with the answer under it, or withdrawn, and its buttons gone.
    const text = settledMessage(this.say, a.news, a.level, shown);
    if (this.queue.add({ key: `edit:${a.id}`, group: `edit:${a.id}`, text, silent: true, urgent: true, edit: a.id }, this.now())) this.kick();
  }

  /**
   * A decision's card changed (update_decision, T-0486): a message about it not gone yet is told again, and one that
   * went with buttons is drawn again with the new text and answers.
   */
  revise(n: RemoteNews) {
    if (n.type !== 'decision') return;
    // One asked for again goes again as such: the first card counts as told, so it would be dropped as a repeat.
    const again = this.queue.waits(`d:${n.id}`)?.key.includes(':again:');
    if (this.queue.drop(`d:${n.id}`)) { this.told.delete(n.id); this.tell(n, { revised: true, again }); return; }
    if (this.sending?.id === n.id) { this.sending.revised = n; return; }
    const a = this.asked.get(n.id);
    if (!a || !this.ch.ready) return;
    const answers = this.answersOf(n, this.ch.prefs());
    const news = answers.length ? n : { ...n, plan: undefined };
    const m = newsMessage(this.say, news, a.level, answers);
    this.asked.set(n.id, { id: a.id, news, level: a.level });
    this.redraw(a.id, m.text, m.buttons, shows(n));
  }

  /**
   * The suggested replies of chat item `id` are closed (T-0871): its message goes without them, or loses its buttons when
   * it went already. One on its way loses them once it lands (sendOne).
   */
  closeReplies(id: string) {
    const x = this.queue.waits(id);
    if (x) {
      const left = x.buttons!.filter((r) => !r.some((b) => readPress(b.data)?.kind === 'suggested'));
      x.buttons = left.length ? left : undefined;
    }
    const msg = this.offered.get(id);
    if (msg === undefined) { if (this.running && !x) this.closedReplies.add(id); return; }
    this.offered.delete(id);
    this.clearButtons(msg);
  }

  /** Takes the buttons off one of the bot's messages (a press on one that no longer applies). */
  clearButtons(messageId: number) {
    for (const [id, a] of this.asked) if (a.id === messageId) this.asked.delete(id);
    if (this.queue.add({ key: `clear:${messageId}`, group: `clear:${messageId}`, text: '', silent: true, urgent: true, edit: messageId }, this.now())) this.kick();
  }

  /**
   * The bot's own answer to a message from the phone (a command, a turned-away request), as a reply to it, in Telegram
   * HTML (shared/tgMessage.ts). It goes whatever kinds of news are switched on; false when the channel is not ready.
   */
  answer(text: string, replyTo?: number, buttons?: TgButton[][]): boolean {
    if (!this.ch.ready) return false;
    const key = `answer:${++this.answers}`;
    const added = this.queue.add({ key, group: key, text, silent: false, urgent: true, replyTo, buttons }, this.now());
    if (added) this.kick();
    return added;
  }

  /**
   * A note the Dispatcher must get to the user (notify_user): whatever kinds of news are on, silent in do-not-disturb
   * hours, with the files it names after it (T-0492). `skipped`: those of them that do not go, said under the note too.
   */
  note(text: string, paths: readonly string[] = []): { phone: boolean; skipped: Skipped[] } {
    if (!this.ch.ready) return { phone: false, skipped: [] };
    const key = `answer:${++this.answers}`;
    const { files, skipped } = this.pick(paths);
    const added = this.queue.add({ key, group: key, text: withNotSent(text, notSentLine(this.say, skipped)), silent: this.quiet(), urgent: true, ...(files.length ? { files, about: 'a notify_user note' } : {}) }, this.now());
    if (added) this.kick();
    return { phone: added, skipped: added ? skipped : [] };
  }

  /**
   * A short note of the app's own that must reach the phone before the line goes (the computer going to sleep): it
   * goes before what waits, whatever kinds of news are switched on, without a sound in do-not-disturb hours. Resolves true once it went,
   * false when the channel is not ready or it was given up or dropped.
   */
  sendNow(text: string): Promise<boolean> {
    if (!this.ch.ready) return Promise.resolve(false);
    const key = `answer:${++this.answers}`;
    if (!this.queue.add({ key, group: key, text, silent: this.quiet(), urgent: true, first: true }, this.now())) return Promise.resolve(false);
    const p = new Promise<boolean>((r) => this.waits.set(key, r));
    this.kick();
    return p;
  }

  /** A result's reported files or a decision card's image refs (a permission's stay on the desktop). */
  private files(n: RemoteNews): AttachPick {
    if (n.type === 'result' && n.ok) return this.pick(n.files ?? []);
    if (n.type === 'decision' && n.source !== 'permission') return this.pick(n.files ?? []);
    return NO_FILES;
  }

  private pick(paths: readonly string[]): AttachPick {
    if (!paths.length || !this.ch.sendFiles) return NO_FILES;
    try { return this.attach(paths); } catch (e) { log.warn('telegram files', (e as Error).message); return NO_FILES; }
  }

  private unsent(skipped: readonly Skipped[], about?: string) {
    try { this.onUnsent(skipped, about); } catch (e) { log.warn('telegram files', (e as Error).message); }
  }

  /**
   * A message's files, once its text went: queued as a message of their own (T-0492), so what must go first (the
   * note before sleep) does not wait behind an upload.
   */
  private queueFiles(o: Outgoing) {
    const files = o.files;
    o.files = undefined;
    if (!files?.length || !this.ch.sendFiles || o.head === undefined) return;
    const key = `files:${o.key}:${o.head}`;
    this.queue.add({ key, group: key, text: '', silent: true, urgent: false, files, head: o.head, upload: true, about: o.about }, this.now());
  }

  /**
   * The files, read, then sent quietly as replies to their message: the photos, then the documents. A group that went
   * is not sent again when the next one has to wait out a 429; any other failure costs only the files, never the text.
   * Those that did not go in the end (not read, or an upload that failed) are named in a line under the message and
   * told to the Dispatcher (T-0573).
   */
  private async sendFilesOf(o: Outgoing): Promise<number | null> {
    try {
      const up = await this.load(o.files ?? []);
      for (const kind of ['photo', 'doc'] as const) {
        const group = up.filter((f) => f.kind === kind);
        if (!group.length) continue;
        await this.pause(this.lastSent + this.gapMs - this.now());
        await this.ch.sendFiles!(group, { silent: true, replyTo: o.head });
        this.lastSent = this.now();
        const gone = new Set(group.map((f) => f.path));
        o.files = (o.files ?? []).filter((f) => !gone.has(f.path));
      }
      this.rates = 0;
    } catch (e) {
      this.lastSent = this.now();
      const err = e instanceof TelegramError ? e : null;
      // The bot is cut off: nothing more reaches the phone, but the Dispatcher still learns the files did not go.
      if (err?.kind === 'auth') { if (o.files?.length) this.unsent(o.files.map((f) => ({ path: f.path, why: 'failed' })), o.about); this.clear(); return null; }
      if (err?.kind === 'rate' && ++this.rates <= RATE_TRIES && o.files?.length) return (err.retryAfter ?? 1) * 1000;
      // Anything else may have gone after all (a time-out): never sent twice.
      log.warn('telegram files', err ? `${err.kind} ${err.code}` : 'failed');
      this.rates = 0;
    }
    this.queue.forget(o);
    const left: Skipped[] = (o.files ?? []).map((f) => ({ path: f.path, why: 'failed' }));
    if (left.length) {
      const key = `unsent:${o.key}`;
      this.queue.add({ key, group: key, text: notSentLine(this.say, left), silent: true, urgent: false, replyTo: o.head }, this.now());
      this.unsent(left, o.about);
    }
    return null;
  }

  private settled(key: string, went: boolean) {
    const r = this.waits.get(key);
    if (!r) return;
    this.waits.delete(key);
    r(went);
  }

  /**
   * A card with Telegram's reply box opened under it (a Follow up or Answer here press): the words written there reply
   * to it, and `ref` says where they go.
   */
  prompt(text: string, ref: string): boolean {
    if (!this.ch.ready) return false;
    const key = `answer:${++this.answers}`;
    const added = this.queue.add({ key, group: key, text, silent: true, urgent: true, ref, force: true }, this.now());
    if (added) this.kick();
    return added;
  }

  /** One of the bot's messages drawn again with new text and buttons (/status's Refresh). */
  redraw(messageId: number, text: string, buttons: TgButton[][], at: Pick<Outgoing, 'at'> = {}): boolean {
    if (!this.ch.ready) return false;
    const added = this.queue.add({ key: `redraw:${messageId}:${++this.answers}`, group: `edit:${messageId}`, text, silent: true, urgent: true, edit: messageId, buttons, ...at }, this.now());
    if (added) this.kick();
    return added;
  }

  /**
   * A card with several questions after a step on the phone (T-0500): the message pressed is drawn at the new step,
   * and it is the one the answer settles, also when the press came after a restart.
   */
  redrawDecision(messageId: number, n: RemoteNews): boolean {
    if (n.type !== 'decision' || !this.ch.ready) return false;
    const p = this.ch.prefs();
    const m = newsMessage(this.say, n, p.level, p.buttons ? stepButtons(this.say, n.id, n) : [], { waiting: 0 });
    this.remember(n.id, { id: messageId, news: n, level: p.level });
    return this.redraw(messageId, m.text, m.buttons, shows(n));
  }

  private remember(id: string, a: { id: number; news: RemoteNews; level: RemoteLevel }) {
    this.asked.set(id, a);
    for (const old of this.asked.keys()) {
      if (this.asked.size <= ASKED_MAX) break;
      this.asked.delete(old);
    }
  }

  private first(task: string, id: number) {
    this.firsts.set(task, id);
    for (const old of this.firsts.keys()) {
      if (this.firsts.size <= ASKED_MAX) break;
      this.firsts.delete(old);
    }
  }

  /** Waiting messages are dropped (the channel was turned off or disconnected). */
  clear() {
    this.queue.clear(); this.asked.clear(); this.offered.clear(); this.told.clear(); this.firsts.clear(); this.fails = 0; this.rates = 0;
    for (const key of [...this.waits.keys()]) this.settled(key, false);
  }

  /** Resolves when nothing waits and nothing is on its way (for tests). */
  async idle() { while (this.running || this.queue.size) await new Promise((r) => setTimeout(r, 5)); }

  private kick() {
    if (this.running) return;
    this.running = true;
    void this.pump().catch((e) => log.warn('telegram outbox', (e as Error).message)).finally(() => {
      this.running = false;
      // News told while the loop was ending would otherwise wait for the next one.
      if (this.queue.size && this.ch.ready) this.kick();
    });
  }

  private pause(ms: number) {
    return new Promise<void>((r) => {
      this.timer = setTimeout(() => { this.timer = null; r(); }, Math.max(0, ms));
      this.timer.unref?.();
    });
  }

  private async pump() {
    for (let o = this.queue.next(); o; o = this.queue.next()) {
      if (!this.ch.ready) { this.clear(); return; }
      await this.pause(this.lastSent + this.gapMs - this.now());
      // Switched off or disconnected during the gap: nothing more goes.
      if (!this.ch.ready) { this.queue.forget(o); this.clear(); return; }
      const wait = await this.sendOne(o);
      if (wait === null) continue;
      this.queue.retry(o);
      await this.pause(wait);
      if (!this.ch.ready) { this.clear(); return; }
    }
  }

  /** null: sent or given up; a number: how long to wait before trying it again. */
  private async sendOne(o: Outgoing): Promise<number | null> {
    if (o.upload) return this.sendFilesOf(o);
    try {
      if (o.edit !== undefined) {
        await this.ch.edit(o.edit, o.text || null, o.plain, o.buttons);
        if (o.at !== undefined) this.steps.add(o.edit, o.at);
        this.lastSent = this.now();
        this.fails = 0;
        this.rates = 0;
        return null;
      }
      // Long news goes in up to three parts marked "1/2", the buttons under the last; only the first may ring. A retry
      // goes on from the first part that did not go.
      const parts = o.plain ? [o.text] : messageParts(o.text);
      const asking = o.buttons?.length && o.ref?.startsWith('d:') ? o.ref.slice(2) : null;
      this.sending = asking ? { id: asking } : null;
      for (const [i, part] of parts.entries()) {
        if (i < (o.done ?? 0)) continue;
        const last = i === parts.length - 1;
        const id = await this.ch.send(part, { silent: o.silent || i > 0, replyTo: i === 0 ? o.replyTo ?? (o.thread ? this.firsts.get(o.thread) : undefined) : undefined, buttons: last ? o.buttons : undefined, plain: o.plain, force: last && o.force });
        this.lastSent = this.now();
        if (o.ref) this.sent.add(id, o.ref);
        if (o.at !== undefined) this.steps.add(id, o.at);
        if (i === 0) o.head = id;
        if (last) o.last = id;
        // The thread's first message is known only once it lands, so a reply to it is found when each goes.
        if (o.thread && !this.firsts.has(o.thread)) this.first(o.thread, id);
        const told = asking ? this.told.get(asking) : undefined;
        if (last && asking && told) { this.told.delete(asking); this.remember(asking, { id, ...told }); }
        o.done = i + 1;
      }
      const late = this.sending;
      this.sending = null;
      if (late && late.shown !== undefined) this.settle(late.id, late.shown);
      // Changed while it was on its way (update_decision): drawn again now that its id is known.
      else if (late?.revised) this.revise(late.revised);
      if (o.ref && o.head !== undefined && o.buttons?.flat().some((b) => readPress(b.data)?.kind === 'suggested')) {
        this.offered.set(o.ref, o.last ?? o.head);
        if (this.closedReplies.has(o.ref)) this.closeReplies(o.ref);
      }
      this.closedReplies.clear();
      this.queueFiles(o);
      this.settled(o.key, true);
      this.fails = 0;
      this.rates = 0;
      return null;
    } catch (e) {
      const late = this.sending;
      this.sending = null;
      this.lastSent = this.now();
      const err = e instanceof TelegramError ? e : null;
      log.warn('telegram send', err ? `${err.kind} ${err.code}` : 'failed');
      const asking = late?.id;
      const giveUp = () => { this.queue.forget(o); if (asking) this.told.delete(asking); this.settled(o.key, false); this.fails = 0; this.rates = 0; return null; };
      if (err?.kind === 'auth') { this.clear(); return null; }
      // Settled while it failed: its buttons (on its last part, which did not go) no longer apply.
      if (late && late.shown !== undefined) return giveUp();
      if (err?.kind === 'rate' && ++this.rates <= RATE_TRIES) return (err.retryAfter ?? 1) * 1000;
      // Refused as a bad request: what did not go yet goes once more as plain text with only its answer buttons, so an
      // entity Telegram would not parse, or a link it would not take, does not cost the news.
      if (err?.kind === 'bad' && !o.plain && o.text) {
        const rest = messageParts(o.text).slice(o.done ?? 0).map((x) => plainOf(x).replace(/\n\d+\/\d+$/, '').trim()).join('\n');
        const answers = o.buttons?.map((r) => r.filter((b) => b.url === undefined)).filter((r) => r.length);
        this.queue.retry({ ...o, text: clip(rest, TG_TEXT_MAX) || '…', plain: true, done: 0, silent: o.silent || !!o.done, buttons: answers?.length ? answers : undefined });
        this.fails = 0;
        this.rates = 0;
        return null;
      }
      // A message Telegram will never take, or one it keeps refusing for speed: no retry.
      if (!err || err.kind === 'bad' || err.kind === 'rate') return giveUp();
      this.fails++;
      if (this.fails >= this.tries) return giveUp();
      return this.backoff(this.fails);
    }
  }
}

/** The question a card's message shows, kept with it once it lands. */
const shows = (n: RemoteNews): Pick<Outgoing, 'at'> => (n.type === 'decision' && n.parts?.length ? { at: stepKey(n) } : {});

const NO_FILES: AttachPick = { files: [], skipped: [] };

/** A message with the line of its files that did not go under it (shared/tgAttach.ts notSentLine). */
const withNotSent = (text: string, line: string) => (line ? `${text}\n${line}` : text);

export const outbox = new Outbox(telegram);

/** How many decisions' buttons are kept track of; the oldest beyond it (a decision removed unanswered) is let go. */
export const ASKED_MAX = 200;

/** Tells the phone, when Telegram is on and paired; never throws. */
export function tellRemote(n: RemoteNews) {
  try { outbox.tell(n); } catch (e) { log.warn('telegram tell', (e as Error).message); }
}

/** The suggested replies of chat item `id` can no longer be pressed, on the phone either (T-0871); never throws. */
export function closeRemoteReplies(id: string) {
  try { outbox.closeReplies(id); } catch (e) { log.warn('telegram replies', (e as Error).message); }
}

/** notify_user (T-0486): a note the user must see goes to the phone whatever kinds of news are on; false when not paired. */
export function notifyPhone(html: string, files: readonly string[] = []): { phone: boolean; skipped: Skipped[] } {
  try { return outbox.note(html, files); } catch (e) { log.warn('telegram notify', (e as Error).message); return { phone: false, skipped: [] }; }
}
