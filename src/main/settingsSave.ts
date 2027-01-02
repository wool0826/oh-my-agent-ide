// Saving settings and what follows from it, one way for the Settings screen, the Dispatcher's app_settings and the card
// of a guarded setting (T-0881).
import { accounts } from './accounts';
import { workers } from './agents/workers';
import { syncMemory } from './memory';
import { paths } from './paths';
import { resources } from './resources';
import { syncQuickKey } from './quick';
import { loadSettings, updateSettings } from './settings';
import { checkUpdate, followSource, followUpdateSetting, sourceInUse } from './update';
import { telegram } from './remote/telegramLink';
import { phoneEvent } from '../shared/settingsAccess';
import { sourcePick } from '../shared/update';
import type { SettingKey, SettingsView } from '../shared/settingsTable';

/** What the settings reach outside the main process's own modules; the IPC of the settings gives it at start. */
export interface SettingsHost {
  here: string;
  applyTheme(): void;
  syncTray(): void;
  syncLoginItem(): void;
  syncAwake(): void;
  pushState(): void;
  /** The Dispatcher's and the Workers' next sessions read the settings anew. */
  refreshContext(): void;
}
let host: SettingsHost | null = null;
export function initSettingsSave(h: SettingsHost) { host = h; }

/** Settings the agents' instructions are written with: another value needs a fresh session. */
const IN_PROMPTS = ['language', 'claudeRules', 'claudeMemory', 'claudeConnectors', 'artifactAutoReply', 'dispatcherEffort', 'dispatcherModel', 'effortPerTask'] as const satisfies readonly SettingKey[];

/** A setting as it is in use: the update source follows the app until the user picks one (T-0519). */
export function settingNow(key: string): unknown {
  const phone = phoneEvent(key);
  if (phone) return telegram.prefs().events[phone];
  return key === 'updateSource' ? sourceInUse() : loadSettings()[key as SettingKey];
}

/** Puts settings (and the phone's kinds of news) in place by their names, already checked (shared/settingsAccess.ts). */
export function putSettings(changes: readonly { key: string; to: unknown }[]): { quickKeyOk: boolean } {
  const patch: Record<string, unknown> = {};
  for (const { key, to } of changes) {
    const phone = phoneEvent(key);
    if (phone) telegram.setPrefs({ events: { [phone]: to === true } });
    else patch[key] = to;
  }
  return Object.keys(patch).length ? saveSettingsPatch(patch) : { quickKeyOk: true };
}

/** Saves the settings of `patch` and puts them in use. `restart`: the IDE folder changed; `quickKeyOk`: the system gave the shortcut. */
export function saveSettingsPatch(given: Partial<SettingsView>): { restart: boolean; quickKeyOk: boolean } {
  const patch = { ...given };
  const before = { ...loadSettings() };
  // Compared with the folder in use: changing it and back again needs no restart.
  const homeChanged = !!patch.home && patch.home !== paths().home;
  const fresh = IN_PROMPTS.some((k) => patch[k] !== undefined && patch[k] !== '' && patch[k] !== before[k]);
  const moreWorkers = patch.maxWorkers !== undefined && patch.maxWorkers > before.maxWorkers;
  const remoteChanged = patch.memoryRemote !== undefined && patch.memoryRemote.trim() !== before.memoryRemote.trim();
  const checkOn = patch.updateCheck === true && !before.updateCheck;
  // The window sends the source it shows with every save: only a different one is the user's pick (T-0519).
  const picked = sourcePick(patch.updateSource, sourceInUse());
  delete patch.updateSource;
  delete patch.updateSourcePicked;
  if (picked) Object.assign(patch, { updateSource: picked, updateSourcePicked: true });
  const sourceChanged = picked !== null;
  const usageEvery = patch.usageRefreshMins !== undefined && patch.usageRefreshMins !== before.usageRefreshMins;
  updateSettings(patch);
  if (patch.updateCheck !== undefined) followUpdateSetting();
  if (sourceChanged) followSource();
  else if (checkOn) void checkUpdate();
  if (patch.cpuCores !== undefined && patch.cpuCores !== before.cpuCores) resources.cpuChanged();
  // The next round counts from now at the new interval (or there is none when it is only by hand).
  if (usageEvery) accounts.arm();
  // The hold near the usage limit switched off, or its level moved: held tasks are looked at again (T-0579).
  if (patch.usageHold !== undefined || patch.usageHoldAt !== undefined) workers.sweepNear();
  const quickKeyOk = host ? syncQuickKey(host.here) : true;
  if (patch.theme !== undefined || patch.themeLight !== undefined || patch.themeDark !== undefined || patch.customThemes !== undefined) host?.applyTheme();
  host?.syncTray();
  host?.syncLoginItem();
  host?.syncAwake();
  if (fresh) host?.refreshContext();
  // A new address is tried at once, so a wrong one shows its error here and not at the next memory write.
  if (remoteChanged) void syncMemory();
  // A higher limit starts tasks waiting for a slot now; a lower one stops nothing that runs.
  if (moreWorkers) workers.fillSlots();
  host?.pushState(); // apply changed settings (language, font) right away
  return { restart: homeChanged, quickKeyOk };
}
