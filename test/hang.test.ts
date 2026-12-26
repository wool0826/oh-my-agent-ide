// A test file that does not end (test/hang.mjs, T-0661): `npm test` names it, fails and leaves none of its processes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const mod = (f: string) => pathToFileURL(path.join(process.cwd(), 'test', f)).href;
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
/** A child that would run for a minute; its id goes to a file. `opts`: how the test starts it. */
const child = (dir: string, opts: string) => `const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], ${opts});
  fs.writeFileSync(${JSON.stringify(path.join(dir, 'pid'))}, String(c.pid));`;

/** Run a made-up test file the way `npm test` does, with a short limit. */
function runFile(body: (dir: string) => string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-hang-'));
  try {
    const file = path.join(dir, 'stuck.test.mjs');
    fs.writeFileSync(file, `import { test } from 'node:test';\nimport { spawn } from 'node:child_process';\nimport fs from 'node:fs';\n${body(dir)}\n`);
    const env: NodeJS.ProcessEnv = { ...process.env, OMA_TEST_LIMIT_MS: '10000' };
    delete env.NODE_TEST_CONTEXT; // else Node takes the inner run for a part of this one and skips it
    const r = spawnSync(process.execPath, ['--test', `--test-reporter=${mod('unitReporter.mjs')}`, '--import', mod('setup.mjs'), file], { env, encoding: 'utf8', timeout: 45_000, windowsHide: true });
    return { code: r.status, out: r.stdout + r.stderr, pid: Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8')) };
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); }
}

test('hang: a file that waits for ever is named, fails the run and is ended with its child process', () => {
  const r = runFile((dir) => `test('waits', async () => { ${child(dir, "{ stdio: 'pipe' }")} await new Promise((done) => c.on('exit', done)); });`);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /✖ \S*stuck\.test\.mjs did not end within 10 s/);
  assert.match(r.out, /still running: .*setTimeout/);
  assert.equal(alive(r.pid), false, 'the child still runs');
});

test('hang: a process a finished file left running is ended and does not hold up the run', () => {
  const r = runFile((dir) => `test('leaves one', () => { ${child(dir, "{ stdio: ['ignore', 1, 2] }")} c.unref(); });`);
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /did not end|held its output/);
  assert.equal(alive(r.pid), false, 'the child still runs');
});
