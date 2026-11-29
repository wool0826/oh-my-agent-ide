/**
 * The "jump to latest" button of a chat thread (T-0189). A thread follows its end while the reader is there; scrolled
 * up, new items stay below and the button counts them until the reader is back at the end. Being scrolled up with
 * nothing new shows nothing.
 */

/** How close to the end (px) a thread still counts as at its end, and so follows new items. */
export const AT_END = 80;

export interface Box { scrollHeight: number; scrollTop: number; clientHeight: number }

export const atEnd = (b: Box) => b.scrollHeight - b.scrollTop - b.clientHeight < AT_END;

/** What came in below the reader in one thread: `who` is the conversation it is showing (a Worker can change in place). */
export interface Unread { who: string; n: number }

/**
 * After a draw: `added` items came in at the end, and `follow` says the thread went to its end with them (the reader was
 * there, or sent something). Another conversation in the same place starts from nothing.
 */
export function afterDraw(prev: Unread | undefined, who: string, added: number, follow: boolean): Unread {
  if (follow || !prev || prev.who !== who) return { who, n: 0 };
  return { who, n: prev.n + Math.max(0, added) };
}

/** After the reader scrolls: back at the end, nothing is left to jump to. */
export function afterScroll(u: Unread, end: boolean): Unread {
  return end && u.n ? { ...u, n: 0 } : u;
}

/** The count on the button. */
export const badge = (n: number) => (n > 99 ? '99+' : String(n));
