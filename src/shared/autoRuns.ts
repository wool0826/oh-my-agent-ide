// Which Dispatcher turn answers an automation's message, so its result can go to the phone as one card (3A). Kept
// as the Dispatcher keeps where a turn's words go (dispatcher.ts remoteTurn): for the turn in progress, for the input
// queued behind it, and for what a usage limit held back. Pure: dispatcher.ts feeds it and tells what it gives back.

/**
 * One automation firing: which automation, its chat message (`run`), and when it fired as the computer shows it.
 * `bot`: the bot the automation is a trigger of (shared/bots.ts), whose tasks the turn makes.
 */
export interface AutoRun { id: string; title: string; run: string; at: string; bot?: string }
/** A run whose turn ended: what the Dispatcher said in it, and whether the turn ended well. */
export interface RunDone extends AutoRun { ok: boolean; text: string }

export class AutoRuns {
  private current: AutoRun[] = [];
  private queued: AutoRun[] = [];
  private held: AutoRun[] = [];
  private said: string[] = [];

  /** Its message waits for a usage limit to reset. */
  hold(r: AutoRun) { this.held.push(r); }

  /** Messages go to the session, with what was held: answered by a new turn, or by the next one while `busy`. */
  deliver(r: AutoRun | null, busy: boolean) {
    const runs = [...this.held, ...(r ? [r] : [])];
    this.held = [];
    (busy ? this.queued : this.current).push(...runs);
  }

  /** The turn in progress answers at least one run. */
  get active() { return this.current.length > 0; }

  /** The bots whose runs the turn in progress answers. */
  bots(): string[] { return this.current.flatMap((r) => (r.bot ? [r.bot] : [])); }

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
    this.held = [...this.current, ...this.queued, ...this.held];
    this.current = [];
    this.queued = [];
    this.said = [];
  }

  /** The session closed: nothing is answered any more, held runs included. */
  clear() { this.current = []; this.queued = []; this.held = []; this.said = []; }
}
