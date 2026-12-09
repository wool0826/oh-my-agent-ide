/**
 * The decision tray floats over the end of its thread (T-0312): the thread keeps its height, and a space as high as
 * the tray is kept under its last message so that message can be scrolled up above the tray. The tray coming, growing,
 * folding or going moves nothing the reader sees; only something new at the end takes a following thread to its very
 * end, the last message above the tray.
 */
import { AT_END } from './jump';

/** A thread's scroll box, the space under its content kept for the tray (`room`) and the tray's own height now. */
export interface View { scrollHeight: number; scrollTop: number; clientHeight: number; room: number; tray: number }

/** How far the bottom of the view is above the end of the content; below zero it reaches into the tray's space. */
export const toEnd = (v: View) => v.scrollHeight - v.room - v.scrollTop - v.clientHeight;

/** Whether the thread follows its end: its view ends near the end of its content, or inside the tray's space. */
export const following = (v: View) => toEnd(v) < AT_END;

/**
 * The space to keep for a tray `trayH` high: that much, or more while the view still reaches into the space a taller
 * tray left, so a tray that folds or goes does not pull the conversation down. Scrolling up gives the extra back.
 */
export function roomFor(trayH: number, v: View): number {
  return Math.max(0, Math.round(trayH), Math.min(v.room, Math.ceil(-toEnd(v))));
}

/**
 * Where a following thread scrolls after its content or the composer under it changed: `before` is the view then,
 * `after` the new sizes. Something new at the end (`added`) goes to the end, the last message just above the tray
 * (room kept past a tray that folded or went is left below); otherwise the view keeps its place against the end of
 * the content, as deep in the tray's space as it was.
 */
export function followTop(before: View, after: Omit<View, 'scrollTop'>, added: boolean): number {
  const end = Math.max(0, after.scrollHeight - after.clientHeight);
  if (added) return Math.max(0, end - Math.max(0, after.room - after.tray));
  const into = Math.min(after.room, Math.max(0, -toEnd(before)));
  return Math.max(0, Math.min(end, end - after.room + into));
}
