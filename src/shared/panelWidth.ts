// How wide the left sidebar and the right sidebar are: the width the user dragged to, kept within limits,
// and fitted to the window so the main area between them stays usable.

export type Panel = 'side' | 'ins';

export interface PanelLimits { def: number; min: number; max: number }

/** Defaults match --sidebar-w and --inspector-w in tokens.css. The left one is its panel, beside its rail (RAIL_W). */
export const PANELS: Record<Panel, PanelLimits> = {
  side: { def: 236, min: 200, max: 480 },
  // Below 320 the right sidebar's tabs wrap to two lines. Up to 640: its lists are one column (shared/insPanes.ts),
  // and wider lines get hard to read; on a small window fitWidths caps it.
  ins: { def: 344, min: 320, max: 960 },
};

/** The main area never gets narrower than this while a panel can still give way. */
export const MAIN_MIN = 520;
/** Below this window width the right sidebar is a drawer over the main area, opened from its toolbar button. */
export const DRAWER_BELOW = 1100;
/** Below this window width the left sidebar is folded to its rail (it can still be opened for a while). */
export const RAIL_BELOW = 960;

/** What a window `winW` wide puts away so the main area keeps its room (I1). */
export function narrowLayout(winW: number): { drawer: boolean; rail: boolean } {
  return { drawer: winW < DRAWER_BELOW, rail: winW < RAIL_BELOW };
}
/**
 * The left sidebar's rail (--rail-w in styles.css), shown open or folded (T-0248): as the right one, a 44px panel and
 * its 8px margin. Its panel's width comes on top while it is open.
 */
export const RAIL_W = 52;
/** The right sidebar's icon rail in the chat (--ins-rail-w in styles.css): a 44px panel and its 8px margin. */
export const INS_RAIL_W = 52;
/** One arrow key press; with Shift, four. */
export const KEY_STEP = 16;

export interface Widths { side: number; ins: number }
/**
 * `insMin`: the right sidebar takes no column, put away or shown as a drawer over the main area. `insRail`: the
 * right sidebar's icon rail takes its column, open or not (the chat view).
 */
export interface Layout { winW: number; sideMin: boolean; insMin: boolean; insRail?: boolean }

const railOf = (l: Layout) => l.insRail ? INS_RAIL_W : 0;

const within = (p: Panel, w: number) => Math.round(Math.min(PANELS[p].max, Math.max(PANELS[p].min, w)));

/**
 * Whether a jump may scroll to a card in the right sidebar and flash it (T-0560). A closed sidebar keeps its full
 * width just past the window's right edge, so scrolling to a card in it slides the whole window sideways; a drawer
 * is fixed over the main area and is safe either way.
 */
export function revealInPanel(l: { insMin: boolean; drawer: boolean }): boolean {
  return !l.insMin || l.drawer;
}

/** A stored width, or the default when there is none or it is not a number. */
export function parseWidth(p: Panel, raw: string | null | undefined): number {
  const n = raw == null || raw === '' ? NaN : Number(raw);
  return Number.isFinite(n) ? within(p, n) : PANELS[p].def;
}

/**
 * The widths shown: each kept within its limits, then narrowed (the right one first, never below its minimum)
 * while the main area would be narrower than MAIN_MIN. A collapsed panel keeps its width for when it opens again.
 */
export function fitWidths(w: Widths, l: Layout): Widths {
  let side = within('side', w.side);
  let ins = within('ins', w.ins);
  let over = RAIL_W + (l.sideMin ? 0 : side) + (l.insMin ? 0 : ins) + railOf(l) + MAIN_MIN - l.winW;
  if (over > 0 && !l.insMin) { const cut = Math.min(over, ins - PANELS.ins.min); ins -= cut; over -= cut; }
  if (over > 0 && !l.sideMin) side -= Math.min(over, side - PANELS.side.min);
  return { side, ins };
}

/** The widest panel `p` may be now: its maximum, or what leaves MAIN_MIN beside the other panel as shown. */
export function maxWidth(p: Panel, w: Widths, l: Layout): number {
  const shown = fitWidths(w, l);
  const other = p === 'side' ? (l.insMin ? 0 : shown.ins) : (l.sideMin ? 0 : shown.side);
  return Math.max(PANELS[p].min, Math.min(PANELS[p].max, l.winW - other - RAIL_W - railOf(l) - MAIN_MIN));
}

/** The width a drag or a key asks for, kept between the minimum and maxWidth. */
export function clampWidth(p: Panel, want: number, w: Widths, l: Layout): number {
  return Math.round(Math.min(maxWidth(p, w, l), Math.max(PANELS[p].min, want)));
}

/**
 * The width a key on panel `p`'s handle asks for, or null for other keys. The arrows move the handle:
 * Right widens the left sidebar and narrows the right one. Home and End go to the minimum and the maximum.
 */
export function keyWidth(p: Panel, key: string, shift: boolean, now: number, w: Widths, l: Layout): number | null {
  const step = KEY_STEP * (shift ? 4 : 1);
  const dir = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
  if (dir) return clampWidth(p, now + (p === 'side' ? dir : -dir) * step, w, l);
  if (key === 'Home') return PANELS[p].min;
  if (key === 'End') return maxWidth(p, w, l);
  return null;
}
