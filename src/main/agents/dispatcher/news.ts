// Turns that Worker news starts, and what the Dispatcher may do in them by itself before the user speaks again
// (split from dispatcher.ts, T-0588).

import { store } from '../../store';
import { autoLimits } from '../../../shared/awayMode';
import { t } from '../../i18n';
import type { Dispatcher } from '../dispatcher';

/** Worker news that starts a Dispatcher turn is gathered this long, so several items make one turn. */
export const WAKE_DELAY_MS = 3000;
/**
 * Turns in a row that the Dispatcher started by itself and acted in (wrote to a Worker, created a task), with no word
 * from the user in between, and messages and questions to one Worker in those turns: shared/awayMode.ts autoLimits,
 * higher while the user is away.
 */
const limits = () => autoLimits(!!store.data.away?.on);
const AUTO_NOTE = '[Automatic turn] No message from the user: the Worker updates above started this turn. Judge them, tell the user only what they should know, and act only where needed. If there is nothing to say or do, reply with exactly NOOP.';

/**
 * Worker news worth a turn of its own arrived (store 'wake'): an answer to a question, a request, a blocked or
 * failed task, a result. The Dispatcher starts a turn for it once the news has settled and it is free, so the
 * user hears what it means without having to ask.
 */
export function wake(disp: Dispatcher) {
  disp.wakeDue = true;
  if (disp.wakeTimer) return;
  disp.wakeTimer = setTimeout(() => {
    disp.wakeTimer = null;
    disp.runWake();
    // No turn started (held, no free account, mid-turn): what waited for this wait looks again (an armed update).
    if (!disp.busy) store.changed();
  }, disp.wakeDelay);
  disp.wakeTimer.unref?.();
}

export function runWake(disp: Dispatcher): void {
  // Mid-turn: the end of the turn calls wake() again.
  if (!disp.wakeDue || disp.busy) return;
  // Held by a usage limit: the updates go along when it resets.
  if (disp.held.length || disp.cutOff) return disp.retryHeld();
  if (!store.data.pendingUpdates.length) { disp.wakeDue = false; return; }
  const max = limits().turns;
  if (disp.autoTurns >= max) {
    // The updates stay for the user's next message.
    disp.wakeDue = false;
    if (!disp.autoPaused) store.event(t('ev.autoPaused', { n: max }), { k: 'autoPaused', n: max });
    disp.autoPaused = true;
    return;
  }
  const s = disp.open();
  // No account is free: the news stays due, and retryHeld (run when a limit resets, and every two minutes) starts the turn.
  if (!s) return;
  disp.auto = true;
  disp.autoActed = false;
  disp.deliver(s, [AUTO_NOTE]);
}

/**
 * The Dispatcher is about to write to a Worker. In turns it started by itself that is allowed only a few times
 * per Worker, so the two cannot keep answering each other with the user away. Returns why not, or null.
 */
export function mayWrite(disp: Dispatcher, workerId: string): string | null {
  if (!disp.auto) return null;
  const n = disp.autoSends.get(workerId) ?? 0;
  const max = limits().sends;
  if (n >= max) {
    return `Not sent: you have written to ${workerId} ${max} times since the user last spoke, and going back and forth without them stops here. Tell the user in a sentence or two where things stand and what you need from them, then end your turn.`;
  }
  return null;
}

/** A message reached the Worker: in an automatic turn it counts towards mayWrite's limit. One that failed does not. */
export function wrote(disp: Dispatcher, workerId: string) {
  if (!disp.auto) return;
  disp.autoSends.set(workerId, (disp.autoSends.get(workerId) ?? 0) + 1);
  disp.autoActed = true;
}

/** The turn in progress changed something by itself (created a task). */
export function acted(disp: Dispatcher) {
  if (disp.auto) disp.autoActed = true;
}

/**
 * The user turned Away on or off. On: what the Dispatcher may do by itself starts over, as when the user speaks, and
 * news that waited for a turn gets one.
 */
export function awayChanged(disp: Dispatcher, on: boolean) {
  if (!on) return;
  disp.autoTurns = 0;
  disp.autoSends.clear();
  disp.autoPaused = false;
  if (store.data.pendingUpdates.length) disp.wake();
}

/** The user spoke: what the Dispatcher may do by itself starts over. */
export function userSpoke(disp: Dispatcher) {
  disp.auto = false;
  disp.autoActed = false;
  disp.autoTurns = 0;
  disp.autoSends.clear();
  disp.autoPaused = false;
}
