import fs from 'node:fs';
import path from 'node:path';
import { memoryRoot } from './memoryFiles';
import { paths } from './paths';
import { ensureDir, nowIso } from './util';

/** Every file below `dir` by its path there, the app's hidden ones too; git's own folder is left out. */
function files(dir: string, rel = ''): string[] {
  return fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) => {
    if (e.name.toLowerCase() === '.git') return [];
    const p = path.join(rel, e.name);
    return e.isDirectory() ? files(dir, p) : e.isFile() ? [p] : [];
  });
}

/** The folder of the last whole copy; '' when there is none. The app's copies of single files are beside them. */
export function newestBackup(): string {
  let all: fs.Dirent[];
  try { all = fs.readdirSync(paths().backups, { withFileTypes: true }); } catch { return ''; }
  const last = all.filter((e) => e.isDirectory() && e.name.startsWith('memory-')).map((e) => e.name).sort().at(-1);
  return last ? path.join(paths().backups, last) : '';
}

/**
 * Copies the whole memory folder to data/backups/memory-<time>, where recall does not look, and reads each copy back
 * (T-0877). Returns the copy's folder; throws when a file could not be read or its copy differs, and leaves no half
 * copy behind. Nothing deletes the copies by itself.
 */
export function backupMemory(at = nowIso()): string {
  ensureDir(paths().backups);
  const to = path.join(paths().backups, `memory-${at.replace(/[:.]/g, '-')}`);
  // Not `recursive`: a folder that is there already is another copy, not to be written over.
  fs.mkdirSync(to);
  try {
    for (const rel of files(memoryRoot())) {
      const text = fs.readFileSync(path.join(memoryRoot(), rel));
      ensureDir(path.dirname(path.join(to, rel)));
      fs.writeFileSync(path.join(to, rel), text);
      if (!fs.readFileSync(path.join(to, rel)).equals(text)) throw new Error(rel);
    }
  } catch (e) {
    fs.rmSync(to, { recursive: true, force: true });
    throw e;
  }
  return to;
}
