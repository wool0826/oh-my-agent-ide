/**
 * The second press of a two-step button (T-0398, UI audit C2): deleting a memo, an automation or a script, merging,
 * rolling a bot back, removing a bot. One ask at a time, the same everywhere: it lapses after SURE_MS (a press long
 * after is a first press again), and Escape or a press anywhere else takes it back (events.ts, keys.ts). Something that cannot be
 * undone and has more to say asks in a dialog instead (confirmAsk).
 */
import { SURE_MS } from '../../shared/popup';

type Ask = { owner: string; live: () => boolean; clear: () => void };
let lapse: ReturnType<typeof setTimeout> | undefined;
let ask: Ask | null = null;

/** Starts an ask of `owner`: `live` says it still shows (code elsewhere may have put it back), `clear` puts its
 *  button back and draws it. A pending ask elsewhere is taken back first. */
export function armSure(owner: string, live: () => boolean, clear: () => void) {
  endSure();
  ask = { owner, live, clear };
  lapse = setTimeout(endSure, SURE_MS);
}

/** Takes the pending ask back. True only when one still showed, so a stale one never eats an Escape. */
export function endSure(): boolean {
  clearTimeout(lapse);
  const a = ask;
  ask = null;
  if (!a?.live()) return false;
  a.clear();
  return true;
}

/** `owner`'s ask was answered (its second press) or put back by its owner: nothing to take back. Another owner's
 *  pending ask is left alone. */
export function settleSure(owner: string) {
  if (ask?.owner !== owner) return;
  clearTimeout(lapse);
  ask = null;
}
