// Which request the Dispatcher's turn answers (T-0695), so the tasks and decision cards it makes join it. Followed as the
// Dispatcher follows where a turn's words go: for the turn in progress, for the input queued behind it, and for what a
// usage limit or a bot's turn held back. Pure: the Dispatcher (agents/dispatcher/) feeds it.

import type { TaskRequest } from './types';

export class RequestTurn {
  /** The request of the turn in progress; null outside one, and in a turn that answers none. */
  now: TaskRequest | null = null;
  /** The last turn's, for one a usage limit cut off. */
  private last: TaskRequest | null = null;
  private coming: TaskRequest | null = null;
  /** Of the input queued behind the turn: null when it is of none (a "!" run's result), undefined with nothing queued. */
  private queued: TaskRequest | null | undefined;
  private held: TaskRequest | null = null;

  /** Input on its way to the session, or to what is held. */
  comes(r: TaskRequest) { this.coming = r; }

  /** It waits; the newest of what waits names the turn that takes it all. */
  hold() { this.held = this.coming ?? this.held; this.coming = null; }

  /**
   * Input goes to the session: answered by a new turn, or by the next one while `busy`. `own`: a bot's run or a loop's
   * step, alone in its turn, so what is held stays. `goesOn`: the turn a usage limit cut off. `news`: what the Worker
   * news that starts a turn is about.
   */
  deliver(a: { own: TaskRequest | null; busy: boolean; goesOn: boolean; news: TaskRequest | null }) {
    const r = a.own ?? this.coming ?? this.held ?? (a.goesOn ? this.last : null) ?? a.news;
    if (!a.own) this.held = null;
    this.coming = null;
    if (a.busy) this.queued = r ?? this.queued ?? null;
    else this.now = this.last = r;
  }

  /** The turn ended. `next`: input was queued, and the next turn answers it. */
  end(next: boolean) {
    this.last = this.now ?? this.last;
    this.now = !next ? null : this.queued === undefined ? this.now : this.queued;
    this.queued = undefined;
  }

  /** The session closed; what a usage limit holds is still sent. */
  close() { this.now = this.last = this.coming = null; this.queued = undefined; }
}
