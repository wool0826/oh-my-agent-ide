// The left sidebar's table of contents (T-0248, option B of T-0246): a rail with one button a section, always the same
// ten in four groups, beside a panel that lists every section with something in it (T-0388). Bots are on top of both
// (T-0317). A button jumps to its section. The ring marks the screen that is open, so only a button that opens one
// carries it (T-0646): where the panel is scrolled to is not marked.

export type SideSec = 'bots' | 'dec' | 'loop' | 'run' | 'pr' | 'merge' | 'queue' | 'err' | 'done' | 'arch';

/** The rail's buttons, top to bottom, in groups split by a line: the bots, what waits for the user, the work, then Today and the archive. */
export const SIDE_RAIL: SideSec[][] = [['bots'], ['dec'], ['loop', 'run', 'pr', 'merge', 'queue', 'err'], ['done', 'arch']];

/**
 * The state glyph (the `g-*` symbol and its `k-*` colour) each button shows, as the rows of its section do. Bots show
 * the bot, in the colour of the worst bot's state (shared/botSide.ts worstState), and loops their arrows in the colour
 * of the one that needs the user most (shared/loopCard.ts loopsRail). The merge queue's are its own (shared/mergeSide.ts).
 */
export const SIDE_GLYPH: Record<SideSec, 'bot' | 'ask' | 'loop' | 'run' | 'pr' | 'merge' | 'wait' | 'err' | 'done' | 'arch'> = {
  bots: 'bot', dec: 'ask', loop: 'loop', run: 'run', pr: 'pr', merge: 'merge', queue: 'wait', err: 'err', done: 'done', arch: 'arch',
};

/**
 * The count on a button: none at zero; orange where the user is waited for, red for errors, grey for the rest.
 * A button with nothing in its section is dimmed instead (`zero`). The Bots button counts and colours its own
 * (shared/botSide.ts botsBadge); the loops' number is the round of the one under way (shared/loopCard.ts loopsRail), the
 * merge queue's its line or what left it (shared/mergeSide.ts mergeRail).
 */
export function railBadge(sec: SideSec, n: number): 'ask' | 'err' | 'plain' | null {
  if (n <= 0) return null;
  return sec === 'dec' ? 'ask' : sec === 'err' ? 'err' : 'plain';
}

/**
 * Whether the panel shows a section (T-0388, changes 334): only with something in it, heading and all. Bots always,
 * for New bot in their heading, and Today (T-0444), the row that opens its view. A heading control of its own (`ctl`,
 * the PRs' merge button) keeps one too. The rail's button of a section not shown stays in its place, dimmed, and goes nowhere.
 */
export function secShown(sec: SideSec, n: number, ctl = false): boolean {
  return sec === 'bots' || sec === 'done' || n > 0 || ctl;
}

/** The rail's buttons that open a view rather than scroll to a section: Today opens its digest (T-0444). Only these can be ringed, while their view is open. */
export const railOpensView = (sec: SideSec) => sec === 'done';
