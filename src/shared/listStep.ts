// Moving through a list with the keyboard (T-0398, UI audit C4/C5): every menu, popover list and suggestion list goes
// round at its ends, and a menu also answers Home and End.

/**
 * The row after `key` in a list of `count` rows where row `i` is current (-1: none yet), or null when the key does not
 * move. Down and Up go round at the ends; from no row, Down takes the first and Up the last. Home and End only when
 * `ends` is set: a list typed into (the palette, the composer) leaves them to the text.
 */
export function listStep(i: number, key: string, count: number, ends = true): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowDown': return i < 0 ? 0 : (i + 1) % count;
    case 'ArrowUp': return i < 0 ? count - 1 : (i - 1 + count) % count;
    case 'Home': return ends ? 0 : null;
    case 'End': return ends ? count - 1 : null;
    default: return null;
  }
}
