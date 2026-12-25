import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { codexVersion } from '../src/main/preflight';
import { toolCheck } from '../src/shared/preflight';

// T-0606: the check starts Codex as the session does, so an npm-installed one (codex.cmd) counts on Windows.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-codex-'));
const skip = process.platform !== 'win32';
const system = path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32');

/** The check with a PATH of just the system's folder and one with this codex.cmd in it (none for null). */
async function check(name: string, cmd: string | null) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  if (cmd != null) fs.writeFileSync(path.join(dir, 'codex.cmd'), cmd);
  const before = process.env.PATH;
  process.env.PATH = `${dir};${system}`;
  try { return toolCheck('codex', await codexVersion(), 'PATH'); } finally { process.env.PATH = before; }
}

test('preflight: a Codex that npm installed passes on Windows', { skip }, async () => {
  assert.deepEqual(await check('npm', '@echo off\r\necho codex-cli 0.99.0\r\n'), { id: 'codex', ok: true, detail: 'codex-cli 0.99.0' });
});

test('preflight: a Codex that is not there is reported as missing, one that fails is not', { skip }, async () => {
  assert.equal((await check('none', null)).missing, true);
  assert.deepEqual(await check('broken', '@echo off\r\necho broken 1>&2\r\nexit /b 1\r\n'), { id: 'codex', ok: false, detail: 'broken' });
});
