// The Dispatcher's turn queue: what goes into a turn and in which order, what a usage limit or a bot's turn holds
// back, and when it goes (split from dispatcher.ts, T-0588).

import { AgentSession } from '../session';
import { CodexSession } from '../codexSession';
import { accounts } from '../../accounts';
import { store } from '../../store';
import { automations } from '../../automations';
import { bots } from '../../bots';
import { fakeMode } from '../../fake';
import { botRunHeld } from '../../../shared/bots';
import { awayNote } from '../../../shared/awayMode';
import { limitResetText, t } from '../../i18n';
import { type BotWait } from '../../../shared/types';
import { turnReplyTo } from '../../../shared/thread';
import { oneRequest, runRequest, sameAs } from '../../../shared/requests';
import { FakeSession } from '../fakeSession';
import { afterTurn, botRunStarts, botWaitOf, nextBotRun, otherWaits, type AutoRun, type TurnState } from '../../../shared/autoRuns';
import { log } from '../../log';
import { policies } from '../../ciGate';
import { dispatcherPolicyNote } from '../../../shared/mergePolicy';
import type { Dispatcher } from '../dispatcher';

/** A loop paused or stopped meanwhile sends its step again when it goes on (T-0686). */
const loopOff = (id: string) => automations.loops().find((a) => a.id === id)?.loop.state !== 'running';

/** A usage limit reset: continue the cut-off turn and send what was held, if an account is free now. */
export function retryHeld(disp: Dispatcher): void {
  if (disp.busy) return;
  // A loop paused or stopped meanwhile does not go on with its step.
  if (disp.cutOff && disp.runs.parkedLoop && loopOff(disp.runs.parkedLoop)) {
    disp.runs.dropParked();
    disp.cutOff = false;
    store.changed();
  }
  // A bot's turn the limit cut off goes on alone; what was held waits for it to end.
  if (disp.cutOff && disp.runs.botTurn) {
    const s = disp.open();
    if (!s) return;
    store.event(t('log.limitCleared'), { k: 'resumed' });
    disp.runs.resume();
    disp.push(s, [], undefined, undefined, null, '', true);
    return;
  }
  // Nothing held: a bot run, or Worker news, that could not start a turn during the limit starts one now.
  if (!disp.held.length && !disp.cutOff) {
    if (disp.startBotRun()) return;
    return disp.runWake();
  }
  const s = disp.open();
  if (!s) return;
  if (!disp.heldBehindBot) store.event(t('log.limitCleared'), { k: 'resumed' });
  disp.heldBehindBot = false;
  disp.deliver(s, []);
}

/** What the Dispatcher knows about its turns for shared/autoRuns.ts's rules. */
export function turnState(disp: Dispatcher): TurnState {
  return { busy: disp.busy, botTurn: disp.runs.botTurn, held: disp.held.length + (disp.cutOff && !disp.runs.botTurn ? 1 : 0), botsWaiting: disp.botRuns.length };
}

/** Bots whose run waits for a usage limit to reset or an account to be switched on (T-0339), for their rows. */
export function botWait(disp: Dispatcher): BotWait | null {
  return botWaitOf({
    parked: disp.runs.parkedBots, waiting: disp.botRuns.map((x) => x.run.bot ?? ''), cutOff: disp.cutOff,
    wait: accounts.wait(disp.provider), nextFree: accounts.nextFreeAt(disp.provider),
  });
}

/** A bot's run waits for a turn of its own, and starts at once when the Dispatcher is free. */
export function queueBotRun(disp: Dispatcher, said: string, remote: boolean, run: AutoRun) {
  disp.botRuns.push({ said, remote, run });
  if (disp.startBotRun()) return;
  // Idle with nothing held: no account could take it.
  if (!disp.busy && !disp.runs.botTurn && !disp.held.length && !disp.cutOff) disp.limitHeldLine();
  store.changed();
}

/**
 * The first bot run waiting starts its own turn if nothing else is on (shared/autoRuns.ts botRunStarts). A run whose
 * bot was paused or removed while it waited, for a turn or for a usage limit to reset, does not run. True when one started.
 */
export function startBotRun(disp: Dispatcher): boolean {
  // The user's question to a paused bot still goes; only a removed bot's is dropped (T-0347).
  const { next, dropped } = nextBotRun(disp.botRuns, (id, ask) => botRunHeld(id, ask, bots.list()), loopOff);
  for (const x of dropped) log.info('run dropped: its bot or loop is paused or gone', x.run.title);
  if (dropped.length) { disp.botRuns = disp.botRuns.slice(dropped.length); store.changed(); }
  if (!next || !botRunStarts(disp.turnState())) return false;
  const s = disp.open();
  if (!s) return false;
  disp.botRuns.shift();
  disp.preset = null;
  disp.push(s, [next.said], null, next.remote, next.run, '', true);
  return true;
}

/** A run would start its turn now, with nothing of the user's, no Worker news and no bot's run before it: when a loop sends its next step. */
export function freeForRun(disp: Dispatcher): boolean {
  if (!botRunStarts(disp.turnState()) || disp.cutOff || disp.botRuns.length || disp.wakeSoon) return false;
  return accounts.list().length ? !accounts.wait(disp.provider) : fakeMode();
}

/** A turn ended and settled: what was held behind a bot's turn goes now, else the next bot run (shared/autoRuns.ts afterTurn). */
export function nextTurn(disp: Dispatcher) {
  if (disp.busy || disp.cutOff || !disp.session) return;
  const next = afterTurn(disp.turnState());
  if (next === 'held' && disp.heldBehindBot) {
    const s = disp.open();
    if (!s) return;
    disp.heldBehindBot = false;
    disp.deliver(s, []);
  } else if (next === 'bot') disp.startBotRun();
}

/** The line that says a message waits for a usage limit to reset, or for an account to be switched on, and when. */
export function limitHeldLine(disp: Dispatcher) {
  const wait = accounts.wait(disp.provider);
  if (wait?.kind === 'off') return store.event(t('ev.offHeld'), { k: 'accountsOff' });
  const time = limitResetText(accounts.nextFreeAt(disp.provider));
  if (wait?.kind === 'pause') return store.event(t('ev.pauseHeld', { time }), { k: 'accountsOff', note: time });
  store.event(t('ev.limitHeld', { time }), { k: 'limitHeld', note: time });
}

/** A message waits for a usage limit to reset; the turn that sends it answers the report it was filed under. */
export function hold(disp: Dispatcher, msg: string, to: string | null, remote = false, words = '') {
  disp.held.push(msg);
  if (words) disp.heldWords = words;
  disp.request.hold();
  disp.heldReply = disp.heldReply === undefined || disp.heldReply === to ? to : null;
  disp.heldRemote ||= remote;
}

/**
 * Send messages in one turn, after Worker updates and anything a usage limit held back. While a bot's turn is on,
 * they are held instead and go in the turn after it (T-0319).
 */
export function deliver(disp: Dispatcher, s: AgentSession | CodexSession | FakeSession, msgs: string[], replyTo?: string | null, remote?: boolean, run: AutoRun | null = null, words = '') {
  if (otherWaits(disp.turnState())) {
    if (!msgs.length && !run) return;
    for (const m of msgs) disp.hold(m, replyTo ?? null, remote, words);
    if (run) disp.runs.hold(run);
    if (!disp.held.length || disp.held.length === msgs.length) disp.heldBehindBot = true;
    store.changed();
    // A bot's turn a usage limit cut off and an account free again: it goes on now, and this after it.
    if (disp.cutOff && !disp.busy) disp.retryHeld();
    return;
  }
  disp.push(s, msgs, replyTo, remote, run, words);
}

/**
 * Into the session. `bot`: a bot's run, in a turn of its own: without what was held, Worker updates and reports,
 * which go with the turn after it.
 */
export function push(disp: Dispatcher, s: AgentSession | CodexSession | FakeSession, msgs: string[], replyTo?: string | null, remote?: boolean, run: AutoRun | null = null, words = '', bot = false) {
  // The user's words this input carries (a held message's when it has none of its own); a new turn starts its links over.
  const w = bot ? words : words || disp.heldWords || '';
  if (!bot) disp.heldWords = undefined;
  if (!bot && disp.heldPreset !== undefined) { disp.preset = disp.heldPreset; disp.heldPreset = undefined; }
  if (!s.busy) {
    disp.turnWords = w;
    disp.turnCards = [];
    disp.turnMsgs = [];
    // Of a turn that never reported its end (its process died): no buttons of it go under this one's answer.
    disp.turnReplied(false);
  } else if (w) disp.queuedWords = w;
  // A new turn starts: a Stop whose turn ended without a status is not this one's (L4).
  if (!s.busy) disp.stopping = false;
  const parts = disp.carry ? [disp.carry] : [];
  disp.carry = null;
  if (disp.cutOff) parts.push('[Usage limit reset] Your last turn was cut off by a usage limit. Continue where you left off.');
  if (!bot) { parts.push(...disp.held); disp.held = []; }
  parts.push(...msgs);
  const news = bot ? '' : disp.memoryNews();
  if (news) parts.push(news);
  const goesOn = disp.cutOff;
  disp.cutOff = false;
  // Every update goes with this message, so none is left to start a turn for.
  if (!bot) disp.wakeDue = false;
  const updates = bot ? [] : store.takeUpdates();
  // A turn the user started answers what they replied to; one Worker news started answers the report that woke it.
  const reports = bot ? [] : store.takeReports();
  // The request it answers (T-0695): a turn Worker news started, the one request all of that news is of.
  const about = bot ? [] : [...store.takeRequests(), ...reports.flatMap((id) => { const x = store.task(id); return x ? [sameAs(x)] : []; })];
  disp.request.deliver({ own: bot && run ? runRequest(run) : null, busy: s.busy, goesOn, news: disp.auto ? oneRequest(about) : null });
  const heldTo = bot ? undefined : disp.heldReply;
  if (!bot) disp.heldReply = undefined;
  let to: string | null;
  if (heldTo !== undefined) to = replyTo === undefined || replyTo === heldTo ? heldTo : null;
  else if (replyTo !== undefined) to = replyTo;
  else to = disp.auto ? turnReplyTo(reports) : null;
  if (!s.busy) disp.replyTo = to;
  else disp.queuedReply = disp.queuedReply === undefined || disp.queuedReply === to ? to : null;
  // From the phone, or held from it, or a turn that starts by itself after the user last wrote from it.
  const fromPhone = (remote ?? (disp.auto && disp.lastVia === 'telegram')) || (!bot && disp.heldRemote);
  if (!bot) disp.heldRemote = false;
  if (!s.busy) disp.remoteTurn = fromPhone;
  else disp.queuedRemote = (disp.queuedRemote ?? false) || fromPhone;
  if (!bot) disp.runs.deliver(run, s.busy);
  else if (run) disp.runs.start(run);
  const prefix = updates.length ? `[Worker updates]\n${updates.map((u) => `- ${u}`).join('\n')}\n\n` : '';
  // While the user is away every turn says so, whatever started it (T-0335).
  const here = !bot && disp.userHere;
  if (!bot) disp.userHere = false;
  const away = awayNote(store.data.away?.on, accounts.allLimited(), here);
  // A CI waiver in force, or a merge queue that is build only, is said under every turn, as state, not as a rule in chat (T-0424).
  const policy = dispatcherPolicyNote(policies(), store.data.tasks);
  s.send(prefix + parts.join('\n\n') + (away ? `\n\n${away}` : '') + (policy ? `\n\n${policy}` : ''));
  store.changed();
}
