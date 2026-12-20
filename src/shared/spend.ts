// What agent work cost: Claude Code's estimate at API list prices, plus tokens.
// Subscription accounts are not billed this amount, so the UI calls it an API-equivalent estimate.

import type { SpendFix } from './types';

export interface Spend {
  costUsd: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/** The running totals Claude Code reported for one session, so its next figures can be turned into one turn's. */
export interface SessionSpend { sessionId: string; total: Spend }

type ModelUsageLike = { inputTokens?: number; outputTokens?: number; cacheReadInputTokens?: number; cacheCreationInputTokens?: number };

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/** The running totals a result message carries: total_cost_usd and modelUsage, which include subagents. */
export function spendOf(r: { total_cost_usd?: number; modelUsage?: Record<string, ModelUsageLike> }): Spend {
  const s: Spend = { costUsd: num(r.total_cost_usd), input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  for (const u of Object.values(r.modelUsage ?? {})) {
    s.input += num(u?.inputTokens);
    s.output += num(u?.outputTokens);
    s.cacheRead += num(u?.cacheReadInputTokens);
    s.cacheWrite += num(u?.cacheCreationInputTokens);
  }
  return s;
}

export function hasSpend(s: Spend | null | undefined): s is Spend {
  return !!s && (s.costUsd > 0 || s.input + s.output + s.cacheRead + s.cacheWrite > 0);
}

export function addSpend(a: Spend | null | undefined, b: Spend): Spend {
  if (!a) return { ...b };
  return { costUsd: a.costUsd + b.costUsd, input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite };
}

/**
 * What a turn added, from the session's running totals now and after the previous turn.
 * Null for an all-zero result (a crash or startup error carries zeroes), which must not move the baseline.
 * A total that went down means the session's counter started over (/clear, or a resume that had no saved totals),
 * so everything it reports now is new.
 */
export function spendSince(now: Spend, before: Spend | null): Spend | null {
  if (!hasSpend(now)) return null;
  if (!before) return { ...now };
  const keys: (keyof Spend)[] = ['costUsd', 'input', 'output', 'cacheRead', 'cacheWrite'];
  if (keys.some((k) => now[k] < before[k])) return { ...now };
  return { costUsd: now.costUsd - before.costUsd, input: now.input - before.input, output: now.output - before.output, cacheRead: now.cacheRead - before.cacheRead, cacheWrite: now.cacheWrite - before.cacheWrite };
}

/** This turn's own tokens from a result's `usage` (the main loop only, no subagents): no running total in it. Zero without it. */
export function turnTokensOf(r: { usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number } | null }): Spend {
  const u = r.usage ?? {};
  return { costUsd: 0, input: num(u.input_tokens), output: num(u.output_tokens), cacheRead: num(u.cache_read_input_tokens), cacheWrite: num(u.cache_creation_input_tokens) };
}

/** Relative list prices of the four kinds of token, the same for every Claude model: input 1, output 5, cache read 0.1, cache write 1.25. */
export const spendWeight = (s: Spend) => s.input + 5 * s.output + 0.1 * s.cacheRead + 1.25 * s.cacheWrite;

const ZERO: Spend = { costUsd: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/**
 * One turn's tokens priced at the session's average: `total` is what the session reported, `turn` the turn's own
 * tokens (turnTokensOf), which carry no cost.
 */
export function priceTurn(turn: Spend, total: Spend): Spend {
  const w = spendWeight(total);
  return { ...turn, costUsd: w > 0 ? total.costUsd * Math.min(1, spendWeight(turn) / w) : 0 };
}

/**
 * Turns one session's running totals into what each turn added (T-0495).
 * A process that resumed the session starts from the totals its transcript saved, which can be older than what was
 * counted (an app that did not quit): its first totals cannot be split by subtraction. That result counts only the
 * turn's own tokens (`turn`, priced at the session's average), never the totals, which held the whole session.
 * Within one process a total that went down means /clear started the counter over, so all it reports is new.
 */
export class SpendMeter {
  private last: Spend | null;
  private fresh: boolean;

  constructor(resumed: boolean, counted: Spend | null) {
    this.last = counted;
    this.fresh = resumed;
  }

  /** The totals counted so far, to save for the next resume. */
  get total() { return this.last; }

  /** A new process picked the session up again: its first totals continue from what its transcript saved. */
  resumed() { this.fresh = true; }

  /**
   * What this result added; null when it must be ignored. `turn`: the turn's own tokens, for a resumed process's first
   * result (Claude Code). Without them (Codex, whose resumed thread counts from what it saved each turn), a total that
   * went down started over and counts in full, and a resume with nothing counted only sets the baseline.
   */
  take(now: Spend, turn: Spend | null = null): Spend | null {
    if (!hasSpend(now)) return null;
    const before = this.last;
    this.last = now;
    if (!this.fresh) return spendSince(now, before);
    this.fresh = false;
    const own = turn ? priceTurn(turn, now) : null;
    const keys: (keyof Spend)[] = ['costUsd', 'input', 'output', 'cacheRead', 'cacheWrite'];
    // The saved totals were what was counted: the difference is this turn, subagents included.
    if (before && !keys.some((k) => now[k] < before[k])) {
      const d = spendSince(now, before)!;
      if (!own || spendWeight(d) >= spendWeight(own)) return d;
    }
    if (own) return own;
    return before ? { ...now } : { ...ZERO };
  }
}

/** Old spend (before T-0495) with at least this many cache reads may hold a whole session's. */
export const UNSURE_CACHE_READ = 100_000_000;

/**
 * The task's spend may hold a whole session's (T-0495): counted by the old meter (no `spendV`), with an unlikely
 * number of cache reads, and not recounted from transcripts (T-0532: `fixed` or `kept` are sure).
 */
export function spendUnsure(task: { spend?: Spend | null; spendV?: number; spendFix?: SpendFix }): boolean {
  if (task.spendFix && task.spendFix.how !== 'none') return false;
  return !!task.spend && !task.spendV && task.spend.cacheRead >= UNSURE_CACHE_READ;
}

export function formatUsd(n: number) {
  if (!(n > 0)) return '$0';
  if (n < 0.01) return '<$0.01';
  return n < 100 ? `$${n.toFixed(2)}` : `$${Math.round(n).toLocaleString('en-US')}`;
}

export function formatTokens(n: number) {
  const one = (x: number) => x.toFixed(1).replace(/\.0$/, '');
  if (n < 1000) return String(Math.round(n));
  if (n < 10_000) return `${one(n / 1000)}K`;
  if (n < 999_500) return `${Math.round(n / 1000)}K`;
  if (n < 10_000_000) return `${one(n / 1e6)}M`;
  return `${Math.round(n / 1e6)}M`;
}

/** Formatted values for the spend.* texts. */
export function spendVars(s: Spend) {
  return {
    cost: formatUsd(s.costUsd),
    in: formatTokens(s.input),
    out: formatTokens(s.output),
    cache: formatTokens(s.cacheRead + s.cacheWrite),
    read: formatTokens(s.cacheRead),
    write: formatTokens(s.cacheWrite),
  };
}
