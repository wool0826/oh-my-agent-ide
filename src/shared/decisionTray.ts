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
