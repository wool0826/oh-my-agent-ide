// Context size of a session (Dispatcher or Worker), shared by the main process and the renderer.
import { compactWindow } from './ollama';
import type { Provider } from './types';

/**
 * The window a session runs in unless the settings say otherwise (a Worker, the Dispatcher). Current models have a 1M window, so Claude Code's own auto-compaction
 * would wait until about 967K. Passed as `autoCompactWindow`, it makes Claude Code compact by itself,
 * mid-turn too, once the context passes this window minus its 33K reserve (217K). A model with a smaller
 * window keeps its own. The context indicator shows usage against this.
 */
export const CONTEXT_WINDOW = 250_000;

/** What Claude Code keeps free in its window: it compacts by itself once the context passes the window minus this. */
export const CLAUDE_COMPACT_RESERVE = 33_000;

/** Claude Code leaves an `autoCompactWindow` below this unread and compacts by the window it takes the model for. */
const CLAUDE_WINDOW_MIN = 100_000;

/**
 * A Worker is compacted in the middle of its task once its context passes the size picked in Settings (T-0727; 175K
 * since T-0530). The app never compacts a Worker between the turns of a task; Claude Code does it by itself at this
 * size, and the task's record is given back after it (shared/taskCarry.ts). Past it every step pays for the whole
 * context again, and a pause longer than the prompt cache lives (CI, e2e) writes all of it again.
 */
export const WORKER_COMPACT_DEFAULT = 175_000;

/** The largest window of a model. */
const WINDOW_MAX = 1_000_000;

/**
 * The sizes on offer beside a default. The first is far enough above the compaction before a new task
 * (WORKER_TASK_COMPACT) and above a freshly compacted Worker (43K to 68K); the last is what a 1M window allows less the
 * reserve.
 */
const sizesWith = (own: number): readonly number[] => [150_000, own, 256_000, 400_000, 600_000, WINDOW_MAX - CLAUDE_COMPACT_RESERVE];

/** The size on offer nearest to a stored one, so past either end it is that end; anything unreadable is the default. */
const cleanWith = (sizes: readonly number[], own: number) => (v: unknown): number => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return own;
  return sizes.reduce((best, x) => (Math.abs(x - n) < Math.abs(best - n) ? x : best), sizes[0]);
};

export const WORKER_COMPACT_SIZES = sizesWith(WORKER_COMPACT_DEFAULT);
export const cleanWorkerCompact = cleanWith(WORKER_COMPACT_SIZES, WORKER_COMPACT_DEFAULT);

/**
 * The window a Worker's session runs in (`autoCompactWindow`), so Claude Code compacts it at `picked`. An Ollama
 * server's model keeps the default whatever is picked; the session lowers it to the model's own context.
 */
export function workerWindow(picked: number, provider: Provider): number {
  return (provider === 'ollama' ? WORKER_COMPACT_DEFAULT : picked) + CLAUDE_COMPACT_RESERVE;
}

/**
 * What is known of a Claude model's own window after Claude Code said it runs in `real` when `asked` was asked for.
 * Less than asked is the model's own. All of it says only that the model has that much: a known window stands, unless
 * it was smaller than that (another model runs now).
 */
export function modelWindow(known: number | null | undefined, real: number, asked: number): number | null {
  if (real < asked) return real;
  return known && known >= asked ? known : null;
}

/**
 * What a session's limit goes by. `running`: the window of the process it is at work in, which a newly picked size does
 * not change. `modelWindow`: its Claude model's own window, when that is smaller. `ctx`: its Ollama model's context,
 * when known.
 */
export interface LimitOf { picked: number; provider: Provider; running?: number | null; modelWindow?: number | null; ctx?: number | null }

/**
 * The size at which Claude Code compacts a session by itself in the middle of a turn, in the window asked for. Null when
 * the app has no limit to name: Codex compacts by its own rule, and an Ollama model with a small or unknown context may
 * never be.
 */
function midTurnAt(asked: number, p: LimitOf): number | null {
  if (p.provider === 'chatgpt' || (p.provider === 'ollama' && !p.ctx)) return null;
  const window = p.provider === 'ollama' ? compactWindow(asked, p.ctx ?? null) : Math.min(asked, p.modelWindow ?? asked);
  return window < CLAUDE_WINDOW_MIN ? null : window - CLAUDE_COMPACT_RESERVE;
}

/** The size at which a Worker really is compacted in the middle of its task, for the screens. */
export const workerCompactAt = (p: LimitOf): number | null => midTurnAt(p.running ?? workerWindow(p.picked, p.provider), p);

/** When a turn ends at or above this (80% of the window), the idle session is compacted. Not a Worker's, which is not compacted between turns. */
export const COMPACT_AT = Math.round(CONTEXT_WINDOW * 0.8);

/**
 * The Dispatcher's size (T-0919). It is compacted when a turn ends at the size picked in Settings; the window leaves a
 * turn that is under way the same room above it as the default does, so Claude Code never compacts it before that size.
 */
export const DISPATCHER_COMPACT_DEFAULT = COMPACT_AT;
export const DISPATCHER_COMPACT_SIZES = sizesWith(DISPATCHER_COMPACT_DEFAULT);
export const cleanDispatcherCompact = cleanWith(DISPATCHER_COMPACT_SIZES, DISPATCHER_COMPACT_DEFAULT);

/** The size from which the Dispatcher is compacted after a turn. On an Ollama server the default, as for a Worker. */
export const dispatcherIdleAt = (picked: number, provider: Provider) => (provider === 'ollama' ? DISPATCHER_COMPACT_DEFAULT : picked);

/** The window its session runs in (`autoCompactWindow`). */
export const dispatcherWindow = (picked: number, provider: Provider) =>
  Math.min(WINDOW_MAX, dispatcherIdleAt(picked, provider) + CONTEXT_WINDOW - COMPACT_AT);

/** The size at which the Dispatcher really is compacted, for the screens: after a turn or in the middle of one, whichever comes first. */
export function dispatcherCompactAt(p: LimitOf): number | null {
  const mid = midTurnAt(p.running ?? dispatcherWindow(p.picked, p.provider), p);
  return mid === null ? null : Math.min(mid, dispatcherIdleAt(p.picked, p.provider));
}

/**
 * A Worker given a new task is compacted first from here, before the task message goes out. A finished task's detail
 * matters less to the next one, and the new task then starts from a small context instead of a full one.
 * A Worker is not compacted when its task finishes: a follow-up on that task still has all of it.
 * Not lower: a compacted Worker starts again at about 43K to 68K (fixed prompt, summary, files read again; T-0386),
 * so compacting from much below 100K frees too little to pay for the summary.
 */
export const WORKER_TASK_COMPACT = 100_000;

/**
 * A session is compacted again only after its context grew this much since the last compaction.
 * Otherwise a session that starts above its threshold right after a compaction would be compacted every time.
 */
export const COMPACT_MIN_GROWTH = 20_000;

/** Whether a session with `tokens` of context should be compacted at threshold `at`; `floor` is its size after the last compaction. */
export function shouldCompact(tokens: number, floor: number, at: number) {
  return tokens >= at && tokens - floor >= COMPACT_MIN_GROWTH;
}

/** Tokens as "123K". */
export function kTokens(n: number) {
  return `${Math.round(n / 1000)}K`;
}
