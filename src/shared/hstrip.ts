// A row of attachments that scrolls sideways instead of wrapping into more rows (T-0241): the composer's chips and
// a sent message's images and files keep one line however many there are. This module says which ends have more to
// show, where a wheel turn or a ‹ › button moves the row, and which item an arrow key goes to.

/** A row's scroll box: `left` is scrollLeft, `view` clientWidth, `full` scrollWidth. */
export type Track = { left: number; view: number; full: number };

/** Below this many pixels an end counts as reached, so a fractional scroll never leaves a fade on. */
const SLACK = 1;
/** A ‹ › button moves the row by this share of its width, so the item at the edge stays partly in sight. */
export const STEP = 0.8;

const room = (t: Track) => Math.max(0, t.full - t.view);
const clamp = (n: number, t: Track) => Math.min(room(t), Math.max(0, n));

/** The ends with more items past them: `l` before the first one in sight, `r` after the last. */
export function stripEdges(t: Track): { l: boolean; r: boolean } {
  return { l: t.left > SLACK, r: t.left < room(t) - SLACK };
}

/**
 * Where a wheel turn over the row moves it, or null to leave the turn to the page. A sideways turn (a touchpad's) is
 * the browser's own; an upright one (a mouse wheel) moves the row instead, until the row's end in that direction,
 * after which the page scrolls as before.
 */
export function wheelLeft(t: Track, dx: number, dy: number): number | null {
  if (room(t) <= SLACK || !dy || Math.abs(dx) >= Math.abs(dy)) return null;
  const { l, r } = stripEdges(t);
  if ((dy < 0 && !l) || (dy > 0 && !r)) return null;
  return clamp(t.left + dy, t);
}

/** Where a ‹ (-1) or › (1) button moves the row. */
export function stepLeft(t: Track, dir: -1 | 1): number {
  return clamp(t.left + dir * Math.round(t.view * STEP), t);
}

/** The item an arrow key moves the focus to from item `i` of `n`: it stops at either end, it does not wrap. */
export function arrowItem(i: number, n: number, key: string): number | null {
  const to = key === 'ArrowRight' ? i + 1 : key === 'ArrowLeft' ? i - 1 : key === 'Home' ? 0 : key === 'End' ? n - 1 : null;
  return to === null || to < 0 || to >= n || to === i ? null : to;
}
