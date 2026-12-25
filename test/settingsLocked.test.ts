import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadSettings, saveSettings, settingsTrouble, updateSettings } from '../src/main/settings';

// settings.json is good, but another program holds it open past the last try (T-0602).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-settings-'));
process.env.OMA_DATA_DIR = tmp;
const file = path.join(tmp, 'settings.json');
const copy = path.join(tmp, 'settings.last-good.json');
const good = JSON.stringify({ home: path.join(tmp, 'home'), accounts: [{ id: 'one', label: 'One' }, { id: 'two', label: 'Two' }] });
const older = JSON.stringify({ home: path.join(tmp, 'home'), accounts: [{ id: 'one', label: 'One' }] });
fs.writeFileSync(file, good);
fs.writeFileSync(copy, older);

test('settings: a file another program holds is not taken for a first run, and neither it nor its copy is written over', () => {
  const { readFileSync } = fs;
  const { wait } = Atomics;
  fs.readFileSync = ((f: fs.PathOrFileDescriptor, ...rest: unknown[]) => {
    if (String(f) === file) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
    return (readFileSync as (...a: unknown[]) => unknown)(f, ...rest);
  }) as typeof fs.readFileSync;
  Atomics.wait = (() => 'timed-out') as typeof Atomics.wait;
  try { loadSettings(); } finally { fs.readFileSync = readFileSync; Atomics.wait = wait; }
  assert.deepEqual(loadSettings().accounts.map((a) => a.label), ['One'], 'the copy from the last launch');
  assert.deepEqual(settingsTrouble(), { aside: file, restored: true, locked: true, readOnly: true });
  updateSettings({ fontSize: 15 });
  saveSettings();
  assert.equal(fs.readFileSync(file, 'utf8'), good);
  assert.equal(fs.readFileSync(copy, 'utf8'), older);
  assert.deepEqual(fs.readdirSync(tmp).filter((f) => f.startsWith('settings-broken-')), []);
});
