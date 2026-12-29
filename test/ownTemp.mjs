// The one temp folder of a test run (T-0788). Tests make their folders with os.tmpdir(), and so do the app and the
// programs they start: ownTemp() points all of that at a folder of the run's own, which goes when the process ends,
// also after a failed test or a killed app. So a test needs no clean-up of its own.
//   the runner (test/reporter.mjs, in the `node --test` process) makes it and clears what killed runs left;
//   each test file's process (test/setup.mjs, test/e2e/harness.mjs) finds it in its environment, or makes one when it
//   was started without the reporter.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PREFIX = 'oma-test-';
/** `oma-test-<pid>-<6 letters>`, and `oma-test-<6 letters>` from before the process was in the name. Nothing else is the tests'. */
const NAME = /^oma-test-(?:(\d+)-)?[A-Za-z0-9]{6}$/;
const DAY_MS = 86400_000;

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
/** Links are removed, never what they point at. A file still held open leaves the folder for a later run. */
const drop = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* later */ } };

/** The run's temp folder, made at the first call; os.tmpdir() here and in every process started from here is in it. */
export function ownTemp() {
  const given = process.env.OMA_TEST_TEMP;
  if (given && fs.existsSync(given)) return given;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${PREFIX}${process.pid}-`));
  for (const k of ['OMA_TEST_TEMP', 'TEMP', 'TMP', 'TMPDIR']) process.env[k] = dir;
  process.on('exit', () => drop(dir));
  return dir;
}

/** Removes the folders of killed runs in `tmp`: by the tests' own name, older than a day, their process gone. */
export function clearOldTemp(tmp = os.tmpdir(), now = Date.now()) {
  let names = [];
  try { names = fs.readdirSync(tmp); } catch { return; }
  for (const name of names) {
    const m = NAME.exec(name);
    if (!m || (m[1] && alive(Number(m[1])))) continue;
    const dir = path.join(tmp, name);
    try {
      const st = fs.lstatSync(dir);
      if (st.isDirectory() && now - st.mtimeMs > DAY_MS) drop(dir);
    } catch { /* gone */ }
  }
}
