import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeJsonAtomic, uid } from './util';
import { settingsFrom, stateText } from '../shared/backup';
import { READ_WAITS } from '../shared/readRetry';
import { readKept } from './stateFiles';
import type { AccountPlan, Provider, SettingsView, UsageWindow } from '../shared/types';
import type { ModelLimits } from '../shared/modelLimit';
import { cleanOllama, type OllamaServer } from '../shared/ollama';
import { cleanPermit, type OllamaPermit } from '../shared/ollamaPermit';
import { cleanAskOff } from '../shared/grants';
import { HOME_DIR } from '../shared/testHome';
import { AWAY_HOURS_DEFAULT, cleanAwayHours, cleanAwayRules } from '../shared/awayMode';
import { cleanSlot, cleanTheme } from '../shared/theme';
import { cleanSource } from '../shared/update';
import { cleanCustomThemes } from '../shared/customThemes';
import { cleanTime, notifyDoneFrom } from '../shared/notifyRules';
import { DONE_SOUND_DEFAULT, cleanDoneSound } from '../shared/sounds';
import { QUICK_KEY_DEFAULT, normalizeQuickKey } from '../shared/quickKey';
import { RELAY_WHEN_DEFAULT, cleanRelayWhen } from '../shared/shellRelay';
import { VOICE_MODE_DEFAULT, cleanVoiceBy, cleanVoiceLang, cleanVoiceMode } from '../shared/voice';
import { cleanTerms } from '../shared/voiceTerms';
import { FONT_SIZE_DEFAULT, clampFontSize, normalizeFontFamily } from '../shared/font';
import { MAX_WORKERS_DEFAULT, WAIT_SLOT_DEFAULT, clampMaxWorkers, clampWaitSlot } from '../shared/slots';
import { USAGE_INTERVAL_DEFAULT, clampUsageMins } from '../shared/usage';
import { WARN_DEFAULT, clampWarnAt } from '../shared/usageForecast';
import { HOLD_DEFAULT, clampHoldAt } from '../shared/usageHold';
import { clampBudget } from '../shared/budget';
import { cleanPause } from '../shared/accountPause';
import { cleanPace, type PaceSamples } from '../shared/usagePace';
import { EDITOR_DEFAULT, cleanEditor, cleanEditorCmd, cleanTerminal, terminalsFor } from '../shared/openWith';
import { BUILTIN_PACK, cleanMascotSettings } from '../shared/mascot';

export interface StoredAccount {
  id: string;
  label: string;
  kind: 'token' | 'login';
  plan: AccountPlan;
  /** claude, or chatgpt: this PC's Codex sign-in (always kind login; the app holds no token for it). */
  provider: Provider;
  planLabel?: string | null;
  windowMins?: [number | null, number | null] | null;
  /** Token encrypted with safeStorage (base64). Empty for login accounts. */
  tokenEnc: string;
  fiveHour: UsageWindow;
  sevenDay: UsageWindow;
  usageUpdatedAt: string | null;
  usageSource: 'endpoint' | 'probe' | 'events' | null;
  limitedUntil: string | null;
  /** Model families held by their own weekly limit on this account, until when (shared/modelLimit.ts). */
  modelLimits?: ModelLimits | null;
  lastAssignedAt: string | null;
  lastError: string | null;
  /** The usage endpoint rate-limited us (429); don't ask again before this time. */
  usageBackoffUntil?: string | null;
  /** The usage endpoint refused this token (an inference-only setup token): read usage from a one-token request instead. */
  usageProbe?: boolean;
  /** The last two hours of readings per window, for the recent pace (shared/usagePace.ts). */
  pace?: PaceSamples | null;
  /** Switched off in Settings: nothing new starts on it (shared/accountPause.ts). */
  paused: boolean;
  /** An hour's pause: when it ends. */
  pausedUntil: string | null;
  /** Ollama: the server's address and the models it offered at the last check (T-0365). Its API key is in tokenEnc. */
  ollama?: OllamaServer | null;
  /** Ollama: what its sessions run without a permission card (T-0403, shared/ollamaPermit.ts); unset is `ask`. */
  ollamaPermit?: OllamaPermit;
}

export interface Settings extends SettingsView {
  accounts: StoredAccount[];
  /** The Jira API token, encrypted like an account token. */
  jiraTokenEnc?: string;
  /** The Telegram bot token, encrypted with safeStorage only (src/main/remote/telegramLink.ts). */
  telegramTokenEnc?: string;
  /** The bot and its owner (shared/remote.ts TelegramStored); the page gets AppState.telegram instead. */
  telegram?: unknown;
}

export const dataDir = () => (process.env.OMA_DATA_DIR ? path.resolve(process.env.OMA_DATA_DIR) : app.getPath('userData'));
const file = () => path.join(dataDir(), 'settings.json');

export const DEFAULTS: SettingsView = {
  language: 'en',
  // OMA_HOME stands in for the default home; the unit test runner points it at a temp folder (T-0415).
  home: process.env.OMA_HOME ? path.resolve(process.env.OMA_HOME) : path.join(os.homedir(), HOME_DIR),
  githubHost: '',
  notifications: true,
  notifyDone: true,
  quietFrom: '',
  quietTo: '',
  sound: 'chime',
  doneSound: DONE_SOUND_DEFAULT,
  soundVolume: 70,
  customSound: '',
  archiveDays: 7,
  memoryRemote: '',
  dispatcherModel: 'claude-sonnet-5-5',
  workerModel: 'claude-opus-5-5',
  designModel: 'claude-fable-5-2',
  dispatcherEffort: 'medium',
  workerEffort: 'high',
  effortPerTask: true,
  selfReview: true,
  maxWorkers: MAX_WORKERS_DEFAULT,
  waitSlotMinutes: WAIT_SLOT_DEFAULT,
  pauseFreesSlot: true,
  usageRefreshMins: USAGE_INTERVAL_DEFAULT,
  usageWarnAt: WARN_DEFAULT,
  usageForecast: true,
  usageNotify: true,
  usageSwitch: false,
  usageHold: false,
  usageHoldAt: HOLD_DEFAULT,
  taskBudgetUsd: 0,
  dayBudgetUsd: 0,
  askOff: [],
  awayRules: {},
  awayHours: AWAY_HOURS_DEFAULT,
  updateCheck: true,
  updateSource: 'release',
  quickKey: QUICK_KEY_DEFAULT,
  // Off until the local engine is there to hear (T-0202).
  voiceOn: false,
  voiceMode: VOICE_MODE_DEFAULT,
  voiceBy: 'whisper',
  voiceLang: 'ko',
  voiceTerms: [],
  voiceCorrect: true,
  jiraUrl: '',
  jiraEmail: '',
  jiraTokenSet: false,
  fontFamily: '',
  fontSize: FONT_SIZE_DEFAULT,
  theme: 'dark',
  themeLight: 'light',
  themeDark: 'dark',
  customThemes: [],
  mascot: false,
  mascotPack: BUILTIN_PACK,
  mascotWander: true,
  mascotSize: 'm',
  mascotMotion: 'full',
  claudeRules: true,
  claudeMemory: true,
  claudeConnectors: true,
  artifactAutoReply: true,
  memorySuggest: true,
  shellAsk: true,
  shellRelay: RELAY_WHEN_DEFAULT,
  shellProfile: true,
  background: true,
  openAtLogin: false,
  keepAwake: true,
  editor: EDITOR_DEFAULT,
  editorCmd: '',
  terminal: terminalsFor(process.platform)[0].id,
};

/**
 * A Claude model from the settings, for work that must run on Claude Code (a bot's task that plans first, has MCP
 * servers or only reads) and for the small helpers: the Dispatcher's model, unless that is a ChatGPT model,
 * which Claude Code cannot run, then the Workers' (see models.claudeHelperModel).
 */
export function claudeTaskModel(): string {
  const s = loadSettings();
  const isClaude = (m: string) => /^claude/i.test(m);
  return [s.dispatcherModel, s.workerModel].find(isClaude) ?? DEFAULTS.dispatcherModel;
}

let cache: Settings | null = null;
/**
 * settings.json could not be read this launch: where it was kept, and whether the last good copy took its place.
 * `locked`: it could not be opened at all, so it is as it was, in its own place.
 */
let unreadable: { aside: string; restored: boolean; locked: boolean } | null = null;
/** Nothing is written this launch: the unreadable settings.json had no good copy or could not be opened, so it stays as it is. */
let readOnly = false;

/** A file's text (null when there is none), or that it is there and could not be opened. */
function readText(f: string, waits?: readonly number[]): { text: string | null; locked: boolean } {
  try {
    return { text: readKept(f, waits), locked: false };
  } catch {
    return { text: null, locked: true }; // logged with settingsTrouble: the log's own folder comes from the settings
  }
}
/** The copy of the last settings.json that could be read, made at each launch that read it. */
const copyFile = () => path.join(dataDir(), 'settings.last-good.json');

/** What happened to an unreadable settings.json this launch (null when it was read), for the chat and the log. */
export const settingsTrouble = () => unreadable && { ...unreadable, readOnly };

/** Reads settings.json, or its last good copy when it cannot be read (shared/backup.ts settingsFrom). */
function readSettingsFile(): Partial<Settings> {
  const f = file();
  const { text, locked } = readText(f);
  const { text: copy, locked: copyLocked } = readText(copyFile(), READ_WAITS);
  const from = settingsFrom(locked ? 'locked' : text === null ? 'missing' : stateText(text), copyLocked ? 'locked' : stateText(copy));
  const parse = (s: string) => JSON.parse(s.replace(/^\uFEFF/, '')) as Partial<Settings>;
  if (from === 'file') {
    try { fs.writeFileSync(copyFile(), text!); } catch { /* the copy is a help, not a need */ }
    return parse(text!);
  }
  if (from === 'defaults') return {};
  const aside = locked ? f : path.join(dataDir(), `settings-broken-${Date.now()}.json`);
  if (!locked) try { fs.copyFileSync(f, aside); } catch { /* it stays where it is */ }
  const restored = from === 'copy' || from === 'copyReadOnly';
  unreadable = { aside, restored, locked };
  readOnly = from !== 'copy';
  return restored ? parse(copy!) : {};
}

export function loadSettings(): Settings {
  if (cache) return cache;
  const raw = readSettingsFile();
  cache = { ...DEFAULTS, ...raw, accounts: (Array.isArray(raw.accounts) ? raw.accounts : []).map(fixAccount) };
  // Task-end notifications got a switch of their own; the old one they shared with decisions is dropped.
  cache.notifyDone = notifyDoneFrom(raw);
  delete (cache as { notifyResults?: boolean }).notifyResults;
  // T-0481: Roam over chat became Roam the window (mascotWander, on by default); the old switch is dropped.
  delete (cache as { mascotRoam?: boolean }).mascotRoam;
  fix(cache);
  return cache;
}

/** Clean values so a hand-edited settings.json or bad input never breaks the UI or the Worker limit. */
function fix(s: SettingsView) {
  s.fontFamily = normalizeFontFamily(s.fontFamily);
  s.fontSize = clampFontSize(s.fontSize);
  s.maxWorkers = clampMaxWorkers(s.maxWorkers);
  s.waitSlotMinutes = clampWaitSlot(s.waitSlotMinutes);
  s.pauseFreesSlot = s.pauseFreesSlot !== false;
  s.usageRefreshMins = clampUsageMins(s.usageRefreshMins);
  s.usageWarnAt = clampWarnAt(s.usageWarnAt);
  s.usageHold = s.usageHold === true;
  s.usageHoldAt = clampHoldAt(s.usageHoldAt);
  s.taskBudgetUsd = clampBudget(s.taskBudgetUsd);
  s.dayBudgetUsd = clampBudget(s.dayBudgetUsd);
  s.askOff = cleanAskOff(s.askOff);
  s.awayRules = cleanAwayRules(s.awayRules);
  s.updateSource = cleanSource(s.updateSource);
  s.awayHours = cleanAwayHours(s.awayHours);
  s.customThemes = cleanCustomThemes(s.customThemes);
  Object.assign(s, cleanMascotSettings(s));
  s.theme = cleanTheme(s.theme, s.customThemes.map((c) => c.id));
  s.themeLight = cleanSlot(s.themeLight, s.customThemes, 'light');
  s.themeDark = cleanSlot(s.themeDark, s.customThemes, 'dark');
  s.quietFrom = cleanTime(s.quietFrom);
  s.quietTo = cleanTime(s.quietTo);
  s.doneSound = cleanDoneSound(s.doneSound);
  s.quickKey = normalizeQuickKey(String(s.quickKey ?? '')) ?? QUICK_KEY_DEFAULT;
  s.voiceOn = s.voiceOn === true;
  s.voiceMode = cleanVoiceMode(s.voiceMode);
  s.shellRelay = cleanRelayWhen(s.shellRelay);
  s.voiceBy = cleanVoiceBy(s.voiceBy);
  s.voiceLang = cleanVoiceLang(s.voiceLang);
  s.voiceTerms = cleanTerms(s.voiceTerms);
  s.voiceCorrect = s.voiceCorrect !== false;
  s.editor = cleanEditor(s.editor);
  s.editorCmd = cleanEditorCmd(s.editorCmd);
  s.terminal = cleanTerminal(s.terminal, process.platform);
}

function fixAccount(a: Partial<StoredAccount>): StoredAccount {
  const permit = a.provider === 'ollama' ? cleanPermit(a.ollamaPermit) : null;
  return {
    id: a.id ?? uid(),
    label: a.label ?? 'Account',
    kind: a.kind ?? 'token',
    plan: a.plan ?? 'team',
    provider: a.provider ?? 'claude',
    planLabel: a.planLabel ?? null,
    windowMins: a.windowMins ?? null,
    tokenEnc: a.tokenEnc ?? '',
    fiveHour: a.fiveHour ?? { utilization: null, resetsAt: null },
    sevenDay: a.sevenDay ?? { utilization: null, resetsAt: null },
    usageUpdatedAt: a.usageUpdatedAt ?? null,
    usageSource: a.usageSource ?? null,
    limitedUntil: a.limitedUntil ?? null,
    lastAssignedAt: a.lastAssignedAt ?? null,
    lastError: a.lastError ?? null,
    usageBackoffUntil: a.usageBackoffUntil ?? null,
    usageProbe: a.usageProbe ?? false,
    pace: cleanPace(a.pace),
    // Saved before the switch existed, or an hour that has passed: on.
    ...cleanPause(a),
    ...(a.provider === 'ollama' ? { ollama: cleanOllama(a.ollama) } : {}),
    ...(permit ? { ollamaPermit: permit } : {}),
  };
}

export function saveSettings() {
  if (cache && !readOnly) writeJsonAtomic(file(), cache);
}

export function updateSettings(patch: Partial<SettingsView>) {
  const s = loadSettings();
  // A patch from the window never replaces what only the main process writes: accounts and stored tokens.
  const { accounts: _a, jiraTokenEnc: _j, telegramTokenEnc: _t, telegram: _g, ...safe } = patch as Partial<Settings>;
  Object.assign(s, safe);
  fix(s);
  saveSettings();
}

export function encryptToken(token: string): string {
  if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(token).toString('base64');
  // Where encryption is unavailable (some Linux setups), at least mark it as raw.
  return 'raw:' + Buffer.from(token, 'utf8').toString('base64');
}

export function decryptToken(enc: string): string {
  if (!enc) return '';
  if (enc.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(enc.slice(4), 'base64'));
  if (enc.startsWith('raw:')) return Buffer.from(enc.slice(4), 'base64').toString('utf8');
  return '';
}

export function settingsView(): SettingsView {
  const { accounts: _a, jiraTokenEnc, telegramTokenEnc: _t, telegram: _g, ...rest } = loadSettings();
  return { ...rest, jiraTokenSet: !!jiraTokenEnc };
}

/** Stores the Jira token encrypted; an empty one removes it. */
export function updateJiraToken(token: string) {
  const s = loadSettings();
  s.jiraTokenEnc = token ? encryptToken(token) : '';
  saveSettings();
}

export function jiraToken(): string {
  const enc = loadSettings().jiraTokenEnc;
  return enc ? decryptToken(enc) : '';
}
