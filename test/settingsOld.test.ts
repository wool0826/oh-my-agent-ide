import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FONT_SIZE_MIN } from '../src/shared/font';
import { DEFAULTS, loadSettings, saveSettings, updateSettings } from '../src/main/settings';

// An old settings.json edited by hand: switches since dropped, values of the wrong kind, numbers out of range, and
// themes that are named before the list that holds them. The expected values are what the app made of it before the
// settings table (T-0640).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-settings-old-'));
process.env.OMA_DATA_DIR = tmp;
const file = path.join(tmp, 'settings.json');
const stored = {
  accounts: 'none', notifyResults: false, mascotRoam: true, somethingElse: 1,
  language: 'ko', home: 'D:/oma', archiveDays: '7', soundVolume: null, dispatcherEffort: 'huge',
  quietFrom: '7:05', quietTo: 'late', doneSound: 'custom',
  maxWorkers: 99, waitSlotMinutes: '15', pauseFreesSlot: 'no', usageRefreshMins: 7, usageWarnAt: '95',
  usageHold: 'yes', usageHoldAt: 30, taskBudgetUsd: '2.345', dayBudgetUsd: -1,
  askOff: ['ask.merge', 'x', 'ask.drop'], awayRules: { 'ask.drop': 'allow', 'ask.deploy': 'wait', x: 'allow' }, awayHours: 3,
  updateSource: 'nightly', updateSourcePicked: true, quickKey: 'ctrl + shift + k',
  voiceOn: 1, voiceMode: 'hold', voiceBy: 'os', voiceLang: 'fr', voiceTerms: 'oma', voiceCorrect: 0,
  fontFamily: ' "Inter" ,, Arial', fontSize: 400, theme: 'c-1', themeLight: 'c-1', themeDark: 'c-1',
  customThemes: [{ id: 'c-1', name: ' Mine ', type: 'dark' }, { id: 'bad id' }, 3],
  mascot: 'on', mascotPack: '../x', mascotWander: 0, mascotSize: 'xl', mascotMotion: 'calm',
  shellRelay: 'sometimes', editor: 'vim', editorCmd: '  code {path} ', terminal: 'none',
};
fs.writeFileSync(file, JSON.stringify(stored));

/** The settings a new install starts with, in the order of the settings table, which is the file's (T-0639; home and terminal go by the computer). */
const FIRST = {
  language: 'en', home: DEFAULTS.home, githubHost: '', notifications: true, notifyDone: true, quietFrom: '', quietTo: '',
  sound: 'chime', customSound: '', doneSound: 'soft', soundVolume: 70, archiveDays: 7, memoryRemote: '',
  dispatcherModel: 'claude-sonnet-5-5', workerModel: 'claude-opus-5-5', designModel: 'claude-fable-5-2',
  dispatcherEffort: 'medium', workerEffort: 'high', effortPerTask: true, selfReview: true,
  maxWorkers: 3, cpuCores: DEFAULTS.cpuCores, waitSlotMinutes: 10, pauseFreesSlot: true, workerCompactAt: 175_000, dispatcherCompactAt: 200_000, usageRefreshMins: 5, usageWarnAt: 90, usageForecast: true,
  usageNotify: true, usageSwitch: false, usageHold: false, usageHoldAt: 60, taskBudgetUsd: 0, dayBudgetUsd: 0,
  askOff: [], askUnsure: true, awayRules: {}, awayHours: 0, updateCheck: true, updateSource: 'release',
  voiceOn: false, voiceBy: 'whisper', voiceMode: 'both', voiceLang: 'ko',
  voiceTerms: [], voiceCorrect: true, jiraUrl: '', jiraEmail: '', jiraTokenSet: false,
  theme: 'dark', themeLight: 'light', themeDark: 'dark', fontFamily: '', fontSize: 13, customThemes: [], uiValues: {},
  mascot: false, mascotPack: 'placeholder', mascotWander: true, mascotSize: 'm', mascotMotion: 'full',
  claudeRules: true, claudeMemory: true, claudeConnectors: true, artifactAutoReply: true, memorySuggest: true, skillSuggest: true,
  shellAsk: true, shellProfile: true, shellRelay: 'failed', background: true, openAtLogin: false,
  quickKey: 'CommandOrControl+Shift+Space', keepAwake: true,
  editor: 'vscode', editorCmd: '', terminal: DEFAULTS.terminal,
};
const mine = { id: 'c-1', name: 'Mine', type: 'dark', colors: {}, syntax: {}, edits: {}, off: [], file: '' };

test('settings: a new install starts with the same values, in the same order', () => {
  assert.deepEqual(Object.entries(DEFAULTS), Object.entries(FIRST));
});

test('settings: an old, broken file loads to the values it always did', () => {
  assert.deepEqual({ ...loadSettings() }, {
    ...FIRST, language: 'ko', home: 'D:/oma', notifyDone: false, quietFrom: '07:05', soundVolume: null, archiveDays: '7',
    dispatcherEffort: 'huge', maxWorkers: 8, waitSlotMinutes: 15, usageWarnAt: 95, usageHoldAt: 30, taskBudgetUsd: 2.35,
    askOff: ['ask.merge', 'ask.drop'], awayRules: { 'ask.drop': 'allow' }, quickKey: 'Control+Shift+K', voiceBy: 'os',
    fontFamily: 'Inter, Arial', fontSize: 20, theme: 'c-1', themeDark: 'c-1', customThemes: [mine],
    mascotMotion: 'calm', editorCmd: 'code {path}', accounts: [], somethingElse: 1, updateSourcePicked: true,
  });
});

test('settings: a change is cleaned the same way, and a theme goes with the custom theme it named', () => {
  updateSettings({ fontSize: 2, themeDark: 'ocean', customThemes: [] });
  const s = loadSettings();
  assert.deepEqual([s.fontSize, s.theme, s.themeDark, s.customThemes], [FONT_SIZE_MIN, 'dark', 'ocean', []]);
  saveSettings();
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8'))), [...Object.keys(FIRST), 'accounts', 'somethingElse', 'updateSourcePicked']);
});
