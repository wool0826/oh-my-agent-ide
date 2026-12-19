// When an idle Worker with a large context is compacted in the background (T-0521), so its next task starts at once
// from a small context instead of waiting for a compaction first. Shared so the rule can be tested without the app.

import { COMPACT_MIN_GROWTH, WORKER_TASK_COMPACT } from './context';
import { compactsBeforeTask, reuseBlock } from './routing';

/**
 * How long a Worker is idle before it is compacted in the background. Follow-ups on the task it just finished come
 * sooner than this (T-0521: 25 of 54 next tasks within 15 minutes) and still find all of it, as decision 198 wants.
 */
export const IDLE_COMPACT_AFTER = 30 * 60_000;

/**
 * After this the prompt cache (1 hour for Workers, T-0392) has likely expired: a compaction would read the whole
 * context at full price, no cheaper than the one before the next task, and that task may never come. Left to it.
 */
export const IDLE_COMPACT_UNTIL = 55 * 60_000;

export interface IdleCompactCtx {
  /** The Worker's session is open: a compaction on a reopened or moved session would not hit the warm cache. */
  live: boolean;
  /** No limit holds its account and it is not switched off. */
  accountFree: boolean;
  /** Its account is past the usage warning threshold (Settings), so the compaction is left to when work comes. */
  nearLimit: boolean;
  /**
   * The last idle compaction asked for this Worker: its latest task then and its context. A compaction that failed
   * leaves the context as it was, so it is not asked again until a new task or COMPACT_MIN_GROWTH more of context.
   */
  tried?: { task: string | null; tokens: number } | null;
}

type W = Parameters<typeof reuseBlock>[0];
type T = Parameters<typeof reuseBlock>[1][number];

/**
 * Why an idle Worker is not compacted in the background now, or null when it is. Only a Claude Code Worker that could
 * take new work (idle, nothing open or queued for it), with at least WORKER_TASK_COMPACT of context, idle between
 * IDLE_COMPACT_AFTER and IDLE_COMPACT_UNTIL, on its open session and an account with room. The session itself still
 * skips a context that grew less than COMPACT_MIN_GROWTH since its last compaction.
 */
export function idleCompactSkip(w: W, tasks: readonly T[], ctx: IdleCompactCtx, now = Date.now()): string | null {
  if (!compactsBeforeTask(w.model)) return 'not compacted by the app';
  const block = reuseBlock(w, [...tasks], now);
  if (block) return block;
  if (w.contextTokens < WORKER_TASK_COMPACT) return 'small context';
  const idle = now - Date.parse(w.lastActiveAt);
  if (!(idle >= IDLE_COMPACT_AFTER)) return 'idle too short';
  if (idle >= IDLE_COMPACT_UNTIL) return 'cache cold';
  if (!ctx.live) return 'no open session';
  if (!ctx.accountFree) return 'account held';
  if (ctx.nearLimit) return 'near the usage limit';
  const t = ctx.tried;
  if (t && t.task === (w.taskIds.at(-1) ?? null) && Math.abs(w.contextTokens - t.tokens) < COMPACT_MIN_GROWTH) return 'tried already';
  return null;
}
