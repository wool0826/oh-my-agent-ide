// Runs the end-to-end flows, several files at the same time (T-0570): `npm run e2e`, or
// `node test/e2e/run.mjs [--jobs N] [file or area …]` once the app is built. Each file is its own `node --test`, and
// each flow its own app with its own profile and port, so files do not meet. Files start longest first and the next
// one starts as soon as one ends.
//   --jobs N (or OMA_E2E_JOBS=N)  files at a time (default: a quarter of the machine's threads, 4 at most);
//                                 `npm run e2e -- --jobs 1` is the old one-at-a-time run
//   chat mergeQueue               only these files (test/e2e/chat.e2e.mjs, …)
//   --times                       how long each file took
// The machine has as many slots as the default number of jobs (a lock file each in the temp folder): runs of several
// Workers on one PC share them, so together they start no more windows than one run does. Rules: test/e2e/pool.mjs.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BEAT_MS, badOptions, defaultJobs, flowCount, freeSlot, holderLive, jobCount, pickFiles, readSummary, slotCount, startOrder, total, withoutSummary } from './pool.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const jobs = jobCount(argv, process.env, defaultJobs(os.availableParallelism()));
const bad = badOptions(argv);
if (bad.length) {
  console.error(`Unknown option: ${bad.join(', ')} (--jobs N, --times)`);
  process.exit(2);
}
const { files, unknown } = pickFiles(fs.readdirSync(here), argv);
if (unknown.length) {
  console.error(`No such e2e file: ${unknown.join(', ')}`);
  process.exit(2);
}
const order = startOrder(files.map((f) => ({ f, flows: flowCount(fs.readFileSync(path.join(here, f), 'utf8')) })));

// The machine's slots: a lock file each, holding its owner's pid and touched by it every few seconds. One whose owner
// ended, or that is no longer touched (a killed run whose pid went to another process), is free again.
const SLOTS = path.join(os.tmpdir(), 'oma-e2e-slots');
const TOTAL = slotCount(jobs, defaultJobs(os.availableParallelism()));
const lock = (n) => path.join(SLOTS, `${n}.lock`);
const GUARD = path.join(SLOTS, 'guard');
const WAITING = path.join(SLOTS, `wait-${process.pid}`);
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const age = (file) => { try { return Date.now() - fs.statSync(file).mtimeMs; } catch { return Infinity; } };
const touch = (file) => { try { const now = new Date(); fs.utimesSync(file, now, now); } catch { /* gone */ } };
const mine = new Set();
/**
 * Slots are read and taken by one run at a time: the guard folder is made by whoever gets there first (mkdir either
 * makes it or fails), so two runs never take the same slot. One left by a run that ended inside it goes after 10 s.
 */
function guarded(fn) {
  fs.mkdirSync(SLOTS, { recursive: true });
  try { fs.mkdirSync(GUARD); } catch {
    if (age(GUARD) < 10_000) return null;
    try { fs.rmdirSync(GUARD); fs.mkdirSync(GUARD); } catch { return null; }
  }
  try { return fn(); } finally { try { fs.rmdirSync(GUARD); } catch { /* gone */ } }
}
const takeSlot = () => guarded(() => {
  const holders = {};
  for (let n = 1; n <= TOTAL; n++) {
    if (mine.has(n)) { holders[n] = { pid: process.pid, ageMs: 0 }; continue; }
    try { holders[n] = { pid: Number(fs.readFileSync(lock(n), 'utf8')) || 0, ageMs: age(lock(n)) }; } catch { /* free */ }
  }
  const n = freeSlot(holders, TOTAL, (h) => holderLive(h, pidAlive));
  if (n === null) return null;
  fs.writeFileSync(lock(n), String(process.pid));
  mine.add(n);
  return n;
}) ?? null;
/** A lock that cannot be removed now (a scanner has it open) is no longer touched, so it frees itself. */
const giveSlot = (n) => { mine.delete(n); try { fs.rmSync(lock(n), { force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* goes stale */ } };
const giveAll = () => { for (const n of [...mine]) giveSlot(n); fs.rmSync(WAITING, { force: true }); };
/** Another run waits for a slot now: its marker is touched at every look. */
const othersWait = () => { try { return fs.readdirSync(SLOTS).some((f) => f.startsWith('wait-') && f !== path.basename(WAITING) && age(path.join(SLOTS, f)) < 3_000); } catch { return false; } };
// eslint-disable-next-line no-restricted-syntax -- not a wait for the app: a run looks again for a free slot, which only another process's lock file tells
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
setInterval(() => { for (const n of mine) touch(lock(n)); }, BEAT_MS).unref();
process.on('exit', giveAll);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(sig, () => { for (const c of children) c.kill(); giveAll(); process.exit(130); });

const children = new Set();
const reporter = pathToFileURL(path.join(here, '..', 'reporter.mjs')).href;
/** One file: failures and a summary only (test/reporter.mjs); a failed flow also keeps its logs under test-results/e2e/. */
function runFile(f) {
  return new Promise((resolve) => {
    const began = Date.now();
    const c = spawn(process.execPath, ['--test', '--test-concurrency=1', `--test-reporter=${reporter}`, path.join(here, f)], { stdio: ['ignore', 'pipe', 'pipe'] });
    children.add(c);
    let out = '';
    c.stdout.setEncoding('utf8');
    c.stderr.setEncoding('utf8');
    c.stdout.on('data', (d) => { out += d; });
    c.stderr.on('data', (d) => { out += d; });
    c.on('close', (code) => { children.delete(c); resolve({ f, code: code ?? 1, out, ms: Date.now() - began, summary: readSummary(out) }); });
  });
}

console.log(`e2e: ${order.length} files, ${jobs} at a time`);
const began = Date.now();
const results = [];
let waited = 0;
let told = false;
async function worker() {
  for (;;) {
    const f = order.shift();
    if (!f) return;
    let slot = takeSlot();
    const from = Date.now();
    // Another run on this PC holds the slots: wait for one of its files to end.
    while (slot === null) {
      if (!told) { told = true; console.log(`ℹ waiting for a free e2e slot: other runs on this PC hold all ${TOTAL} (${SLOTS})`); }
      fs.writeFileSync(WAITING, '');
      await pause(500);
      slot = takeSlot();
    }
    fs.rmSync(WAITING, { force: true });
    waited += Date.now() - from;
    const r = await runFile(f);
    giveSlot(slot);
    results.push(r);
    const said = withoutSummary(r.out);
    if (r.code !== 0 || !r.summary || r.summary.fail) console.log(`${said}\n`);
    if (argv.includes('--times')) console.log(`  ${f}: ${(r.ms / 1000).toFixed(0)}s, ${r.summary ? `${r.summary.pass}/${r.summary.tests}` : 'no result'}`);
    // A run that waits gets the slot just given back: without this the run that holds the slots would take it again
    // before the other one looks, and two runs would go one after the other instead of sharing.
    if (order.length && othersWait()) await pause(1_000);
  }
}
await Promise.all(Array.from({ length: Math.min(jobs, order.length) }, worker));
if (waited > 5000) console.log(`ℹ waited ${(waited / 1000).toFixed(0)}s in all for other e2e runs on this PC`);
const sum = total(results, Date.now() - began, jobs);
console.log(sum.line);
process.exit(sum.ok ? 0 : 1);
