// read_files (T-0529, shared/multiRead.ts): reads the files a Worker asks for, inside its own folders only.
import fs from 'node:fs/promises';
import path from 'node:path';
import { joinSections, readAsks, readSection, type ReadAsk } from '../../shared/multiRead';

/** read_files' answer for the tool's input. */
export type ReadFn = (input: unknown) => Promise<string>;
export const noRead: ReadFn = async () => 'Not available.';

const MAX_BYTES = 8 * 1024 * 1024;

const inside = (file: string, root: string) => {
  const rel = path.relative(path.resolve(root), file);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};

/**
 * read_files for a Worker whose working folder is roots[0]: a relative path is read from there, and only files inside
 * the roots are read. The app answers this tool without a permission prompt, so it reads no further than the Worker
 * writes; anything else goes through Read and its prompt.
 */
export function readFilesIn(roots: string[]): ReadFn {
  const one = async (a: ReadAsk) => {
    const file = path.resolve(roots[0], a.path);
    if (!roots.some((r) => inside(file, r))) return `==> ${a.path}: outside your working folder and output folder; use Read for it`;
    try {
      const st = await fs.stat(file);
      if (st.isDirectory()) return `==> ${a.path}: a folder, not a file`;
      if (st.size > MAX_BYTES) return `==> ${a.path}: ${Math.round(st.size / 1024 / 1024)} MB, too large; search it instead`;
      const buf = await fs.readFile(file);
      if (buf.subarray(0, 8000).includes(0)) return `==> ${a.path}: a binary file`;
      return readSection(a.path, buf.toString('utf8'), a);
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
