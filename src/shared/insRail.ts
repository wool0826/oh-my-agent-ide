// The right sidebar's icon rail (T-0229): every item of the chat's right sidebar is one button on it, in groups,
// with no menu, sub-tab or overflow inside another. The rail stays when the panel beside it is put away.

/**
 * The rail's groups, top to bottom: the Dispatcher's work (the results of its tasks, the answers given for the user;
 * chat option C of T-0254; the events are lines in the chat itself since T-0266, the tasks since T-0273), what the
 * user keeps, what runs for the user.
 */
export const RAIL_GROUPS = [['results', 'answers'], ['memo', 'mark', 'files'], ['prompt', 'script', 'auto']] as const;

export type InsTab = (typeof RAIL_GROUPS)[number][number];

/** The right sidebar's items, in the rail's order. */
export const INS_TABS: readonly InsTab[] = RAIL_GROUPS.flat();

/** The item asked for, or the results when it is not one (an old link, a stale palette entry, the inbox before T-0254). */
export function insTabOf(v: string | null | undefined): InsTab {
  return (INS_TABS as readonly string[]).includes(v ?? '') ? v as InsTab : 'results';
}
