// Proof that a call came from the user's own press in the app window (T-0580). Only the window's IPC (ipc/handle.ts
// handleUser) makes one, after checking who sent the call; what must never be done by a board tool, a Worker, an
// automation, a bot, a Telegram message or away mode asks for one and checks it (isUserPress). An object that only
// looks like one is refused: they are known by identity, not by shape.

export interface UserPress { readonly at: number }

const made = new WeakSet<object>();

/** For ipc/handle.ts only (test/userPress.test.ts checks that nothing else names it). */
export function mintPress(): UserPress {
  const p = Object.freeze({ at: Date.now() });
  made.add(p);
  return p;
}

export function isUserPress(p: unknown): p is UserPress {
  return typeof p === 'object' && p !== null && made.has(p);
}

/** Throws unless `p` was made for a call from the window. */
export function needPress(p: unknown): asserts p is UserPress {
  if (!isUserPress(p)) throw new Error('Only the user can do this, in the app window.');
}
