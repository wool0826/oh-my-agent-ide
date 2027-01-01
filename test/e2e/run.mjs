// Runs the end-to-end flows, several at the same time (T-0570): `npm run e2e`, or
// `node test/e2e/run.mjs [--jobs N] [file or area …]` once the app is built. A file is cut into short parts by
// what its flows took on this PC before (T-0896, rules in parts.mjs). Each part is its own `node --test`, and the
// flows of a part use one app after the other, as new for each (T-0897, sharedApp.cjs), so they do not meet. The longest
// file starts first, a few parts of it at once, and the next part starts as soon as one ends.
//   --jobs N (or OMA_E2E_JOBS=N)  parts at a time (default: three quarters of the machine's threads, 12 at most, and down to
//                                 a quarter of that while the PC is busy); `npm run e2e -- --jobs 1` is one at a time
//   chat mergeQueue               only these files (test/e2e/chat.e2e.mjs, …)
//   --times                       how long each part took
//   --reverse                     the parts, and the flows in each, last to first: no flow may lean on the one before it
//   --first, --carry=<tree>       the merge queue's run, which test/e2e/affected.mjs starts so (T-0699): it goes before
//                                 the other runs on this PC, and what passed is kept for the run that tries again
// The machine has as many slots as the default number of jobs (a lock file each in the temp folder): runs of several
// Workers on one PC share them, so together they start no more windows than one run does. Rules: test/e2e/pool.mjs.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BEAT_MS, CARRY_MS, LEFT_OUT, badOptions, busyShare, carriedOver, carryFile, carryRecord, defaultJobs, flowCount, freeSlot, givesWay, hasRoom, holderLive, jobCount, jobsAsked, lockName, markerLive, markerPid, passedWhole, pickFiles, readSummary, slotCount, standsBack, total, withoutSummary } from './pool.mjs';
import { SLOTS, drop, goesFirst, mark } from './goesFirst.mjs';
import { againLines } from './hungStart.mjs';
import { cut, meanTime, nextPart, partOrder, readFlows, readTimes } from './parts.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const jobs = jobCount(argv, process.env, defaultJobs(os.availableParallelism()));
const bad = badOptions(argv);
if (bad.length) {
  console.error(`Unknown option: ${bad.join(', ')} (--jobs N, --times, --reverse)`);
  process.exit(2);
}
const { files, unknown } = pickFiles(fs.readdirSync(here), argv);
if (unknown.length) {
  console.error(`No such e2e file: ${unknown.join(', ')}`);
  process.exit(2);
}
const age = (file) => { try { return Date.now() - fs.statSync(file).mtimeMs; } catch { return Infinity; } };

// How long each flow took on this PC, for the cut of the files. Only a help: without it the cut goes by a guess.
const TIMES = path.join(os.tmpdir(), 'oma-e2e-times.json');
const times = () => readTimes((() => { try { return fs.readFileSync(TIMES, 'utf8'); } catch { return ''; } })());
const before = times();
const mean = meanTime(before);
// The screen comparison is no list of flows of its own: it stays whole.
const cuts = new Map(files.map((f) => [f, LEFT_OUT.includes(f) ? { parts: 1, of: {}, ms: [0] } : cut(before[f] ?? {}, flowCount(fs.readFileSync(path.join(here, f), 'utf8')), mean)]));
const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-e2e-run-'));
process.on('exit', () => { try { fs.rmSync(RUN, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* the system's temp clean-up */ } });
for (const [f, c] of cuts) fs.writeFileSync(path.join(RUN, `${f}.json`), JSON.stringify(c));

// What passed in an earlier run of the same tree is not run again (`--carry=<tree>`, T-0699): the record is written
// after each file whose parts all passed and removed by the run in which the last of them passed. A run that was cut off (the
// queue's time limit, the app closing) or that failed leaves it, so the next one goes on with what is left.
const carryKey = argv.find((a) => a.startsWith('--carry='))?.slice('--carry='.length);
const CARRIES = path.join(os.tmpdir(), 'oma-e2e-carry');
const CARRY = carryKey ? path.join(CARRIES, carryFile(carryKey)) : null;
try { for (const f of fs.readdirSync(CARRIES)) if (age(path.join(CARRIES, f)) > CARRY_MS) drop(path.join(CARRIES, f)); } catch { /* no record yet */ }
const carried = CARRY ? carriedOver((() => { try { return fs.readFileSync(CARRY, 'utf8'); } catch { return ''; } })(), files, Date.now()) : [];
const passed = [...carried];
const order = partOrder(files.filter((f) => !carried.includes(f)).map((f) => ({ f, cut: cuts.get(f) })));
if (argv.includes('--reverse')) { order.reverse(); process.env.OMA_E2E_REVERSE = '1'; }
const all = order.length;
/** The parts of a file that have not passed yet. */
const left = new Map(order.map((p) => [p.f, p.of]));

// The machine's slots: a lock file each, holding its owner's pid and touched by it every few seconds. One whose owner
// ended, or that is no longer touched (a killed run whose pid went to another process), is free again.
const asked = jobsAsked(argv, process.env) !== null;
const TOTAL = slotCount(jobs, defaultJobs(os.availableParallelism()));
const first = argv.includes('--first');
const lock = (n) => path.join(SLOTS, lockName(first, n));
const GUARD = path.join(SLOTS, 'guard');
const WAITING = path.join(SLOTS, `wait-${process.pid}`);
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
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
/** The last look found a free slot that is left alone, as the PC is busy. */
let full = false;
const takeSlot = () => guarded(() => {
  const holders = {};
  for (let n = 1; n <= TOTAL; n++) {
    if (mine.has(n)) { holders[n] = { pid: process.pid, ageMs: 0 }; continue; }
    try { holders[n] = { pid: Number(fs.readFileSync(lock(n), 'utf8')) || 0, ageMs: age(lock(n)) }; } catch { /* free */ }
  }
  const n = freeSlot(holders, TOTAL, (h) => holderLive(h, pidAlive));
  full = n !== null && !hasRoom({ held: Object.values(holders).filter((h) => holderLive(h, pidAlive)).length, total: TOTAL, busy, asked });
  if (n === null || full) return null;
  fs.writeFileSync(lock(n), String(process.pid));
  mine.add(n);
  return n;
}) ?? null;
/** A lock that cannot be removed now (a scanner has it open) is no longer touched, so it frees itself. */
const giveSlot = (n) => { mine.delete(n); drop(lock(n)); };
const giveAll = () => { for (const n of [...mine]) giveSlot(n); drop(WAITING); };
/** The markers other runs left in the slots folder: `wait-<pid>` while one waits, `first-<pid>` while one goes first. */
const markers = (kind) => { try { return fs.readdirSync(SLOTS).filter((f) => f.startsWith(`${kind}-`) && markerPid(f) !== process.pid).map((f) => ({ f, pid: markerPid(f), ageMs: age(path.join(SLOTS, f)) })); } catch { return []; } };
/** Another run waits for a slot now: its marker is touched at every look. */
const othersWait = () => markers('wait').some((m) => m.ageMs < 3_000);
/**
 * The merge queue's run goes first (`--first`, rules in pool.mjs): it takes slots of its own, its marker stands while
 * it has files left to start, and the other runs start no new file until then; they do the same for `npm test`
 * (goesFirst.mjs). `unplaced`: files taken from the list that have no slot yet.
 */
let unplaced = 0;
const firstRuns = () => {
  const n = { e2e: 0, unit: 0 };
  for (const m of markers('first').filter((x) => markerLive(x, pidAlive))) {
    try { n[fs.readFileSync(path.join(SLOTS, m.f), 'utf8') === 'npm test' ? 'unit' : 'e2e']++; } catch { /* just ended */ }
  }
  return n;
};
const shares = () => givesWay(first, othersWait(), firstRuns().e2e);
/** How long this run has stood back for `npm test` runs alone, counted once for all its workers. */
let unitWait = 0, unitLook = 0;
const standBack = () => {
  const runs = firstRuns(), back = standsBack(first, runs, unitWait), now = Date.now();
  if (back && !runs.e2e) { if (now - unitLook < 2_000) unitWait += now - unitLook; unitLook = now; }
  return back;
};
// Markers of runs that were killed (no chance to remove them) go with the next run.
for (const m of [...markers('wait'), ...markers('first')]) if (!pidAlive(m.pid)) drop(path.join(SLOTS, m.f));
const firstLook = first ? goesFirst(() => order.length + unplaced > 0) : () => {};
// eslint-disable-next-line no-restricted-syntax -- not a wait for the app: a run looks again for a free slot, which only another process's lock file tells
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
setInterval(() => { for (const n of mine) touch(lock(n)); }, BEAT_MS).unref();
// How busy the PC is, over the last second or so.
let busy = null;
const looks = [os.cpus()];
setInterval(() => { looks.push(os.cpus()); if (looks.length > 3) looks.shift(); busy = busyShare(looks[0], looks.at(-1), os.availableParallelism()); }, 500).unref();
process.on('exit', giveAll);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(sig, () => { for (const c of children) c.kill(); giveAll(); process.exit(130); });

const children = new Set();
const reporter = pathToFileURL(path.join(here, '..', 'reporter.mjs')).href;
const partName = (p) => (p.of > 1 ? `${p.f} ${p.i + 1}/${p.of}` : p.f);
/** One part: failures and a summary only (test/reporter.mjs); a failed flow also keeps its logs under test-results/e2e/. */
function runPart(p) {
  const { f, i } = p;
  const done = path.join(RUN, `${f}.${i}.flows`);
  return new Promise((resolve) => {
    const began = Date.now();
    const c = spawn(process.execPath, ['--test', '--test-concurrency=1', `--test-reporter=${reporter}`, path.join(here, f)], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, OMA_E2E_PART: JSON.stringify({ cut: path.join(RUN, `${f}.json`), i, done }) } });
    children.add(c);
    let out = '';
    c.stdout.setEncoding('utf8');
    c.stderr.setEncoding('utf8');
    c.stdout.on('data', (d) => { out += d; });
    c.stderr.on('data', (d) => { out += d; });
    c.on('close', (code) => {
      children.delete(c);
      const told = (() => { try { return readFlows(fs.readFileSync(done, 'utf8')); } catch { return []; } })();
      const r = { f, code: code ?? 1, out, ms: Date.now() - began, summary: readSummary(out), flows: told.filter((x) => x.name) };
      // What stands for the flows of the other parts is not counted.
      const others = told.filter((x) => x.elsewhere).length;
      if (r.summary) r.summary = { ...r.summary, pass: r.summary.pass - others, tests: r.summary.tests - others };
      resolve(r);
    });
  });
}

console.log(`e2e: ${files.length - carried.length} files in ${all} parts, ${jobs} at a time`);
if (carried.length) console.log(`ℹ ${carried.length} files passed in an earlier run of this tree and are not run again: ${carried.map((f) => f.slice(0, -'.e2e.mjs'.length)).join(', ')}`);
const began = Date.now();
const results = [];
let waited = 0;
const told = new Set();
/** The parts of each file that run now, or wait for a slot. */
const running = {};
async function worker() {
  for (;;) {
    if (!order.length) return;
    const at = nextPart(order, running);
    if (at < 0) { await pause(250); continue; }
    const [p] = order.splice(at, 1);
    running[p.f] = (running[p.f] ?? 0) + 1;
    unplaced++;
    let back = false;
    const take = () => { back = standBack(); full = false; return back ? null : takeSlot(); };
    let slot = take();
    let from = Date.now();
    // Another run on this PC holds the slots, or the merge queue's run goes first: wait for a slot. While the PC is
    // busy, this run's own parts free it: no other run is asked to make way.
    while (slot === null) {
      if (full && mine.size) { await pause(shares() ? 1_000 : 250); slot = take(); from = Date.now(); continue; }
      // Said once for each reason.
      if (!told.has(back)) { told.add(back); console.log(back ? 'ℹ waiting: the merge queue\'s e2e run or an npm test on this PC goes first' : `ℹ waiting for a free e2e slot: other runs on this PC hold all ${TOTAL} (${SLOTS})`); }
      mark(WAITING);
      await pause(500);
      slot = take();
    }
    unplaced--;
    firstLook();
    drop(WAITING);
    waited += Date.now() - from;
    const r = await runPart(p);
    giveSlot(slot);
    running[p.f]--;
    results.push(r);
    if (passedWhole(r)) left.set(r.f, left.get(r.f) - 1);
    if (CARRY && !left.get(r.f)) { passed.push(r.f); mark(CARRY, carryRecord(passed, Date.now())); }
    const said = withoutSummary(r.out);
    if (r.code !== 0 || !r.summary || r.summary.fail) console.log(`${said}\n`);
    else for (const l of againLines(said)) console.log(`${partName(p)}: ${l}`);
    if (argv.includes('--times')) console.log(`  ${partName(p)}: ${(r.ms / 1000).toFixed(0)}s, ${r.summary ? `${r.summary.pass}/${r.summary.tests}` : 'no result'}`);
    // A run that waits gets the slot just given back: without this the run that holds the slots would take it again
    // before the other one looks, and two runs would go one after the other instead of sharing.
    if (order.length && shares()) await pause(1_000);
  }
}
await Promise.all(Array.from({ length: Math.min(jobs, order.length) }, worker));
if (waited > 5000) console.log(`ℹ waited ${(waited / 1000).toFixed(0)}s in all for other e2e runs on this PC`);
// Read again: another run may have written its own meanwhile. A flow that failed says nothing about its time.
const now = times();
const flowsOf = (f) => results.filter((r) => r.f === f).flatMap((r) => r.flows);
for (const f of new Set(results.map((r) => r.f))) {
  const took = Object.fromEntries(flowsOf(f).filter((x) => x.ok).map((x) => [x.name, x.ms]));
  // All of the file ran: names no flow has any more go.
  now[f] = left.get(f) ? { ...now[f], ...took } : took;
}
mark(`${TIMES}.${process.pid}`, JSON.stringify(now));
try { fs.renameSync(`${TIMES}.${process.pid}`, TIMES); } catch { drop(`${TIMES}.${process.pid}`); }
const sum = total(results, Date.now() - began, jobs);
// Every file passed, here or in the earlier run: nothing is left to carry on with.
if (CARRY && sum.ok) drop(CARRY);
console.log(sum.line);
process.exit(sum.ok ? 0 : 1);
