import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runLine } from '../src/main/cmdLine';

// T-0541: a run stopped at its time limit says so. On Windows the stopped tree exits with code 1 like a failing
// command, so the code alone cannot tell a timeout from a failure.

// Started again by the last test, as an app that quits: it stops its run and is gone at once.
if (process.env.OMA_TEST_QUIT_DIR) {
  const dir = process.env.OMA_TEST_QUIT_DIR;
  const quit = new AbortController();
  void runLine('node s.js', dir, 60_000, { signal: quit.signal, atQuit: quit.signal });
  setInterval(() => { if (fs.existsSync(path.join(dir, 'pid'))) { quit.abort(); process.exit(0); } }, 25);
  await new Promise(() => {});
}

/** A folder with one script; the line runs it by its bare name (no quotes, which cmd.exe /s /c would take apart). */
const dirs: string[] = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

function script(js: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-line-'));
  dirs.push(dir);
  fs.writeFileSync(path.join(dir, 's.js'), js);
  return dir;
}

test('cmdLine: a run stopped at the time limit is a timeout, whatever its exit code', async () => {
  const r = await runLine('node s.js', script('setTimeout(() => {}, 60000);'), 500);
  assert.equal(r.timedOut, true);
});

test('cmdLine: a command that fails in time is a failure, not a timeout', async () => {
  const r = await runLine('node s.js', script('process.exit(3);'), 30_000);
  assert.equal(r.timedOut, false);
  assert.equal(r.code, 3);
});

test('cmdLine: a run stopped at quit has ended when the app is gone (T-0606)', async () => {
  const dir = script("require('fs').writeFileSync('pid', String(process.pid)); setTimeout(() => {}, 60000);");
  const app = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, OMA_TEST_QUIT_DIR: dir }, windowsHide: true, timeout: 30_000 });
  assert.equal(app.status, 0);
  const pid = Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8'));
  const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
  for (const t0 = Date.now(); alive() && Date.now() - t0 < 5_000;) await new Promise((r) => setTimeout(r, 25));
  const left = alive();
  if (left) process.kill(pid);
  assert.equal(left, false);
});
