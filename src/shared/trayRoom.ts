/**
 * Where a thread under a floating composer scrolls. The decision tray over the composer is a popup over the end of the
 * thread (T-0330); the thread keeps room under its end as high as the tray reaches (T-0353), so a thread that follows
 * its end shows its last message just above the tray and stays at its end as the tray comes and goes.
 */

/** How close to its end (px) a thread still counts as at its end, and so follows new items. */
export const AT_END = 80;
/** The same in the dock's small panels, where 80px would be most of what shows. */
export const AT_END_DOCK = 24;

/** A thread's scroll box. */
export interface View { scrollHeight: number; scrollTop: number; clientHeight: number }

/** How far the bottom of the view is above the end of the thread. */
export const toEnd = (v: View) => v.scrollHeight - v.scrollTop - v.clientHeight;

/** Whether the thread follows its end: its view ends within `near` of the end of its content. */
export const following = (v: View, near = AT_END) => toEnd(v) < near;

/** The scroll that shows the very end of the thread, its last message just above the composer (or the tray if one is up). */
export const endTop = (v: Omit<View, 'scrollTop'>) => Math.max(0, v.scrollHeight - v.clientHeight);
