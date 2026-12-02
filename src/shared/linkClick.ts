// What one press of the mouse did to the selection, and so what the press was: a click (a link under it opens) or a
// drag that selected words (they are copied, as in a terminal, and nothing opens). The window reads the selection
// at the press and when the button is let go and hands both here; this module only compares them.

/** The selection at one moment: its words and where it starts and ends, as an opaque string to compare. */
export interface SelectionMark { text: string; at: string }

/** A press of the mouse: where it started and what was selected then. */
export interface Press extends SelectionMark { x: number; y: number }

/** A hand that slips this far (px) while pressing still made a click. */
export const DRAG_PX = 4;

/** The press left other words selected than it found, and some are selected now. */
export function selectionChanged(press: SelectionMark | null, now: SelectionMark): boolean {
  if (!now.text.trim()) return false;
  return !press || press.text !== now.text || press.at !== now.at;
}

/**
 * Words selected in a conversation are copied when the button is let go, but only words this press selected:
 * a selection left from before is not copied again by a click elsewhere.
 */
export function copiesSelection(press: SelectionMark | null, now: SelectionMark): boolean {
  return selectionChanged(press, now);
}

/**
 * A click on a link opens it unless the press was a drag that selected words: the pointer moved further than a slip
 * and the selection is another one than before. Words selected earlier, anywhere, never stop a link from opening.
 * With no press known (the keyboard, a click made by code) it opens.
 */
export function opensLink(press: Press | null, up: SelectionMark & { x: number; y: number }): boolean {
  if (!press) return true;
  const far = Math.hypot(up.x - press.x, up.y - press.y) > DRAG_PX;
  return !(far && selectionChanged(press, up));
}
