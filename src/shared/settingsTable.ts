// Every setting of the app, one row each (T-0640): its key, its type, what a new install has, and how a stored or sent
// value is cleaned. The settings' type (SettingsView), the defaults and the clean-up all come from this table, so a new
// setting is a new row. The rows are in the order settings.json holds them.
import type { Effort, Lang, SoundName } from './types';
import { AWAY_HOURS_DEFAULT, cleanAwayHours, cleanAwayRules } from './awayMode';
import { clampBudget } from './budget';
import { cleanCustomThemes, type CustomTheme } from './customThemes';
import { FONT_SIZE_DEFAULT, clampFontSize, normalizeFontFamily } from './font';
import { cleanAskOff } from './grants';
import { cleanMascotSettings } from './mascot';
import { cleanTime } from './notifyRules';
import { EDITOR_DEFAULT, cleanEditor, cleanEditorCmd, cleanTerminal, terminalsFor, type EditorId, type TerminalId } from './openWith';
import { QUICK_KEY_DEFAULT, normalizeQuickKey } from './quickKey';
import { RELAY_WHEN_DEFAULT, cleanRelayWhen, type RelayWhen } from './shellRelay';
import { MAX_WORKERS_DEFAULT, WAIT_SLOT_DEFAULT, clampMaxWorkers, clampWaitSlot } from './slots';
import { DONE_SOUND_DEFAULT, cleanDoneSound } from './sounds';
import { cleanSlot, cleanTheme } from './theme';
import { cleanSource, type UpdateSource } from './update';
import { USAGE_INTERVAL_DEFAULT, clampUsageMins } from './usage';
import { WARN_DEFAULT, clampWarnAt } from './usageForecast';
import { HOLD_DEFAULT, clampHoldAt } from './usageHold';
import { VOICE_MODE_DEFAULT, cleanVoiceBy, cleanVoiceLang, cleanVoiceMode, type VoiceBy, type VoiceLang, type VoiceMode } from './voice';
import { cleanTerms } from './voiceTerms';

/** The computer the settings are for: its OS (process.platform) and the IDE home a new install gets. */
export interface Computer { platform: string; home: string }

/** All the settings as they were stored or sent, before any clean-up. */
type Given = Readonly<Record<string, unknown>>;

/** One setting. The settings screen's own columns (control, section, label) go here too. */
export interface Setting<T> {
  /** What a new install has; a function when it goes by the computer. */
  default: T | ((pc: Computer) => T);
  /**
   * The value to use for a stored or sent one, so a hand-edited file or bad input never breaks the app; left out, the
   * value is taken as it is. `given` is for a value that goes by another setting: not cleaned yet, whatever the order.
   */
  clean?: (v: unknown, given: Given, pc: Computer) => T;
}
const setting = <T>(s: Setting<T>) => s;

/** A switch: only a stored `true` turns it on, or only a stored `false` turns it off. */
const onlyTrue = (v: unknown) => v === true;
const unlessFalse = (v: unknown) => v !== false;

/** The mascot's rules clean its settings together (shared/mascot.ts); a row takes its own from them. */
type Mascot = ReturnType<typeof cleanMascotSettings>;
const mascot = <K extends keyof Mascot>(key: K) => setting<Mascot[K]>({
  default: cleanMascotSettings({})[key],
  clean: (v) => cleanMascotSettings({ [key]: v })[key],
});

export const SETTINGS = {
  language: setting<Lang>({ default: 'en' }),
  home: setting<string>({ default: (pc) => pc.home }),
  githubHost: setting<string>({ default: '' }),
  /** OS notification when a decision is needed */
  notifications: setting<boolean>({ default: true }),
  /** OS notification when a task ends, a PR is merged or closed, or a release is out; separate from `notifications`. */
  notifyDone: setting<boolean>({ default: true }),
  /** Do-not-disturb hours as "HH:MM"; both empty = off. No sound and no OS notification inside them. */
  quietFrom: setting<string>({ default: '', clean: cleanTime }),
  quietTo: setting<string>({ default: '', clean: cleanTime }),
  sound: setting<SoundName>({ default: 'chime' }),
  /** The sound when a task ends (shared/sounds.ts, DONE_SOUNDS); 'none' is silent. Same volume as `sound`. */
  doneSound: setting<SoundName>({ default: DONE_SOUND_DEFAULT, clean: cleanDoneSound }),
  soundVolume: setting<number>({ default: 70 }),
  customSound: setting<string>({ default: '' }),
  archiveDays: setting<number>({ default: 7 }),
  memoryRemote: setting<string>({ default: '' }),
  dispatcherModel: setting<string>({ default: 'claude-sonnet-5-5' }),
  workerModel: setting<string>({ default: 'claude-opus-5-5' }),
  designModel: setting<string>({ default: 'claude-fable-5-2' }),
  dispatcherEffort: setting<Effort>({ default: 'medium' }),
  workerEffort: setting<Effort>({ default: 'high' }),
  /** Let the Dispatcher pick a different effort per task. */
  effortPerTask: setting<boolean>({ default: true }),
  /** Code tasks have a reviewer subagent check the diff before the PR opens (small changes skip it). */
  selfReview: setting<boolean>({ default: true }),
  /** Workers running at once (1–8). More tasks wait in the queue for a free slot. */
  maxWorkers: setting<number>({ default: MAX_WORKERS_DEFAULT, clean: clampMaxWorkers }),
  /** Minutes a Worker waiting for an answer keeps its slot; 0 = for as long as it waits. */
  waitSlotMinutes: setting<number>({ default: WAIT_SLOT_DEFAULT, clean: clampWaitSlot }),
  /** A paused task gives its Worker slot back (T-0494); off, it keeps the slot until resumed. */
  pauseFreesSlot: setting<boolean>({ default: true, clean: unlessFalse }),
  /** Minutes between rounds of reading usage (shared/usage USAGE_INTERVALS); 0 = only by hand. */
  usageRefreshMins: setting<number>({ default: USAGE_INTERVAL_DEFAULT, clean: clampUsageMins }),
  /** Usage past this share (80, 90 or 95%) shows the warning chip on the strip (shared/usageForecast.ts). */
  usageWarnAt: setting<number>({ default: WARN_DEFAULT, clean: clampWarnAt }),
  /** The warning says when the window runs out at the pace so far. */
  usageForecast: setting<boolean>({ default: true }),
  /** An OS notification when an account crosses the threshold, once per window period. */
  usageNotify: setting<boolean>({ default: true }),
  /** An account past the threshold takes no new work while another is under it. */
  usageSwitch: setting<boolean>({ default: false }),
  /** New tasks wait while every account runs out before its reset (shared/usageHold.ts); off at first. */
  usageHold: setting<boolean>({ default: false, clean: onlyTrue }),
  /** …from this many minutes before the forecast run-out (30, 60 or 120). */
  usageHoldAt: setting<number>({ default: HOLD_DEFAULT, clean: clampHoldAt }),
  /** Default budget of a task in USD (API-equivalent; shared/budget.ts); 0 = none. */
  taskBudgetUsd: setting<number>({ default: 0, clean: clampBudget }),
  /** Budget of a day's tasks in USD; 0 = none. */
  dayBudgetUsd: setting<number>({ default: 0, clean: clampBudget }),
  /** Always-ask rules the user switched off (keys of shared/grants.ts ASK_RULES). */
  askOff: setting<string[]>({ default: [], clean: cleanAskOff }),
  /** What each always-ask rule does while Away is on (shared/awayMode.ts); a rule left out waits. */
  awayRules: setting<Partial<Record<string, 'wait' | 'judge' | 'allow'>>>({ default: {}, clean: cleanAwayRules }),
  /** How long Away lasts once turned on, in hours; 0 until it is turned off. */
  awayHours: setting<number>({ default: AWAY_HOURS_DEFAULT, clean: cleanAwayHours }),
  /** Look for a newer release on GitHub. */
  updateCheck: setting<boolean>({ default: true }),
  /** Where updates come from: releases, or main built on this computer (T-0491; installed Windows builds). */
  updateSource: setting<UpdateSource>({ default: 'release', clean: cleanSource }),
  /** System-wide shortcut for the quick message box, in Electron's spelling; empty = off. */
  quickKey: setting<string>({ default: QUICK_KEY_DEFAULT, clean: (v) => normalizeQuickKey(String(v ?? '')) ?? QUICK_KEY_DEFAULT }),
  /**
   * Voice input: the mic by the send button and its key (Ctrl/Cmd+Shift+M), and how a press of them works. Off until
   * the local engine is there to hear (T-0202).
   */
  voiceOn: setting<boolean>({ default: false, clean: onlyTrue }),
  voiceMode: setting<VoiceMode>({ default: VOICE_MODE_DEFAULT, clean: cleanVoiceMode }),
  /** The app's whisper.cpp, or the system's dictation (shared/voice.ts VoiceBy). */
  voiceBy: setting<VoiceBy>({ default: 'whisper', clean: cleanVoiceBy }),
  voiceLang: setting<VoiceLang>({ default: 'ko', clean: cleanVoiceLang }),
  /** Words voice input should write as the user does (repository and code names), added in Settings › Voice. */
  voiceTerms: setting<string[]>({ default: [], clean: cleanTerms }),
  /** A quick Claude pass fixes the names in what was heard (voice/correct.ts). */
  voiceCorrect: setting<boolean>({ default: true, clean: unlessFalse }),
  /** Jira site address, and the account's email (Jira Cloud; empty for a Data Center personal access token). */
  jiraUrl: setting<string>({ default: '' }),
  jiraEmail: setting<string>({ default: '' }),
  /** A Jira token is stored. The token itself never leaves the main process. */
  jiraTokenSet: setting<boolean>({ default: false }),
  /** UI font. Empty = system font. Several can be listed, separated by commas. */
  fontFamily: setting<string>({ default: '', clean: normalizeFontFamily }),
  /** Base text size (px). Other sizes scale with it. */
  fontSize: setting<number>({ default: FONT_SIZE_DEFAULT, clean: clampFontSize }),
  /** Appearance: a theme id (shared/themes.ts), or `system` for the OS's look with themeLight / themeDark (shared/theme.ts). */
  theme: setting<string>({ default: 'dark', clean: (v, given) => cleanTheme(v, cleanCustomThemes(given.customThemes).map((c) => c.id)) }),
  /** The theme under `system` while the OS is light. */
  themeLight: setting<string>({ default: 'light', clean: (v, given) => cleanSlot(v, cleanCustomThemes(given.customThemes), 'light') }),
  /** The theme under `system` while the OS is dark. */
  themeDark: setting<string>({ default: 'dark', clean: (v, given) => cleanSlot(v, cleanCustomThemes(given.customThemes), 'dark') }),
  /** Themes imported from VS Code theme files or started from a built-in (shared/customThemes.ts). */
  customThemes: setting<CustomTheme[]>({ default: [], clean: cleanCustomThemes }),
  /** The mascot (shared/mascot.ts): shown, its pack's id, roaming the window (else it keeps to its home), its size and how much it moves. */
  mascot: mascot('mascot'),
  mascotPack: mascot('mascotPack'),
  mascotWander: mascot('mascotWander'),
  mascotSize: mascot('mascotSize'),
  mascotMotion: mascot('mascotMotion'),
  /** Give agents the user's Claude Code rules (~/.claude/CLAUDE.md, rules/*.md). */
  claudeRules: setting<boolean>({ default: true }),
  /** Workers read and write the Claude Code memory of their repository's checkout. */
  claudeMemory: setting<boolean>({ default: true }),
  /** claude.ai connectors (Claude Docs) and the Artifact tool in the Dispatcher's and Workers' Claude sessions. */
  claudeConnectors: setting<boolean>({ default: true }),
  /** With the connectors on: sessions may reply to comments on their artifacts without asking (ArtifactComments). */
  artifactAutoReply: setting<boolean>({ default: true }),
  /** Offer to remember reusable facts from decision answers and corrections. */
  memorySuggest: setting<boolean>({ default: true }),
  /** A "!" run or a saved script the user ran hands its result to the Dispatcher, which takes a turn for it. */
  shellAsk: setting<boolean>({ default: true }),
  /** When a "!" run's result goes on to a Worker by itself (shared/shellRelay.ts RelayWhen). */
  shellRelay: setting<RelayWhen>({ default: RELAY_WHEN_DEFAULT, clean: cleanRelayWhen }),
  /** "!" lines, saved scripts and the side terminal run in an interactive shell with the user's rc files or PowerShell profile (shared/shell.ts shellArgs). */
  shellProfile: setting<boolean>({ default: true }),
  /** Closing the window leaves the app working, with an icon in the tray. */
  background: setting<boolean>({ default: true }),
  /** Start with the window hidden when the user signs in to the OS. */
  openAtLogin: setting<boolean>({ default: false }),
  /** The computer does not sleep while a Worker works or the Dispatcher is in a turn (shared/awake.ts). */
  keepAwake: setting<boolean>({ default: true }),
  /** The editor a Worker's folder opens in (shared/openWith.ts), and the command when it is 'custom'. */
  editor: setting<EditorId>({ default: EDITOR_DEFAULT, clean: cleanEditor }),
  editorCmd: setting<string>({ default: '', clean: cleanEditorCmd }),
  /** The terminal "Open in terminal" starts. */
  terminal: setting<TerminalId>({ default: (pc) => terminalsFor(pc.platform)[0].id, clean: (v, _given, pc) => cleanTerminal(v, pc.platform) }),
};

type Values = { [K in keyof typeof SETTINGS]: (typeof SETTINGS)[K] extends Setting<infer T> ? T : never };

/** The settings as the window sees them. */
export interface SettingsView extends Values {
  /** The user picked updateSource in Settings (T-0519); until then the source follows shared/update.ts sourceOf. Kept by the app, with no default. */
  updateSourcePicked?: boolean;
}

const rows = Object.entries(SETTINGS) as [keyof Values, Setting<unknown>][];

/** What a new install on this computer starts with. */
export function defaultSettings(pc: Computer): SettingsView {
  return Object.fromEntries(rows.map(([key, { default: d }]) => [key, typeof d === 'function' ? d(pc) : d])) as Values;
}

/** The cleaned value of every setting that has a clean-up, to put over `given`, which is not changed. */
export function cleanSettings(given: SettingsView, pc: Computer): Partial<SettingsView> {
  const all: Given = { ...given };
  return Object.fromEntries(rows.flatMap(([key, { clean }]) => (clean ? [[key, clean(all[key], all, pc)]] : [])));
}
