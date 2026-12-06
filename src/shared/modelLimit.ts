// A subscription has limits for the whole account (the 5-hour and the 7-day window) and weekly limits that hold
// one model family only (`seven_day_opus`, `seven_day_sonnet`, `seven_day_fable`, ...). A model's own weekly limit
// stops that model on that account; the account still runs every other model while its own windows have room.

import type { UsageWindow } from './types';
import { liveWindow } from './usage';

/** When a model family's own weekly limit ends, per family (`fable`, `opus`, ...), as ISO times. */
export type ModelLimits = Record<string, string>;

/** Account-wide limit types the SDK reports with a `seven_day_` prefix: they are not a model's. */
const ACCOUNT_WIDE = new Set(['overage_included']);

/**
 * The model family a rate-limit type holds, or null when it holds the whole account
 * (`five_hour`, `seven_day`, `overage`, `seven_day_overage_included`, unknown or missing).
 */
export function limitFamily(rateLimitType: string | null | undefined): string | null {
  const m = /^seven_day_([a-z0-9]+)$/i.exec(rateLimitType?.trim() ?? '');
  if (!m) return null;
  const family = m[1].toLowerCase();
  return ACCOUNT_WIDE.has(family) ? null : family;
}

/** A rate-limit type that reports the account's own 7-day window (not a model's). */
export function isAccountWeek(rateLimitType: string | null | undefined) {
  return rateLimitType === 'seven_day' || rateLimitType === 'seven_day_overage_included';
}

/** The model is of that family: its id or alias names it as a word (`claude-fable-5-2`, `fable`, `opus[1m]`). */
export function ofFamily(model: string | null | undefined, family: string) {
  if (!model) return false;
  return new RegExp(`(^|[^a-z])${family.replace(/[^a-z0-9]/gi, '')}([^a-z]|$)`, 'i').test(model);
}

/** The families whose own limit still holds at `now`, and when the first of them ends. */
function live(limits: ModelLimits | null | undefined, now: number) {
  return Object.entries(limits ?? {}).filter(([, until]) => Date.parse(until) > now);
}

/** A model's own weekly limit holds it on this account now. */
export function modelBlocked(limits: ModelLimits | null | undefined, model: string | null | undefined, now = Date.now()) {
  return live(limits, now).some(([family]) => ofFamily(model, family));
}

/** The limits without the ones that have ended: what is worth keeping. */
export function pruneModelLimits(limits: ModelLimits | null | undefined, now = Date.now()): ModelLimits {
  return Object.fromEntries(live(limits, now));
}

/**
 * A rejection the session saw on this model was the model's own limit, not the account's: the model is held here
 * and neither account-wide window is full. Then only the model is held; the account takes other work.
 */
export function modelOnlyRejection(
  a: { modelLimits?: ModelLimits | null; fiveHour: UsageWindow; sevenDay: UsageWindow },
  model: string | null | undefined,
  now = Date.now(),
) {
  if (!modelBlocked(a.modelLimits, model, now)) return false;
  const full = (w: UsageWindow) => (liveWindow(w, now).utilization ?? 0) >= 100;
  return !full(a.fiveHour) && !full(a.sevenDay);
}

/**
 * The model family a limit message names for this model ("You've hit your Fable limit", "Fable weekly limit
 * reached"), or null when the message names none of the model's family (an account limit).
 */
export function familyInLimitText(text: string | null | undefined, model: string | null | undefined): string | null {
  if (!text || !model) return null;
  for (const m of text.matchAll(/\b([a-z]+)\b(?=(?:\s+[a-z-]+){0,2}\s+limit\b)/gi)) {
    const word = m[1].toLowerCase();
    // Words of an account limit, and the vendor every model id starts with ("Claude AI usage limit reached").
    if (['claude', 'ai', 'usage', 'rate', 'weekly', 'hour', 'session', 'your', 'the', 'daily', 'extra'].includes(word)) continue;
    if (ofFamily(model, word)) return word;
  }
  return null;
}

/**
 * The model to run instead while `model` is held by its own limit: the first candidate of the same provider that no
 * limit holds and that is not of a held family. `model` itself when it is not held, or when no candidate is free.
 */
export function fallbackModel(model: string, candidates: readonly string[], blocked: (model: string) => boolean): string {
  if (!blocked(model)) return model;
  return candidates.find((c) => c && c !== model && !blocked(c)) ?? model;
}
