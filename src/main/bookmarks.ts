// Bookmarked messages (decision 322), in data/bookmarks.jsonl: one record a line, the file written whole on each change
// (it stays small). The rules are in shared/bookmarks.ts; a Worker archived or deleted keeps its bookmarks.
import { readFold, writeLines } from './stateFiles';
import { paths } from './paths';
import { parseBookmark, toggleBookmark, type Bookmark } from '../shared/bookmarks';

let held: Bookmark[] | null = null;

export function bookmarks(): Bookmark[] {
  held ??= readFold<Bookmark>(paths().bookmarks).items.map(parseBookmark).filter((b): b is Bookmark => !!b);
  return held;
}

function save(list: Bookmark[]): Bookmark[] {
  writeLines(paths().bookmarks, list.map((b) => JSON.stringify(b)));
  held = list;
  return list;
}

/** Adds the bookmark, or takes off the one on the same message. */
export function toggleMark(v: unknown): Bookmark[] {
  const b = parseBookmark(v);
  return b ? save(toggleBookmark(bookmarks(), b)) : bookmarks();
}

export function removeMark(id: string): Bookmark[] {
  const list = bookmarks();
  return list.some((b) => b.id === id) ? save(list.filter((b) => b.id !== id)) : list;
}
