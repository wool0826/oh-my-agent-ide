import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runLine } from '../src/main/cmdLine';

// T-0541: a run stopped at its time limit says so. On Windows the stopped tree exits with code 1 like a failing
// command, so the code alone cannot tell a timeout from a failure.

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
