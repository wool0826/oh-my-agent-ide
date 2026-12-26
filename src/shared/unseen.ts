// The count on the inbox bell: the results the user has not had on screen yet (T-0644).

/** A result in the inbox; `ts` is when it came (ISO, so its text sorts by time). */
interface Result { ts: string }

/** The time of the newest result: everything up to it is seen once the inbox was on screen. Never earlier than `was`. */
export function seenUpTo(results: readonly Result[], was: string | null): string {
  return results.reduce((at, x) => (x.ts > at ? x.ts : at), was ?? '');
}

/** How many results came after the one seen last. Without a mark (the first start) none is new. */
export function unseenCount(results: readonly Result[], seen: string | null): number {
  return seen === null ? 0 : results.filter((x) => x.ts > seen).length;
}
