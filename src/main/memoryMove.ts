// Moves the entries of the memory files from before topics into topic files, once (T-0670), and puts right what a pull
// from a PC with the older app brings back. The rules are in shared/memoryMove.ts. The caller holds memory.ts's turn for
// git; the files are read, written and checked in one go, so no save of the app's comes in between.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { backupMemoryFile, memoryAbs, memoryTexts, readMemoryText, writeMemoryText } from './memoryFiles';
import { log } from './log';
import { nowIso } from './util';
import { MOVED_FILE, MOVING_FILE, afterPull, lostEntries, planMove, putBack, withFiles } from '../shared/memoryMove';
import { fileEntries } from '../shared/memoryEdit';
import { isCore, ruleFile, type MemText } from '../shared/memoryTopics';

const hash = (s: string) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);

/** This folder's entries are in topics already, or were never anywhere else. */
export const moveDone = () => fs.existsSync(memoryAbs(MOVED_FILE));
/** A folder that starts now has nothing to move. */
export const markMoved = () => { if (!moveDone()) writeMemoryText(MOVED_FILE, planMove([], '', hash).moved); };

/** What the core files hold now: a move after an old remote joined leaves it there. */
export const coreEntries = () => new Set(memoryTexts().filter((f) => isCore(f.rel)).flatMap((f) => fileEntries(f.text).map((e) => e.text)));

const rules = () => memoryTexts().filter((f) => ruleFile(f.rel));
const failed = (e: unknown) => { log.warn('memory: the move into topics did not finish, it goes on at the next start or sync', (e as Error).message); return false; };

/**
 * The move: copies to data/backups, the topic files, a check that every entry is in a file, then the shorter core files
 * and the list of what went. Cut off before the end (the app closed, a file locked), it goes on at the next start or
 * sync. False then, and when an entry could not be found again: the topic files are as they were, the core files whole.
 */
export function moveToTopics(keep?: ReadonlySet<string>): boolean {
  const before = rules();
  const plan = planMove(before, `${readMemoryText(MOVED_FILE)}\n${readMemoryText(MOVING_FILE)}`, hash, keep);
  const check = (files: MemText[]) => {
    const lost = lostEntries(before, withFiles(files, plan.cores));
    if (lost.length) throw new Error(`${lost.length} entries not found after the move`);
  };
  try {
    check(withFiles(before, plan.topics));
    if (plan.cores.length) {
      const stamp = nowIso().replace(/[:.]/g, '-');
      for (const f of [...before.filter((x) => isCore(x.rel)).map((x) => x.rel), 'notes.md']) if (fs.existsSync(memoryAbs(f))) backupMemoryFile(f, stamp);
    }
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
    if (plan.cores.length) writeMemoryText(MOVING_FILE, plan.moved);
    for (const f of plan.cores) writeMemoryText(f.rel, f.text);
    writeMemoryText(MOVED_FILE, plan.moved);
    fs.rmSync(memoryAbs(MOVING_FILE), { force: true });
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
  if (!isCore(rel) || !moveDone()) return;
  const was = readMemoryText(MOVED_FILE);
  const now = putBack(was, { rel, text: readMemoryText(rel) }, hash);
  if (now !== was) writeMemoryText(MOVED_FILE, now);
}
