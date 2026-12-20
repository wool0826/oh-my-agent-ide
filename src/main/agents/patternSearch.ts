// read_files' pattern search (T-0536) on a thread of its own: a pattern that backtracks without end, such as
// (x+x+)+y, would otherwise hold the main process (the window, every Worker and the Dispatcher) until it ends.
import { Worker } from 'node:worker_threads';
import { matchHits, PATTERN_TIMEOUT_MS } from '../../shared/multiRead';

// The thread runs matchHits' own source, so the search is the one the unit tests check.
const SOURCE = `const { parentPort, workerData } = require('node:worker_threads');
const matchHits = ${matchHits.toString()};
parentPort.postMessage(matchHits(workerData.lines, workerData.pattern, workerData.ignoreCase));`;

/** The indexes of the lines the pattern matches, or null when the search ran past `ms` and was stopped. */
export function searchApart(lines: string[], pattern: string, ignoreCase: boolean, ms = PATTERN_TIMEOUT_MS): Promise<number[] | null> {
  return new Promise((resolve, reject) => {
    const w = new Worker(SOURCE, { eval: true, workerData: { lines, pattern, ignoreCase }, resourceLimits: { maxOldGenerationSizeMb: 256 } });
    let done = false;
    const end = (fn: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      void w.terminate();
      fn();
    };
    const timer = setTimeout(() => end(() => resolve(null)), ms);
    w.once('message', (hits: number[]) => end(() => resolve(hits)));
    w.once('error', (e) => end(() => reject(e)));
    w.once('exit', (code) => end(() => reject(new Error(`pattern search ended (exit ${code})`))));
  });
}
