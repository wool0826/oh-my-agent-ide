import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ChildProcess } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-runs-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ home: path.join(tmp, 'home'), language: 'en', accounts: [] }));
const { kill } = await import('../src/main/procs');

test('runs: a taskkill that cannot start stops the process another way, not the app (T-0322)', { skip: process.platform !== 'win32' }, async () => {
  let killed = 0;
  const proc = { pid: 999999, kill: () => { killed++; return true; } } as unknown as ChildProcess;
  const was = process.env.PATH;
  process.env.PATH = path.join(tmp, 'nothing');
  try { kill(proc); } finally { process.env.PATH = was; }
  // The failure comes as an event a moment later; without a listener it is an uncaught error that fails this file.
  for (let i = 0; i < 200 && !killed; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(killed, 1);
});
