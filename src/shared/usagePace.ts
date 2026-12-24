// The recent pace of a usage window (T-0207): the figures each read already brings, kept for the last two hours per
// account and window, forecast from the last hour when it shows a rise, else from the whole window's average.
import type { UsageWindow } from './types';

/** One reading: when (ms), the percent used, and the window's reset (ms, null when unknown). */
export interface PaceSample { t: number; u: number; r: number | null }
/** An account's samples: the short window (5h), then the long one (7d). */
export type PaceSamples = [PaceSample[], PaceSample[]];

const MIN = 60_000;
export const PACE = {
  /** Samples older than this go. */
  keepMins: 120,
  /** The span the recent pace is read over. */
  recentMins: 60,
  /** The recent pace needs samples at least this far apart. */
  minSpanMins: 15,
  /** …and a rise of at least this many points: figures are whole percents, so one point is noise. */
  minRise: 2,
  /** A reading this soon after the last one replaces it, so a busy hour keeps at most a sample per gap. */
  gapMins: 2.5,
  /** Hard cap per window. */
  max: 50,
} as const;

/** Two resets this far apart are different windows (the API's ISO time and a session's epoch seconds differ a little). */
const SAME_RESET = 10 * MIN;
const sameWindow = (a: number | null, b: number | null) => a === null || b === null || Math.abs(a - b) <= SAME_RESET;
const resetMs = (w: UsageWindow) => {
  const r = w.resetsAt ? Date.parse(w.resetsAt) : NaN;
  return Number.isFinite(r) ? r : null;
};

/**
 * The samples with the reading `w` at `t` added. A new window (another reset, or use going down) drops the old ones; so
 * does a reading older than the last (the clock went back). Samples past PACE.keepMins go and at most PACE.max stay.
 */
export function addSample(list: readonly PaceSample[] | null | undefined, w: UsageWindow, t: number): PaceSample[] {
  let out = [...(list ?? [])];
  if (w.utilization === null || !Number.isFinite(t)) return out;
  const s: PaceSample = { t, u: w.utilization, r: resetMs(w) };
  const last = out[out.length - 1];
  if (last && (last.t > t || !sameWindow(last.r, s.r) || s.u < last.u - 0.5)) out = [];
  out = out.filter((x) => x.t >= t - PACE.keepMins * MIN);
  // The last sample moves with each reading until it is a gap past the one before it.
  const before = out[out.length - 2];
  if (before && out[out.length - 1].t - before.t < PACE.gapMins * MIN) out[out.length - 1] = s;
  else if (out.length && out[out.length - 1].t === t) out[out.length - 1] = s;
  else out.push(s);
  return out.slice(-PACE.max);
}

/** Samples as settings.json holds them: well-formed ones only, at most PACE.max per window; null when none. */
export function cleanPace(v: unknown): PaceSamples | null {
  if (!Array.isArray(v)) return null;
  const one = (xs: unknown): PaceSample[] => (Array.isArray(xs) ? xs : [])
    .filter((x): x is PaceSample => !!x && Number.isFinite(x.t) && Number.isFinite(x.u) && (x.r === null || Number.isFinite(x.r)))
    .map((x) => ({ t: x.t, u: x.u, r: x.r }))
    .slice(-PACE.max);
  const out: PaceSamples = [one(v[0]), one(v[1])];
  return out[0].length || out[1].length ? out : null;
}

/** Percent per ms over the last PACE.recentMins, from samples of the window that resets at `reset`; null without a rise over PACE.minSpanMins. */
export function recentRate(list: readonly PaceSample[] | null | undefined, reset: number | null, now: number): number | null {
  const xs = (list ?? []).filter((x) => x.t <= now && x.t >= now - PACE.recentMins * MIN && sameWindow(x.r, reset));
  if (xs.length < 2) return null;
  const a = xs[0];
  const b = xs[xs.length - 1];
  if (b.t - a.t < PACE.minSpanMins * MIN || b.u - a.u < PACE.minRise) return null;
  return (b.u - a.u) / (b.t - a.t);
}

/** recent: the last hour's pace; window: the whole window's average so far. */
export type PaceBasis = 'recent' | 'window';
/** When the window runs out (ms; null: not before its reset) and from which pace. */
export interface PaceForecast { at: number | null; basis: PaceBasis }

/**
 * When `w` (a window of `spanMins`) runs out: from the recent pace when the last hour shows a rise over at least
 * PACE.minSpanMins, else from the average since the window began. Null when nothing is known (no figure, no reset).
 */
export function paceForecast(w: UsageWindow, spanMins: number, samples: readonly PaceSample[] | null | undefined, now: number): PaceForecast | null {
  const u = w.utilization;
  const reset = resetMs(w);
  if (u === null || reset === null || reset <= now) return null;
  if (u >= 100) return { at: now, basis: 'window' };
  const rate = recentRate(samples, reset, now);
  if (rate !== null) {
    const at = now + (100 - u) / rate;
    return { at: at < reset ? at : null, basis: 'recent' };
  }
  if (u <= 0) return { at: null, basis: 'window' };
  const gone = now - (reset - spanMins * MIN);
  if (gone <= 0) return null;
  const at = now + ((100 - u) * gone) / u;
  return { at: at < reset ? at : null, basis: 'window' };
}

/** What a forecast shown ahead of the threshold needs (T-0579): the chip before the threshold, the usage tab, the hold. */
export const FIRM = {
  /** The window average counts only this far into the window: this many minutes… */
  minGoneMins: 30,
  /** …and this share of the window's length. */
  minGoneShare: 0.1,
  /** …and with at least this many percent used. */
  minUsed: 10,
} as const;

/**
 * paceForecast with enough behind it to act on, else null (no forecast). The last hour's pace when it shows a rise.
 * A quiet last hour (samples over PACE.minSpanMins with no rise) says the window lasts, when even a rise just under
 * PACE.minRise over that time would not use it up. Otherwise the window's average, once the window is FIRM far in.
 */
export function firmForecast(w: UsageWindow, spanMins: number, samples: readonly PaceSample[] | null | undefined, now: number): PaceForecast | null {
  const u = w.utilization;
  const reset = resetMs(w);
  if (u === null || reset === null || reset <= now) return null;
  if (u >= 100) return { at: now, basis: 'window' };
  const rate = recentRate(samples, reset, now);
  if (rate !== null) {
    const at = now + (100 - u) / rate;
    return { at: at < reset ? at : null, basis: 'recent' };
  }
  const xs = (samples ?? []).filter((x) => x.t <= now && x.t >= now - PACE.recentMins * MIN && sameWindow(x.r, reset));
  const seen = xs.length >= 2 ? xs[xs.length - 1].t - xs[0].t : 0;
  if (seen >= PACE.minSpanMins * MIN && now + ((100 - u) * seen) / PACE.minRise >= reset) return { at: null, basis: 'recent' };
  const gone = now - (reset - spanMins * MIN);
  if (u < FIRM.minUsed || gone < Math.max(FIRM.minGoneMins, spanMins * FIRM.minGoneShare) * MIN) return null;
  const at = now + ((100 - u) * gone) / u;
  return { at: at < reset ? at : null, basis: 'window' };
}
