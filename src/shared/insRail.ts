// The right sidebar's icon rail (T-0229): every item of the chat's right sidebar is one button on it, in groups,
// with no menu, sub-tab or overflow inside another. The rail stays when the panel beside it is put away.

/** The rail's groups, top to bottom: what waits for the user, what the user keeps, what runs for the user. */
export const RAIL_GROUPS = [['inbox'], ['memo', 'mark', 'files'], ['script']] as const;

export type InsTab = (typeof RAIL_GROUPS)[number][number];

/** The right sidebar's items, in the rail's order. */
export const INS_TABS: readonly InsTab[] = RAIL_GROUPS.flat();

/** Two presses on one button within this time are a double press (T-0874): what Windows and macOS start with. */
export const TWICE_MS = 500;
/** How long a press that would put Files away waits for a second one, so a double press does not flash it closed. */
export const HOLD_MS = 180;

/**
 * What a press on a rail button does. `shown`: the item on screen, null with the panel put away; `since`: the time since
 * the last press, null when that was on another button. The open item's button puts the panel away (T-0256), and a
 * double press on Files goes to its first screen instead (T-0874): `hold` is a close that waits HOLD_MS for it.
 */
export function railPress(v: InsTab, shown: InsTab | null, since: number | null): 'open' | 'close' | 'hold' | 'first' {
  if (v === 'files' && since !== null && since <= TWICE_MS) return 'first';
  if (v !== shown) return 'open';
  return v === 'files' ? 'hold' : 'close';
}

/** The item asked for, or the inbox when it is not one (an old link, a stale palette entry). */
export function insTabOf(v: string | null | undefined): InsTab {
  return (INS_TABS as readonly string[]).includes(v ?? '') ? v as InsTab : 'inbox';
}
