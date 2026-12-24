// Runs the end-to-end flows, several files at the same time (T-0570): `npm run e2e`, or
// `node test/e2e/run.mjs [--jobs N] [file or area …]` once the app is built. Each file is its own `node --test`, and
// each flow its own app with its own profile and port, so files do not meet. Files start longest first and the next
// one starts as soon as one ends.
//   --jobs N (or OMA_E2E_JOBS=N)  files at a time (default: a quarter of the machine's threads, 4 at most);
//                                 `npm run e2e -- --jobs 1` is the old one-at-a-time run
//   chat mergeQueue               only these files (test/e2e/chat.e2e.mjs, …)
//   --times                       how long each file took
// The machine has as many slots as the run has jobs (a lock file each in the temp folder): runs of several Workers on
// one PC share them, so together they start no more windows than one run does. Rules: test/e2e/pool.mjs.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defaultJobs, flowCount, freeSlot, jobCount, pickFiles, readSummary, startOrder, total, withoutSummary } from './pool.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const jobs = jobCount(argv, process.env, defaultJobs(os.availableParallelism()));
const { files, unknown } = pickFiles(fs.readdirSync(here), argv);
if (unknown.length) {
  console.error(`No such e2e file: ${unknown.join(', ')}`);
  process.exit(2);
}
const order = startOrder(files.map((f) => ({ f, flows: flowCount(fs.readFileSync(path.join(here, f), 'utf8')) })));

// The machine's slots. A lock file holds its owner's pid; one whose owner ended is free again.
const SLOTS = path.join(os.tmpdir(), 'oma-e2e-slots');
const lock = (n) => path.join(SLOTS, `${n}.lock`);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const mine = new Set();
function takeSlot() {
  fs.mkdirSync(SLOTS, { recursive: true });
  const holders = {};
  for (let n = 1; n <= jobs; n++) {
    try { holders[n] = Number(fs.readFileSync(lock(n), 'utf8')) || 0; } catch { /* free */ }
    if (mine.has(n)) holders[n] = process.pid;
  }
  const n = freeSlot(holders, jobs, (pid) => pid === process.pid || (pid > 0 && alive(pid)));
  if (n === null) return null;
  try {
    if (holders[n] !== undefined) fs.rmSync(lock(n), { force: true });
    // 'wx': two runs that saw the same free slot do not both get it.
    fs.writeFileSync(lock(n), String(process.pid), { flag: 'wx' });
  } catch { return null; }
  mine.add(n);
  return n;
}
const giveSlot = (n) => { mine.delete(n); fs.rmSync(lock(n), { force: true }); };
const giveAll = () => { for (const n of [...mine]) try { giveSlot(n); } catch { /* gone */ } };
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
    c.stdout.on('data', (d) => { out += d; });
    c.stderr.on('data', (d) => { out += d; });
    c.on('close', (code) => { children.delete(c); resolve({ f, code: code ?? 1, out, ms: Date.now() - began, summary: readSummary(out) }); });
  });
}

console.log(`e2e: ${order.length} files, ${jobs} at a time`);
const began = Date.now();
const results = [];
let waited = 0;
async function worker() {
  for (;;) {
    const f = order.shift();
    if (!f) return;
    let slot = takeSlot();
    const from = Date.now();
    // Another run on this PC holds the slots: wait for one of its files to end.
    // eslint-disable-next-line no-restricted-syntax -- not a wait for the app: it looks again for a free slot, which only another process's lock file tells
    while (slot === null) { await new Promise((r) => setTimeout(r, 500)); slot = takeSlot(); }
    waited += Date.now() - from;
    const r = await runFile(f);
    giveSlot(slot);
    results.push(r);
    const said = withoutSummary(r.out);
    if (r.code !== 0 || (r.summary && r.summary.fail)) console.log(`${said}\n`);
    if (argv.includes('--times')) console.log(`  ${f}: ${(r.ms / 1000).toFixed(0)}s, ${r.summary ? `${r.summary.pass}/${r.summary.tests}` : 'no result'}`);
  }
}
await Promise.all(Array.from({ length: Math.min(jobs, order.length) }, worker));
if (waited > 5000) console.log(`ℹ waited ${(waited / 1000).toFixed(0)}s in all for other e2e runs on this PC`);
const sum = total(results, Date.now() - began, jobs);
console.log(sum.line);
process.exit(sum.ok ? 0 : 1);
