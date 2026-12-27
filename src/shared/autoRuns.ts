// Which Dispatcher turn answers an automation's message, so its result can go to the phone as one card (3A). Kept
// as the Dispatcher keeps where a turn's words go (dispatcher.ts remoteTurn): for the turn in progress, for the input
// queued behind it, and for what a usage limit held back. Pure: the Dispatcher (agents/dispatcher/) feeds it and
// tells what it gives back.
import type { BotWait } from './types';
import type { AccountWait } from './usage';

/**
 * One automation firing: which automation, its chat message (`run`), and when it fired as the computer shows it.
 * `bot`: the bot the automation is a trigger of (shared/bots.ts), whose tasks the turn makes.
 */
export interface AutoRun { id: string; title: string; run: string; at: string; bot?: string; /** When it fired (ISO), for the bot's runs (T-0339). */ iso?: string; /** The automation's title is a name of its own, not its text's first line. */ named?: boolean; /** The user asked the bot from its home (T-0347): no automation, `id` ''. */ ask?: boolean; /** A step of a loop (T-0686), `id` the loop's: its tasks are the loop's. */ loop?: boolean }
/** A run whose turn ended: what the Dispatcher said in it, and whether the turn ended well. */
export interface RunDone extends AutoRun { ok: boolean; text: string }

/** A run that gets a turn of its own, since its tasks belong to it: a bot's, or a loop's step (T-0686). "Bot run" below is either. */
export const ownTurn = (r: Pick<AutoRun, 'bot' | 'loop'> | null | undefined): boolean => !!(r?.bot || r?.loop);

/**
 * A bot's run is a turn of its own (T-0319): its tasks are the bot's, and nothing else's are. What the Dispatcher
 * knows when input comes or a turn ends: a turn under way, whether it (or the one a usage limit cut off) is a bot's,
 * input held back, and bot runs waiting for their turn.
 */
export interface TurnState { busy: boolean; botTurn: boolean; held: number; botsWaiting: number }

/** Input that is no bot's (the user's, Worker news, a plain automation) waits while a bot's turn is on; otherwise it goes in as before. */
export const otherWaits = (st: Pick<TurnState, 'botTurn'>) => st.botTurn;

/** The first bot run waiting starts its own turn only with the Dispatcher idle and nothing held back before it. */
export const botRunStarts = (st: Omit<TurnState, 'botsWaiting'>) => !st.busy && !st.botTurn && st.held === 0;

/** After a turn ended with nothing queued: what was held back goes first, as one turn; then the next bot run, alone. */
export function afterTurn(st: Omit<TurnState, 'busy'>): 'held' | 'bot' | null {
  if (st.botTurn) return null;
  if (st.held > 0) return 'held';
  return st.botsWaiting > 0 ? 'bot' : null;
}

/**
 * The next bot run that may still run, and the ones before it that may not: their bot was paused or removed while
 * they waited (for a turn, or for a usage limit to reset). `held` hears whether the run is the user's question (T-0347).
 * `loopOff`: the loop a step is of no longer runs, so the step is not sent.
 */
export function nextBotRun<T extends { run: Pick<AutoRun, 'bot' | 'ask' | 'loop'> & { id?: string } }>(waiting: readonly T[], held: (bot: string, ask: boolean) => boolean, loopOff: (loop: string) => boolean = () => false): { next: T | null; dropped: T[] } {
  const dropped: T[] = [];
  for (const w of waiting) {
    if (w.run.bot && held(w.run.bot, !!w.run.ask) || w.run.loop && loopOff(w.run.id ?? '')) { dropped.push(w); continue; }
    return { next: w, dropped };
  }
  return { next: null, dropped };
}

/**
 * The bots whose run waits for a usage limit or an account (T-0339): the turn it cut off, and the runs waiting for a
 * turn while no account can take one. Each once, in that order.
 */
export function limitedBots(parked: readonly string[], waiting: readonly string[], limited: boolean): string[] {
  return [...new Set([...parked, ...(limited ? waiting : [])])];
}

/**
 * The bots' wait for their rows (T-0339): who waits, until when (the account's reset, none while every account is
 * off) and whether it is the accounts being off. `nextFree`: when the first account frees up, for a cut-off turn
 * whose accounts no longer report a wait.
 */
export function botWaitOf(a: { parked: readonly string[]; waiting: readonly string[]; cutOff: boolean; wait: AccountWait | null; nextFree: number | null }): BotWait | null {
  const bots = limitedBots(a.cutOff ? a.parked : [], a.waiting, a.cutOff || !!a.wait).filter(Boolean);
  if (!bots.length) return null;
  const at = !a.wait ? a.nextFree : a.wait.kind === 'off' ? null : a.wait.at;
  return { bots, until: at ? new Date(at).toISOString() : null, off: a.wait?.kind === 'off' || a.wait?.kind === 'pause' };
}

export class AutoRuns {
  private current: AutoRun[] = [];
  private queued: AutoRun[] = [];
  private held: AutoRun[] = [];
  /** A bot's turn a usage limit cut off: it goes on alone after the reset (resume), apart from what was held. */
  private parked: AutoRun[] = [];
  private said: string[] = [];

  /** Its message waits for a usage limit to reset. */
  hold(r: AutoRun) { this.held.push(r); }

  /** Messages go to the session, with what was held: answered by a new turn, or by the next one while `busy`. */
  deliver(r: AutoRun | null, busy: boolean) {
    const runs = [...this.held, ...(r ? [r] : [])];
    this.held = [];
    (busy ? this.queued : this.current).push(...runs);
  }

  /** A bot's run starts a turn of its own: what was held is not answered by it. */
  start(r: AutoRun) { this.current.push(r); }

  /** The turn in progress answers at least one run. */
  get active() { return this.current.length > 0; }

  /** The bots whose runs the turn in progress answers. */
  bots(): string[] { return this.current.flatMap((r) => (r.bot ? [r.bot] : [])); }

  /** The turn in progress, or the one a usage limit cut off, is a run's own (a bot's or a loop's). */
  get botTurn() { return [...this.current, ...this.parked].some(ownTurn); }

  /** The loop whose step the turn in progress answers. */
  get loop(): string | null { return this.current.find((r) => r.loop)?.id ?? null; }

  /** A step of this loop is with the Dispatcher: being answered, or waiting for a turn or a usage limit. */
  hasLoop(id: string): boolean { return [...this.current, ...this.queued, ...this.held, ...this.parked].some((r) => !!r.loop && r.id === id); }

  /** The bots whose turn a usage limit cut off (T-0339). */
  get parkedBots(): string[] { return this.parked.flatMap((r) => (r.bot ? [r.bot] : [])); }

  /** The loop whose turn a usage limit cut off (T-0686). */
  get parkedLoop(): string | null { return this.parked.find((r) => r.loop)?.id ?? null; }

  /** The turn a usage limit cut off does not go on. */
  dropParked() { this.parked = []; }

  /** The bot's turn a usage limit cut off goes on: its run is the turn's again. */
  resume() { this.current.push(...this.parked); this.parked = []; }

  /** Something the Dispatcher said in the turn in progress. */
  text(t: string) { if (this.current.length && t.trim()) this.said.push(t.trim()); }

  /**
   * The turn ended: its runs are done. `next`: input was queued and the next turn answers the runs that came with it;
   * otherwise those are dropped with the input (a stop or an error) and end as not ok.
   */
  end(ok: boolean, next: boolean): RunDone[] {
    const text = this.said.join('\n\n');
    const done: RunDone[] = this.current.map((r) => ({ ...r, ok, text }));
    this.said = [];
    this.current = next ? this.queued : [];
    if (!next) done.push(...this.queued.map((r) => ({ ...r, ok: false, text: '' })));
    this.queued = [];
    return done;
  }

  /** A usage limit cut the turn off: its runs wait with the held messages for the turn that goes on after the reset. */
  park() {
    // A bot's turn goes on by itself, not with what was held (resume).
    if (this.current.some(ownTurn)) {
      this.parked = this.current;
      this.held = [...this.queued, ...this.held];
      this.current = [];
      this.queued = [];
      this.said = [];
      return;
    }
    this.held = [...this.current, ...this.queued, ...this.held];
    this.current = [];
    this.queued = [];
    this.said = [];
  }

  /** The session closed: nothing is answered any more, held runs included. */
  clear() { this.current = []; this.queued = []; this.held = []; this.parked = []; this.said = []; }
}
