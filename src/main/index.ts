import { app, BrowserWindow, Notification, shell, dialog, nativeTheme, protocol, powerSaveBlocker, session } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSettings, saveSettings } from './settings';
import { ensureHome, paths } from './paths';
import { store } from './store';
import { accounts } from './accounts';
import { initMemory, memoryEvents } from './memory';
import { repoEvents } from './repos';
import { installPlugin } from './runtime';
import { onDecisionCreated, onDecisionEdited, onDecisionSettled, onLateAnswer, pruneDecisions, withdraw } from './decisions';
import { startDeadlines } from './decisionDeadlines';
import { dispatcher } from './agents/dispatcher';
import { assignedEvent, createTask } from './agents/dispatcher/tasks';
import { workers } from './agents/workers';
import { inUse } from './agents/workers/archive';
import { setNoticeFacts } from './agents/workers/notices';
import { noticeFacts } from './noticeCheck';
import { runs } from './runs';
import { tries } from './tryBranch';
import { shell as shellRuns } from './shell';
import { afterMerge } from './afterMerge';
import { fullRuns } from './fullRun';
import { terminal } from './terminal';
import { ptys } from './pty';
import { side } from './side';
import { automations } from './automations';
import { loops } from './loops';
import { hasOwnName } from '../shared/automations';
import { bots } from './bots';
import { botsReady, runFromLaunch } from './botCli';
import { botWatch } from './botWatch';
import { startBotBuild } from './botBuild';
import { startNightlyTidy } from './memoryTidy';
import { startPrMonitor, runMergeQueue, checkPrsSoon, prWatchChanged, resumeCiQuestion } from './prmonitor';
import { notifyDecision, notifyInfo, notifyUsage, setWindow, settleDecisionNotice } from './notify';
import { resources } from './resources';
import { notifyActions } from '../shared/notifyActions';
import { withdrawnAtStart } from '../shared/inbox';
import { t, whenText } from './i18n';
import { listModels, setSessionModelSource } from './models';
import { log } from './log';
import { windowIconFile } from '../shared/appIcon';
import { notifyText } from '../shared/askWhy';
import { lateAnswer } from '../shared/awayMode';
import { HIDDEN_ARG, closeAction, trayCounts } from '../shared/tray';
import { hasTray, showWindow, updateTray } from './tray';
import { refreshBehind } from './buildStatus';
import { startUpdateCheck, holdInstallOnQuit, installIfArmed, stopUpdateBuild, followSourceMove } from './update';
import { stopMergeChecks } from './mergeTests';
import { scheduleSpendFix } from './spendFix';
import { quitRequested } from '../shared/update';
import { awakeHolder, shouldStayAwake } from '../shared/awake';
import { autoSleep } from './sleep';
import { away } from './away';
import { destroyQuick, openQuick, releaseQuickKey, syncQuickKey } from './quick';
import { QUICK_ARG } from '../shared/quickKey';
import { fakeMode } from './fake';
import { voice } from './voice';
import { uiValues } from './uiValues';
import { allowPermission } from '../shared/voice';
import { V1_ARG } from '../shared/stateSplit';
import { backToV1 } from './stateV1';
import { reportStateLoad } from './stateReport';
import { retryAfterLimits, scheduleLimitRetry } from './limits';
import { runPreflight } from './preflight';
import { fixToolPath } from './toolpath';
import { beginRun, installCrashHandlers, noticeLastRun, watchWindow } from './crash';
import { lightsPosition, windowButtons, windowColors } from '../shared/theme';
import { activeTheme, findTheme, lookOf } from '../shared/themes';
import { nextZoomLevel, zoomKey } from '../shared/zoomKeys';
import { closeKeyEffect } from '../shared/closeKey';
import { SHOT_SCHEME } from '../shared/shots';
import { serveShots } from './shots';
import { VIEW_SCHEME, frameLoads, frameOpens } from '../shared/fileView';
import { serveMascots } from './mascots';
import { MASCOT_SCHEME } from '../shared/mascot';
import { keepWindowPlace, windowPlace } from './windowPlace';
import { startWorkTemp } from './workTemp';
import { WINDOW_MIN } from '../shared/windowState';
import { StateSender } from '../shared/stateSync';
import { snapshot, updateBlockers } from './snapshot';
import { telegram } from './remote/telegramLink';
import { outbox, tellRemote } from './remote/bridge';
import { note } from '../shared/tgMessage';
import { wireRemote } from './remote/wire';
import { decisionNews } from '../shared/remoteNotice';
import { remoteChoices } from '../shared/remoteDecision';
import type { ChatItem } from '../shared/types';
import { registerIpc, registerE2eIpc, userAnswer } from './ipc';
import { viewerZoom } from './ipc/app';
import { rerunTask } from './ipc/workers';

const here = path.dirname(fileURLToPath(import.meta.url));
let win: BrowserWindow | null = null;
/** A real quit is under way (the tray's Quit, Cmd+Q, the OS): closing the window then closes it. */
let quitting = false;
/** The "still running" notice was shown in this run. */
let trayHinted = false;
/** The macOS traffic lights' position last set from the page zoom, so a theme change alone does not lay them out again. */
let lightsAt = '';
/** Keeps the computer from sleeping (not the screen from dimming) while work runs; the same call on macOS and Windows. */
const awake = awakeHolder({ start: () => powerSaveBlocker.start('prevent-app-suspension'), stop: (id) => { if (powerSaveBlocker.isStarted(id)) powerSaveBlocker.stop(id); } });
const syncAwake = () => awake.sync(!quitting && shouldStayAwake({ on: loadSettings().keepAwake !== false, workers: store.data.workers, dispatcherBusy: dispatcher.busy, checking: fullRuns.running }));

/** A newer release was found or downloaded: the gear and Settings show it, and one notification says so. */
const updateHooks = {
  changed: () => pushState(),
  found: (v: string, ready: boolean) => notifyInfo(t(ready ? 'upd.readyTitle' : 'upd.title', { v }), t(ready ? 'upd.readyBody' : 'upd.body')),
  blockers: () => updateBlockers(),
};

/**
 * The parts of the look the page cannot paint follow the theme: the native frame and menus (themeSource), the
 * backdrop behind the page, and on Windows the caption buttons over the title bar. Also called when the page zoom changes.
 */
function applyTheme() {
  const { look, values } = themeNow();
  const c = windowColors(look, values);
  if (!win || win.isDestroyed()) return;
  win.setBackgroundColor(c.background);
  const zoom = win.webContents.getZoomFactor();
  // macOS: the traffic lights stay on the zoomed strip's middle line, and setting them makes Electron report their box again.
  if (process.platform === 'darwin') {
    const at = lightsPosition(zoom);
    if (JSON.stringify(at) !== lightsAt) { lightsAt = JSON.stringify(at); win.setWindowButtonPosition(at); }
  }
  else { try { win.setTitleBarOverlay(windowButtons(process.platform, look, zoom, values)); } catch { /* no overlay on this platform */ } }
}

/**
 * The theme in effect, with the native theme (frame, menus) set to its look; under `system` the OS's look picks the
 * light or dark slot (shared/themes.ts).
 */
function themeNow() {
  const s = loadSettings();
  nativeTheme.themeSource = s.theme === 'system' ? 'system' : lookOf(findTheme(s.theme, s.customThemes).type);
  return activeTheme(s, nativeTheme.shouldUseDarkColors, s.customThemes);
}

function quitApp() {
  quitting = true;
  app.quit();
}

function syncTray() {
  if (!loadSettings().background) return;
  updateTray(trayCounts(store.data), () => showWindow(win), quitApp);
}

/** The OS starts the app hidden at sign-in when asked to. Only the installed app registers itself. */
function syncLoginItem() {
  if (!app.isPackaged) return;
  const on = loadSettings().openAtLogin;
  if (app.getLoginItemSettings({ args: [HIDDEN_ARG] }).openAtLogin !== on) app.setLoginItemSettings({ openAtLogin: on, args: [HIDDEN_ARG] });
}

// Tests or a second profile: keep settings and data in another folder.
if (process.env.OMA_DATA_DIR) app.setPath('userData', path.resolve(process.env.OMA_DATA_DIR));
// Windows shows toast notifications only for an app with an AppUserModelID (same as build.appId).
const APP_ID = 'dev.ohmyagent.ide';
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
// The decision sound must play even before the user has clicked anything.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let pushTimer: NodeJS.Timeout | null = null;
/** What the window holds, so a push sends only the parts that changed since (shared/stateSync.ts). */
const sender = new StateSender();

function pushState() {
  if (pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    if (win) win.webContents.send('state', sender.next(snapshot()));
    syncTray();
  }, 120);
}

function createWindow() {
  const mac = process.platform === 'darwin';
  // Windows paints the window frame from the native theme, so it is set to the app's own: a dark app in a
  // light system otherwise gets a light outline and a 1px #f3f3f3 strip on its edges.
  const { look, values } = themeNow();
  // Where the last run left it, on the screens there are now (5A).
  const place = windowPlace();
  win = new BrowserWindow({
    ...place.bounds,
    // Narrower than 1100 the right sidebar becomes a drawer, narrower than 960 the left one a rail (I1).
    minWidth: WINDOW_MIN.width,
    minHeight: WINDOW_MIN.height,
    title: 'Oh My Agent IDE',
    // Without it Windows has no icon for the taskbar button (a blank page under `electron .`).
    icon: mac ? undefined : windowIconFile({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() }, process.platform),
    // Started by the OS at sign-in: stay in the tray until asked for.
    show: !(process.argv.includes(HIDDEN_ARG) && loadSettings().background),
    // Matches --bg-canvas, so nothing flashes before the page paints its backdrop.
    backgroundColor: windowColors(look, values).background,
    // No title bar of its own: the system's buttons lie over the page's top strip (src/shared/theme.ts).
    titleBarStyle: 'hidden',
    // macOS: `true` only reports the traffic lights' box to the page; they go where lightsPosition() puts them.
    titleBarOverlay: mac ? true : windowButtons(process.platform, look, 1, values),
    trafficLightPosition: mac ? lightsPosition() : undefined,
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  setWindow(win);
  resources.start(win);
  keepWindowPlace(win, place);
  // A recording's engine session goes with the page that made it.
  // So does the file viewer's hold on the zoom keys (T-0506): a reloaded page has no viewer open.
  win.webContents.on('did-start-navigation', (e) => { if (e.isMainFrame && !e.isSameDocument) { voice.cancelAll(); viewerZoom.keys = false; } });
  win.webContents.on('render-process-gone', () => { voice.cancelAll(); viewerZoom.keys = false; });
  win.on('closed', () => voice.cancelAll());
  watchWindow(win, () => quitting);
  win.on('session-end', holdInstallOnQuit);
  // The AppUserModelID has no Start-menu shortcut when run with `electron .`, so the taskbar gets the icon and name from the window.
  if (process.platform === 'win32') win.setAppDetails({ appId: APP_ID, appIconPath: windowIconFile({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() }, 'win32'), relaunchDisplayName: 'Oh My Agent IDE' });
  void win.loadFile(path.join(here, 'renderer', 'index.html'));
  win.on('focus', () => { win?.flashFrame(false); checkPrsSoon(); });
  // With "keep running" on, closing the window hides it and the work goes on; the tray icon brings it back.
  win.on('close', (e) => {
    if (closeAction({ quitting, background: loadSettings().background && hasTray() }) !== 'hide') return;
    e.preventDefault();
    win?.hide();
    if (!trayHinted && loadSettings().notifications && Notification.isSupported()) {
      trayHinted = true;
      new Notification({ title: t('tray.stillTitle'), body: t('tray.stillBody'), silent: true }).show();
    }
  });
  // Windows (and Linux) report Back/Forward keys, and the side buttons of some mice, as app commands.
  // The page steps through its screen history; a press it also gets as a mouse event counts once (decision 81).
  win.on('app-command', (_e, cmd) => {
    if (cmd === 'browser-backward' || cmd === 'browser-forward') win?.webContents.send('nav', cmd === 'browser-backward' ? 'back' : 'forward');
  });
  // macOS hides the traffic lights in full screen, so the page drops the room it keeps for them.
  const sendFullScreen = () => win?.webContents.send('fullscreen', win.isFullScreen());
  win.on('enter-full-screen', sendFullScreen);
  // Setting the position again makes Electron send the lights' box to the page now, not at the next resize.
  win.on('leave-full-screen', () => { if (mac && win) win.setWindowButtonPosition(lightsPosition(win.webContents.getZoomFactor())); sendFullScreen(); });
  win.webContents.on('did-finish-load', sendFullScreen);
  // Ctrl/Cmd with + or =, - and 0 zoom the page: the default menu's zoom in missed Ctrl+= and Ctrl++ (zoomKeys.ts).
  // Ctrl/Cmd+W closes what has the focus in the page, never the window: caught before the menu's Close and before a
  // terminal tab's shell (closeKey.ts).
  // Ctrl+Alt+0 comes first: every UI value at its default (uiValues.ts).
  uiValues.watch(win.webContents);
  win.webContents.on('before-input-event', (e, input) => {
    const close = closeKeyEffect({ ...input, repeat: input.isAutoRepeat, composing: input.isComposing }, process.platform);
    if (close !== 'pass') {
      e.preventDefault();
      if (close === 'close') win?.webContents.send('close-key');
      return;
    }
    const k = zoomKey(input, process.platform);
    if (!k || !win) return;
    e.preventDefault();
    if (viewerZoom.keys) { win.webContents.send('fv-zoom', k === 'reset' ? 0 : k === 'in' ? 1 : -1); return; }
    win.webContents.setZoomLevel(nextZoomLevel(win.webContents.getZoomLevel(), k));
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  // Never navigate away from the app (a file dropped outside the composer would open it in the window).
  win.webContents.on('will-navigate', (e, url) => {
    e.preventDefault();
    if (/^https?:/.test(url)) void shell.openExternal(url);
  });
  // A frame in the window (the file viewer's sandboxed page, T-0502) never navigates: a web link opens in the browser.
  // Its scripts (T-0503) cannot open windows or move the app: the sandbox has no popups or top navigation.
  let frameOpened = -Infinity;
  win.webContents.on('will-frame-navigate', (e) => {
    // Its own page loading (T-0503), and a link to a part of it (#…), are not leaving it.
    if (e.isMainFrame || e.isSameDocument || frameLoads(e.url, e.frame?.url, !e.initiator || e.initiator.parent === null)) return;
    e.preventDefault();
    if (!frameOpens(e.url, Date.now(), frameOpened)) return;
    frameOpened = Date.now();
    void shell.openExternal(e.url);
  });
}

async function boot() {
  loadSettings();
  ensureHome();
  log.info('boot', paths().home);
  // Before anything runs gh, git, codex or claude: an app opened from the macOS Dock lacks the shell's PATH.
  await fixToolPath();
  store.load();
  shellRuns.settle();
  reportStateLoad();
  store.backup();
  setInterval(() => store.backup(), 3600_000).unref();
  pruneDecisions();
  // Questions and permission requests from the last run are withdrawn; Workers ask again as they continue.
  // The PR monitor's CI question has no Worker turn to ask it again, so it is waited for again instead.
  // A bot proposal stays too: its staged copy is kept for it (botBuild.ts), and its answer goes to the builder then.
  for (const d of [...store.data.decisions]) if (withdrawnAtStart(d) && !resumeCiQuestion(d)) withdraw(d.id);
  // Away mode watches new decisions from here on; a run whose time ran out while the app was closed ends now.
  away.init();
  memoryEvents.on('synced', pushState);
  await initMemory();
  installPlugin();
  store.on('changed', pushState);
  store.on('changed', prWatchChanged);
  store.on('changed', syncAwake);
  // An update the user pressed Update for installs once the last Worker turn, queued task and Dispatcher turn are over.
  // After the change's own tick: Worker news pushed right after a change in the same step (a result) is seen first.
  store.on('changed', () => setImmediate(installIfArmed));
  // The default source follows the app's own repository being registered (T-0519).
  store.on('changed', followSourceMove);
  followSourceMove();
  // Spend counted before T-0495 is recounted from the transcripts once (T-0532).
  scheduleSpendFix();
  syncAwake();
  // "Sleep when done": armed by the user only, never saved; it lets go of the keep-awake blocker before sleeping.
  autoSleep.init({
    dispatcherBusy: () => dispatcher.busy, dispatcherDue: () => dispatcher.wakePending, release: () => awake.release(), pushState,
    tellPhone: (lines) => outbox.sendNow(note(lines.join('\n'), '🌙')),
  });
  store.on('changed', autoSleep.sync);
  repoEvents.on('progress', pushState);
  if (fakeMode()) registerE2eIpc(awake, () => win?.webContents.send('state', sender.full(snapshot())));
  accounts.on('changed', pushState);
  accounts.on('changed', scheduleLimitRetry);
  // A new figure can end (or move) the hold near the usage limit (T-0579).
  accounts.on('changed', () => workers.sweepNear());
  // The first look notes the accounts already past the threshold; a crossing after it is told.
  // Tasks under way or waiting: what a usage limit holds up.
  const waiting = () => store.data.tasks.filter((x) => x.status === 'queued' || x.status === 'running').length;
  notifyUsage(accounts.views(), waiting());
  accounts.on('changed', () => notifyUsage(accounts.views(), waiting()));
  // An account switched back on (by hand or when its hour ends): work that waited for one goes on now.
  accounts.on('resumed', retryAfterLimits);
  // An account switched off (T-0334): the work running on it moves to another account now, or waits for one.
  accounts.on('switchedOff', (id: string) => workers.accountOff(id));
  store.on('workerLog', (id, item) => win?.webContents.send('workerLog', id, item));
  side.onChange((v) => win?.webContents.send('side-state', v));
  terminal.onChange((v) => win?.webContents.send('term-state', v));
  ptys.init(here);
  ptys.onChange((v) => win?.webContents.send('pty-state', v));
  ptys.onData((id, d, end) => win?.webContents.send('pty-data', id, d, end));
  voice.onPartial((id, p) => win?.webContents.send('voice-partial', id, p));
  voice.onModel((v) => win?.webContents.send('voice-model', v));
  // Worker news worth a turn of its own: the Dispatcher starts one by itself.
  store.on('wake', () => dispatcher.wake());
  store.on('shell-done', () => dispatcher.shellDone());
  // Away went on or off (main/away.ts): the Dispatcher's limits for turns of its own follow.
  store.on('away', (on: boolean) => dispatcher.awayChanged(on));
  shellRuns.onRelay((id, text, run) => workers.relayShell(id, text, run));
  shellRuns.onOpen((o, on) => ptys.job(o, on));
  onDecisionCreated((d) => {
    // Simple decisions carry their answers as buttons on the notification.
    const actions = notifyActions(d).map((a) => ({ text: 'key' in a.label ? t(a.label.key) : a.label.text, run: () => userAnswer(d.id, a.answer) }));
    notifyDecision(d.id, d.workerId ? t('noti.workerWaits', { id: d.workerId }) : t('noti.decision'), notifyText(d), actions, d.workerId ?? 'dispatcher');
    const task = d.taskId ? store.data.tasks.find((x) => x.id === d.taskId) : undefined;
    tellRemote(decisionNews(d, remoteChoices(t, d), task?.repo ?? null));
  });
  // Answered anywhere or withdrawn: its OS notification goes, so no old toast answers it again.
  onDecisionSettled((d) => settleDecisionNotice(d.id));
  // Edited (update_decision), its old buttons could answer with a replaced option: the notification goes too.
  onDecisionEdited((d) => settleDecisionNotice(d.id));
  onLateAnswer((d) => {
    // A bot proposal's answer goes to its builder from main/botBuild.ts.
    if (d.workerId && d.source !== 'bot') {
      const { from, text } = lateAnswer(d);
      workers.send(d.workerId, from, text).catch((e) => log.warn('late answer', e));
    }
  });
  accounts.startPolling();
  setSessionModelSource(async () => (await dispatcher.session?.supportedModels()) ?? null);
  void listModels(6 * 3600_000);
  // Before the notices the last run left are sent (T-0674).
  setNoticeFacts(noticeFacts);
  workers.resumeAfterRestart();
  startPrMonitor();
  // The full run after build-only merges (T-0675); its repair task is made like any other.
  fullRuns.start({
    repair: async (a, created) => {
      const { task, worker } = await createTask({ ...a, kind: 'code', by_kind: true, scope: { target: `the default branch of ${a.repo}`, change: 'repair what its full checks found', keep: 'what the merges were for' } }, created);
      store.handout(assignedEvent(task, worker, false), task.id);
    },
    runQueue: () => void runMergeQueue(),
  });
  // A Dispatcher card's deadline (T-0513): one that passed while the app was closed settles now.
  startDeadlines();
  // The phone channel (decision 241): off unless the user turned it on.
  telegram.on('changed', pushState);
  telegram.on('invalid', () => store.chat('error', t('tg.err.revoked')));
  // A failed task goes to the phone as a result, not again as an error.
  store.on('chat-error', (item: ChatItem) => { if (item.ev?.k !== 'failed') tellRemote({ type: 'error', text: item.text, who: item.ev?.worker ?? null }); });
  wireRemote();
  void telegram.init();
  // A Worker that waits too long for an answer gives its slot to the queue (decision 118).
  setInterval(() => { workers.sweepWaiting(); workers.sweepNear(); workers.sweepStalled(); workers.compactIdle(); installIfArmed(); }, 30_000);
  startUpdateCheck(updateHooks);
  refreshBehind();
  // What the app needs on this computer: checked once the window is up, so a missing tool shows before a task fails on it.
  setTimeout(() => void runPreflight().then(() => pushState()).catch((e) => log.warn('preflight', e)), 3_000);
  // Its result goes to the phone as one card when the turn that answers it ends.
  // A bot's automation (T-0317) goes with the bot's job and memory, and the tasks of its turn are the bot's.
  // Ask <bot> (T-0347): the user's question goes as a turn of the bot's own; asked at the computer, it answers there.
  bots.start((b, text, note) => dispatcher.send(text, [], null, 'desktop', null, { id: '', title: t('bot.ask', { name: b.name }), at: whenText(Date.now()), iso: new Date().toISOString(), bot: b.id, ask: true }, note));
  automations.start((text, a) => dispatcher.send(text, [], null, 'auto', null, { id: a.id, title: a.title, at: whenText(Date.now()), iso: new Date().toISOString(), named: hasOwnName(a), ...('loop' in a ? { loop: true } : a.botId ? { bot: a.botId } : {}) }, 'loop' in a ? loops.note(a) : bots.note(a)));
  // A loop (T-0686) sends each step once the Dispatcher is free; a failed task of it is run once more as the user's Rerun does.
  loops.start({ ready: () => dispatcher.freeForRun(), pending: (id) => dispatcher.loopPending(id), rerun: (id) => rerunTask(id, 'again', null, [], 'The loop') });
  // A bot's script watch (T-0312): a change becomes an analysis task of the bot's own, or a Dispatcher run as the bot.
  botWatch.start({
    analyze: async (b, x) => (await createTask({ title: x.title, prompt: x.prompt, kind: 'other', repo: b.repo || undefined, bot_id: b.id, ...(x.model ? { model_id: x.model } : {}) })).task.id,
    send: (b, text, note) => { dispatcher.send(text, [], null, 'auto', null, { id: b.id, title: text, at: whenText(Date.now()), bot: b.id }, note); },
  });
  // A bot builder's proposal (T-0315): its answer installs the package and goes back to the builder.
  startBotBuild();
  // A bot's memory file tidied once a day while over its budget, when its Nightly switch is on (T-0346).
  startNightlyTidy();
  // Started with --bot-run <name> (T-0347): that bot runs now, and one a second launch sent while this one started.
  botsReady(process.argv);
  setInterval(retryAfterLimits, 2 * 60_000).unref();
  scheduleLimitRetry();
  setInterval(() => { workers.autoArchive(); pruneDecisions(); }, 60 * 60_000).unref();
  setTimeout(() => workers.autoArchive(), 60_000).unref();
  startWorkTemp((id) => inUse(workers, id));
}

installCrashHandlers();
protocol.registerSchemesAsPrivileged([
  { scheme: SHOT_SCHEME, privileges: { standard: true, secure: true } },
  { scheme: MASCOT_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  { scheme: VIEW_SCHEME, privileges: { standard: true, secure: true } },
]);
const single = app.requestSingleInstanceLock();
if (!single) app.quit();
// Started by the installer to close a running app (build/installer.nsh) with none running: nothing to do.
else if (quitRequested(process.argv)) app.quit();
else if (process.argv.includes(V1_ARG)) backToV1();
else {
  // A second launch shows the window; with --quick it opens the quick message box instead (for a launcher or a pinned shortcut).
  // One with --state-v1 wrote nothing back, because this app would write over it: the chat here says so.
  app.on('second-instance', (_e, argv) => {
    // The installer asks this app to quit before it replaces the files: the same clean quit as the user's.
    if (quitRequested(argv)) { log.info('quit asked by the installer'); app.quit(); return; }
    if (argv.includes(QUICK_ARG)) return openQuick(here);
    if (argv.includes(V1_ARG) && store.loaded) store.chat('error', t('state.v1Running'));
    // A bot run from a terminal or a scheduler (T-0347) runs where the app is, without bringing its window up.
    if (runFromLaunch(argv)) return;
    showWindow(win);
  });
  void app.whenReady().then(async () => {
    uiValues.init({ applyTheme, pushState });
    registerIpc({ here, win: () => win, snapshot, sender, pushState, applyTheme, syncTray, syncLoginItem, syncAwake });
    serveShots();
    serveMascots();
    beginRun();
    try {
      await boot();
      // What a preview of a task's branch left behind when this app ended without removing it (T-0497).
      void tries.sweep().catch((e) => log.warn('try sweep', e));
    } catch (e) {
      log.error('boot failed', e);
      dialog.showErrorBox(t('err.bootTitle'), String((e as Error).message));
    }
    // The microphone for voice input, and only sound from the app's own page (src/shared/voice.ts).
    session.defaultSession.setPermissionRequestHandler((wc, permission, done, details) =>
      done(allowPermission(permission, details.requestingUrl ?? wc.getURL(), 'mediaTypes' in details ? details.mediaTypes : undefined)));
    session.defaultSession.setPermissionCheckHandler((wc, permission, origin, details) =>
      allowPermission(permission, details.requestingUrl ?? wc?.getURL() ?? origin, 'mediaType' in details && details.mediaType ? [details.mediaType] : undefined));
    createWindow();
    void noticeLastRun(() => win);
    syncTray();
    // With System chosen, the window's own colours follow the OS when it changes.
    nativeTheme.on('updated', () => { if (loadSettings().theme === 'system') applyTheme(); });
    syncLoginItem();
    if (!syncQuickKey(here)) log.warn('quick key not available', loadSettings().quickKey);
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); else showWindow(win); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('before-quit', () => {
    quitting = true;
    uiValues.quit();
    releaseQuickKey();
    destroyQuick();
    runs.stopAll();
    tries.stopAll();
    afterMerge.stop();
    fullRuns.stop();
    shellRuns.stopAll();
    terminal.stopAll();
    ptys.stopAll();
    voice.stop();
    side.reset();
    automations.stop();
    stopUpdateBuild();
    stopMergeChecks();
    botWatch.stop();
    void telegram.halt();
    workers.closeAll();
    dispatcher.close();
    awake.release();
    resources.stop();
    // Each written on its own: a state file held open must not keep the settings from being saved.
    try { store.flush(); } catch (e) { log.error('state not written at quit', (e as Error).message); }
    try { saveSettings(); } catch (e) { log.error('settings not written at quit', (e as Error).message); }
  });
}
