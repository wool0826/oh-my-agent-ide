/**
 * The lock on a decision card just shown (T-0629): for its first half second it takes no answer, so the second press of
 * a double click or a double Enter never answers a card nobody has read. Pure; ui/decisionLock.ts says what is shown.
 */

export const LOCK_MS = 500;

/** A card in a tray or a view: its decision, whether it is the open one, and whether it is on the step that sends. */
export interface CardSeen { id: string; open: boolean; sends: boolean }

/** The cards a place shows and since when. */
export interface Shown { sig: string; at: number }

/** What is shown, as one text: another card, another open card, a card less (the rest move up) or a send step differs. */
export const cardsSig = (cards: readonly CardSeen[]) => cards.map((c) => `${c.id}${c.open ? '*' : ''}${c.sends ? '^' : ''}`).join(' ');

/** The place after a look at it: the same cards keep their time, any others start it again. Null with no card. */
export function shownSince(was: Shown | null | undefined, sig: string, now: number): Shown | null {
  if (!sig) return null;
  return was?.sig === sig ? was : { sig, at: now };
}

/**
 * Whether a press is too early to answer. `pressAt` is when the press began: one begun before the card was shown was
 * meant for what stood there, however late it ends.
 */
export const answerLocked = (shown: Shown | null | undefined, pressAt: number) => !!shown && pressAt - shown.at < LOCK_MS;
