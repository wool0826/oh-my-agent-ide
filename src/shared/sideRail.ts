// The left sidebar's table of contents (T-0248, option B of T-0246): a rail with one button a section, always the same
// eight in four groups, beside a panel that lists every section with something in it (T-0388). Bots are on top of both (T-0317). A button jumps to its section; while the panel
// scrolls, the section at its top is the one the rail marks.

export type SideSec = 'bots' | 'dec' | 'run' | 'pr' | 'queue' | 'err' | 'done' | 'arch';

/** The rail's buttons, top to bottom, in groups split by a line: the bots, what waits for the user, the work, the history. */
export const SIDE_RAIL: SideSec[][] = [['bots'], ['dec'], ['run', 'pr', 'queue', 'err'], ['done', 'arch']];

/**
 * The state glyph (the `g-*` symbol and its `k-*` colour) each button shows, as the rows of its section do. Bots show
 * the bot, in the colour of the worst bot's state (shared/botSide.ts worstState).
 */
export const SIDE_GLYPH: Record<SideSec, 'bot' | 'ask' | 'run' | 'pr' | 'wait' | 'err' | 'done' | 'arch'> = {
  bots: 'bot', dec: 'ask', run: 'run', pr: 'pr', queue: 'wait', err: 'err', done: 'done', arch: 'arch',
};

/**
 * The count on a button: none at zero; orange where the user is waited for, red for errors, grey for the rest.
 * A button with nothing in its section is dimmed instead (`zero`). The Bots button counts and colours its own
 * (shared/botSide.ts botsBadge).
 */
export function railBadge(sec: SideSec, n: number): 'ask' | 'err' | 'plain' | null {
  if (n <= 0) return null;
  return sec === 'dec' ? 'ask' : sec === 'err' ? 'err' : 'plain';
}

/** How many idle Workers the panel lists before its show-all row (T-0413). */
export const IDLE_SHOWN = 5;

/**
 * The idle Workers the panel lists under Running (T-0413): idle, not archived, and on no other row of the panel
 * (`listed`: a PR, a queued task, a stop by an error), the one active last first.
 */
export function idleWorkers<W extends { id: string; status: string; lastActiveAt: string }>(ws: readonly W[], listed: ReadonlySet<string>): W[] {
  const at = (w: W) => Date.parse(w.lastActiveAt) || 0;
  return ws.filter((w) => w.status === 'idle' && !listed.has(w.id)).sort((a, b) => at(b) - at(a) || a.id.localeCompare(b.id));
}

/** The idle rows drawn: the first IDLE_SHOWN, and the selected Worker after them when it is further down, so its ring stays. */
export function idleShown<W extends { id: string }>(idle: readonly W[], sel: string | null): W[] {
  const top = idle.slice(0, IDLE_SHOWN);
  const picked = sel && !top.some((w) => w.id === sel) ? idle.find((w) => w.id === sel) : undefined;
  return picked ? [...top, picked] : top;
}

/**
 * Whether the panel shows a section (T-0388, changes 334): only with something in it, heading and all. Bots always,
 * for New bot in their heading. A heading control of its own (`ctl`, the PRs' merge button) keeps one too. The rail's
 * button of a section not shown stays in its place, dimmed, and goes nowhere.
 */
export function secShown(sec: SideSec, n: number, ctl = false): boolean {
  return sec === 'bots' || n > 0 || ctl;
}

/** How far below the panel's top edge a section's heading still counts as reached, in px. */
export const REACH = 24;

/**
 * The section the rail marks: the last one whose top has reached the panel's top (plus REACH), or the last one of all
 * when the panel is scrolled to its end (a short last section never reaches the top). `tops` are offsets from the
 * panel's content top, in order.
 */
export function sectionAt(tops: { sec: SideSec; top: number }[], scrollTop: number, atEnd: boolean): SideSec {
  if (!tops.length) return SIDE_RAIL[0][0];
  if (atEnd) return tops[tops.length - 1].sec;
  let sec = tops[0].sec;
  for (const t of tops) if (t.top <= scrollTop + REACH) sec = t.sec;
  return sec;
}
