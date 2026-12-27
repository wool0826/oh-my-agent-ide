// Moves the entries of the memory files from before topics into topic files, once (T-0670), and puts right what a pull
// from a PC with the older app brings back. The rules are in shared/memoryMove.ts. The caller holds memory.ts's turn for
// git; the files are read, written and checked in one go, so no save of the app's comes in between.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { backupMemoryFile, memoryAbs, memoryTexts, readMemoryText, readToChange, writeMemoryText } from './memoryFiles';
import { log } from './log';
import { paths } from './paths';
import { nowIso, readJson, writeJsonAtomic } from './util';
import { MOVED_FILE, afterPull, lostEntries, planMove, putBack, withFiles } from '../shared/memoryMove';
import { fileEntries } from '../shared/memoryEdit';
import { isCore, ruleFile, type MemText } from '../shared/memoryTopics';

const hash = (s: string) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);

/** A move that has begun and not ended: the entries that stay, the list of what goes, and whether the copies are made. */
interface Moving { keep: string[]; moved: string; copied: boolean }
const moving = (): Moving | null => (fs.existsSync(paths().memoryMoving) ? { keep: [], moved: '', copied: false, ...readJson<Partial<Moving>>(paths().memoryMoving, {}) } : null);

const listed = () => fs.existsSync(memoryAbs(MOVED_FILE));
/** This folder's entries are in topics already, or were never anywhere else, and no move is half done. */
export const moveDone = () => listed() && !fs.existsSync(paths().memoryMoving);
/** A folder that starts now has nothing to move. */
export const markMoved = () => { if (!listed()) writeMemoryText(MOVED_FILE, planMove([], '', hash).moved); };

/** What the core files hold now, by hash: a move after an old remote joined leaves it there. */
export const coreEntries = () => new Set(memoryTexts().filter((f) => isCore(f.rel)).flatMap((f) => fileEntries(f.text).map((e) => hash(e.text))));

const rules = () => memoryTexts(readToChange).filter((f) => ruleFile(f.rel));
const failed = (e: unknown) => { log.warn('memory: the move into topics did not finish, it goes on at the next start or sync', (e as Error).message); return false; };

/**
 * The move: copies to data/backups, the topic files, a check that every entry is in a file, then the shorter core files
 * and the list of what went. Cut off before the end (the app closed, a file locked), it goes on at the next start or
 * sync with what it was to keep. False then, and when an entry could not be found again: the topic files are as they
 * were, the core files whole.
 */
export function moveToTopics(keep: ReadonlySet<string> = new Set()): boolean {
  let before: MemText[], plan: ReturnType<typeof planMove>;
  const check = (files: MemText[]) => {
    const lost = lostEntries(before, withFiles(files, plan.cores));
    if (lost.length) throw new Error(`${lost.length} entries not found after the move`);
  };
  try {
    const now: Moving = moving() ?? { keep: [...keep], moved: '', copied: false };
    writeJsonAtomic(paths().memoryMoving, now);
    before = rules();
    plan = planMove(before, `${readToChange(MOVED_FILE)}\n${now.moved}`, hash, new Set(now.keep));
    check(withFiles(before, plan.topics));
    // A file the app does not read as a topic ("Preferences/ui.md" on a disk that ignores case) is not written over.
    const other = plan.topics.find((f) => !before.some((x) => x.rel === f.rel) && fs.existsSync(memoryAbs(f.rel)));
    if (other) throw new Error(`another file is in the place of ${other.rel}`);
    if (plan.cores.length && !now.copied) {
      const stamp = nowIso().replace(/[:.]/g, '-');
      for (const f of [...before.filter((x) => isCore(x.rel)).map((x) => x.rel), 'notes.md']) if (fs.existsSync(memoryAbs(f))) backupMemoryFile(f, stamp);
      now.copied = true;
    }
    // Before the core files change: a move cut off among them still knows what had gone.
    writeJsonAtomic(paths().memoryMoving, { ...now, moved: plan.moved });
  } catch (e) { return failed(e); }
  try {
    for (const f of plan.topics) writeMemoryText(f.rel, f.text);
    check(rules());
  } catch (e) {
    for (const f of plan.topics) {
      const was = before.find((x) => x.rel === f.rel);
      try { if (was) writeMemoryText(f.rel, was.text); else fs.rmSync(memoryAbs(f.rel), { force: true }); } catch { /* the core files still hold every entry */ }
    }
    return failed(e);
  }
  try {
    for (const f of plan.cores) writeMemoryText(f.rel, f.text);
    writeMemoryText(MOVED_FILE, plan.moved);
    fs.rmSync(paths().memoryMoving, { force: true });
  } catch (e) { return failed(e); }
  log.info(`memory: entries moved into ${plan.topics.length} topic files`);
  return true;
}

/** Takes moved entries out of the core files again and repeats out of a file, after a pull. True when a file changed. */
export function cleanAfterPull(): boolean {
  let changed = false;
  for (const f of afterPull(memoryTexts(), readMemoryText(MOVED_FILE), hash)) {
    // A locked file is cleaned at the next sync.
    try { writeMemoryText(f.rel, f.text); changed = true; } catch (e) { log.warn(`memory: could not clean ${f.rel}`, (e as Error).message); }
  }
  return changed;
}

/** A core file was written on this PC: an entry in it is meant to be there, moved before or not. */
export function coreWritten(rel: string) {
  if (!isCore(rel) || !listed()) return;
  const was = readMemoryText(MOVED_FILE);
  const now = putBack(was, { rel, text: readMemoryText(rel) }, hash);
  if (now !== was) writeMemoryText(MOVED_FILE, now);
}
