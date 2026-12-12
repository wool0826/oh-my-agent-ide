// Bot Home's Runs and Script tabs (T-0315, mock-up A): how a watch run reads in the table, the filter, the tabs a bot
// has, the sidebar's mark for a bot in trouble, and when an earlier version may come back. ui/bots.ts draws them;
// main/botWatch.ts keeps the runs and versions.

import type { BotManifest, WatchRun } from './botWatch';
import type { Bot, BotRun, Task } from './types';
import type { BotState } from './bots';

/** The Script tab's view of a bot's approved version: its files, the versions kept, and which secrets have a value. */
export interface ScriptView {
  version: number; sha256: string; at: string | null; manifest: BotManifest; files: { name: string; text: string }[];
  /** `approved`: its approval is kept, so it can be rolled back to (T-0321). */
  versions: { v: number; at: string | null; approved: boolean }[]; secrets: { name: string; set: boolean }[];
}

/** The Script tab when the version in use cannot be read: why, and the kept versions to roll back to. */
export interface ScriptError { error: string; version: number; versions: ScriptView['versions'] }

/** A run's output for its detail: as it came (cut for the window), and both sides of the comparison, normalized. */
export interface RunOutput { out: string | null; before: string | null; after: string | null }

export type RunKind = 'changed' | 'same' | 'fail';

/** A run in a word: it failed, or its output changed from what the last analysis saw, or not. */
export const runKind = (r: Pick<WatchRun, 'error' | 'changed'>): RunKind => (r.error ? 'fail' : r.changed ? 'changed' : 'same');

export const RUN_FILTERS = ['all', 'changed', 'failed'] as const;
export type RunFilter = typeof RUN_FILTERS[number];

export function filterRuns<T extends Pick<WatchRun, 'error' | 'changed'>>(runs: readonly T[], f: RunFilter): T[] {
  if (f === 'all') return [...runs];
  const want: RunKind = f === 'failed' ? 'fail' : 'changed';
  return runs.filter((r) => runKind(r) === want);
}

/** How many runs each filter shows. */
export function runCounts(runs: readonly Pick<WatchRun, 'error' | 'changed'>[]): Record<RunFilter, number> {
  const n = { all: runs.length, changed: 0, failed: 0 };
  for (const r of runs) {
    const k = runKind(r);
    if (k === 'changed') n.changed++;
    else if (k === 'fail') n.failed++;
  }
  return n;
}

/** The result column's words, by key: changed or same, or how it failed. */
export type RunResult = 'changed' | 'same' | 'timeout' | 'exit' | 'spawn' | 'secret' | 'cli' | 'files' | 'io' | 'mcp';

export function runResult(r: Pick<WatchRun, 'error' | 'changed'>): RunResult {
  switch (r.error) {
    case null: return r.changed ? 'changed' : 'same';
    case 'changed': case 'manifest': return 'files';
    default: return r.error;
  }
}

/** The analysis column: the task it made, the Dispatcher, why it waits (cooldown, the day's limit, or a hand-on that failed), or nothing. */
export type RunAnalysis = { task: string } | { held: 'cooldown' | 'cap' | 'retry' } | 'dispatcher' | null;

export function runAnalysis(r: Pick<WatchRun, 'analysis' | 'held' | 'changed' | 'error' | 'pending'>): RunAnalysis {
  if (r.analysis === 'dispatcher') return 'dispatcher';
  if (r.analysis) return { task: r.analysis };
  if (r.held) return { held: r.held };
  // Owed a look (changed, or an earlier finding still waits) but not handed on: tried again next run.
  if (!r.error && (r.changed || r.pending)) return { held: 'retry' };
  return null;
}

/** A run's time in seconds: one decimal under 10s. */
export function runSecs(ms: number): string {
  const s = ms / 1000;
  return s < 10 ? `${s.toFixed(1)}s` : `${Math.round(s)}s`;
}

/** A size in B, KB or MB. */
export function byteSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** A run's output file in the bot's out folder (main/botWatch.ts names them by the run's time). */
export const outStamp = (at: string) => at.replace(/[:.]/g, '-');

/** Only a run's own ISO time names an output, so the window cannot reach another file of the folder. */
export const isRunAt = (at: string) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(at);

/** The out folder's files to remove: all but those of the newest `keep` runs, a run's output and its base going together. */
export function prunedOut(files: string[], keep: number): string[] {
  const own = files.filter((f) => f !== 'last.txt' && f !== 'base.txt');
  const run = (f: string) => f.replace(/(-base)?\.txt$/, '');
  const runs = [...new Set(own.map(run))].sort();
  const gone = new Set(runs.slice(0, Math.max(0, runs.length - keep)));
  return own.filter((f) => gone.has(run(f)));
}

export const BOT_TABS = ['overview', 'runs', 'script', 'tools', 'memory'] as const;
export type BotTab = typeof BOT_TABS[number];

/**
 * The tabs a bot's home has: a bot with a script has all of them; one with triggers only has its overview, its
 * triggers' runs (T-0343) and its memory (T-0346), as its script and tools are the script's.
 */
export function botTabs(bot: Pick<Bot, 'watch'>): BotTab[] {
  return bot.watch ? [...BOT_TABS] : ['overview', 'runs', 'memory'];
}

/** The tab shown: the one picked when the bot has it, else the overview. */
export function shownTab(bot: Pick<Bot, 'watch'>, picked: string | null | undefined): BotTab {
  return botTabs(bot).includes(picked as BotTab) ? picked as BotTab : 'overview';
}

/**
 * The Runs filter of a bot with triggers only (T-0343): its triggers' turns ended well or not, and the user's questions
 * asked from its home (T-0347), which are neither.
 */
export const TRIGGER_FILTERS = ['all', 'done', 'failed', 'ask'] as const;
export type TriggerFilter = typeof TRIGGER_FILTERS[number];

/** A trigger run: its turn ended well or not, or its precheck skipped it (T-0345), which is neither. */
export function triggerResult(r: Pick<BotRun, 'ok' | 'skipped'>): 'done' | 'failed' | 'skipped' {
  return r.skipped ? 'skipped' : r.ok ? 'done' : 'failed';
}

/** A question is under Ask only; a skipped run (T-0345) under All only. */
export function filterTriggerRuns<T extends Pick<BotRun, 'ok' | 'skipped' | 'ask'>>(runs: readonly T[], f: TriggerFilter): T[] {
  if (f === 'all') return [...runs];
  if (f === 'ask') return runs.filter((r) => r.ask);
  return runs.filter((r) => !r.ask && triggerResult(r) === f);
}

/** How many trigger runs each filter shows. */
export function triggerCounts(runs: readonly Pick<BotRun, 'ok' | 'skipped' | 'ask'>[]): Record<TriggerFilter, number> {
  const n = (f: TriggerFilter) => filterTriggerRuns(runs, f).length;
  return { all: runs.length, done: n('done'), failed: n('failed'), ask: n('ask') };
}

/** How long a trigger's turn took, in ms; 0 for times that cannot be read or run backwards. */
export function turnMs(r: Pick<BotRun, 'at' | 'end'>): number {
  const ms = Date.parse(r.end) - Date.parse(r.at);
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

/** A turn's length for the Runs table: seconds under a minute, then minutes, then hours and minutes. */
export function turnTime(ms: number): string {
  if (ms < 60_000) return runSecs(ms);
  const m = Math.round(ms / 60_000);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** The tasks a trigger's turn made (T-0343): the bot's tasks created while the turn ran, oldest first. */
export function turnTasks<T extends Pick<Task, 'botId' | 'createdAt'>>(r: Pick<BotRun, 'at' | 'end'>, botId: string, tasks: readonly T[]): T[] {
  const from = Date.parse(r.at), to = Date.parse(r.end);
  return tasks.filter((x) => {
    const at = Date.parse(x.createdAt);
    return x.botId === botId && at >= from && at <= to;
  }).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

/** The sidebar's mark beside a bot's dot: a lock while its script changed since approval, a key while a secret has no value, an alert while it fails. */
export function stateMark(st: BotState): 'lock' | 'key' | 'alert' | null {
  return st === 'approval' ? 'lock' : st === 'setup' ? 'key' : st === 'error' ? 'alert' : null;
}

/** The bot's last run for its header (T-0339). `result`: the script's result, or 'done' / 'failed' for a trigger's turn. */
export interface LastRun { at: string; ok: boolean; result: RunResult | 'done' | 'failed' | 'skipped'; exit: number | null; chat: string | null; cli?: string[] }

/**
 * The bot's last run: its script's newest run (`runs`, newest first, once read) when it has a script, else its
 * triggers' newest turn; a question the user asked is not a run of the bot's (T-0347). Null before any.
 */
export function lastRun(bot: Pick<Bot, 'watch' | 'runs'>, runs: readonly Pick<WatchRun, 'at' | 'error' | 'changed' | 'exit' | 'cli'>[] | undefined): LastRun | null {
  if (bot.watch) {
    const r = runs?.[0];
    return r ? { at: r.at, ok: !r.error, result: runResult(r), exit: r.exit, chat: null, ...(r.cli?.length ? { cli: r.cli } : {}) } : null;
  }
  // The bot's last run is its own work: a question the user asked (T-0347) is not it.
  const x = bot.runs?.find((r) => !r.ask);
  // A skipped run is not a failure: its precheck said there was nothing to do.
  return x ? { at: x.at, ok: x.ok || !!x.skipped, result: triggerResult(x), exit: x.skipped?.exit ?? null, chat: x.chat || null } : null;
}

export type RollbackError = 'current' | 'unknown' | 'changed';

/**
 * Whether version `v` may be approved again as the next version: not the one in use, one whose approval was kept,
 * and its folder still hashing to what was approved then (an old folder edited since is not what the user approved).
 */
export function rollbackError(v: number, current: number, approved: Readonly<Record<string, { sha256: string }>>, digest: string | null): RollbackError | null {
  if (v === current) return 'current';
  const kept = approved[String(v)];
  if (!kept) return 'unknown';
  return digest === kept.sha256 ? null : 'changed';
}

/** A file's text as numbered lines for the Script tab's viewer; a final newline is not a line of its own. */
export function numbered(text: string): { n: number; t: string }[] {
  const l = text.replace(/\r\n/g, '\n').split('\n');
  if (l.length > 1 && l.at(-1) === '') l.pop();
  return l.map((t, i) => ({ n: i + 1, t }));
}
