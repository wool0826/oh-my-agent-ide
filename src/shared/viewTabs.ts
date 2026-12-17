// What a press on a view tab and on a list row shows (T-0369), and when the tabs are icons (T-0396).

/**
 * The screen a view tab leads to. The Worker tab pressed again in the Worker view goes back to the Worker list, from
 * a Worker's conversation too; any other press only shows its view.
 */
export function viewTabTarget<V extends string>(now: { view: string; wOpen: boolean }, v: V): { view: V; wOpen?: false } {
  return v === 'worker' && now.view === 'worker' && now.wOpen ? { view: v, wOpen: false } : { view: v };
}

/**
 * The list rows whose item shows in the right sidebar while the list stays: a repository, a memory file, the add
 * repository form and a waiting task. A folded right sidebar opens for them; an open one stays as it is.
 */
const SHOWN_RIGHT = new Set(['repo-select', 'repo-add-open', 'mem-select', 'open-queued']);

export const showsInRightSidebar = (action: string) => SHOWN_RIGHT.has(action);

// The tabs show their names while they all fit, and turn into icons with tooltips when they do not (T-0396, audit L1):
// in a narrow window, and also wider, when the open sidebar, the Away pill or the usage rings leave the tabs too little
// of the strip. The window measures the tabs with their names shown; tabIcons says whether that fits.

/** A tab's box as the window lays it out with its name shown. */
export type TabBox = { top: number; right: number };

/** Below this many pixels a tab counts as inside, so a fractional layout never flips the tabs. */
const SLACK = 0.5;

/**
 * Icons when the window is narrow, or when a tab with its name runs past the row's right edge (`right`) or wraps
 * onto a second line under the first tab.
 */
export function tabIcons(narrow: boolean, right: number, tabs: TabBox[]): boolean {
  if (narrow) return true;
  const top = tabs[0]?.top ?? 0;
  return tabs.some((b) => b.right > right + SLACK || b.top > top + SLACK);
}
