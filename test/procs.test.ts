import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newRun, startLine } from '../src/main/shell';
import { runSetup } from '../src/main/repos';

// T-0606, on real processes: a command is over when its own process is, though something it left in the background still
// holds its output; Stop and the setup's time limit end what the command started.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-procs-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ home: path.join(tmp, 'home'), language: 'en', accounts: [], shellProfile: false }));
const win = process.platform === 'win32';

/** Longest a stand-in runs by itself: far past every wait here, so none ends because its child did. */
const LIFE_MS = 60_000;
// Prints and appends to its own file as long as it runs. `bg-<name>.txt` starts with its process id.
fs.writeFileSync(path.join(tmp, 'bg.js'), `const fs = require('fs'); const f = 'bg-' + process.argv[2] + '.txt';
fs.writeFileSync(f, process.pid + '\\n'); setInterval(() => { fs.appendFileSync(f, '.'); console.log('background'); }, 200); setTimeout(() => process.exit(), ${LIFE_MS});`);
// Waits for a child of its own, as npm does for what it runs.
fs.writeFileSync(path.join(tmp, 'parent.js'), `require('child_process').spawn(process.execPath, ['bg.js', process.argv[2]], { stdio: 'inherit', windowsHide: true });`);

const file = (name: string) => path.join(tmp, `bg-${name}.txt`);
const read = (name: string) => { try { return fs.readFileSync(file(name), 'utf8'); } catch { return ''; } };
const pidOf = (name: string) => Number(read(name).split('\n')[0]) || 0;
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function until(ok: () => boolean, what: string, ms = 20_000) {
  for (const t0 = Date.now(); !ok(); await new Promise((r) => setTimeout(r, 25))) if (Date.now() - t0 > ms) assert.fail(`not in ${ms} ms: ${what}`);
}
/** Leaves bg.js in the background, waits until it runs, and ends. */
const leaves = (name: string) => win
  ? `cmd /c "start /b node bg.js ${name}"; while (-not (Test-Path bg-${name}.txt)) { Start-Sleep -Milliseconds 50 }; echo finished`
  : `node bg.js ${name} & while [ ! -f bg-${name}.txt ]; do sleep 0.05; done; echo finished`;

after(() => {
  for (const f of fs.readdirSync(tmp)) {
    const pid = /^bg-(.+)\.txt$/.test(f) ? pidOf(f.slice(3, -4)) : 0;
    if (pid) try { process.kill(pid); } catch { /* over */ }
  }
});

test('procs: a line that leaves a program behind ends with its own exit code, and the program goes on', async () => {
  const run = newRun(leaves('line'), '');
  let ended = 0;
  startLine(run, tmp, () => {}, () => { ended++; });
  await until(() => ended > 0, 'the line ended');
  assert.equal(run.running, false);
  assert.equal(run.code, 0);
  assert.equal(run.stopped, false);
  assert.match(run.out, /finished/);
  // Its output is still read, so writing to it does not end the program, and none of it is added to the line.
  const [out, size] = [run.out, read('line').length];
  await until(() => read('line').length > size + 3, 'the program goes on');
  assert.equal(run.out, out);
  assert.equal(ended, 1);
});

test('procs: Stop ends the line and what it started', async () => {
  const run = newRun('node parent.js stop', '');
  let ended = false;
  const line = startLine(run, tmp, () => {}, () => { ended = true; });
  await until(() => pidOf('stop') > 0, 'the child runs');
  line.stop();
  await until(() => ended, 'the line ended');
  assert.equal(run.stopped, true);
  assert.equal(run.code, null);
  await until(() => !alive(pidOf('stop')), 'the child ended');
});

test('procs: Stop on a line that already ended keeps its exit code', async () => {
  const run = newRun(`echo ${win ? '$PID' : '$$'}; ${leaves('late')}`, '');
  let ended = 0;
  const line = startLine(run, tmp, () => {}, () => { ended = Date.now(); });
  await until(() => /finished/.test(run.out), 'the line printed its end');
  await until(() => !alive(Number(/\d+/.exec(run.out)![0])), 'its shell ended');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(run.running, true, 'the rest of its output is waited for');
  line.stop();
  assert.ok(ended, 'over at once');
  assert.deepEqual([run.stopped, run.code], [false, 0]);
});

test('procs: a setup command that leaves a program behind comes back when it is over', async () => {
  assert.equal((await runSetup(leaves('setup'), tmp, tmp)).code, 0);
  assert.ok(alive(pidOf('setup')));
});

test('procs: the setup command\'s time limit ends what it started', async () => {
  const r = await runSetup('node parent.js limit', tmp, tmp, 10_000);
  assert.notEqual(r.code, 0);
  assert.ok(pidOf('limit') > 0, 'the child had started');
  await until(() => !alive(pidOf('limit')), 'the child ended');
});
