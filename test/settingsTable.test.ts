import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SETTINGS, cleanSettings, defaultSettings, type SettingsView } from '../src/shared/settingsTable';

const win = { platform: 'win32', home: 'D:/oma' };
const given = (v: Record<string, unknown>) => ({ ...defaultSettings(win), ...v }) as SettingsView;

test('settings table: every row gives a default, and the home and the terminal go by the computer', () => {
  const s = defaultSettings(win);
  assert.deepEqual(Object.keys(s), Object.keys(SETTINGS));
  assert.deepEqual([s.home, s.terminal], ['D:/oma', 'wt']);
  assert.deepEqual([defaultSettings({ platform: 'darwin', home: '/u' }).terminal, defaultSettings({ platform: 'linux', home: '/u' }).terminal], ['terminal', 'x-terminal']);
});

test('settings table: a default is a value its own clean-up keeps', () => {
  for (const platform of ['win32', 'darwin', 'linux']) {
    const pc = { platform, home: '/u' }, s = defaultSettings(pc);
    assert.deepEqual({ ...s, ...cleanSettings(s, pc) }, s, platform);
  }
});

test('settings table: a value of the wrong kind is put right, and one with no clean-up is left out', () => {
  const s = given({ fontSize: 'big', maxWorkers: 99, usageHold: 'yes', voiceCorrect: 0, mascotSize: 'xl', terminal: 'iterm', language: 7 });
  const c = cleanSettings(s, win);
  assert.deepEqual([c.fontSize, c.maxWorkers, c.usageHold, c.voiceCorrect, c.mascotSize, c.terminal], [13, 8, false, true, 'm', 'wt']);
  assert.equal('language' in c, false);
  assert.equal(s.maxWorkers, 99, 'what was given is not changed');
});

test('settings table: a theme is checked against the custom themes that are kept, though their row comes later', () => {
  const customThemes = [{ id: 'c-1', name: 'Mine', type: 'light' }, { id: 'not an id' }];
  const c = cleanSettings(given({ customThemes, theme: 'c-1', themeLight: 'c-1', themeDark: 'c-1' }), win);
  assert.deepEqual([c.theme, c.themeLight, c.themeDark], ['c-1', 'c-1', 'dark']);
  assert.equal(cleanSettings(given({ customThemes, theme: 'not an id' }), win).theme, 'dark');
});
