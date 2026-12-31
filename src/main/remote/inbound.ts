// The owner's messages from the phone (decision 250), once TelegramLink has checked who sent them: each update is
// taken once (its id is kept with the state, so one that comes again after a restart is dropped), commands are
// answered here, and words go to the Dispatcher as a turn from the phone. A message older than ten minutes (sent
// while the app was off) waits, kept with the state, until the owner says /run or /drop. The app wires it up in
// remote/wire.ts.
import type { Say } from '../../shared/askWhy';
import { isStale, type TgCallback, type TgMessage, type TgUpdate } from '../../shared/remote';
import { heldTurns } from '../../shared/ideSkills';
import { InboundLimit, forwardedBlock, heldText,readInbound, writeText, type RemoteCommand } from '../../shared/remoteChat';
import { ALBUM_MAX, ALBUM_SETTLE_MS, pickFile, type PickedFile, type TgAttachment } from '../../shared/remoteFile';
import { HELD_DROP, HELD_RUN, answersByReply, choiceOf, readPress, remoteChoices, wordsRunScript, type TgButton } from '../../shared/remoteDecision';
import { helloButtons, type RemoteLevel } from '../../shared/remoteNotice';
import type { Decision } from '../../shared/types';
import { onSummary, type StepAct } from '../../shared/decisionParts';
import { addWords, partWords, type DraftAct } from '../../shared/opinion';
import { note } from '../../shared/tgMessage';

/** A message that waits for /run or /drop, with the files it brought (already on the computer). */
export interface HeldMessage { text: string; replyTo: string | null; files?: string[] }

export interface InboundDeps {
  say: Say;
  now(): number;
  /**
   * Words for the Dispatcher, filed under `replyTo` (a task or a chat item); `held`: they wait for a usage limit.
   * `msg`: the phone's message, which the answer replies to.
   */
  toDispatcher(text: string, replyTo: string | null, files: string[], msg?: number): { held: boolean };
  /** Sends suggested reply `n` of the Dispatcher's message `id` (`held` as in toDispatcher); null when it can no longer be pressed. */
  pressReply(id: string, n: number, msg?: number): { held: boolean } | null;
  /** Photos and files from the phone are taken. */
  files(): boolean;
  /** Downloads a file the owner sent and writes it on the computer; its path there. */
  fetchFile(file: TgAttachment): Promise<string>;
  /** Deletes files fetched for messages that will not go (dropped, locked meanwhile, another bot). */
  dropFiles(files: string[]): void;
  /** Stops the Dispatcher's turn; true when one was running. */
  stop(): Promise<boolean>;
  /** Turns requests and answers from the phone off (/lock); only the desktop turns them on again. */
  lock(): void;
  requests(): boolean;
  /** Decisions carry buttons, and a reply to one answers it. */
  buttons(): boolean;
  /** How much the phone is told; a reply answers a decision only where its question was shown. */
  level(): RemoteLevel;
  /** The bot's answer, as a reply to the phone's message, with buttons under it. */
  answer(text: string, replyTo?: number, buttons?: TgButton[][]): void;
  decision(id: string): Pick<Decision, 'id' | 'source' | 'options' | 'status' | 'title' | 'parts' | 'step' | 'say'> & Partial<Pick<Decision, 'script'>> | null;
  /** Answers a decision as the user, from the phone. */
  answerDecision(id: string, answer: string): void;
  /** A step on a card with several questions (T-0500): the card after it, or null when it means nothing now. */
  stepDecision(id: string, act: StepAct | DraftAct): Decision | null;
  /** Sends a card with several questions as it is kept. */
  sendParts(id: string): void;
  /** That card's message drawn again at its step. */
  redrawDecision(messageId: number, d: Decision): void;
  /** Ends a button press's spinner, with a short note. */
  ack(callbackId: string, text?: string): void;
  /** Takes the buttons off one of the bot's messages. */
  clearButtons(messageId: number): void;
  /** What the bot's message with this id was about (remoteNotice newsRef), if it is still known. */
  refOf(messageId: number | undefined): string | null;
  /** The key of the question that message about a card with several shows, '' for the summary; null when not known. */
  stepShown(messageId: number | undefined): string | null;
  statusText(): string;
  /** /status's buttons: Refresh, the decisions that wait, Stop while the Dispatcher works. */
  statusButtons(): TgButton[][];
  /** Draws one of the bot's messages again (Refresh on /status). */
  redraw(messageId: number, text: string, buttons: TgButton[][]): void;
  /** The card /start answers with: connected, on which computer, how many kinds of news. */
  connectedText(): string;
  inboxText(): string;
  /** /inbox's buttons: one a decision listed, sending its card again. */
  inboxButtons(): TgButton[][];
  /** Sends a waiting decision's card again; false when it is no longer waiting. */
  showDecision(id: string): boolean;
  /** Shows the window on the computer, at a task's result when `task` is given. */
  open(task: string | null): void;
  /** Runs an ended task again; the new task's id, or null when it cannot run again. */
  retry(task: string): Promise<string | null>;
  /** Switches an automation off: its title, or null when there is no such automation. */
  autoOff(id: string): string | null;
  /**
   * `/bot <name>` (T-0347): runs that bot when its Telegram switch is on; the reply, why it did not run, or with no name
   * the bots that run from here.
   */
  runBot(name: string): string;
  /** A card with the phone's reply box under it; the words written there go to `ref` (a task, or `d:<id>`). */
  write(text: string, ref: string): void;
  /** The update ids already taken, kept with the state. */
  seen: { has(id: number): boolean; add(id: number): void };
  /** The messages waiting for /run or /drop, kept with the state so a restart does not lose them. */
  waiting: { load(): HeldMessage[]; save(list: HeldMessage[]): void };
  /** Writes the state now, so the chat line and the update's id are on disk before Telegram hears it was read. */
  flush(): void;
}

/** Messages sent while the app was off that wait at most; past it the oldest goes. */
const STALE_MAX = 20;
/** Held messages come together (one getUpdates brings them all): the question about them goes once they settle. */
const STALE_SETTLE_MS = 1_500;

export class Inbound {
  private limit = new InboundLimit();
  /** "Too many" is said once until a message goes through again. */
  private slowTold = false;
  private stale: HeldMessage[];
  /** Tasks Retry already ran again, and as which: a second press (or one on an older card) does not run another. */
  private retried = new Map<string, string>();
  private staleTimer: NodeJS.Timeout | null = null;
  /** The album coming in: its photos and files go to the Dispatcher together once no more arrive. */
  private album: { id: string; text: string[]; files: string[]; to: string | null; msg: number; stale: boolean; timer: NodeJS.Timeout } | null = null;
  /** An album whose first file was refused: the rest of it is passed over without a word. */
  private skipGroup: string | null = null;
  /** Counts forget(): a download that ends after it belongs to the bot before. */
  private gen = 0;

  constructor(private readonly d: InboundDeps) {
    this.stale = d.waiting.load();
  }

  /** Messages that wait for /run or /drop. */
  get held(): number { return this.stale.length; }

  async handle(u: TgUpdate) {
    const m = u.message;
    const c = u.callback_query;
    if ((!m && !c) || this.d.seen.has(u.update_id)) return;
    this.d.seen.add(u.update_id);
    try {
      if (c) await this.press(c);
      else await this.take(m!);
    } finally { this.d.flush(); }
  }

  /** A short answer of the bot's own words (escaped), with an icon before it when given. */
  private tell(text: string, msg?: number, icon?: string) { this.d.answer(note(text, icon), msg); }

  /** false when past the limit: "too many" is said once (as a reply to `msg`, or on the press). */
  private allow(msg?: number, callback?: string): boolean {
    if (this.limit.allow(this.d.now())) { this.slowTold = false; return true; }
    const text = this.d.say('tg.r.slow');
    if (callback) this.d.ack(callback, text);
    else if (!this.slowTold) this.tell(text, msg);
    this.slowTold = true;
    return false;
  }

  /**
   * A press on one of the bot's buttons: a decision's answer, the held messages' send or drop, or one of 3A's second
   * row (open on the computer, write in reply, retry, a command, a decision's card again, an automation off).
   */
  private async press(c: TgCallback) {
    const { say } = this.d;
    if (!this.allow(undefined, c.id)) return;
    const p = readPress(c.data);
    const msg = c.message?.message_id;
    let note: string | undefined;
    if (p?.kind === 'held') {
      if (msg !== undefined) this.d.clearButtons(msg);
      await this.command(p.run ? 'run' : 'drop', msg);
    } else if (p?.kind === 'decision') {
      const d = this.d.decision(p.id);
      const choice = d?.status === 'pending' ? choiceOf(remoteChoices(say, d), d.title, p.key) : undefined;
      if (!this.d.buttons()) note = say('tg.r.answersOff');
      else if (d?.status !== 'pending') {
        note = say('tg.r.handled');
        if (msg !== undefined) this.d.clearButtons(msg);
      } else if (!choice) {
        // The card changed since this message, or an older version sent it (T-0605): nothing is answered, the card as it
        // is now goes instead.
        note = say('tg.r.changed');
        if (msg !== undefined) this.d.clearButtons(msg);
        this.d.showDecision(d.id);
      } else {
        this.d.answerDecision(d.id, choice.answer);
        note = choice.label;
      }
    } else if (p?.kind === 'step') {
      // A card with several questions (T-0500): read against the card as it is kept, so an old message or one from
      // before a restart still works, and a press on a settled card only loses its buttons.
      const d = this.d.decision(p.id);
      const s = p.press;
      const label = s.act === 'pick' ? d?.parts?.[s.q]?.options[s.n]?.label : undefined;
      if (!this.d.buttons()) note = say('tg.r.answersOff');
      else if (!d || d.status !== 'pending' || !d.parts?.length || (s.act === 'pick' && !label)) {
        note = say('tg.r.handled');
        if (msg !== undefined) this.d.clearButtons(msg);
      } else if (s.act === 'send') {
        this.d.sendParts(d.id);
        note = say('tg.b.send');
      } else {
        const next = this.d.stepDecision(d.id, s.act === 'pick' ? { act: 'pick', q: s.q, label: label! } : { act: s.act });
        if (next && msg !== undefined) this.d.redrawDecision(msg, next);
        note = label ?? '';
      }
    } else if (p?.kind === 'open') {
      // Locked, the phone moves nothing on the computer.
      if (!this.d.requests()) note = say('tg.r.locked');
      else {
        this.d.open(p.ref && !p.ref.startsWith('d:') ? p.ref : null);
        note = say('tg.r.opened');
      }
    } else if (p?.kind === 'write') {
      note = this.write(p.ref);
    } else if (p?.kind === 'retry') {
      if (!this.d.requests()) note = say('tg.r.locked');
      else {
        const id = this.retried.get(p.task) ?? (await this.d.retry(p.task).catch(() => null));
        if (id) {
          this.retried.set(p.task, id);
          if (this.retried.size > 200) this.retried.delete(this.retried.keys().next().value!);
        }
        note = id ? say('tg.r.retried', { id }) : say('tg.r.cannotRetry');
      }
    } else if (p?.kind === 'autoOff') {
      if (!this.d.requests()) note = say('tg.r.locked');
      else {
        const title = this.d.autoOff(p.id);
        note = title === null ? say('tg.r.autoGone') : say('tg.r.autoOff', { title });
      }
    } else if (p?.kind === 'suggested') {
      // A suggested reply (T-0871): sent as the owner's reply to that answer, once; answered already, only its buttons go.
      if (!this.d.requests()) note = say('tg.r.locked');
      else {
        const sent = this.d.pressReply(p.id, p.n, msg);
        note = !sent ? say('tg.r.handled') : sent.held ? say('tg.r.held') : undefined;
        if (msg !== undefined) this.d.clearButtons(msg);
      }
    } else if (p?.kind === 'show') {
      if (!this.d.showDecision(p.id)) note = say('tg.r.handled');
    } else if (p?.kind === 'command') {
      // Refresh draws the /status card it is on again; the others answer as their slash command would.
      if (p.name === 'refresh' && msg !== undefined) this.d.redraw(msg, this.d.statusText(), this.d.statusButtons());
      else await this.command(p.name === 'refresh' ? 'status' : p.name);
    }
    this.d.ack(c.id, note);
  }

  /** Write in reply: a task's thread while requests are on, a decision's answer where a reply would answer it. */
  private write(ref: string): string | undefined {
    const { say } = this.d;
    if (!ref.startsWith('d:')) {
      if (!this.d.requests()) return say('tg.r.locked');
      this.d.write(writeText(say, ref), ref);
      return undefined;
    }
    if (!this.d.buttons()) return say('tg.r.answersOff');
    const d = this.d.decision(ref.slice(2));
    if (d?.status !== 'pending') return say('tg.r.handled');
    if (!answersByReply(d, { level: this.d.level(), stale: false })) return say('tg.r.desktopOnly');
    this.d.write(writeText(say, ref, d), ref);
    return undefined;
  }

  private async take(m: TgMessage) {
    const { say } = this.d;
    const picked = pickFile(m);
    if (picked) return this.takeFile(m, picked);
    const r = readInbound(m);
    // /lock and /stop always go through; everything else, answers included, counts towards the limit.
    const urgent = r.kind === 'command' && (r.name === 'lock' || r.name === 'stop');
    // An album is over once anything else comes; /lock and /stop mean it should not go at all.
    if (this.album) {
      if (urgent) this.dropAlbum();
      else this.sendAlbum();
    }
    if (!urgent && !(r.kind === 'text' && isStale(m.date, this.d.now())) && !this.allow(m.message_id)) return;
    if (r.kind === 'unsupported') return this.tell(say('tg.r.unsupported'), m.message_id);
    // A /bot sent long ago (the computer was off) does not start a run late.
    if (r.kind === 'command' && r.name === 'bot' && r.arg && isStale(m.date, this.d.now())) return this.tell(say('tg.r.botStale', { name: r.arg }), m.message_id);
    if (r.kind === 'command') return this.command(r.name, m.message_id, r.arg);
    const ref = this.d.refOf(m.reply_to_message?.message_id);
    // A reply in the user's own words to a decision still waiting answers it (a permission only on the computer).
    if (ref?.startsWith('d:') && !m.forward_origin && this.d.buttons()) {
      const d = this.d.decision(ref.slice(2));
      if (d?.status === 'pending') {
        if (!answersByReply(d, { level: this.d.level(), stale: isStale(m.date, this.d.now()) })) return this.tell(say('tg.r.desktopOnly'), m.message_id);
        // A saved script runs from the button under its whole command: its card goes again, with it when it fits.
        if (wordsRunScript(d, r.text)) { this.d.showDecision(d.id); return; }
        if (d.parts?.length) return this.wordsOnStep(d, r.text, m);
        return this.d.answerDecision(d.id, r.text);
      }
    }
    if (!this.d.requests()) return this.tell(say('tg.r.locked'), m.message_id, '🔒');
    // A reply to a result or an answer goes into its thread; to a settled decision it is a plain message.
    const to = ref && !ref.startsWith('d:') ? ref : null;
    if (isStale(m.date, this.d.now())) return this.hold(r.text, to);
    this.pass(r.text, to, m.message_id);
  }

  /**
   * A reply to a card with several questions (T-0682): the words belong to the question that message shows, which may
   * not be the one the card is on by now (the computer moved it), and are added to what is written there. The card
   * comes again with the next question. In reply to its summary they are the note, and send it, but only while the card
   * is still on its summary.
   */
  private wordsOnStep(d: Pick<Decision, 'id' | 'parts' | 'step' | 'say'>, text: string, m: TgMessage) {
    const at = this.d.stepShown(m.reply_to_message?.message_id);
    const q = d.parts!.findIndex((p) => p.key === at);
    if (q >= 0) this.d.stepDecision(d.id, { act: 'say', q, text: addWords(partWords(d.parts![q]), text) });
    else if (at === '') {
      this.d.stepDecision(d.id, { act: 'note', text: addWords(d.say, text) });
      if (onSummary(d)) return this.d.sendParts(d.id);
    } else this.tell(this.d.say('tg.r.changed'), m.message_id);
    this.d.showDecision(d.id);
  }

  /**
   * A photo or a file, with its caption as the words: it is downloaded at once (Telegram's address for it lasts an
   * hour), then goes as a message would. The photos of one album go together, counted as one message.
   */
  private async takeFile(m: TgMessage, picked: PickedFile) {
    const { say } = this.d;
    const stale = isStale(m.date, this.d.now());
    const group = m.media_group_id;
    if (group && group === this.skipGroup) return;
    const more = !!group && this.album?.id === group;
    if (!more && this.album) this.sendAlbum();
    // One answer for an album: the rest of one refused is passed over.
    const refuse = (key: 'tg.r.locked' | 'tg.r.filesOff' | 'tg.r.tooBig' | 'tg.r.blocked' | 'tg.r.fileFailed') => {
      if (group && !more) this.skipGroup = group;
      this.tell(say(key), m.message_id, key === 'tg.r.locked' ? '🔒' : undefined);
    };
    if (!more && !stale && !this.allow(m.message_id)) {
      if (group) this.skipGroup = group;
      return;
    }
    if (!this.d.requests()) return refuse('tg.r.locked');
    if (!this.d.files()) return refuse('tg.r.filesOff');
    if (picked.kind !== 'file') return refuse(picked.kind === 'tooBig' ? 'tg.r.tooBig' : 'tg.r.blocked');
    const gen = this.gen;
    // The album waits for a photo still downloading, however slow, and settles from when it is here (or failed).
    const open = more ? this.album : null;
    if (open) clearTimeout(open.timer);
    let file: string;
    try {
      file = await this.d.fetchFile(picked.file);
    } catch {
      return refuse('tg.r.fileFailed');
    } finally {
      if (open && open === this.album) open.timer = this.albumTimer();
    }
    // Locked, switched off or another bot while it came: it does not go.
    if (gen !== this.gen || !this.d.requests() || !this.d.files()) return this.d.dropFiles([file]);
    const caption = (m.caption ?? '').trim();
    const text = caption && m.forward_origin ? forwardedBlock(caption) : caption;
    const ref = this.d.refOf(m.reply_to_message?.message_id);
    const to = ref && !ref.startsWith('d:') ? ref : null;
    if (group) {
      const a = this.album?.id === group ? this.album : null;
      if (a) {
        clearTimeout(a.timer);
        if (text) a.text.push(text);
        a.files.push(file);
        a.timer = this.albumTimer();
        if (a.files.length >= ALBUM_MAX) this.sendAlbum();
      } else {
        this.album = { id: group, text: text ? [text] : [], files: [file], to, msg: m.message_id, stale, timer: this.albumTimer() };
      }
      return;
    }
    if (stale) return this.hold(text, to, [file]);
    this.pass(text, to, m.message_id, [file]);
  }

  private albumTimer(): NodeJS.Timeout {
    const timer = setTimeout(() => this.sendAlbum(), ALBUM_SETTLE_MS);
    timer.unref?.();
    return timer;
  }

  private dropAlbum() {
    const a = this.album;
    if (!a) return;
    this.album = null;
    clearTimeout(a.timer);
    this.d.dropFiles(a.files);
  }

  private sendAlbum() {
    const a = this.album;
    if (!a) return;
    this.album = null;
    clearTimeout(a.timer);
    // Locked or files switched off on the computer while it came in: none of it goes, as a single photo would not.
    if (!this.d.requests() || !this.d.files()) return this.d.dropFiles(a.files);
    const text = a.text.join('\n\n');
    if (a.stale) this.hold(text, a.to, a.files);
    else this.pass(text, a.to, a.msg, a.files);
  }

  /** Hands words to the Dispatcher and says so when they wait; a failure is told, since the update is already taken. */
  private pass(text: string, to: string | null, msg?: number, files: string[] = []): boolean {
    try {
      const { held } = this.d.toDispatcher(text, to, files, msg);
      if (held) this.tell(this.d.say('tg.r.held'), msg);
      return held;
    } catch {
      this.tell(this.d.say('tg.r.failed'), msg);
      return true;
    }
  }

  private async command(name: RemoteCommand, msg?: number, arg = '') {
    const { say } = this.d;
    switch (name) {
      case 'status': return this.d.answer(this.d.statusText(), msg, this.d.statusButtons());
      case 'inbox': return this.d.answer(this.d.inboxText(), msg, this.d.inboxButtons());
      case 'start': return this.d.answer(this.d.connectedText(), msg, helloButtons(say));
      case 'help': return this.tell(say('tg.r.help'), msg);
      case 'bot':
        // A run starts Dispatcher turns and Workers: only while the phone's requests are on.
        if (!this.d.requests()) return this.tell(say('tg.r.locked'), msg, '🔒');
        return this.tell(this.d.runBot(arg), msg);
      case 'lock':
        if (this.d.requests() || this.d.buttons()) this.d.lock();
        return this.tell(say('tg.r.lockedNow'), msg, '🔒');
      case 'stop':
        if (!this.d.requests()) return this.tell(say('tg.r.locked'), msg, '🔒');
        return this.tell(say((await this.d.stop()) ? 'tg.r.stopped' : 'tg.r.idle'), msg);
      case 'drop': {
        const n = this.clearStale(true);
        return this.tell(say('tg.r.dropped', { n }), msg);
      }
      case 'run': {
        if (!this.d.requests()) return this.tell(say('tg.r.locked'), msg, '🔒');
        const list = this.stale;
        if (!list.length) return this.tell(say('tg.r.noneHeld'), msg);
        this.clearStale();
        // One turn for all of them, in the order they were sent; filed under a thread only when they all were. A command of
        // the app (T-0877) goes by itself: the others' words are not its own.
        let told = false;
        for (const some of heldTurns(list)) {
          const to = some.every((x) => x.replyTo === some[0].replyTo) ? some[0].replyTo : null;
          const files = some.flatMap((x) => x.files ?? []);
          told = this.pass(some.map((x) => x.text).filter(Boolean).join('\n\n'), to, msg, files) || told;
        }
        if (!told) this.tell(say('tg.r.ran', { n: list.length }), msg);
        return;
      }
    }
  }

  private hold(text: string, replyTo: string | null, files?: string[]) {
    this.stale.push(files?.length ? { text, replyTo, files } : { text, replyTo });
    if (this.stale.length > STALE_MAX) this.stale.shift();
    this.d.waiting.save(this.stale);
    if (this.staleTimer) clearTimeout(this.staleTimer);
    this.staleTimer = setTimeout(() => {
      this.staleTimer = null;
      if (!this.stale.length) return;
      const { say } = this.d;
      this.d.answer(heldText(say, this.stale), undefined, [[{ text: `▶ ${say('tg.b.run')}`, data: HELD_RUN }, { text: `🗑 ${say('tg.b.drop')}`, data: HELD_DROP }]]);
    }, STALE_SETTLE_MS);
    this.staleTimer.unref?.();
  }

  /** The bot changed or was disconnected: the waiting messages were its. */
  forget() {
    this.gen++;
    this.dropAlbum();
    this.clearStale(true);
  }

  /** Empties the waiting messages; `drop`: they will not go, so the files they brought are deleted. */
  private clearStale(drop = false): number {
    const n = this.stale.length;
    if (drop) this.d.dropFiles(this.stale.flatMap((x) => x.files ?? []));
    this.stale = [];
    this.d.waiting.save(this.stale);
    if (this.staleTimer) { clearTimeout(this.staleTimer); this.staleTimer = null; }
    return n;
  }
}
