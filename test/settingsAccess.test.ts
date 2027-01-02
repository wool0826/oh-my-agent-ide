import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACCESS, phoneEvent, settingChanges, settingsText } from '../src/shared/settingsAccess';
import { SETTINGS, type SettingKey, type SettingsView } from '../src/shared/settingsTable';

const pc = { platform: 'win32', cores: 16, home: 'C:\\ide' };
const defaults = Object.fromEntries(Object.entries(SETTINGS).map(([k, s]) => {
  const d = (s as { default: unknown }).default;
  return [k, typeof d === 'function' ? d(pc) : d];
})) as unknown as SettingsView;
const saved: SettingsView = { ...defaults, home: pc.home };
const now = (key: string) => (phoneEvent(key) ? true : saved[key as SettingKey]);
const ask = (set: Record<string, unknown>) => settingChanges(set, now, saved, { platform: 'win32', cores: 16, models: ['claude-opus-5-5'] });
const errors = (set: Record<string, unknown>) => { const r = ask(set); return 'errors' in r ? r.errors.join(' ') : ''; };

test('settingsAccess: a harmless value changes at once, a guarded one goes to a card', () => {
  const r = ask({ maxWorkers: 4, dayBudgetUsd: 20, 'phone.results': false });
  assert.ok(!('errors' in r), JSON.stringify(r));
  assert.deepEqual(r.now.map((c) => [c.key, c.to]), [['maxWorkers', 4], ['phone.results', false]]);
  assert.deepEqual(r.card.map((c) => [c.key, c.to]), [['dayBudgetUsd', 20]]);
});

test('settingsAccess: permissions, connections and secrets are only the user\'s', () => {
  for (const k of ['askOff', 'askUnsure', 'awayRules', 'awayHours', 'memoryRemote', 'jiraUrl', 'jiraTokenSet', 'githubHost', 'claudeConnectors', 'claudeRules', 'voiceOn', 'editorCmd', 'home'] as const) {
    assert.equal(ACCESS[k], 'window', k);
    assert.match(errors({ [k]: true }), /only the user's to change/, k);
  }
  for (const k of ['selfReview', 'shellAsk', 'shellProfile', 'shellRelay', 'updateSource', 'taskBudgetUsd'] as const) assert.equal(ACCESS[k], 'card', k);
});

test('settingsAccess: a wrong value is refused instead of turned into the default', () => {
  assert.match(errors({ maxWorkers: 999 }), /maxWorkers takes a number/);
  assert.match(errors({ maxWorkers: '4' }), /maxWorkers takes a number/);
  assert.match(errors({ notifications: 'yes' }), /true or false/);
  assert.match(errors({ dispatcherCompactAt: 210_000 }), /dispatcherCompactAt takes one of/);
  assert.match(errors({ language: 'xx' }), /language takes one of/);
  assert.match(errors({ workerModel: 'gpt-0' }), /model id/);
  assert.match(errors({ quietFrom: '25:99' }), /HH:MM/);
  assert.match(errors({ voiceTerms: [1] }), /list of words/);
  assert.match(errors({ 'phone.results': 1 }), /true or false/);
  assert.match(errors({ nothing: 1, toString: 1 }), /no setting nothing.*no setting toString/);
});

test('settingsAccess: one wrong value stops all of them, and what is so already is left out', () => {
  assert.ok('errors' in ask({ maxWorkers: 4, nothing: 1 }));
  assert.deepEqual(ask({ maxWorkers: saved.maxWorkers }), { now: [], card: [] });
});

test('settingsAccess: every value the app has now is one the tool takes', () => {
  for (const k of Object.keys(ACCESS) as SettingKey[]) {
    if (ACCESS[k] === 'window' || /Model$/.test(k)) continue;
    assert.deepEqual(ask({ [k]: saved[k] }), { now: [], card: [] }, k);
  }
});

test('settingsAccess: the list shows no value of the user\'s own settings', () => {
  const text = settingsText((k) => (ACCESS[k as SettingKey] === 'window' ? 'SECRET' : now(k)));
  assert.doesNotMatch(text, /SECRET/);
  assert.match(text, /memoryRemote/);
  assert.match(text, /maxWorkers: \d/);
});

test('settingsAccess: the CPU cores go from 1 to all of this computer', () => {
  assert.equal(saved.cpuCores, 8);
  for (const n of [1, 16]) assert.deepEqual(ask({ cpuCores: n }), { now: [{ key: 'cpuCores', from: 8, to: n }], card: [] });
  assert.match(errors({ cpuCores: 17 }), /cpuCores takes a number from 1 to 16/);
  assert.match(errors({ cpuCores: 0 }), /from 1 to 16/);
});
