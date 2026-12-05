// The right sidebar's lists (ui/panes.ts): one column at any width, the selected item opened in place. What is
// selected, where ↑/↓ go, and where the focus goes when an item leaves.

/** The selected item of a list: the current one while it is still there, otherwise `fallback`. */
export function keepPick(ids: string[], cur: string | null, fallback: string | null): string | null {
  return cur && ids.includes(cur) ? cur : fallback;
}

/** The item ↑/↓ (and Home/End) go to in a list of `count` from `at`, stopping at the ends; null for other keys. */
export function listStep(count: number, at: number, key: string): number | null {
  if (!count) return null;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  if (key !== 'ArrowDown' && key !== 'ArrowUp') return null;
  if (at < 0) return 0;
  return Math.min(count - 1, Math.max(0, at + (key === 'ArrowDown' ? 1 : -1)));
}

/**
 * The same for items laid out as a grid (the Files tab's tiles, a grid a task): ← and → step through them in order,
 * ↑ and ↓ go to the nearest item of the row above or below, across the groups. Each box is the item's left and top.
 */
export function gridStep(boxes: { left: number; top: number }[], at: number, key: string): number | null {
  const n = boxes.length;
  if (key === 'ArrowRight' || key === 'ArrowLeft') return listStep(n, at, key === 'ArrowRight' ? 'ArrowDown' : 'ArrowUp');
  if ((key !== 'ArrowDown' && key !== 'ArrowUp') || at < 0 || !n) return listStep(n, at, key);
  const cur = boxes[at], down = key === 'ArrowDown';
  // The row to go to: the nearest top past this one's, in the key's direction.
  let rowTop: number | null = null;
  for (const b of boxes) {
    if (down ? b.top <= cur.top + 1 : b.top >= cur.top - 1) continue;
    if (rowTop === null || (down ? b.top < rowTop : b.top > rowTop)) rowTop = b.top;
  }
  if (rowTop === null) return at;
  let best = at, gap = Infinity;
  boxes.forEach((b, i) => {
    if (Math.abs(b.top - rowTop!) > 1) return;
    const d = Math.abs(b.left - cur.left);
    if (d < gap) { gap = d; best = i; }
  });
  return best;
}

/** The item that takes the focus once `gone` is removed from `keys`: the next one, the one before it at the end. */
export function focusAfter(keys: string[], gone: string): string | null {
  const i = keys.indexOf(gone);
  if (i < 0) return null;
  return keys[i + 1] ?? keys[i - 1] ?? null;
}

export type DayWord = 'today' | 'tomorrow' | 'yesterday' | 'week' | 'date';

/** How a day reads next to `now`, in local time: a word for the days around today, a weekday within a week ahead. */
export function dayWord(at: Date, now: Date): DayWord {
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
  const n = day(at) - day(now);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  return n > 1 && n < 7 ? 'week' : 'date';
}
