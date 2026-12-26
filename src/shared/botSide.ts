// The sidebar's Bots section (T-0317, option A of the T-0316 mock-up): on top of the left sidebar, a row a bot with
// its state, why its script fails, when it runs next, and a card with its runs today; the rail's Bots button.

import type { Bot, BotWait, Decision } from './types';
import type { BotState, PlannedRow } from './bots';
import { runResult, type BotTab, type RunResult } from './botRuns';
import { daysAhead } from './clockText';
import { needsSetup, type WatchRun } from './botWatch';

/** Bot rows the open section shows; the rest are one "N more" row that opens the Bots view. */
export const SIDE_ROWS = 5;

/** States from the one that needs the user most to the quietest: the rows' order and the rail's glyph. */
export const STATE_RANK: readonly BotState[] = ['error', 'approval', 'setup', 'needs', 'limit', 'working', 'waiting', 'idle', 'paused'];

/** The bots in the order the sidebar lists them: trouble first; bots of the same state keep their own order. */
export function sideOrder<T extends { state: BotState }>(xs: readonly T[]): T[] {
  return xs.map((x, i) => ({ x, i })).sort((a, b) => STATE_RANK.indexOf(a.x.state) - STATE_RANK.indexOf(b.x.state) || a.i - b.i).map((e) => e.x);
}

/** The rows shown and how many are left out: all of them while they fit, else the first `max`. */
export function sideRows<T>(xs: readonly T[], max = SIDE_ROWS): { shown: T[]; more: number } {
  return xs.length <= max ? { shown: [...xs], more: 0 } : { shown: xs.slice(0, max), more: xs.length - max };
}

/** The state the rail's Bots button shows: the worst of them, none with no bot. */
export function worstState(states: readonly BotState[]): BotState | null {
  let best: BotState | null = null;
  for (const s of states) if (best === null || STATE_RANK.indexOf(s) < STATE_RANK.indexOf(best)) best = s;
  return best;
}

/**
 * The count on the rail's Bots button: the bots that wait for the user (a failing or changed script, one to set up,
 * a decision). Red while a script is in trouble, orange while only decisions and setup wait; none at zero.
 */
export function botsBadge(states: readonly BotState[], pausedNeeds = 0): { n: number; tone: 'err' | 'ask' } | null {
  const trouble = states.filter((s) => s === 'error' || s === 'approval').length;
  // `pausedNeeds`: paused bots with a decision open; the pause does not answer it (T-0321).
  const n = trouble + states.filter((s) => s === 'needs' || s === 'setup').length + pausedNeeds;
  return n ? { n, tone: trouble ? 'err' : 'ask' } : null;
}

/**
 * The Bot Home tab a sidebar row opens: the runs of a failing script, the script that changed, the tools while a
 * secret has no value (T-0343) or a program is missing (T-0647), else the overview.
 */
export function landingTab(state: BotState, bot: Pick<Bot, 'watch'>): BotTab {
  if (!bot.watch) return 'overview';
  return state === 'error' ? 'runs' : state === 'approval' ? 'script' : state === 'setup' ? 'tools' : 'overview';
}

/** The script's own next run, by its interval; none while the bot is paused, the script is blocked or it needs setting up. */
function scriptRun(bot: Pick<Bot, 'paused' | 'watch'>): string | null {
  const w = bot.watch;
  return w && !bot.paused && !w.blocked && !needsSetup(w) && w.nextRunAt && Number.isFinite(Date.parse(w.nextRunAt)) ? w.nextRunAt : null;
}

/** A row of the overview's Planned: a schedule's next run, or (`auto` null) the script's, which runs every `every` minutes. */
export type PlanRow = { at: string } & ({ auto: PlannedRow['auto'] } | { auto: null; every: number });

/** What Planned lists (T-0647): the schedules' next runs with the script's among them, soonest first. */
export function planRows(bot: Pick<Bot, 'paused' | 'watch'>, planned: readonly PlannedRow[]): PlanRow[] {
  const at = scriptRun(bot);
  const every = bot.watch?.every;
  const own: PlanRow[] = at && every ? [{ auto: null, at, every }] : [];
  return [...own, ...planned].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/**
 * When the bot runs next: its script's next run or its first planned trigger, whichever comes first; none while paused,
 * and not the script's while it is blocked or needs setting up.
 */
export function nextRun(bot: Pick<Bot, 'paused' | 'watch'>, planned: readonly Pick<PlannedRow, 'at'>[]): string | null {
  if (bot.paused) return null;
  const at = [scriptRun(bot), ...planned.map((p) => p.at)]
    .filter((x): x is string => !!x && Number.isFinite(Date.parse(x)));
  return at.length ? at.reduce((a, b) => (Date.parse(b) < Date.parse(a) ? b : a)) : null;
}

/** Minutes until a time within the next hour (the row says "7m"; 0, a time passed, says "Now"), else null and the row shows the clock time. */
export function minutesUntil(at: string, now: number): number | null {
  const m = Math.ceil((Date.parse(at) - now) / 60_000);
  return Number.isFinite(m) && m < 60 ? Math.max(0, m) : null;
}

/** Within these minutes of its next run a folded bot's dot is "soon", then "now" (T-0408). */
export const DOT_SOON_MIN = 60;
export const DOT_NOW_MIN = 5;

/**
 * What a folded bot's dot shows (T-0408): `run` while the bot works (it pulses), `err` while its script keeps failing,
 * `user` while it waits for the user (a decision, a changed script, a secret or program missing), `held` while a limit holds its run,
 * `off` while paused; else how near its next run is: `now`, `soon` or `far` (also with no run planned).
 */
export type DotStage = 'run' | 'err' | 'user' | 'held' | 'off' | 'now' | 'soon' | 'far';

export function dotStage(state: BotState, next: string | null, now: number): DotStage {
  switch (state) {
    case 'paused': return 'off';
    case 'working': return 'run';
    case 'error': return 'err';
    case 'approval': case 'setup': case 'needs': return 'user';
    case 'limit': return 'held';
  }
  const ms = next ? Date.parse(next) - now : NaN;
  if (!Number.isFinite(ms)) return 'far';
  return ms <= DOT_NOW_MIN * 60_000 ? 'now' : ms <= DOT_SOON_MIN * 60_000 ? 'soon' : 'far';
}

/** The time left until a run, for its tip: "Now" once due, minutes within the hour, hours and minutes within a day, else days and hours. */
export type TimeLeft = { k: 'now' } | { k: 'm'; m: number } | { k: 'h'; h: number; m: number } | { k: 'd'; d: number; h: number };

export function timeLeft(at: string, now: number): TimeLeft | null {
  const ms = Date.parse(at) - now;
  if (!Number.isFinite(ms)) return null;
  const min = Math.ceil(ms / 60_000);
  if (min <= 0) return { k: 'now' };
  if (min < 60) return { k: 'm', m: min };
  if (min < 24 * 60) return { k: 'h', h: Math.floor(min / 60), m: min % 60 };
  const h = Math.floor(min / 60);
  return { k: 'd', d: Math.floor(h / 24), h: h % 24 };
}

/** The bot's run waits for a usage limit to reset or an account to be switched on (T-0339): until when, or null when it does not wait. */
export function limitWait(botId: string, wait: BotWait | null | undefined): { until: string | null; off: boolean } | null {
  return wait?.bots.includes(botId) ? { until: wait.until, off: wait.off } : null;
}

/**
 * Today's runs of a script and the changes among them, from its newest runs (newest first). `more`: every run read is
 * from today, so there may be more than read.
 */
export function runsToday(runs: readonly Pick<WatchRun, 'at' | 'changed' | 'error'>[], now: number, read: number, timeZone?: string): { runs: number; changes: number; more: boolean } {
  const mine = runs.filter((r) => daysAhead(Date.parse(r.at), { locale: 'en-US', timeZone, now }) === 0);
  return { runs: mine.length, changes: mine.filter((r) => r.changed && !r.error).length, more: mine.length > 0 && mine.length >= read };
}

/** Why a failing script fails: its newest run's error and the runs failed in a row; none while it runs well. */
export function failReason(runs: readonly Pick<WatchRun, 'error' | 'changed'>[] | undefined, fails: number | undefined): { result: RunResult; times: number } | null {
  const last = runs?.[0];
  if (!last?.error) return null;
  return { result: runResult(last), times: Math.max(1, fails ?? 1) };
}

/** How long the error band's line from a failing script's error output may be (T-0342). */
export const FAIL_LINE_MAX = 120;

/**
 * What a failing script said last (T-0342), for the error band over Bot Home: the last line of its error output that
 * has text, cut at `max`; '' when it said nothing.
 */
export function failLine(stderr: string | undefined, max = FAIL_LINE_MAX): string {
  const line = (stderr ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop() ?? '';
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/**
 * How many bots the sidebar's Bots section lists (T-0342): every one while the Bots view is on screen, where its own
 * list goes and the "N more" row would open the view already open; else SIDE_ROWS.
 */
export function sideCap(botsView: boolean): number {
  return botsView ? Infinity : SIDE_ROWS;
}

/** A new bot a builder proposed (T-0341): its card's id, the name and repository, and the version to approve. */
export interface DraftRow { id: string; name: string; repo: string; version: number }

/**
 * The drafts the sidebar lists under the bots: proposals of a new bot still waiting for an answer, oldest first. A
 * change to a bot that exists is in that bot's Needs your decision instead.
 */
export function draftRows(decisions: readonly Pick<Decision, 'id' | 'status' | 'source' | 'bot'>[]): DraftRow[] {
  return decisions
    .filter((d) => d.status === 'pending' && d.source === 'bot' && d.bot && !d.bot.botId)
    .map((d) => ({ id: d.id, name: d.bot!.name, repo: d.bot!.repo, version: d.bot!.version }));
}
