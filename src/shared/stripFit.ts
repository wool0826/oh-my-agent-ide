// How the top strip folds when its row is short (T-0470): in steps, least needed first, so nothing on it is clipped
// or runs into what follows. The window measures how far the row runs past its end at each step; this picks the step.

/**
 * The steps, in order: the chips' words (the usage warning and Away keep their icons), the usage rings after the first
 * {@link RINGS_KEPT} (into the "+N" count), the view tabs' names (icons with tooltips), and last the tabs' place on the
 * main column's line (they start at the strip's start, over the sidebar's empty part of the strip). Step 0 folds
 * nothing.
 */
export const STRIP_STEPS = ['chips', 'rings', 'tabs', 'start'] as const;

/** Rings that stay when the rings fold. */
export const RINGS_KEPT = 2;

/** Room a step needs beyond a fit before it unfolds again, so a width at the edge does not flip it every frame. */
export const UNFOLD_ROOM = 24;

/** Below this many pixels the row counts as inside, so a fractional layout never folds a step. */
const SLACK = 0.5;

/**
 * The step to show: the first whose row fits (`over[i]`, pixels past the end at step i; negative is room left), or the
 * last when none does. A step before the one shown now (`cur`) also needs {@link UNFOLD_ROOM} to spare.
 */
export function stripLevel(cur: number, over: readonly number[]): number {
  const last = STRIP_STEPS.length;
  for (let i = 0; i < Math.min(over.length, last); i++) {
    if (over[i] <= (i < cur ? -UNFOLD_ROOM : SLACK)) return i;
  }
  return last;
}

/** The rings shown and the count after them: the ones switched off, and with the rings folded those past the first. */
export function ringFold(on: number, off: number, folded: boolean): { rings: number; count: number } {
  const rings = folded ? Math.min(on, RINGS_KEPT) : on;
  return { rings, count: off + on - rings };
}
