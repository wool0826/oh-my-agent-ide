// Which settings the Dispatcher's app_settings may change (T-0881), and whether a value is one the setting takes. Every
// setting has its line here, so a new one is not open to the Dispatcher before somebody has said how.
import { normalizeQuickKey } from './quickKey';
import { SETTINGS, type Setting, type SettingKey, type SettingsView } from './settingsTable';
import { stepMax } from './settingsRow';
import { shownValue } from './changeCard';
import { REMOTE_EVENTS, type RemoteEvent } from './remoteNotice';

/**
 * `now`: harmless and easy to put back, changed on the user's word. `card`: guards money, what runs or what is checked,
 * so it waits for the user's press. `window`: the user's own to change, and its value is not told: permissions, what
 * agents are given, addresses that data or a token goes to, and what needs a file dialog, a download or a preview.
 */
export type Access = 'now' | 'card' | 'window';

export const ACCESS: Record<SettingKey, Access> = {
  language: 'now', home: 'window', githubHost: 'window',
  notifications: 'now', notifyDone: 'now', quietFrom: 'now', quietTo: 'now', sound: 'now', customSound: 'window', doneSound: 'now', soundVolume: 'now',
  archiveDays: 'now', memoryRemote: 'window',
  dispatcherModel: 'now', workerModel: 'now', designModel: 'now', dispatcherEffort: 'now', workerEffort: 'now', effortPerTask: 'now',
  selfReview: 'card', maxWorkers: 'now', cpuCores: 'now', waitSlotMinutes: 'now', pauseFreesSlot: 'now', workerCompactAt: 'now', dispatcherCompactAt: 'now',
  usageRefreshMins: 'now', usageWarnAt: 'now', usageForecast: 'now', usageNotify: 'now', usageSwitch: 'now', usageHold: 'now', usageHoldAt: 'now',
  taskBudgetUsd: 'card', dayBudgetUsd: 'card',
  askOff: 'window', askUnsure: 'window', awayRules: 'window', awayHours: 'window',
  updateCheck: 'card', updateSource: 'card',
  voiceOn: 'window', voiceBy: 'window', voiceMode: 'now', voiceLang: 'now', voiceTerms: 'now', voiceCorrect: 'now',
  jiraUrl: 'window', jiraEmail: 'window', jiraTokenSet: 'window',
  theme: 'now', themeLight: 'now', themeDark: 'now', fontFamily: 'now', fontSize: 'now', customThemes: 'window', uiValues: 'window',
  mascot: 'now', mascotPack: 'window', mascotWander: 'now', mascotSize: 'now', mascotMotion: 'now',
  claudeRules: 'window', claudeMemory: 'window', claudeConnectors: 'window', artifactAutoReply: 'window', memorySuggest: 'now', skillSuggest: 'now',
  shellAsk: 'card', shellProfile: 'card', shellRelay: 'card',
  background: 'now', openAtLogin: 'now', quickKey: 'now', keepAwake: 'now',
  editor: 'now', editorCmd: 'window', terminal: 'now',
};

const keysOf = (a: Access) => (Object.keys(ACCESS) as SettingKey[]).filter((k) => ACCESS[k] === a);

/** The phone's kinds of news, which are kept with the Telegram link: `phone.results` and so on. */
export const PHONE = 'phone.';
export const phoneEvent = (key: string): RemoteEvent | null => REMOTE_EVENTS.find((e) => PHONE + e === key) ?? null;

const TEXTS = new Set<SettingKey>(['fontFamily', 'quietFrom', 'quietTo']);

/**
 * The value a setting takes for what was sent, or why it takes none: a wrong one is refused here, where the settings'
 * own clean-up would put the default in its place. `models`: the ids of the accounts' models.
 */
export function settingValue(key: SettingKey, sent: unknown, saved: SettingsView, o: { platform: string; cores: number; models: readonly string[] }): { value: unknown } | { error: string } {
  const { row, clean, default: d } = SETTINGS[key] as Setting<unknown>;
  const pc = { platform: o.platform, cores: o.cores, home: saved.home };
  const base = typeof d === 'function' ? (d as (p: typeof pc) => unknown)(pc) : d;
  const bad = (what: string) => ({ error: `${key} takes ${what}, not ${shownValue(sent)}.` });
  if (typeof base === 'boolean') return typeof sent === 'boolean' ? { value: sent } : bad('true or false');
  if (Array.isArray(base)) return Array.isArray(sent) && sent.every((x) => typeof x === 'string') ? { value: clean ? clean(sent, { ...saved }, pc) : sent } : bad('a list of words');
  if (typeof sent !== typeof base) return bad(typeof base === 'number' ? 'a number' : 'a text');
  if (row?.control === 'seg') return row.options.some((x) => x.value === String(sent)) ? { value: sent } : bad(`one of ${row.options.map((x) => x.value).join(', ')}`);
  if (row?.control === 'model') return o.models.includes(String(sent)) ? { value: sent } : bad(`a model id from list_accounts (${o.models.join(', ') || 'none known now'})`);
  if (typeof sent === 'number') {
    const [min, max] = row?.control === 'step' ? [row.min, stepMax(row.max, o.cores)] : row?.control === 'slider' ? [0, 100] : [-Infinity, Infinity];
    if (sent < min || sent > max || (clean ? clean(sent, { ...saved }, pc) !== sent : !Number.isInteger(sent))) return bad(Number.isFinite(min) ? `a number from ${min} to ${max}` : 'one of the choices Settings shows');
    return { value: sent };
  }
  const text = String(sent).trim();
  if (key === 'quickKey') {
    const k = normalizeQuickKey(text);
    return k === null ? bad('a shortcut such as Ctrl+Shift+Space, or "" for none') : { value: k };
  }
  const v = clean ? clean(text, { ...saved }, pc) : text;
  // Another spelling of the same time or fonts is fine; anything else that comes back changed was not a value.
  return v === text || (TEXTS.has(key) && v) ? { value: v } : bad(key.startsWith('quiet') ? 'a time as HH:MM, or "" for none' : 'one of the choices Settings shows');
}

export interface SettingChange { key: string; from: unknown; to: unknown }

/**
 * The changes `sent` asks for, those to make now and those for a card; or why nothing of it is done. What is already
 * so is left out. `now` is the value in use.
 */
export function settingChanges(sent: Readonly<Record<string, unknown>>, now: (key: string) => unknown, saved: SettingsView, o: { platform: string; cores: number; models: readonly string[] }): { now: SettingChange[]; card: SettingChange[] } | { errors: string[] } {
  const errors: string[] = [];
  const out = { now: [] as SettingChange[], card: [] as SettingChange[] };
  for (const [key, raw] of Object.entries(sent)) {
    let to: unknown = raw;
    let access: Access = 'now';
    if (phoneEvent(key)) {
      if (typeof raw !== 'boolean') { errors.push(`${key} takes true or false, not ${shownValue(raw)}.`); continue; }
    } else if (!Object.hasOwn(ACCESS, key)) {
      errors.push(`There is no setting ${key}.`); continue;
    } else {
      access = ACCESS[key as SettingKey];
      if (access === 'window') { errors.push(`${key} is only the user's to change, in Settings.`); continue; }
      const v = settingValue(key as SettingKey, raw, saved, o);
      if ('error' in v) { errors.push(v.error); continue; }
      to = v.value;
    }
    const from = now(key);
    if (JSON.stringify(from) !== JSON.stringify(to)) out[access === 'card' ? 'card' : 'now'].push({ key, from, to });
  }
  return errors.length ? { errors } : out;
}

/** The settings as app_settings lists them: the values it may change, and the names alone of the rest. */
export function settingsText(now: (key: string) => unknown): string {
  const list = (keys: readonly string[]) => keys.map((k) => `${k}: ${shownValue(now(k))}`).join('\n');
  return [
    'Changed at once:', list([...keysOf('now'), ...REMOTE_EVENTS.map((e) => PHONE + e)]),
    '', 'Changed on a card the user approves:', list(keysOf('card')),
    '', `Only the user, in Settings (values not shown): ${keysOf('window').join(', ')}.`,
  ].join('\n');
}
