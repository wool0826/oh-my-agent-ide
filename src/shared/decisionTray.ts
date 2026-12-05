// The tray of decisions over a composer (T-0254, option C): the cards it holds, how it opens and folds, and the
// place of the selected card for its pager. The window only draws what these say.
import type { Decision } from './types';

/** closed: empty and out of the layout; open: grown to its cards; closing: folding down with its last cards. */
export type TrayPhase = 'closed' | 'open' | 'closing';
/** items: there are cards to show; empty: there are none any more; end: the fold has finished. */
export type TrayEvent = 'items' | 'empty' | 'end';

/** The next phase. Cards that come back while it folds open it again; the end of a fold only closes a folding tray. */
export function trayPhase(p: TrayPhase, e: TrayEvent): TrayPhase {
  if (e === 'items') return 'open';
  if (e === 'empty') return p === 'closed' ? 'closed' : 'closing';
  return p === 'closing' ? 'closed' : p;
}

/** The Dispatcher's tray: every decision still waiting, in the order they came (the inbox order). */
export const chatTrayDecisions = (decisions: Decision[]): Decision[] => decisions.filter((d) => d.status === 'pending');

/** Where the selected card is among the tray's, as `at` of `n` (1-based); null when there is nothing to page through. */
export function trayPager(ids: string[], sel: string | null): { at: number; n: number } | null {
  if (ids.length < 2) return null;
  const i = sel ? ids.indexOf(sel) : -1;
  return { at: i < 0 ? 1 : i + 1, n: ids.length };
}

/**
 * The tray's height as its handle set it (T-0258, option A): h null is the height of its cards (up to its cap), a
 * number is that height; fold leaves its head alone. Kept across windows, the same for both composers.
 */
export interface TraySize { h: number | null; fold: boolean }
/** The lowest height a dragged tray keeps, and how much of the conversation it always leaves above it. */
export const TRAY_MIN = 96;
export const TRAY_KEEP = 132;
/** An arrow key moves the handle this far; a drag this far under the lowest height folds the tray. */
export const TRAY_STEP = 16;
export const TRAY_FOLD_UNDER = 28;
/** The room a sized card spreads between its parts, at most, over its own gaps. */
export const TRAY_GAP_MAX = 16;

/** The highest a tray may be in a column `col` high. */
export const trayMax = (col: number): number => Math.max(TRAY_MIN, Math.round(col - TRAY_KEEP));

/** The size a drag gives: `raw` is the height the pointer asks for; far enough under the lowest it folds. */
export function trayDrag(raw: number, max: number): TraySize {
  if (raw < TRAY_MIN - TRAY_FOLD_UNDER) return { h: TRAY_MIN, fold: true };
  return { h: Math.round(Math.max(TRAY_MIN, Math.min(max, raw))), fold: false };
}

/**
 * The size a key on the handle gives, from the height `now` it has: arrows step (down past the lowest folds, up opens
 * a folded one at the lowest), Home and End go to the ends, Enter folds or opens. null: the key does nothing here.
 */
export function trayKey(s: TraySize, key: string, now: number, max: number): TraySize | null {
  switch (key) {
    case 'ArrowUp': return s.fold ? { h: TRAY_MIN, fold: false } : { h: Math.min(max, Math.max(TRAY_MIN, now + TRAY_STEP)), fold: false };
    case 'ArrowDown': return s.fold ? s : now - TRAY_STEP < TRAY_MIN ? { h: s.h, fold: true } : { h: Math.min(max, now - TRAY_STEP), fold: false };
    case 'Home': return { h: TRAY_MIN, fold: false };
    case 'End': return { h: max, fold: false };
    case 'Enter': return { h: s.h, fold: !s.fold };
    default: return null;
  }
}

/** A stored size read back; anything else is the default (the height of its cards, open). */
export function traySizeOf(raw: unknown): TraySize {
  const o = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const h = typeof o.h === 'number' && Number.isFinite(o.h) && o.h >= TRAY_MIN ? Math.round(o.h) : null;
  return { h, fold: o.fold === true };
}

/**
 * The gap a sized card has between its parts: what is left over the card's own height spread over its `gaps`, from
 * its usual gap `base` up to TRAY_GAP_MAX; with nothing left over it keeps `base`.
 */
export function trayGap(spare: number, gaps: number, base: number): number {
  if (spare <= 0 || gaps <= 0) return base;
  return Math.max(base, Math.min(TRAY_GAP_MAX, base + Math.floor(spare / gaps)));
}
