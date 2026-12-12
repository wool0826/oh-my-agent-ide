import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { missingClis, runScript } from '../src/main/botRunner';

const SECRET = 'SECRETVALUE';
const node = (code: string, o: { timeoutMs?: number; maxBytes?: number } = {}) => runScript({
  cmd: process.execPath, args: ['-e', code], cwd: process.cwd(), env: { ...process.env } as Record<string, string>,
  timeoutMs: o.timeoutMs ?? 10_000, maxBytes: o.maxBytes ?? 1024, secrets: [SECRET],
});

test('botRunner: a secret that runs past the output cap is hidden, not left as its first letters', async () => {
  const r = await node(`process.stdout.write('abcdefgh${SECRET}')`, { maxBytes: 10 });
  assert.equal(r.exit, 0);
  assert.equal(r.stdout, 'abcdefgh**');
  assert.equal(r.bytes, 19);
  assert.equal(r.truncated, true);
});

test('botRunner: a secret cut by the kept end of the error output is hidden, not left as its last letters', async () => {
  const r = await node(`process.stderr.write('${SECRET}' + 'x'.repeat(8186)); process.exitCode = 3`);
  assert.equal(r.exit, 3);
  assert.equal(r.stderr, `***${'x'.repeat(8186)}`);
});

test('botRunner: a script past its time is ended and the run comes back', async () => {
  const r = await node('setInterval(() => {}, 1000)', { timeoutMs: 300 });
  assert.equal(r.timedOut, true);
  assert.notEqual(r.exit, 0);
  assert.ok(r.ms < 6000, `took ${r.ms} ms`);
});

test('botRunner: a required program counts as there only when its file is in a PATH folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-cli-'));
  try {
    const win = process.platform === 'win32';
    fs.writeFileSync(path.join(dir, win ? 'mycli.cmd' : 'mycli'), '', { mode: 0o755 });
    fs.mkdirSync(path.join(dir, win ? 'adir.cmd' : 'adir'));
    const env = { PATH: dir, PATHEXT: '.EXE;.CMD' };
    assert.deepEqual(missingClis(['mycli', 'adir', 'nope'], env), ['adir', 'nope']);
    assert.deepEqual(missingClis(['mycli'], { PATH: '' }), ['mycli']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
