// Every setting of the app, one row each (T-0640): its key, its type, what a new install has, and how a stored or sent
// value is cleaned, and its row on the Settings screen (T-0639). The settings' type (SettingsView), the defaults, the
// clean-up, the screen's rows and what its form reads all come from this table, so a new setting is a new row and its
// words. The settings of one section are in the order the screen shows them.
import { EFFORTS, type Effort, type Lang, type SoundName } from './types';
import { AWAY_HOURS_DEFAULT, cleanAwayHours, cleanAwayRules } from './awayMode';
import { BUDGET_MAX, clampBudget } from './budget';
import { clampCores, defaultCores } from './cpuLimit';
import { DISPATCHER_COMPACT_DEFAULT, DISPATCHER_COMPACT_SIZES, WORKER_COMPACT_DEFAULT, WORKER_COMPACT_SIZES, cleanDispatcherCompact, cleanWorkerCompact, kTokens } from './context';
import { cleanCustomThemes, type CustomTheme } from './customThemes';
import { FONT_SIZE_DEFAULT, FONT_SIZE_MAX, FONT_SIZE_MIN, clampFontSize, normalizeFontFamily } from './font';
import { cleanAskOff } from './grants';
import { MASCOT_SIZES, cleanMascotSettings } from './mascot';
import { cleanTime, typedTime } from './notifyRules';
import { EDITOR_DEFAULT, cleanEditor, cleanEditorCmd, cleanTerminal, terminalsFor, type EditorId, type TerminalId } from './openWith';
import { QUICK_KEY_DEFAULT, normalizeQuickKey } from './quickKey';
import { hostOnly, choices, stepMax, type Section, type SettingRow } from './settingsRow';
import { RELAY_WHEN, RELAY_WHEN_DEFAULT, cleanRelayWhen, type RelayWhen } from './shellRelay';
import { MAX_WORKERS_DEFAULT, MAX_WORKERS_MAX, MAX_WORKERS_MIN, WAIT_SLOT_DEFAULT, WAIT_SLOT_MAX, clampMaxWorkers, clampWaitSlot } from './slots';
import { DECISION_SOUNDS, DONE_SOUNDS, DONE_SOUND_DEFAULT, cleanDoneSound } from './sounds';
import { cleanSlot, cleanTheme } from './theme';
import { cleanUiValues, type UiNumbers } from './uiValues';
import { cleanSource, type UpdateSource } from './update';
import { USAGE_INTERVAL_DEFAULT, clampUsageMins } from './usage';
import { WARN_DEFAULT, WARN_LEVELS, clampWarnAt } from './usageForecast';
import { HOLD_DEFAULT, HOLD_LEVELS, clampHoldAt } from './usageHold';
import { VOICE_MODE_DEFAULT, cleanVoiceBy, cleanVoiceLang, cleanVoiceMode, type VoiceBy, type VoiceLang, type VoiceMode } from './voice';
import { cleanTerms } from './voiceTerms';

/** The computer the settings are for: its OS (process.platform), its logical processors, and the IDE home a new install gets. */
export interface Computer { platform: string; cores: number; home: string }

/** All the settings as they were stored or sent, before any clean-up. */
type Given = Readonly<Record<string, unknown>>;

/** One setting. */
export interface Setting<T> {
  /** What a new install has; a function when it goes by the computer. */
  default: T | ((pc: Computer) => T);
  /**
   * The value to use for a stored or sent one, so a hand-edited file or bad input never breaks the app; left out, the
   * value is taken as it is. `given` is for a value that goes by another setting: not cleaned yet, whatever the order.
   */
  clean?: (v: unknown, given: Given, pc: Computer) => T;
  /** Its row on the Settings screen (shared/settingsRow.ts); left out for one that is set elsewhere or has a list there. */
  row?: SettingRow<T>;
}
const setting = <T>(s: Setting<T>) => s;

/** A switch: only a stored `true` turns it on, or only a stored `false` turns it off. */
const onlyTrue = (v: unknown) => v === true;
const unlessFalse = (v: unknown) => v !== false;

/** The mascot's rules clean its settings together (shared/mascot.ts); a row takes its own from them. */
type Mascot = ReturnType<typeof cleanMascotSettings>;
const mascot = <K extends keyof Mascot>(key: K, row: SettingRow<Mascot[K]>) => setting<Mascot[K]>({
  default: cleanMascotSettings({})[key],
  clean: (v) => cleanMascotSettings({ [key]: v })[key],
  row,
});

const EFFORT_CHOICES = choices(EFFORTS, (e) => `effort.${e}`);
const soundChoices = (list: readonly SoundName[]) => choices(list, (x) => `sound.${x}`);

export const SETTINGS = {
  language: setting<Lang>({
    default: 'en',
    row: { control: 'seg', id: 'set-lang', section: 'general.app', label: 'set.language', options: [{ value: 'en', label: { text: 'English' } }, { value: 'ko', label: { text: '한국어' } }] },
  }),
  home: setting<string>({
    default: (pc) => pc.home,
    row: { control: 'own', id: 'set-home', section: 'workspace.folders', label: 'set.home', read: (v, saved) => v || saved },
  }),
  githubHost: setting<string>({
    default: '',
    row: { control: 'text', id: 'set-gh', section: 'integrations.github', label: 'set.ghHost', placeholder: { text: 'github.com' }, read: hostOnly },
  }),
  /** OS notification when a decision is needed */
  notifications: setting<boolean>({
    default: true,
    row: { control: 'switch', id: 'set-noti', section: 'alerts.notices', label: 'set.osNoti' },
  }),
  /** OS notification when a task ends, a PR is merged or closed, or a release is out; separate from `notifications`. */
  notifyDone: setting<boolean>({
    default: true,
    row: { control: 'switch', id: 'set-nres', section: 'alerts.notices', label: 'set.notiResults' },
  }),
  /** Do-not-disturb hours as "HH:MM"; both empty = off. No sound and no OS notification inside them. */
  quietFrom: setting<string>({
    default: '', clean: cleanTime,
    row: { control: 'own', id: 'set-qfrom', section: 'alerts.notices', label: 'set.quiet', read: typedTime },
  }),
  quietTo: setting<string>({
    default: '', clean: cleanTime,
    row: { control: 'own', id: 'set-qto', section: 'alerts.notices', label: 'set.quietTo', read: typedTime },
  }),
  sound: setting<SoundName>({
    default: 'chime',
    row: { control: 'seg', id: 'set-sound', section: 'alerts.sounds', label: 'set.sound', options: soundChoices(DECISION_SOUNDS), change: 'sound-kind', cls: 'wrap' },
  }),
  customSound: setting<string>({
    default: '',
    row: { control: 'text', id: 'set-sfile', section: 'alerts.sounds', label: 'set.soundFile', placeholder: { text: 'mp3, wav, ogg, m4a' }, cls: 'custom-row' },
  }),
  /** The sound when a task ends (shared/sounds.ts, DONE_SOUNDS); 'none' is silent. Same volume as `sound`. */
  doneSound: setting<SoundName>({
    default: DONE_SOUND_DEFAULT, clean: cleanDoneSound,
    row: { control: 'seg', id: 'set-dsound', section: 'alerts.sounds', label: 'set.doneSound', options: soundChoices(DONE_SOUNDS), cls: 'wrap', needs: 'notifyDone' },
  }),
  soundVolume: setting<number>({
    default: 70,
    row: { control: 'slider', id: 'set-vol', section: 'alerts.sounds', label: 'set.volume', cls: 'vol' },
  }),
  archiveDays: setting<number>({
    default: 7,
    row: { control: 'step', id: 'set-arch', section: 'workspace.folders', label: 'set.archive', min: 0, max: 90, unit: 'set.unitDays' },
  }),
  memoryRemote: setting<string>({
    default: '',
    row: { control: 'text', id: 'set-mem', section: 'memory.ide', label: 'set.memRemote', placeholder: { text: 'https://github.com/me/agent-memory.git' } },
  }),
  dispatcherModel: setting<string>({
    default: 'claude-sonnet-5-5',
    row: { control: 'model', id: 'set-dm', section: 'models.dispatcher', label: 'set.model', name: { text: 'Dispatcher' } },
  }),
  workerModel: setting<string>({
    default: 'claude-opus-5-5',
    row: { control: 'model', id: 'set-wm', section: 'models.workers', label: 'set.model', name: { text: 'Worker' } },
  }),
  designModel: setting<string>({
    default: 'claude-fable-5-2',
    row: { control: 'model', id: 'set-fm', section: 'models.workers', label: 'set.design' },
  }),
  dispatcherEffort: setting<Effort>({
    default: 'medium',
    row: { control: 'seg', id: 'set-de', section: 'models.dispatcher', label: 'set.effort', options: EFFORT_CHOICES, cls: 'wrap' },
  }),
  workerEffort: setting<Effort>({
    default: 'high',
    row: { control: 'seg', id: 'set-we', section: 'models.workers', label: 'set.defaultEffort', name: 'set.effort', options: EFFORT_CHOICES, cls: 'wrap' },
  }),
  /** Let the Dispatcher pick a different effort per task. */
  effortPerTask: setting<boolean>({
    default: true,
    row: { control: 'switch', id: 'set-ept', section: 'models.workers', label: 'set.effortPerTask' },
  }),
  /** Code tasks have a reviewer subagent check the diff before the PR opens (small changes skip it). */
  selfReview: setting<boolean>({
    default: true,
    row: { control: 'switch', id: 'set-srev', section: 'workers.review', label: 'set.selfReview' },
  }),
  /** Workers running at once (1–8). More tasks wait in the queue for a free slot. */
  maxWorkers: setting<number>({
    default: MAX_WORKERS_DEFAULT, clean: clampMaxWorkers,
    row: { control: 'step', id: 'set-maxw', section: 'workers.run', label: 'set.maxWorkers', min: MAX_WORKERS_MIN, max: MAX_WORKERS_MAX },
  }),
  /** Logical processors for all Workers and the merge queue's checks together (T-0961, shared/cpuLimit.ts). */
  cpuCores: setting<number>({
    default: (pc) => defaultCores(pc.cores), clean: (v, _given, pc) => clampCores(v, pc.cores),
    row: { control: 'step', id: 'set-cpu', section: 'workers.run', label: 'set.cpuCores', min: 1, max: 'cores' },
  }),
  /** Minutes a Worker waiting for an answer keeps its slot; 0 = for as long as it waits. */
  waitSlotMinutes: setting<number>({
    default: WAIT_SLOT_DEFAULT, clean: clampWaitSlot,
    row: { control: 'step', id: 'set-wslot', section: 'workers.run', label: 'set.waitSlot', min: 0, max: WAIT_SLOT_MAX, unit: 'set.unitMin' },
  }),
  /** A paused task gives its Worker slot back (T-0494); off, it keeps the slot until resumed. */
  pauseFreesSlot: setting<boolean>({
    default: true, clean: unlessFalse,
    row: { control: 'switch', id: 'set-pslot', section: 'workers.run', label: 'set.pauseSlot' },
  }),
  /** Context size at which a Worker is compacted in the middle of its task (T-0727, shared/context.ts). */
  workerCompactAt: setting<number>({
    default: WORKER_COMPACT_DEFAULT, clean: cleanWorkerCompact,
    row: { control: 'seg', id: 'set-wctx', section: 'workers.run', label: 'set.workerContext', options: choices(WORKER_COMPACT_SIZES, (n) => ({ text: kTokens(n) })), cls: 'wrap' },
  }),
  /** Context size from which the Dispatcher is compacted (T-0919, shared/context.ts). */
  dispatcherCompactAt: setting<number>({
    default: DISPATCHER_COMPACT_DEFAULT, clean: cleanDispatcherCompact,
    row: { control: 'seg', id: 'set-dctx', section: 'workers.run', label: 'set.dispatcherContext', options: choices(DISPATCHER_COMPACT_SIZES, (n) => ({ text: kTokens(n) })), cls: 'wrap' },
  }),
  /** Minutes between rounds of reading usage (shared/usage USAGE_INTERVALS); 0 = only by hand. */
  usageRefreshMins: setting<number>({ default: USAGE_INTERVAL_DEFAULT, clean: clampUsageMins }),
  /** Usage past this share (80, 90 or 95%) shows the warning chip on the strip (shared/usageForecast.ts). */
  usageWarnAt: setting<number>({
    default: WARN_DEFAULT, clean: clampWarnAt,
    row: { control: 'seg', id: 'set-uwarn', section: 'accounts.warn', label: 'acc.warnAt', options: choices(WARN_LEVELS, (n) => ({ text: `${n}%` })) },
  }),
  /** The warning says when the window runs out at the pace so far. */
  usageForecast: setting<boolean>({
    default: true,
    row: { control: 'switch', id: 'set-ufc', section: 'accounts.warn', label: 'acc.forecast' },
  }),
  /** An OS notification when an account crosses the threshold, once per window period. */
  usageNotify: setting<boolean>({
    default: true,
    row: { control: 'switch', id: 'set-unoti', section: 'accounts.warn', label: 'acc.usageNoti' },
  }),
  /** An account past the threshold takes no new work while another is under it. */
  usageSwitch: setting<boolean>({
    default: false,
    row: { control: 'switch', id: 'set-uswitch', section: 'accounts.warn', label: 'acc.usageSwitch' },
  }),
  /** New tasks wait while every account runs out before its reset (shared/usageHold.ts); off at first. */
  usageHold: setting<boolean>({
    default: false, clean: onlyTrue,
    row: { control: 'switch', id: 'set-uhold', section: 'accounts.warn', label: 'acc.usageHold' },
  }),
  /** …from this many minutes before the forecast run-out (30, 60 or 120). */
  usageHoldAt: setting<number>({
    default: HOLD_DEFAULT, clean: clampHoldAt,
    row: { control: 'seg', id: 'set-uholdat', section: 'accounts.warn', label: 'acc.holdAt', options: choices(HOLD_LEVELS, (n) => `acc.holdAt.${n}`), needs: 'usageHold' },
  }),
  /** Default budget of a task in USD (API-equivalent; shared/budget.ts); 0 = none. */
  taskBudgetUsd: setting<number>({
    default: 0, clean: clampBudget,
    row: { control: 'step', id: 'set-tbudget', section: 'accounts.budget', label: 'acc.taskBudget', min: 0, max: BUDGET_MAX, unit: 'set.unitUsd', zero: 'set.none' },
  }),
  /** Budget of a day's tasks in USD; 0 = none. */
  dayBudgetUsd: setting<number>({
    default: 0, clean: clampBudget,
    row: { control: 'step', id: 'set-dbudget', section: 'accounts.budget', label: 'acc.dayBudget', min: 0, max: BUDGET_MAX, unit: 'set.unitUsd', zero: 'set.none' },
  }),
  /** Always-ask rules the user switched off (keys of shared/grants.ts ASK_RULES). */
  askOff: setting<string[]>({ default: [], clean: cleanAskOff }),
  /** A card for a call that auto mode was only unsure about (T-0717; one stored without it: shared/grants.ts askUnsureFrom). */
  askUnsure: setting<boolean>({
    default: true, clean: unlessFalse,
    row: { control: 'switch', id: 'ask-unsure', section: 'permissions.ask', label: 'set.askUnsure' },
  }),
  /** What each always-ask rule does while Away is on (shared/awayMode.ts); a rule left out waits. */
  awayRules: setting<Partial<Record<string, 'wait' | 'judge' | 'allow'>>>({ default: {}, clean: cleanAwayRules }),
  /** How long Away lasts once turned on, in hours; 0 until it is turned off. */
  awayHours: setting<number>({ default: AWAY_HOURS_DEFAULT, clean: cleanAwayHours }),
  /** Look for a newer release on GitHub. */
  updateCheck: setting<boolean>({
    default: true,
    row: { control: 'switch', id: 'set-upd', section: 'about.updates', label: 'set.updateCheck' },
  }),
  /** Where updates come from: releases, or main built on this computer (T-0491; installed Windows builds). */
  updateSource: setting<UpdateSource>({
    default: 'release', clean: cleanSource,
    row: { control: 'own', id: 'set-usrc', section: 'about.updates', label: 'upd.source' },
  }),
  /**
   * Voice input: the mic by the send button and its key (Ctrl/Cmd+Shift+M), and how a press of them works. Off until
   * the local engine is there to hear (T-0202).
   */
  voiceOn: setting<boolean>({
    default: false, clean: onlyTrue,
    row: { control: 'switch', id: 'set-von', section: 'voice.input', label: 'set.voiceOn' },
  }),
  /** The app's whisper.cpp, or the system's dictation (shared/voice.ts VoiceBy). */
  voiceBy: setting<VoiceBy>({
    default: 'whisper', clean: cleanVoiceBy,
    row: { control: 'seg', id: 'set-vby', section: 'voice.input', label: 'set.voiceBy', options: [{ value: 'whisper', label: 'set.voiceByWhisper' }, { value: 'os', label: 'set.voiceByOs' }], cls: 'wrap', needs: 'voiceOn' },
  }),
  voiceMode: setting<VoiceMode>({
    default: VOICE_MODE_DEFAULT, clean: cleanVoiceMode,
    row: { control: 'seg', id: 'set-vmode', section: 'voice.input', label: 'set.voiceMode', options: [{ value: 'both', label: 'set.voiceBoth' }, { value: 'ptt', label: 'set.voiceHold' }, { value: 'toggle', label: 'set.voiceTap' }], cls: 'wrap', needs: 'voiceOn' },
  }),
  voiceLang: setting<VoiceLang>({
    default: 'ko', clean: cleanVoiceLang,
    row: { control: 'seg', id: 'set-vlang', section: 'voice.input', label: 'set.voiceLang', options: [{ value: 'ko', label: { text: '한국어' } }, { value: 'en', label: { text: 'English' } }, { value: 'auto', label: 'set.voiceLangAuto' }], cls: 'wrap', needs: 'voiceOn' },
  }),
  /** Words voice input should write as the user does (repository and code names), added in Settings › Voice. */
  voiceTerms: setting<string[]>({ default: [], clean: cleanTerms }),
  /** A quick Claude pass fixes the names in what was heard (voice/correct.ts). */
  voiceCorrect: setting<boolean>({
    default: true, clean: unlessFalse,
    row: { control: 'switch', id: 'set-vfix', section: 'voice.engine', label: 'set.voiceFix', needs: 'voiceOn' },
  }),
  /** Jira site address, and the account's email (Jira Cloud; empty for a Data Center personal access token). */
  jiraUrl: setting<string>({
    default: '',
    row: { control: 'text', id: 'set-jurl', section: 'integrations.jira', label: 'set.jiraUrl', placeholder: { text: 'https://company.atlassian.net' }, code: true },
  }),
  jiraEmail: setting<string>({
    default: '',
    row: { control: 'text', id: 'set-jmail', section: 'integrations.jira', label: 'set.jiraEmail', code: true },
  }),
  /** A Jira token is stored. The token itself never leaves the main process. */
  jiraTokenSet: setting<boolean>({ default: false }),
  /** Appearance: a theme id (shared/themes.ts), or `system` for the OS's look with themeLight / themeDark (shared/theme.ts). */
  theme: setting<string>({
    default: 'dark', clean: (v, given) => cleanTheme(v, cleanCustomThemes(given.customThemes).map((c) => c.id)),
    row: { control: 'own', id: 'set-theme', section: 'display.look', label: 'set.theme' },
  }),
  /** The theme under `system` while the OS is light. */
  themeLight: setting<string>({
    default: 'light', clean: (v, given) => cleanSlot(v, cleanCustomThemes(given.customThemes), 'light'),
    row: { control: 'own', id: 'set-tlight', section: 'display.look', label: 'theme.slotLight' },
  }),
  /** The theme under `system` while the OS is dark. */
  themeDark: setting<string>({
    default: 'dark', clean: (v, given) => cleanSlot(v, cleanCustomThemes(given.customThemes), 'dark'),
    row: { control: 'own', id: 'set-tdark', section: 'display.look', label: 'theme.slotDark' },
  }),
  /** UI font. Empty = system font. Several can be listed, separated by commas. */
  fontFamily: setting<string>({
    default: '', clean: normalizeFontFamily,
    row: { control: 'own', id: 'set-font', section: 'display.look', label: 'set.font' },
  }),
  /** Base text size (px). Other sizes scale with it. */
  fontSize: setting<number>({
    default: FONT_SIZE_DEFAULT, clean: clampFontSize,
    row: { control: 'step', id: 'set-fsize', section: 'display.look', label: 'set.fontSize', min: FONT_SIZE_MIN, max: FONT_SIZE_MAX },
  }),
  /** Themes imported from VS Code theme files or started from a built-in (shared/customThemes.ts). */
  customThemes: setting<CustomTheme[]>({ default: [], clean: cleanCustomThemes }),
  /** Sizes, widths and spacing that differ from the app's own (shared/uiValues.ts); its text size, panel widths and colours are stored elsewhere. */
  uiValues: setting<UiNumbers>({ default: {}, clean: cleanUiValues }),
  /** The mascot (shared/mascot.ts): shown, its pack's id, roaming the window (else it keeps to its home), its size and how much it moves. */
  mascot: mascot('mascot', { control: 'switch', id: 'set-msc', section: 'display.mascot', label: 'mascot.on' }),
  mascotPack: mascot('mascotPack', { control: 'own', id: 'set-mpack', section: 'display.mascot', label: 'mascot.pack', needs: 'mascot' }),
  mascotWander: mascot('mascotWander', { control: 'switch', id: 'set-mroam', section: 'display.mascot', label: 'mascot.wander', needs: 'mascot' }),
  mascotSize: mascot('mascotSize', { control: 'seg', id: 'set-msize', section: 'display.mascot', label: 'mascot.size', options: choices(Object.keys(MASCOT_SIZES), (x) => ({ text: x.toUpperCase() })), needs: 'mascot' }),
  mascotMotion: mascot('mascotMotion', { control: 'seg', id: 'set-mmotion', section: 'display.mascot', label: 'mascot.motion', options: choices(['full', 'calm', 'still'] as const, (x) => `mascot.motion.${x}`), needs: 'mascot' }),
  /** Give agents the user's Claude Code rules (~/.claude/CLAUDE.md, rules/*.md). */
  claudeRules: setting<boolean>({
    default: true,
    row: { control: 'switch', id: 'set-crules', section: 'memory.claude', label: 'set.claudeRules' },
  }),
  /** Workers read and write the Claude Code memory of their repository's checkout. */
  claudeMemory: setting<boolean>({
    default: true,
    row: { control: 'switch', id: 'set-cmem', section: 'memory.claude', label: 'set.claudeMemory' },
  }),
  /** claude.ai connectors (Claude Docs) and the Artifact tool in the Dispatcher's and Workers' Claude sessions. */
  claudeConnectors: setting<boolean>({
    default: true,
    row: { control: 'switch', id: 'set-cconn', section: 'integrations.claude', label: 'set.claudeConnectors' },
  }),
  /** With the connectors on: sessions may reply to comments on their artifacts without asking (ArtifactComments). */
  artifactAutoReply: setting<boolean>({
    default: true,
    row: { control: 'switch', id: 'set-creply', section: 'integrations.claude', label: 'set.artifactAutoReply', needs: 'claudeConnectors' },
  }),
  /** Offer to remember reusable facts from decision answers and corrections. */
  memorySuggest: setting<boolean>({
    default: true,
    row: { control: 'switch', id: 'set-msug', section: 'memory.ide', label: 'set.memSuggest' },
  }),
  /** Offer to keep a kind of work the user asked for several times as a skill (T-0875). */
  skillSuggest: setting<boolean>({
    default: true,
    row: { control: 'switch', id: 'set-sksug', section: 'memory.ide', label: 'set.skillSuggest' },
  }),
  /** A "!" run or a saved script the user ran hands its result to the Dispatcher, which takes a turn for it. */
  shellAsk: setting<boolean>({ default: true }),
  /** "!" lines, saved scripts and the side terminal run in an interactive shell with the user's rc files or PowerShell profile (shared/shell.ts shellArgs). */
  shellProfile: setting<boolean>({
    default: true,
    row: { control: 'switch', id: 'set-shprof', section: 'workspace.shell', label: 'set.shellProfile' },
  }),
  /** When a "!" run's result goes on to a Worker by itself (shared/shellRelay.ts RelayWhen). */
  shellRelay: setting<RelayWhen>({
    default: RELAY_WHEN_DEFAULT, clean: cleanRelayWhen,
    row: { control: 'seg', id: 'set-shrelay', section: 'workspace.shell', label: 'set.shellRelay', options: choices(RELAY_WHEN, (x) => `set.shellRelay.${x}`) },
  }),
  /** Closing the window leaves the app working, with an icon in the tray. */
  background: setting<boolean>({
    default: true,
    row: { control: 'switch', id: 'set-bg', section: 'general.app', label: 'set.background' },
  }),
  /** Start with the window hidden when the user signs in to the OS. */
  openAtLogin: setting<boolean>({
    default: false,
    row: { control: 'switch', id: 'set-login', section: 'general.app', label: 'set.openAtLogin' },
  }),
  /** System-wide shortcut for the quick message box, in Electron's spelling; empty = off. */
  quickKey: setting<string>({
    default: QUICK_KEY_DEFAULT, clean: (v) => normalizeQuickKey(String(v ?? '')) ?? QUICK_KEY_DEFAULT,
    row: { control: 'own', id: 'set-qkey', section: 'general.app', label: 'set.quickKey', read: (v, saved) => normalizeQuickKey(v) ?? saved },
  }),
  /** The computer does not sleep while a Worker works or the Dispatcher is in a turn (shared/awake.ts). */
  keepAwake: setting<boolean>({
    default: true,
    row: { control: 'switch', id: 'set-awake', section: 'workers.run', label: 'set.keepAwake', cls: 'note' },
  }),
  /** The editor a Worker's folder opens in (shared/openWith.ts), and the command when it is 'custom'. */
  editor: setting<EditorId>({
    default: EDITOR_DEFAULT, clean: cleanEditor,
    row: { control: 'own', id: 'set-editor', section: 'workspace.open', label: 'set.editor' },
  }),
  editorCmd: setting<string>({
    default: '', clean: cleanEditorCmd,
    row: { control: 'own', id: 'set-ecmd', section: 'workspace.open', label: 'set.editorCmd', cls: 'ecmd' },
  }),
  /** The terminal "Open in terminal" starts. */
  terminal: setting<TerminalId>({
    default: (pc) => terminalsFor(pc.platform)[0].id, clean: (v, _given, pc) => cleanTerminal(v, pc.platform),
    row: { control: 'own', id: 'set-term', section: 'workspace.open', label: 'set.terminal' },
  }),
};

type Values = { [K in keyof typeof SETTINGS]: (typeof SETTINGS)[K] extends Setting<infer T> ? T : never };

/** The settings as the window sees them. */
export interface SettingsView extends Values {
  /** The user picked updateSource in Settings (T-0519); until then the source follows shared/update.ts sourceOf. Kept by the app, with no default. */
  updateSourcePicked?: boolean;
}

export type SettingKey = keyof Values;
const rows = Object.entries(SETTINGS) as [SettingKey, Setting<unknown>][];

/** What a new install on this computer starts with. */
export function defaultSettings(pc: Computer): SettingsView {
  return Object.fromEntries(rows.map(([key, { default: d }]) => [key, typeof d === 'function' ? d(pc) : d])) as Values;
}

/** The cleaned value of every setting that has a clean-up, to put over `given`, which is not changed. */
export function cleanSettings(given: SettingsView, pc: Computer): Partial<SettingsView> {
  const all: Given = { ...given };
  return Object.fromEntries(rows.flatMap(([key, { clean }]) => (clean ? [[key, clean(all[key], all, pc)]] : [])));
}

/** A setting with a row on the Settings screen. */
export interface ShownSetting { key: SettingKey; row: SettingRow<unknown> }
/** The settings on the screen, in the order of the table. */
export const SHOWN: readonly ShownSetting[] = rows.flatMap(([key, { row }]) => (row ? [{ key, row }] : []));
export const rowsOf = (section: Section): ShownSetting[] => SHOWN.filter((s) => s.row.section === section);

/**
 * The value a setting's field asks for. `typed` is a switch's state or the field's text, trimmed; `saved` the settings
 * in use. A number with no clean-up of its own is kept between the ends of its control.
 */
export function typedValue(key: SettingKey, typed: string | boolean, saved: SettingsView, pc: Pick<Computer, 'platform' | 'cores'>): unknown {
  const { row, clean } = SETTINGS[key] as Setting<unknown>;
  if (row?.read) return row.read(String(typed), saved[key]);
  if (clean) return clean(typed, { ...saved }, { ...pc, home: saved.home });
  if (row?.control === 'step') return between(typed, row.min, stepMax(row.max, pc.cores));
  return row?.control === 'slider' ? between(typed, 0, 100) : typed;
}
function between(v: unknown, min: number, max: number): number {
  const n = Math.round(Number(v));
  return Number.isNaN(n) ? min : Math.min(max, Math.max(min, n));
}
