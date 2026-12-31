// The Dispatcher: the one conversation the user states work in. This file holds its state and its public methods;
// what it does is in the role files under dispatcher/ (prompt, session, turns, news, cards, tasks, lines) and its
// tools under board/ (T-0523, T-0588).

import { AgentSession } from './session';
import { CodexSession } from './codexSession';
import { cachedModels } from '../models';
import { providerOf } from '../../shared/models';
import { presetNote } from '../../shared/preset';
import { scopeLine, scopeNote, type OpenScreen, type TaskScope } from '../../shared/requestScope';
import { accounts } from '../accounts';
import { store } from '../store';
import { bots } from '../bots';
import { automations } from '../automations';
import { taskBot, type TaskBot } from '../../shared/bots';
import { answerInChat } from '../decisions';
import { answeredNote, cardForReply, chatWords, openCardsNote } from '../../shared/chatAnswer';
import { loadSettings } from '../settings';
import { attachmentBlock, registerAttachments } from '../attachments';
import { ideCardNote, startIdeSkill } from '../ideSkills';
import { tellRemote } from '../remote/bridge';
import { type SentNote } from '../../shared/boardAsks';
import { limitResetText, t } from '../i18n';
import { today } from '../util';
import type { MessagePreset, TaskRequest } from '../../shared/types';
import { threadTarget } from '../../shared/thread';
import { FakeSession } from './fakeSession';
import { withoutFakeScript } from '../../shared/fakeScript';
import { fakeMode } from '../fake';
import { AutoRuns, otherWaits, ownTurn, type AutoRun } from '../../shared/autoRuns';
import { cardRequest, replyRequest, runRequest } from '../../shared/requests';
import { RequestTurn } from '../../shared/requestTurn';
import { runSender, turnSender } from '../../shared/sender';
import { rememberPicks } from '../../shared/skills';
import { mockupNote } from '../../shared/mockupPick';
import { pickNote } from '../../shared/loops';
import type { Told } from '../../shared/memoryNews';
import { WAKE_DELAY_MS } from './dispatcher/news';
import * as cards from './dispatcher/cards';
import * as loopCards from './dispatcher/loopCards';
import * as memory from './dispatcher/memory';
import * as news from './dispatcher/news';
import * as replies from './dispatcher/replies';
import { noteRequest } from './skillSuggest';
import * as sessions from './dispatcher/session';
import * as turns from './dispatcher/turns';

const SHELL_NOTE = '[Shell result] The user ran the command in the [Shell run] above themselves and handed you its result. Tell them in a few lines what it shows and what to do next, if anything. Do not start tasks or write to Workers for it unless they asked for that.';

/** What a function of ./dispatcher/ takes after the Dispatcher itself. */
type Rest<F> = F extends (d: Dispatcher, ...a: infer A) => unknown ? A : never;

/**
 * The Dispatcher: its state, and what starts a turn from outside (a message, a card answer, a run of the user's).
 * What it does with them is in ./dispatcher/ (session, turns, news, cards), as functions that take it first and call
 * back through the methods here; a method of one line hands over to its function, where its comment is.
 */
export class Dispatcher {
  session: AgentSession | CodexSession | FakeSession | null = null;
  statusText = '';
  /** Messages that came while every account was held by a usage limit; sent when the first one resets. */
  held: string[] = [];
  /** The report the held messages answer (see replyTo); undefined while nothing is held. */
  heldReply: string | null | undefined = undefined;
  /** The system prompt changed during a turn: the next message starts a fresh session. */
  stale = false;
  /**
   * The core memory and index this session was told. What differs goes with the next message as "[Memory updated]"
   * instead of a fresh session, which would send the whole conversation again (T-0393, T-0670; dispatcher/memory.ts).
   */
  told: Told | null = null;
  /** Entries a "Remember this?" card saved to a topic file since: told with the next message too. */
  memNotes: string[] = [];
  /** The end of the earlier conversation, sent with the first message of a session that replaced it (open()). */
  carry: string | null = null;
  /** A turn a usage limit cut off; continued when the first limit resets. */
  cutOff = false;
  /** How long Worker news is gathered before it starts a turn. */
  wakeDelay = WAKE_DELAY_MS;
  wakeTimer: NodeJS.Timeout | null = null;
  /** Worker news worth a turn waits for one. */
  wakeDue = false;
  /** The turn in progress was started by Worker news, not by the user. */
  auto = false;
  /** ...and in it the Dispatcher wrote to a Worker or created a task. */
  autoActed = false;
  /** Such turns in a row since the user last spoke, and what they sent to each Worker. */
  autoTurns = 0;
  autoSends = new Map<string, number>();
  autoPaused = false;

  /** The cards and messages the turn in progress posted: a reply to one of the messages answers its turn's card. */
  turnCards: string[] = [];
  turnMsgs: string[] = [];
  /** The reply buttons the turn in progress asked for, and the answer they go under (T-0871). */
  replies = new replies.TurnReplies();
  /**
   * The user's words in the message the turn in progress answers: what close_decision records when it is given none,
   * and '' in a turn no user message started. Tracked as replyTo is: for queued input, and for what a usage limit held.
   */
  turnWords = '';
  queuedWords: string | undefined = undefined;
  heldWords: string | undefined = undefined;

  get busy() { return !!this.session?.busy; }
  /** Worker news waits for a turn of its own (soon, or once a usage limit resets). */
  get wakePending() { return this.wakeDue && store.data.pendingUpdates.length > 0; }
  /** That turn is in its settle wait: it starts within seconds (not one waiting for a usage limit or a free account). */
  get wakeSoon() { return !!this.wakeTimer && this.wakePending; }

  /** The report the turn in progress answers: its messages go under that card in the chat (shared/thread.ts). */
  replyTo: string | null = null;
  /** The same for input queued behind the turn in progress; undefined while nothing is queued. */
  queuedReply: string | null | undefined = undefined;
  /**
   * The turn in progress came from the phone (decision 250): what it says goes back there, and the desktop-only
   * tools refuse. Tracked as replyTo is: for the queued input, and for what a usage limit held.
   */
  remoteTurn = false;
  queuedRemote: boolean | undefined = undefined;
  /** The automations the turns answer: each one's result goes to the phone as a card when its turn ends (3A). */
  runs = new AutoRuns();
  /** The request the turn answers (T-0695): its tasks and cards join it. */
  request = new RequestTurn();
  heldRemote = false;
  /** Where the user last wrote from: a turn that starts by itself answers there too. */
  lastVia: 'desktop' | 'telegram' = 'desktop';
  /** The preset of the user's last message (shared/preset.ts), applied to the tasks created until the Dispatcher is idle again. */
  preset: MessagePreset | null = null;
  /** Skills the user picked in this conversation's messages (shared/skills.ts userPicks), newest last. */
  userSkills: string[] = [];
  /** Something waits for a usage limit to reset. */
  get holding() { return this.held.length > 0 && !this.heldBehindBot; }
  /**
   * A bot's run is a turn of its own (T-0319), so its tasks are the bot's and nothing else's: bot runs wait here
   * while the Dispatcher is busy, something is held back, or no account is free, and start one at a time.
   */
  botRuns: { said: string; remote: boolean; run: AutoRun }[] = [];
  /** What is held waits for a bot's turn to end, not for a usage limit; and the chips of a user message among it. */
  heldBehindBot = false;
  heldPreset: MessagePreset | null | undefined = undefined;
  /** When the work in progress started: the composer's status line counts from it. Null while idle. */
  busyAt: string | null = null;
  get busySince() { return this.busy ? this.busyAt : null; }

  // ./dispatcher/session.ts
  sessionEvents() { return sessions.sessionEvents(this); }

  /** Whose agent runs the Dispatcher: follows the model chosen in Settings. */
  get provider() {
    return providerOf(loadSettings().dispatcherModel, cachedModels().models);
  }

  open() { return sessions.open(this); }

  // ./dispatcher/news.ts
  wake() { news.wake(this); }
  runWake() { news.runWake(this); }
  mayWrite(workerId: string) { return news.mayWrite(this, workerId); }
  wrote(workerId: string) { news.wrote(this, workerId); }
  acted() { news.acted(this); }
  awayChanged(on: boolean) { news.awayChanged(this, on); }
  userSpoke() { news.userSpoke(this); }

  /** The turn in progress started by itself (Worker news), not from the user: held tasks start then only on quoted user words (T-0400). */
  autoTurn(): boolean {
    return this.auto;
  }

  /** The Dispatcher's words in the chat, with the bot whose turn it is (T-0650). */
  said(text: string, replyTo?: string | null) {
    const item = store.chat('dispatcher', text, undefined, replyTo);
    const by = turnSender(this.runs.bots(), bots.list());
    if (by) item.by = by;
    return item;
  }

  /** create_task's scope, as one line of the Dispatcher's in the chat before the handout (T-0423). */
  sayScope(scope: TaskScope | null) {
    if (!scope) return;
    const text = scopeLine(scope, { target: t('scope.target'), change: t('scope.change'), keep: t('scope.keep') });
    const item = this.said(text, this.replyTo);
    this.linkTurn(item.id, null);
    // As the Dispatcher's own words go: into an automation's result, and to the phone.
    this.runs.text(text);
    if (this.remoteTurn && !this.runs.active) tellRemote({ type: 'reply', id: item.id, text });
  }

  /** The bot a task made now belongs to (shared/bots.ts taskBot): none outside a bot's turn, else that bot. */
  taskBot(named: string | undefined): TaskBot {
    return taskBot(named, this.runs.bots(), bots.list());
  }

  /** The next turn starts from the user at the desk (a message, a card answer, a run of theirs): the "[Away]" line says they are here. */
  userHere = false;

  /**
   * A message the user typed in the chat, with optional attached file paths. Gives back its chat message's id.
   * `via`: 'telegram' for the phone (decision 250); 'auto' for an automation, which answers wherever the user last wrote.
   * `auto`: the automation it is from, whose result then goes to the phone.
   * `note`: what the model hears before the message and the chat does not show (a bot's job and memory, T-0317).
   */
  send(text: string, files: string[] = [], replyTo: string | null = null, via: 'desktop' | 'telegram' | 'auto' = 'desktop', preset: MessagePreset | null = null, auto: Omit<AutoRun, 'run'> | null = null, note = '', screen: OpenScreen | null = null): string {
    // A command of the app (T-0877), run by the user's own message only. First: its copy of the memory folder failing, nothing is sent.
    const command = auto ? '' : startIdeSkill(text);
    // It answers no message, also when the phone sent it as a reply: no thread, no card, no reply buttons.
    if (command) replyTo = null;
    const attached = registerAttachments(files);
    const full = text + attachmentBlock(attached);
    // Behind a bot's turn the chips wait with the message, so the bot's tasks do not take them.
    if (!ownTurn(auto) && otherWaits(this.turnState())) { if (preset) this.heldPreset = preset; }
    // A message sent during a turn without chips leaves the preset of the one that started it.
    else if (preset || !this.busy) this.preset = preset;
    if (preset?.skills?.length) this.userSkills = rememberPicks(this.userSkills, preset.skills);
    // A reply is filed under a report or a Dispatcher message still in the chat (a reply to a reply, under its root);
    // anything else is a plain message.
    const to = threadTarget(store.data.chat, replyTo);
    const item = store.chat('user', full, undefined, to);
    if (via === 'telegram') item.via = 'telegram';
    if (via === 'auto') item.by = runSender(auto, bots.list());
    if (preset) item.preset = preset;
    const remote = via === 'telegram' || (via === 'auto' && this.lastVia === 'telegram');
    if (via !== 'auto') this.lastVia = via;
    this.userSpoke();
    this.userHere = via === 'desktop';
    const s = this.open();
    // A reply to the message a card was posted with answers that card, without a turn of its own (T-0237).
    // An automation's message is not the user's, and with no account nothing reads it: neither answers a card.
    const user = via !== 'auto' && (!!s || accounts.list().length > 0);
    const words = user ? chatWords(full) : '';
    if (user) noteRequest(item);
    const card = user ? cardForReply(store.data.decisions, replyTo, full) : null;
    const asked = card ? store.data.decisions.find((x) => x.id === card) : null;
    if (asked) answerInChat(asked.id, words);
    const mockup = asked ? [mockupNote(asked, words, store.data.tasks), pickNote(asked.id, automations.loops()), ideCardNote(asked)].filter(Boolean).join('\n') : '';
    // A reply to a message with reply buttons is its answer (T-0871); any other message leaves them, and lists them.
    if (user) this.repliedTo(replyTo);
    const cards = user ? [openCardsNote(store.data.decisions), replies.repliesNote()].filter(Boolean).join('\n\n') : '';
    // A short or pointing request comes with what it most likely means (T-0423); a reply to a card is about that card.
    const target = user && !asked && !command ? scopeNote({ text: fakeMode() ? withoutFakeScript(text) : text, files: attached, tasks: store.data.tasks, screen, now: Date.now(), reply: replyTo ? store.task(replyTo) ?? null : null }) : '';
    // The model hears where the words came from; the chat shows them as they were sent.
    const said = (note ? `${note}\n\n` : '') + (command ? `${command}\n\n` : '') + (via === 'telegram' ? `[From Telegram]\n${full}` : full) + (preset ? `\n\n${presetNote(preset)}` : '')
      + (asked ? `\n\n${answeredNote(asked)}${mockup ? `\n${mockup}` : ''}` : '') + (cards ? `\n\n${cards}` : '') + (target ? `\n\n${target}` : '');
    if (auto && ownTurn(auto)) {
      if (!s && !accounts.list().length) { store.event(t('err.noAccount'), { k: 'noAccount' }, { kind: 'error' }); return item.id; }
      this.queueBotRun(said, remote, { ...auto, run: item.id });
      return item.id;
    }
    if (!s && !accounts.list().length) { store.event(t('err.noAccount'), { k: 'noAccount' }, { kind: 'error' }); return item.id; }
    this.request.comes(asked ? cardRequest(asked) : auto ? runRequest({ ...auto, run: item.id }) : replyRequest(item, to, (id) => store.task(id), store.data.chat));
    if (!s) {
      this.hold(said, to, remote, words);
      if (auto) this.runs.hold({ ...auto, run: item.id });
      this.limitHeldLine();
      store.changed();
      return item.id;
    }
    this.deliver(s, [said], to, remote, auto && { ...auto, run: item.id }, words);
    return item.id;
  }

  /**
   * A "!" run or saved script the user started ended, with its result among the updates: the user handed it over,
   * so the Dispatcher takes a turn for it now, as if they had asked "look at this".
   */
  shellDone() {
    this.userSpoke();
    this.userHere = true;
    this.lastVia = 'desktop';
    const s = this.open();
    if (s) { this.deliver(s, [SHELL_NOTE]); return; }
    // No account at all: the result waits for the next message, as with the chip off.
    if (!accounts.list().length) return;
    // Several runs ending during a usage limit: one note goes with all their results when it resets.
    if (this.held.includes(SHELL_NOTE)) return;
    this.hold(SHELL_NOTE, null);
    this.limitHeldLine();
    store.changed();
  }

  // ./dispatcher/cards.ts
  postDecision(...a: Rest<typeof loopCards.postDecision>) { return loopCards.postDecision(this, ...a); }
  withdrawCard(...a: Rest<typeof cards.withdrawCard>) { return cards.withdrawCard(this, ...a); }
  editCard(...a: Rest<typeof cards.editCard>) { return cards.editCard(this, ...a); }
  notifyUser(...a: Rest<typeof cards.notifyUser>) { return cards.notifyUser(this, ...a); }
  askScript(...a: Rest<typeof cards.askScript>) { return cards.askScript(this, ...a); }
  askUpdate(...a: Rest<typeof cards.askUpdate>) { return cards.askUpdate(this, ...a); }
  askChange(...a: Rest<typeof cards.askChange>) { return cards.askChange(this, ...a); }
  linkTurn(...a: Rest<typeof cards.linkTurn>) { cards.linkTurn(this, ...a); }
  closeDecision(...a: Rest<typeof cards.closeDecision>) { return cards.closeDecision(this, ...a); }

  // ./dispatcher/replies.ts
  answered(...a: Rest<typeof replies.answered>) { replies.answered(this, ...a); }
  repliedTo(id: string | null) { replies.repliedTo(this, id); }
  turnReplied(ok: boolean) { replies.turnReplied(this, ok); }
  suggestReplies(...a: Rest<typeof replies.suggestReplies>) { return replies.suggestReplies(this, ...a); }
  closeReplies(...a: Rest<typeof replies.closeReplies>) { return replies.closeReplies(this, ...a); }
  pressReply(...a: Rest<typeof replies.pressReply>) { return replies.pressReply(this, ...a); }

  /** Notes sent with notify_user, for its limit (shared/boardAsks.ts). */
  notes: SentNote[] = [];

  /** The user answered a question the Dispatcher posted, in the request `request`. */
  decisionAnswered(question: string, answer: string, fromPhone = false, several = false, note = '', request: TaskRequest | null = null) {
    // A card with several questions answers with one line per question (shared/decisionParts.ts); a mock-up's card
    // adds the mock-up task and the pick (T-0520).
    const msg = (several ?`[Decision answer] Question: ${question}\nAnswers:\n${answer}` : `[Decision answer] Question: ${question}\nAnswer: ${answer}`) + (note ? `\n${note}` : '');
    this.userSpoke();
    this.userHere = !fromPhone;
    if (fromPhone) this.lastVia = 'telegram';
    if (request) this.request.comes(request);
    const s = this.open();
    if (!s) { this.hold(msg, null, fromPhone); return; }
    this.deliver(s, [msg], undefined, fromPhone || undefined);
  }

  /** The loop whose step the turn in progress answers (T-0686): its tasks and cards are the loop's. */
  turnLoop(): string | null { return this.runs.loop; }
  /** A loop's step is with the Dispatcher: in its turn, or waiting for one. */
  loopPending(id: string) { return this.botRuns.some((x) => !!x.run.loop && x.run.id === id) || this.runs.hasLoop(id); }

  // ./dispatcher/turns.ts
  freeForRun() { return turns.freeForRun(this); }
  retryHeld(): void { turns.retryHeld(this); }
  turnState() { return turns.turnState(this); }
  botWait() { return turns.botWait(this); }
  queueBotRun(...a: Rest<typeof turns.queueBotRun>) { turns.queueBotRun(this, ...a); }
  startBotRun() { return turns.startBotRun(this); }
  nextTurn() { turns.nextTurn(this); }
  limitHeldLine() { turns.limitHeldLine(this); }
  hold(...a: Rest<typeof turns.hold>) { turns.hold(this, ...a); }
  deliver(...a: Rest<typeof turns.deliver>) { turns.deliver(this, ...a); }
  push(...a: Rest<typeof turns.push>) { turns.push(this, ...a); }

  /** The user pressed Stop and the turn has not ended yet: its error is the Stop, not a failure (L4). */
  stopping = false;

  async stop() {
    if (this.busy) this.stopping = true;
    await this.session?.interrupt();
    // The turn is over and its status already came (or never will): the flag must not reach the next turn.
    if (!this.busy) this.stopping = false;
  }

  /** The user asked to compact the conversation now. */
  compact() {
    if (this.busy) throw new Error(t('err.dispatcherBusy'));
    const d = store.data.dispatcher;
    // A new day starts a new session anyway; nothing to compact.
    if (!d.sessionId || d.date !== today()) return;
    const s = this.open();
    if (!s) throw new Error(!accounts.list().length ? t('err.noAccount') : accounts.wait(this.provider)?.kind === 'off' ? t('err.accountsOff') : t('err.limitUntil', { time: limitResetText(accounts.nextFreeAt(this.provider)) }));
    s.compact();
    store.changed();
  }

  /** The user asked for a fresh conversation. The chat on screen stays; the Dispatcher forgets it. */
  clear() {
    if (this.busy) throw new Error(t('err.dispatcherBusy'));
    this.session?.close();
    this.session = null;
    this.userSkills = [];
    const d = store.data.dispatcher;
    d.sessionId = null;
    d.sessionSpend = null;
    d.contextTokens = 0;
    d.date = today();
    replies.tidyReplies(true);
    store.event(t('ev.dispatcherCleared'), { k: 'cleared' });
    store.changed();
  }

  close() {
    this.session?.close();
    this.session = null;
    this.stopping = false;
    this.replyTo = null;
    this.queuedReply = undefined;
    this.turnWords = '';
    this.queuedWords = undefined;
    this.turnCards = [];
    this.turnMsgs = [];
    this.turnReplied(false);
    this.remoteTurn = false;
    this.queuedRemote = undefined;
    this.heldRemote = false;
    this.runs.clear();
    this.request.close();
    this.botRuns = [];
    this.heldBehindBot = false;
    this.heldPreset = undefined;
  }

  // ./dispatcher/memory.ts
  memoryRead() { memory.memoryRead(this); }
  memorySaved(file: string, entry: string) { memory.memorySaved(this, file, entry); }
  ownMemory<T>(change: () => T): T { return memory.ownMemory(this, change); }
  memoryNews() { return memory.memoryNews(this); }

  /** After repos, memos or language change, use a fresh system prompt from the next message. */
  refreshContext() {
    if (!this.session) return;
    // Mid-turn: the next message after it starts the fresh session (open()).
    if (this.session.busy) { this.stale = true; return; }
    this.session.close();
    this.session = null;
  }
}

export const dispatcher = new Dispatcher();
