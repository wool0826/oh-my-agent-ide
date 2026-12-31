// A unit test file that does not end names itself (T-0661): without this `npm test` waited for it for ever and nothing
// said which file it was. Two halves, both through Node's own handles of the processes (never a list of the machine's
// processes, whose ids may belong to someone else by then):
//   watchFiles()  in the `node --test` process (test/unitReporter.mjs): a file still running after its time is named
//                 and ended with the processes it started; the runner then counts it as failed.
//   guardFile()   in each test file's process (test/setup.mjs): shortly before that time it prints what keeps it
//                 alive, and at its end it ends what it left running, which would hold its output open for the runner.
import { spawnSync } from 'node:child_process';
import dc from 'node:diagnostics_channel';
import path from 'node:path';

/** How long one test file may take. The slowest takes about 8 s on a busy PC. */
export const LIMIT_MS = Number(process.env.OMA_TEST_LIMIT_MS) || 120_000;
/** After it was ended, how long until its output is let go, and as long again until the whole run is given up. */
const GRACE_MS = 5_000;
const TICK_MS = 500;

/** A process that has not ended: its id cannot be another's while we hold its handle. */
const alive = (p) => p.pid !== undefined && p.exitCode === null && p.signalCode === null;
/** Every child process this process starts from now on. */
const onChild = (fn) => dc.subscribe('child_process', ({ process: p }) => fn(p));
const command = (p) => (p.spawnargs ?? []).join(' ').slice(0, 200);

/** The process and all it started, ended before this returns. */
export function endTree(pid) {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 10_000 });
    return;
  }
  const rows = (spawnSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8', timeout: 10_000 }).stdout ?? '')
    .trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
  const tree = [pid];
  for (const id of tree) tree.push(...rows.filter(([p, parent]) => parent === id && !tree.includes(p)).map(([p]) => p));
  for (const id of tree) try { process.kill(id, 'SIGKILL'); } catch { /* gone */ }
}

/** Watch the test files the runner starts; `took(file, ms)` is told of each that ends. Returns the lines about those that did not end, filled as it happens. */
export function watchFiles(took = () => {}) {
  const said = [];
  const say = (line) => { said.push(line); process.stderr.write(`${line}\n`); };
  onChild((p) => {
    const from = Date.now();
    p.on('close', () => took(path.basename(p.spawnargs?.at(-1) ?? ''), Date.now() - from));
    // Counted in ticks, so a PC that slept meanwhile does not end a file that is fine.
    let ms = 0;
    let last = Date.now();
    let stage = 0;
    const timer = setInterval(() => {
      const now = Date.now();
      ms += Math.min(now - last, TICK_MS * 4);
      last = now;
      if (ms < LIMIT_MS) return;
      const file = path.relative(process.cwd(), p.spawnargs?.at(-1) ?? '').replaceAll('\\', '/');
      // Output still open once its process is gone: a process it left running holds it.
      const letGo = () => { p.stdout?.destroy(); p.stderr?.destroy(); };
      if (stage === 0) {
        stage = 1;
        if (alive(p)) {
          say(`✖ ${file} did not end within ${LIMIT_MS / 1000} s: ended, with the processes it started`);
          endTree(p.pid);
        } else {
          say(`✖ ${file} ended, but a process it left running held its output open for ${LIMIT_MS / 1000} s`);
          letGo();
        }
      } else if (stage === 1 && ms > LIMIT_MS + GRACE_MS) {
        stage = 2;
        letGo();
      } else if (ms > LIMIT_MS + GRACE_MS * 2) {
        say(`✖ ${file} could not be ended: the run stops here`);
        process.exit(1);
      }
    }, TICK_MS);
    timer.unref();
    p.on('close', () => clearInterval(timer));
  });
  return said;
}

/** In a test file's process. */
export function guardFile() {
  const children = new Set();
  onChild((p) => { children.add(p); p.on('exit', () => children.delete(p)); });
  const left = () => [...children].filter(alive);
  setTimeout(() => {
    const running = left().map((p) => `\n  still running: ${command(p)}`).join('');
    process.stderr.write(`About to be ended after ${LIMIT_MS / 1000} s. Kept alive by: ${process.getActiveResourcesInfo().join(', ') || 'nothing'}${running}\n`);
  }, Math.max(0, LIMIT_MS * 0.9 - performance.now())).unref();
  process.on('exit', () => {
    for (const p of left()) {
      process.stderr.write(`Left running, ended now: ${command(p)}\n`);
      endTree(p.pid);
    }
  });
}
