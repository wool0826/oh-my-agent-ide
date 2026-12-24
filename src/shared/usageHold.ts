// Holding new tasks near the usage limit (T-0579): a setting, off at first. While every account a task could run on
// runs out before its reset, and soon, the task waits in the queue; tasks already running go on. The forecast is
// usageForecast.ts accountOutlook, so an account with none counts as free and a missing number never holds work.
import type { Task } from './types';
import { isPaused } from './accountPause';
import { accountOutlook, type WarnAccount } from './usageForecast';

/** How long before the forecast run-out new tasks wait, in minutes: what Settings offers. */
export const HOLD_LEVELS = [30, 60, 120] as const;
export const HOLD_DEFAULT = 60;

/** A level from settings.json: one of HOLD_LEVELS, else the default. */
export function clampHoldAt(v: unknown): number {
  return (HOLD_LEVELS as readonly number[]).includes(Number(v)) ? Number(v) : HOLD_DEFAULT;
}

export type HoldAccount = WarnAccount & { provider?: string };

/**
 * Until when a new task waits (ms), or null when it does not: every account of `provider` that is switched on (the
 * one account alone for a task pinned to it) runs out before its reset within `leadMins`. It ends at the earliest
 * of those resets; an account whose reset is unknown gives none, and with none known the answer is `now` (it waits
 * while the forecast holds). No account, or one without a forecast or that lasts: null.
 */
export function holdUntil(list: readonly HoldAccount[], o: { provider: string; account?: string | null; leadMins: number }, now = Date.now()): number | null {
  const mine = o.account ? list.filter((a) => a.id === o.account) : list.filter((a) => (a.provider ?? 'claude') === o.provider && !isPaused(a, now));
  if (!mine.length) return null;
  const resets: number[] = [];
  for (const a of mine) {
    const look = accountOutlook(a, now);
    if (look.kind !== 'out' || look.at - now > o.leadMins * 60_000) return null;
    if (look.reset !== null) resets.push(look.reset);
  }
  return resets.length ? Math.min(...resets) : now;
}

type Holdable = Pick<Task, 'status'> & Partial<Pick<Task, 'queuePinned' | 'noUsageHold' | 'prUrl' | 'finishedAt' | 'held' | 'usageHold'>>;

/**
 * The hold is for new work only: not a task that already started (`started`), finished once or has a PR (review
 * comments, a failed check), not one marked urgent (pinned first in the queue), and not one the user started by hand.
 */
export function canHold(t: Holdable, started: boolean): boolean {
  return !started && !t.prUrl && !t.finishedAt && !t.queuePinned && !t.noUsageHold;
}

/** Waiting in the queue for the forecast to clear. */
export function isUsageHeld(t: Holdable): boolean {
  return t.status === 'queued' && !!t.usageHold && !t.held;
}
