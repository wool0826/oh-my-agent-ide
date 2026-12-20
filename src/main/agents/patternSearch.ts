// read_files' pattern search (T-0536) on a thread of its own: a pattern that backtracks without end, such as
// (x+x+)+y, would otherwise hold the main process (the window, every Worker and the Dispatcher) until it ends.
import { Worker } from 'node:worker_threads';
import { matchHits, PATTERN_TIMEOUT_MS } from '../../shared/multiRead';

// The thread runs matchHits' own source, so the search is the one the unit tests check. It says when it is up, so
// the time a busy app takes to start it is not counted against the pattern.
const SOURCE = `const { parentPort, workerData } = require('node:worker_threads');
const matchHits = ${matchHits.toString()};
parentPort.postMessage('ready');
parentPort.postMessage(matchHits(workerData.lines, workerData.pattern, workerData.ignoreCase));`;

/** Searches running at once, across Workers: the rest wait their turn (runaway ones each hold a core until stopped). */
const MAX_THREADS = 4;
/** A thread that is not up by then is given up on. */
const START_MS = 30_000;

let running = 0;
const waiting: (() => void)[] = [];

async function inTurn<T>(fn: () => Promise<T>): Promise<T> {
  if (running < MAX_THREADS) running++;
  else await new Promise<void>((r) => waiting.push(r));
  try {
    return await fn();
  } finally {
    // The slot goes straight to the next in line, so no new search slips in between.
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

function searchOnce(lines: string[], pattern: string, ignoreCase: boolean, ms: number): Promise<number[] | null> {
  return new Promise((resolve, reject) => {
    const w = new Worker(SOURCE, { eval: true, workerData: { lines, pattern, ignoreCase }, resourceLimits: { maxOldGenerationSizeMb: 256 } });
    let done = false;
    let timer = setTimeout(() => end(() => reject(new Error('pattern search did not start'))), START_MS);
    const end = (fn: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      void w.terminate();
      fn();
    };
    w.on('message', (m: 'ready' | number[]) => {
      if (m !== 'ready') return end(() => resolve(m));
      clearTimeout(timer);
      timer = setTimeout(() => end(() => resolve(null)), ms);
    });
    w.once('error', (e) => end(() => reject(e)));
    w.once('exit', (code) => end(() => reject(new Error(`pattern search ended (exit ${code})`))));
  });
}

/** The indexes of the lines the pattern matches, or null when the search ran past `ms` and was stopped. */
export function searchApart(lines: string[], pattern: string, ignoreCase: boolean, ms = PATTERN_TIMEOUT_MS): Promise<number[] | null> {
  return inTurn(() => searchOnce(lines, pattern, ignoreCase, ms));
}
