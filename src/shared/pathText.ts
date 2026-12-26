// How a folder path is shown, and how one inside it is written.

/** The separator a path is written with. */
const sepOf = (p: string) => (p.includes('\\') && !p.includes('/') ? '\\' : '/');

/** A folder or file inside `dir`, with the separator `dir` is written with. */
export const inFolder = (dir: string, name: string) => `${dir.replace(/[\\/]+$/, '')}${sepOf(dir)}${name}`;

/** A path shortened in the middle: its first folders and its last ones, so where it starts and ends both show. */
export function midPath(p: string, head = 2, tail = 2) {
  const sep = sepOf(p);
  const lead = p.startsWith(sep + sep) ? sep + sep : p.startsWith(sep) ? sep : '';
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts.length > head + tail + 1 ? `${lead}${[...parts.slice(0, head), '…', ...parts.slice(-tail)].join(sep)}` : p;
}
