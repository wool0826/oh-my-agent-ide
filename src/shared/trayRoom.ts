/**
 * Where a thread under a floating composer scrolls. The decision tray over the composer is a popup over the end of the
 * thread (T-0330, replacing decisions 360 and 375): the thread keeps no room for it and is never scrolled for it, so
 * its coming, folding and going move nothing the reader sees. What it covers is read by folding it to its head.
 */
import { AT_END } from './jump';

/** A thread's scroll box. */
export interface View { scrollHeight: number; scrollTop: number; clientHeight: number }

/** How far the bottom of the view is above the end of the thread. */
export const toEnd = (v: View) => v.scrollHeight - v.scrollTop - v.clientHeight;

/** Whether the thread follows its end: its view ends near the end of its content. */
export const following = (v: View) => toEnd(v) < AT_END;

/** The scroll that shows the very end of the thread, its last message just above the composer (under a tray if one is up). */
export const endTop = (v: Omit<View, 'scrollTop'>) => Math.max(0, v.scrollHeight - v.clientHeight);
