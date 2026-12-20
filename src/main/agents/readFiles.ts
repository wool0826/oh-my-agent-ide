// read_files (T-0529, shared/multiRead.ts): reads the files a Worker asks for, inside its own folders only.
import fs from 'node:fs/promises';
import path from 'node:path';
import { joinSections, PATTERN_TIMEOUT_MS, patternTimedOut, readAsks, readSection, searchLines, type ReadAsk } from '../../shared/multiRead';
import { searchApart } from './patternSearch';

/** read_files' answer for the tool's input. */
export type ReadFn = (input: unknown) => Promise<string>;
export const noRead: ReadFn = async () => 'Not available.';

const MAX_BYTES = 2 * 1024 * 1024;

/** Whether a file is the root or under it (a sibling that starts the same is not). */
export const inside = (file: string, root: string) => {
  const rel = path.relative(path.resolve(root), path.resolve(file));
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};
const real = (p: string) => fs.realpath(p).catch(() => path.resolve(p));

/**
 * read_files for a Worker whose working folder is roots[0]: a relative path is read from there, and only files inside
 * the roots are read. The app answers this tool without a permission prompt, so it reads no further than the Worker
 * writes; anything else goes through Read and its prompt. A pattern is searched off the main thread and stopped after
 * `patternMs`.
 */
export function readFilesIn(roots: string[], patternMs = PATTERN_TIMEOUT_MS): ReadFn {
  const realRoots = Promise.all(roots.map(real));
  const outside = (a: ReadAsk) => `==> ${a.path}: outside your working folder and output folder; use Read for it`;
  const one = async (a: ReadAsk) => {
    const file = path.resolve(roots[0], a.path);
    if (!roots.some((r) => inside(file, r))) return outside(a);
    try {
      // A link or junction inside the folders that points out of them is outside too.
      const at = await fs.realpath(file);
      if (!(await realRoots).some((r) => inside(at, r))) return outside(a);
      const h = await fs.open(at, 'r');
      try {
        const st = await h.stat();
        if (st.isDirectory()) return `==> ${a.path}: a folder, not a file`;
        if (!st.isFile()) return `==> ${a.path}: not a regular file`;
        if (st.size > MAX_BYTES) return `==> ${a.path}: ${(st.size / 1024 / 1024).toFixed(1)} MB, too large; search it instead`;
        const buf = await h.readFile();
        if (buf.subarray(0, 8000).includes(0)) return `==> ${a.path}: a binary file`;
        const text = buf.toString('utf8');
        const lines = searchLines(text, a);
        if (!lines) return readSection(a.path, text, a);
        const hits = await searchApart(lines, a.pattern!, !!a.ignoreCase, patternMs);
        return hits ? readSection(a.path, text, a, hits) : patternTimedOut(a.path, a, patternMs);
      } finally { await h.close(); }
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      return `==> ${a.path}: ${code === 'ENOENT' ? 'no such file' : (e as Error).message}`;
    }
  };
  return async (input) => {
    const r = readAsks(input);
    if ('error' in r) return r.error;
    return joinSections(await Promise.all(r.asks.map(async (a) => ({ name: a.path, text: await one(a) }))));
  };
}
