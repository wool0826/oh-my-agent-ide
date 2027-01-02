// The rules of the parallel e2e run (test/e2e/run.mjs, T-0570): which files run, in what order, how many at a time on
// this machine, and what the summary says. No process or file system here; test/e2ePool.test.ts covers it.

/**
 * Parts run at the same time when nothing else is said: three for every four threads of the machine, twelve at most.
 * Since the flows of a part share one app (T-0897), twelve keep a 16-thread PC busy; sixteen made a flow run out of time.
 */
export const MAX_JOBS = 12;
export const defaultJobs = (threads) => Math.max(1, Math.min(MAX_JOBS, Math.floor((threads || 1) * 3 / 4)));
/**
 * Whether one more part may start on a PC this busy (T-0896): a quarter of the slots is always there to take, the others only
 * while the PC has room (`busy`: the share of its processors in use lately, null when not known yet). So a run alone
 * uses the whole PC, and one beside other work goes back by itself: there eight were no faster than four, and
 * flows that run git and gh many times ran out of time. `held`: the slots in use by all runs. A number the user asked for
 * is taken as said.
 */
export const BUSY = 0.9;
export const hasRoom = ({ held, total, busy, asked }) => asked || held < Math.ceil(total / 4) || (busy !== null && busy < BUSY);
/**
 * The share of the processors in use between two looks at os.cpus(): of the `mine` this run may use, which are the last
 * ones when the app keeps a Worker's or the queue's work to some of them (src/shared/cpuLimit.ts, T-0961). Without that they
 * would never look full.
 */
export function busyShare(before, after, mine = before.length) {
  const sum = (cpus) => cpus.reduce((n, { times: t }) => ({ idle: n.idle + t.idle, all: n.all + t.user + t.nice + t.sys + t.idle + t.irq }), { idle: 0, all: 0 });
  const a = sum(before.slice(-mine)), b = sum(after.slice(-mine));
  return b.all > a.all ? 1 - (b.idle - a.idle) / (b.all - a.all) : null;
}
/** The screen comparison runs on its own (`npm run e2e:visual`): one window size, one machine's fonts. */
export const LEFT_OUT = ['visual.e2e.mjs'];

/** How many parts run at once: `--jobs N` (or `--jobs=N`), then OMA_E2E_JOBS, then the default. Never less than 1. */
export const jobCount = (argv, env, fallback = MAX_JOBS) => jobsAsked(argv, env) ?? fallback;
/** The number asked for, or null when none was. */
export function jobsAsked(argv, env) {
  const i = argv.indexOf('--jobs');
  const eq = argv.find((a) => a.startsWith('--jobs='));
  const said = i >= 0 ? argv[i + 1] : eq ? eq.slice('--jobs='.length) : env.OMA_E2E_JOBS;
  const n = Number.parseInt(said ?? '', 10);
  return Number.isFinite(n) && n >= 1 ? n : null;
}

/** The options the run does not know: it stops on one, so a mistyped `--job 1` never runs with the default. */
export const badOptions = (argv) => argv.filter((a) => a.startsWith('--') && !['--jobs', '--times', '--first', '--reverse'].includes(a) && !/^--jobs=\d+$/.test(a) && !(a.startsWith('--carry=') && carryFile(a.slice('--carry='.length))));

/** The e2e files named on the command line (by path or by name, `chat` for chat.e2e.mjs); none named: all of them. */
export function pickFiles(all, argv) {
  const names = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--jobs') { i++; continue; }
    if (argv[i].startsWith('--')) continue;
    const base = argv[i].replace(/\\/g, '/').split('/').pop();
    names.push(base.endsWith('.e2e.mjs') ? base : `${base}.e2e.mjs`);
  }
  const known = all.filter((f) => f.endsWith('.e2e.mjs'));
  if (!names.length) return { files: known.filter((f) => !LEFT_OUT.includes(f)), unknown: [] };
  return { files: known.filter((f) => names.includes(f)), unknown: names.filter((n) => !known.includes(n)) };
}

/** Number of flows a file holds, from its text. */
export const flowCount = (text) => (text.match(/^\s*flow\(/gm) ?? []).length;

/**
 * The machine's slots, the same for every run on it whatever its `--jobs`: the default for the machine, or more when
 * a run asks for more. A run with `--jobs 1` holds one of them at a time, any of them.
 */
export const slotCount = (jobs, machine) => Math.max(jobs, machine);

/** A holder keeps its lock file's time fresh every BEAT_MS; one not touched for STALE_MS has no holder any more. */
export const BEAT_MS = 5_000;
export const STALE_MS = 30_000;
/**
 * Whether a slot's holder still holds it: its process lives and it touched the lock lately. The time matters when a
 * run was killed with no chance to give its slot back and its pid went to another process.
 */
export const holderLive = (h, pidAlive) => h.pid > 0 && h.ageMs < STALE_MS && pidAlive(h.pid);

/**
 * The slot a run may take among the machine's `total`, from who holds each now: the first that nobody holds, or whose
 * holder ended. Null: all are in use, by this run or by another (several Workers run e2e on one PC), so it waits.
 */
export function freeSlot(holders, total, live) {
  for (let n = 1; n <= total; n++) {
    const h = holders[n];
    if (h === undefined || h === null || !live(h)) return n;
  }
  return null;
}

/**
 * A run's marker in the slots folder (`first-<pid>`), touched every BEAT_MS while the run has files left to start. One
 * not touched for this long, or whose process ended, counts no more: a run that was killed holds nobody back.
 */
export const FIRST_MS = 15_000;
export const markerLive = (m, pidAlive) => m.pid > 0 && m.ageMs < FIRST_MS && pidAlive(m.pid);
/** The pid in a marker's file name (`first-123`, `wait-123`), or 0. */
export const markerPid = (name) => Number(/^(?:first|wait)-(\d+)$/.exec(name)?.[1] ?? 0);

/**
 * Whether a run starts no new file for now (T-0699): the merge queue's run goes first (`--first`), because every merge
 * waits for it and it has a time limit. It has slots of its own (lockName), so it never waits for a Worker's run, and
 * the other runs start no new file while it has files left to start: their files that run now end by themselves, and
 * the PC is back to its number of windows. Runs that go first share their slots among themselves.
 * An `npm test` goes first too (T-0896), but takes no part of the queue: one after the other could hold a run back for
 * ever, so a run stands back for them for UNIT_WAIT_MS in all (`waitedMs`), and then goes on beside them by hasRoom().
 */
export const UNIT_WAIT_MS = 5 * 60_000;
export const standsBack = (first, { e2e, unit }, waitedMs = 0) => !first && (e2e > 0 || (unit > 0 && waitedMs < UNIT_WAIT_MS));
/**
 * Whether a run pauses after a file so that another gets the slot it gave back: an ordinary run when another one
 * waits, a run that goes first when another run goes first too (two apps on one PC), so they share the queue's slots.
 */
export const givesWay = (first, othersWait, firstRuns) => (first ? firstRuns > 0 : othersWait);
/**
 * What test/e2e/affected.mjs adds for the runner when the merge queue runs it (the queue sets CI and the base,
 * main/mergeTests.ts): it goes first, and it is carried on when `tree` names what it tests ('' for a checkout with
 * something uncommitted). OMA_E2E_CARRY is the queue's own name for the tree, the packages, Node.js and the last time a new
 * check was asked for (T-0880): it stands in for the tree, and an empty one carries nothing on. A Worker's own run gets
 * neither: its checkout may change while it runs.
 */
export const queueFlags = (env, tree) => {
  const name = tree && (env.OMA_E2E_CARRY ?? tree);
  return env.CI === '1' && !!env.OMA_E2E_BASE ? ['--first', ...(/^[0-9a-f]{40,64}$/.test(name) ? [`--carry=${name}`] : [])] : [];
};
/** A slot's lock file: the runs that go first have their own, which a run of a branch from before T-0699 never takes. */
export const lockName = (first, n) => `${first ? 'first' : ''}${n}.lock`;

/** A run that was cut off (its time limit, the app closing) or failed keeps what passed for this long, for the run that tries again. */
export const CARRY_MS = 6 * 3600_000;
/** The record's file name for `--carry=<key>`: the key is the tree the run tests, as git names it. Null: no such key. */
export const carryFile = (key) => (/^[0-9a-f]{7,64}$/.test(key) ? `${key}.json` : null);
/**
 * The files that need no second run: those that passed in an earlier run of the same tree (`text`: its record, written
 * after each file that passed and removed once all of them passed). A record too old, or one that cannot be read,
 * carries nothing.
 */
export function carriedOver(text, files, now) {
  let rec;
  try { rec = JSON.parse(text); } catch { return []; }
  if (!rec || !Array.isArray(rec.passed) || !(now - rec.at < CARRY_MS) || now < rec.at) return [];
  return files.filter((f) => rec.passed.includes(f));
}
/** A file that passed whole: only such a file is not run again. */
export const passedWhole = (r) => r.code === 0 && !!r.summary && !r.summary.fail && !r.summary.cancelled;
/** The record after one more file passed. */
export const carryRecord = (passed, now) => JSON.stringify({ at: now, passed: [...new Set(passed)] });

/** The counts on a file's summary line (test/reporter.mjs): `✔ 8/8 passed, 0 failed in 33.2s`. Null: it printed none. */
export function readSummary(out) {
  const m = /^[✔✖] (\d+)\/(\d+) passed, (\d+) failed(?:, (\d+) cancelled)?(?:, (\d+) skipped)?/m.exec(out);
  return m ? { pass: +m[1], tests: +m[2], fail: +m[3], cancelled: +(m[4] ?? 0), skipped: +(m[5] ?? 0) } : null;
}

/** What a part's run printed without its own summary line: the failures, which the run shows as they come. */
export const withoutSummary = (out) => out.split('\n').filter((l) => !/^[✔✖] \d+\/\d+ passed, /.test(l)).join('\n').trim();

/**
 * The one line for the whole run, in the reporter's words. A part of a file without a summary (it could not start, or
 * was stopped), whatever its exit code, counts as one failure and its file is named.
 */
export function total(results, ms, jobs) {
  const sum = { pass: 0, tests: 0, fail: 0, skipped: 0 };
  const broken = [];
  for (const r of results) {
    if (r.summary) {
      sum.pass += r.summary.pass; sum.tests += r.summary.tests; sum.skipped += r.summary.skipped;
      sum.fail += Math.max(r.summary.fail + r.summary.cancelled, r.code === 0 ? 0 : 1);
    } else { sum.fail += 1; sum.tests += 1; broken.push(r.f); }
  }
  const ok = sum.fail === 0;
  const extra = `${sum.skipped ? `, ${sum.skipped} skipped` : ''}${broken.length ? `; no result from ${broken.join(', ')}` : ''}`;
  return { ok, line: `${ok ? '✔' : '✖'} ${sum.pass}/${sum.tests} passed, ${sum.fail} failed${extra} in ${(ms / 1000).toFixed(1)}s (${new Set(results.map((r) => r.f)).size} files in ${results.length} parts, ${jobs} at a time)` };
}
