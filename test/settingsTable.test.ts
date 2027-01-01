import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SECTIONS, stepMax } from '../src/shared/settingsRow';
import { SETTINGS, SHOWN, cleanSettings, defaultSettings, rowsOf, typedValue, type SettingKey, type SettingsView } from '../src/shared/settingsTable';

const win = { platform: 'win32', cores: 16, home: 'D:/oma' };
const given = (v: Record<string, unknown>) => ({ ...defaultSettings(win), ...v }) as SettingsView;

test('settings table: every row gives a default, and the home and the terminal go by the computer', () => {
  const s = defaultSettings(win);
  assert.deepEqual(Object.keys(s), Object.keys(SETTINGS));
  assert.deepEqual([s.home, s.terminal], ['D:/oma', 'wt']);
  assert.deepEqual([defaultSettings({ platform: 'darwin', cores: 8, home: '/u' }).terminal, defaultSettings({ platform: 'linux', cores: 8, home: '/u' }).terminal], ['terminal', 'x-terminal']);
});

test('settings table: a default is a value its own clean-up keeps', () => {
  for (const platform of ['win32', 'darwin', 'linux']) {
    const pc = { platform, cores: 8, home: '/u' }, s = defaultSettings(pc);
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

// The rows of the Settings screen (T-0639). That each is drawn, read and saved in the window: test/e2e/settings.e2e.mjs.
const typed = (key: SettingKey, v: string | boolean, saved: Record<string, unknown> = {}) => typedValue(key, v, given(saved), win);

test('settings rows: a setting has a row on the screen, or is one of those set elsewhere', () => {
  const shown = new Set(SHOWN.map((s) => s.key));
  assert.deepEqual(Object.keys(SETTINGS).filter((k) => !shown.has(k as SettingKey)).sort(),
    ['askOff', 'awayHours', 'awayRules', 'customThemes', 'jiraTokenSet', 'shellAsk', 'uiValues', 'usageRefreshMins', 'voiceTerms']);
});

test('settings rows: every row is in one section, no section is empty, and no two fields share an id', () => {
  assert.deepEqual(SECTIONS.filter((x) => !rowsOf(x).length), []);
  assert.equal(SECTIONS.flatMap(rowsOf).length, SHOWN.length);
  assert.equal(new Set(SHOWN.map((s) => s.row.id)).size, SHOWN.length);
});

test('settings rows: a row that counts under a switch names one of the same pane', () => {
  const under = SHOWN.filter((s) => s.row.needs);
  for (const { key, row } of under) {
    const on = SHOWN.find((s) => s.key === row.needs)?.row;
    assert.equal(on?.control, 'switch', key);
    assert.equal(on?.section.split('.')[0], row.section.split('.')[0], key);
  }
  assert.deepEqual(under.map((s) => s.key).sort(),
    ['artifactAutoReply', 'doneSound', 'mascotMotion', 'mascotPack', 'mascotSize', 'mascotWander', 'usageHoldAt', 'voiceBy', 'voiceCorrect', 'voiceLang', 'voiceMode']);
});

test('settings rows: a default is one of the choices of its row, or between the ends of its control', () => {
  const s = defaultSettings(win);
  for (const { key, row } of SHOWN) {
    if (row.control === 'seg') assert.ok(row.options.some((o) => o.value === String(s[key])), key);
    if (row.control === 'step') assert.ok(Number(s[key]) >= row.min && Number(s[key]) <= stepMax(row.max, win.cores), key);
  }
});

test('settings rows: a field left as it was drawn gives the setting back', () => {
  const s = defaultSettings(win);
  for (const { key, row } of SHOWN) assert.equal(typed(key, row.control === 'switch' ? s[key] === true : String(s[key])), s[key], key);
});

test('settings rows: a field that asks for more than its text is read by its own rule', () => {
  assert.equal(typed('githubHost', 'HTTPS://Git.Corp.example/x'), 'git.corp.example');
  assert.deepEqual([typed('quietFrom', '9:05'), typed('quietFrom', 'nonsense', { quietFrom: '22:00' }), typed('quietFrom', '', { quietFrom: '22:00' })], ['09:05', '22:00', '']);
  assert.deepEqual([typed('quickKey', 'Ctrl+Alt+J'), typed('quickKey', 'nonsense', { quickKey: 'Control+Alt+K' }), typed('quickKey', '')], ['Control+Alt+J', 'Control+Alt+K', '']);
  assert.deepEqual([typed('home', '', { home: 'E:/ide' }), typed('home', 'F:/ide')], ['E:/ide', 'F:/ide']);
});

test('settings rows: a typed number stays between the ends of its control', () => {
  assert.deepEqual([typed('archiveDays', '400'), typed('archiveDays', '-3'), typed('archiveDays', 'abc'), typed('archiveDays', '12')], [90, 0, 0, 12]);
  assert.deepEqual([typed('soundVolume', '35'), typed('soundVolume', '140')], [35, 100]);
  assert.deepEqual([typed('maxWorkers', '99'), typed('dayBudgetUsd', '2.345')], [8, 2.35]);
});

test('settings rows: a picked theme is checked against the custom themes in use', () => {
  const customThemes = [{ id: 'c-1', name: 'Mine', type: 'light' }];
  assert.deepEqual([typed('theme', 'c-1', { customThemes }), typed('theme', 'c-1')], ['c-1', 'dark']);
});
