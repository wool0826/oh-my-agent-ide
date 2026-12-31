// The marker of a run that the PC's e2e runs make way for: `first-<pid>` in the slots folder (rules in pool.mjs). The
// merge queue's e2e run sets it (run.mjs, T-0699), and so does `npm test` (test/unit.mjs, T-0896), whose files have a time
// limit of their own that eight test apps beside them push them over.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BEAT_MS } from './pool.mjs';

/** The folder all runs on this PC share. */
export const SLOTS = path.join(os.tmpdir(), 'oma-e2e-slots');
// A marker or a record that cannot be written or removed now (a scanner has it open) never ends the run: it is
// written again at the next look, and one left behind counts no more once it is old or its run ended.
export const drop = (file) => { try { fs.rmSync(file, { force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* goes stale */ } };
export const mark = (file, text = '') => { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); } catch { /* the next look writes it */ } };
/** This process's marker. */
export const FIRST = path.join(SLOTS, `first-${process.pid}`);
/** Keeps the marker fresh while `still()` says so, with who it is as its text; at the end of the process it goes. Returns the look itself, for a change that cannot wait for the next beat. */
export function goesFirst(still = () => true, who = 'e2e') {
  const look = () => { if (still()) mark(FIRST, who); else drop(FIRST); };
  look();
  setInterval(look, BEAT_MS).unref();
  process.on('exit', () => drop(FIRST));
  return look;
}
