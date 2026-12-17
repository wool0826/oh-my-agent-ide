/**
 * The second press of a two-step button (T-0398, UI audit C2): deleting a memo, an automation or a script, merging,
 * rolling a bot back, removing a bot. One ask at a time, the same everywhere: it lapses after SURE_MS (a press long
 * after is a first press again), and Escape or a press anywhere else takes it back (app.ts). Something that cannot be
 * undone and has more to say asks in a dialog instead (confirmAsk).
 */
import { SURE_MS } from '../../shared/popup';

let lapse: ReturnType<typeof setTimeout> | undefined;
let undo: (() => void) | null = null;

/** Starts an ask: `clear` puts its button back (and draws it). A pending ask elsewhere is taken back first. */
export function armSure(clear: () => void) {
  endSure();
  undo = clear;
  lapse = setTimeout(endSure, SURE_MS);
}

/** Takes the pending ask back, if there is one. True when there was. */
export function endSure(): boolean {
  clearTimeout(lapse);
  const u = undo;
  undo = null;
  u?.();
  return !!u;
}

/** The ask was answered (its second press) or its owner put it back itself: nothing to take back. */
export function settleSure() {
  clearTimeout(lapse);
  undo = null;
}
