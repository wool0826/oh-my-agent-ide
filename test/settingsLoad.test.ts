import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadSettings, saveSettings, settingsTrouble, updateSettings } from '../src/main/settings';

// An unreadable settings.json with no good copy beside it: what a crash mid-write or a bad hand edit leaves.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-settings-'));
process.env.OMA_DATA_DIR = tmp;
const file = path.join(tmp, 'settings.json');
const broken = '{"accounts":[{"id":"acc","tokenEnc":"enc:abc"}],"home":"D:/oma"';
fs.writeFileSync(file, broken);

test('settings: an unreadable file is kept aside and never written over, with defaults used this launch', () => {
  const s = loadSettings();
  assert.deepEqual(s.accounts, []);
  const trouble = settingsTrouble();
  assert.ok(trouble);
  assert.deepEqual([trouble.restored, trouble.readOnly], [false, true]);
  assert.equal(fs.readFileSync(trouble.aside, 'utf8'), broken);
  updateSettings({ fontSize: 15 });
  saveSettings();
  assert.equal(fs.readFileSync(file, 'utf8'), broken);
  assert.equal(fs.existsSync(path.join(tmp, 'settings.last-good.json')), false);
});
