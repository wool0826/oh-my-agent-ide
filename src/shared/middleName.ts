// A file name cut in its middle by the room it has (decision 227, T-0238): the layout cuts its start with an
// ellipsis, and its end and extension stay. This module only says where the end starts; CSS (`.nm`) does the cutting.

/** Characters of the stem kept beside the extension, so names that differ only near the end stay apart. */
const TAIL = 6;

/**
 * `name` as [start, end]: the end is the extension (up to 5 characters after the dot) and the 6 characters before
 * it; a name too short to be worth cutting in the middle is all start.
 */
export function nameParts(name: string): [string, string] {
  const chars = [...name];
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 && name.length - dot <= 6 ? [...name.slice(dot)].length : 0;
  const cut = chars.length - ext - TAIL;
  if (cut < 4) return [name, ''];
  return [chars.slice(0, cut).join(''), chars.slice(cut).join('')];
}
