// How close the rows of a composer's "/" list are to what was typed (T-0773): commands and skills by one rule, the closest
// first, so the row chosen at first is the one meant.
import { norm, wordRank } from './palette';

/** Whether the letters of `q` are in `name` in their order, with others between them. */
function inOrder(name: string, q: string): boolean {
  let i = 0;
  for (const c of name) if (c === q[i]) i++;
  return i === q.length;
}

/**
 * How close a name is to the query, lower is closer; null when it does not match. 0 the name itself, 1 it starts with
 * it, 2 a word in it does, 3 it has it, 4 it has its letters in order, 5 only the description has it.
 */
export function closeness(name: string, description: string, query: string): number | null {
  const n = norm(name), q = norm(query);
  if (n === q) return 0;
  const r = wordRank(n, '', q);
  if (r !== null) return r + 1;
  if (inOrder(n, q)) return 4;
  return norm(description).includes(q) ? 5 : null;
}

/**
 * The rows that match, the closest first with its whole group: the groups by their closest row, the rows in each by
 * their own. Equal ones keep the order given; nothing typed keeps all of it.
 */
export function closestFirst<T>(list: readonly T[], query: string, of: (x: T) => { group: string; name: string; description?: string }): T[] {
  if (!query) return [...list];
  const groups = new Map<string, { best: number; rows: { x: T; rank: number }[] }>();
  for (const x of list) {
    const { group, name, description = '' } = of(x);
    const rank = closeness(name, description, query);
    if (rank === null) continue;
    const g = groups.get(group) ?? { best: rank, rows: [] };
    g.best = Math.min(g.best, rank);
    g.rows.push({ x, rank });
    groups.set(group, g);
  }
  return [...groups.values()]
    .sort((a, b) => a.best - b.best)
    .flatMap((g) => g.rows.sort((a, b) => a.rank - b.rank).map((r) => r.x));
}
