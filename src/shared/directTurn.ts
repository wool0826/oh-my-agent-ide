// A Worker's turn the user started by writing to it themselves (T-0219, item 3 of the 9-item plan). The user is
// talking with that Worker, so the Dispatcher stays out: the message is not passed on, and the end of the turn does
// not start an automatic Dispatcher turn. The Dispatcher keeps one line per Worker that wakes nothing. A failure, a
// Worker's own request (tell_dispatcher) and a message the user sent with "forward to the Dispatcher" go as before.

/** Whether the Worker's next turn end is the user's own, after a message from `from`. */
export function directAfter(o: { from: 'user' | 'dispatcher'; forward: boolean; busy: boolean; already: boolean }): boolean {
  // The Dispatcher writing, or the user asking for it, puts the Dispatcher back in.
  if (o.from === 'dispatcher' || o.forward) return false;
  // Into a turn already going on, it does not change whose turn that is.
  return o.busy ? o.already : true;
}

/** The start of a Worker's line for the Dispatcher: one per Worker, the latest replacing the one before. */
export const directPrefix = (worker: string) => `The user worked with ${worker} directly:`;

/** The line for the Dispatcher about a turn the user had with a Worker; `news` is what happened (task, outcome). */
export const directNote = (worker: string, news: string) => `${directPrefix(worker)} ${news}`;

/** The pending updates with `line` in place of any earlier line that starts with `prefix`. */
export function replaceNote(updates: string[], prefix: string, line: string): string[] {
  return [...updates.filter((u) => !u.startsWith(prefix)), line];
}
