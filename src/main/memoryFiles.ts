// The memory folder's files on disk: where it is, which files it holds and their texts. What they mean is in
// src/shared/memory*.ts; saving, searching and syncing in memory.ts, the move into topics in memoryMove.ts.
import fs from 'node:fs';
import path from 'node:path';
import { paths } from './paths';
import { ensureDir } from './util';
import type { MemoryText } from '../shared/memoryBudget';

export const memoryRoot = () => paths().memory;
export const memoryAbs = (rel: string) => path.join(memoryRoot(), rel);
export const memoryRel = (file: string) => path.relative(memoryRoot(), file).replace(/\\/g, '/');

/** The markdown files below `dir`, but for the app's hidden ones. A repository's name can begin with a dot (".github"). */
export function walkMemory(dir = memoryRoot(), out: string[] = []): string[] {
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.name.startsWith('.') && (dir === memoryRoot() || e.name.toLowerCase() === '.git')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkMemory(p, out);
    else if (e.name.endsWith('.md')) out.push(p);
  }
  return out;
}

export const readMemoryText = (rel: string) => { try { return fs.readFileSync(memoryAbs(rel), 'utf8'); } catch { return ''; } };
/** The same for a text that is changed and written back: a file that is there but cannot be read throws, it is not empty. */
export function readToChange(rel: string): string {
  try { return fs.readFileSync(memoryAbs(rel), 'utf8'); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw e;
  }
}

export function writeMemoryText(rel: string, text: string) {
  ensureDir(path.dirname(memoryAbs(rel)));
  fs.writeFileSync(memoryAbs(rel), text, 'utf8');
}

/** Every file with its text, but for the records (tasks/, decisions/): those are named only, their text is ''. */
export function memoryTexts(read = readMemoryText): MemoryText[] {
  return walkMemory().map((p) => {
    const rel = memoryRel(p);
    let updatedAt = '';
    try { updatedAt = fs.statSync(p).mtime.toISOString(); } catch { /* gone meanwhile */ }
    return { rel, updatedAt, text: /^(?:tasks|decisions)\//.test(rel) ? '' : read(rel) };
  });
}

/** Copies a file to data/backups as it is, before the app changes many of its entries at once. */
export function backupMemoryFile(rel: string, stamp: string) {
  ensureDir(paths().backups);
  fs.copyFileSync(memoryAbs(rel), path.join(paths().backups, `memory-${rel.replace(/\.md$/, '').replace(/\//g, '-')}-${stamp}.md`));
}
