// The temp folder of a test run (test/ownTemp.mjs, T-0788).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const HELPER = pathToFileURL(path.resolve('test/ownTemp.mjs')).href;

test('ownTemp: a process that ends with an error takes its temp folder along', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'own-'));
  const code = `import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { ownTemp } from ${JSON.stringify(HELPER)};
    ownTemp(); fs.mkdtempSync(path.join(os.tmpdir(), 'oma-x-')); console.log(os.tmpdir()); throw new Error('a failed test');`;
  const env = { ...process.env, TEMP: tmp, TMP: tmp, TMPDIR: tmp, OMA_TEST_TEMP: '' };
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(path.basename(r.stdout.trim()), /^oma-test-\d+-/);
  assert.deepEqual(fs.readdirSync(tmp), []);
});

test('ownTemp: only the old folders of dead test runs are cleared', async () => {
  const { clearOldTemp } = await import(HELPER);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'own-'));
  const dead = spawnSync(process.execPath, ['-e', '']).pid;
  const old = new Date(Date.now() - 2 * 86400_000);
  const make = (name: string, when = old) => { fs.mkdirSync(path.join(tmp, name)); fs.utimesSync(path.join(tmp, name), when, when); return name; };
  const kept = [make(`oma-test-${process.pid}-abcdef`), make(`oma-test-${dead}-newnew`, new Date()), make('oma-e2e-abcdef'), make('oma-test-report-2026'), make('mine')];
  make(`oma-test-${dead}-abcdef`);
  make('oma-test-abcdef');
  clearOldTemp(tmp);
  assert.deepEqual(fs.readdirSync(tmp).sort(), kept.sort());
});
