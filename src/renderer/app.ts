// The window's entry: start-up and wiring. What draws is in ui/, what each control does in actions/ (T-0587).
import './ui/sprite';
import { type Part, type StateMsg } from '../shared/stateSync';
import { viewTabTarget } from '../shared/viewTabs';
import { cardsKey, sheetKey } from '../shared/settingsKey';
import { slideOlder } from '../shared/paging';
import { type View } from '../shared/history';
import { gettingStarted } from '../shared/firstStart';
import { checkAway, markSeen, bindBranches, renderChatInspector, tickDispatcher, tickDecisions } from './ui/chat';
import { bindQueueDrag, queueKeys } from './ui/queue';
import { bindBoard, boardKeys, renderBoard } from './ui/board';
import { rerunnable } from './ui/rerun';
import { markBrokenShot, wireShotZoom } from './ui/shotview';
import { closePop, menuKeys, whenPopClosed } from './ui/controls';
import { initVoice, voiceSubmit } from './ui/voice';
import { $, ACTS, announce, call, ide, onScroll, playSound, readState, actedSinceWholeDraw, tickAges, S, setS, t, toast, ui, worker, skipSameHtml, userActed } from './ui/core';
import { mentionsChanged } from './ui/mentions';
import { go, navStep } from './ui/history';
import { searchMem } from './ui/memory';
import { drawVoicePane } from './ui/voiceSettings';
import { bindThemeEdit } from './ui/themeEdit';
import { bindMascot, syncMascot } from './ui/mascot';
import { exposeSnapshot } from './ui/snapshot';
import { glideAll, glideSoon } from './ui/segments';
import { closeSettings, drawUpdate, loadModels, openSettings, patchAccCards } from './ui/settings';
import { drawTelegram } from './ui/telegram';
import { awayHereToast } from './ui/away';
import { zoomViewer } from './ui/fileView';
import { bindMarks, loadMarks } from './ui/marks';
import { bindPanes, renderPair } from './ui/split';
import { bindDiffKeys, watchDiffWidth } from './ui/diffView';
import { bindRove } from './ui/rove';
import { applyPanels, bindSideRail, closeDrawer, pingDecisions, renderSidebar, renderUsage, toggleUsagePin, usagePop } from './ui/sidebar';
import { syncBell } from './ui/rail';
import { initResize } from './ui/resize';
import { initTraySize } from './ui/tray';
import { initDecisionLock } from './ui/decisionLock';
import { initSwipe } from './ui/swipe';
import { installStrips } from './ui/strip';
import { initTip } from './ui/tip';
import { lastPress, selectionMark, watchPresses } from './ui/press';
import { copiesSelection } from '../shared/linkClick';
import { bindDock } from './ui/dock';
import { bindTerm, setTermView } from './ui/terminal';
import { bindSide, setSideView } from './ui/side';
import { listRootOf, navItem, noteNav, rove } from './ui/panes';
import { renderDiff, renderSession, renderWorkerList } from './ui/workers';
import { initResources } from './ui/resources';
import { act, setHandlers } from './ui/act';
import { closeFocused } from './ui/closeKey';
import { renderAll } from './ui/draw';
import { focusComposer, gotoResult, switchAway } from './ui/goto';
import { closeCtxMenu, openQueueMenu, openResultMenu, windowMenu } from './ui/ctxmenu';
import { bindComposer, bindDrop, sendChat, sendWs } from './ui/composer';
import { keepSession, restoreSession } from './ui/session';
import { windowChange, windowClick, windowInput } from './ui/events';
import { bindUsagePop } from './ui/usagePop';
import { windowKeys } from './ui/keys';
import { frameAct } from './actions/frame';
import { chatAct } from './actions/chat';
import { dockAct } from './actions/dock';
import { clearOne, inspectorAct } from './actions/inspector';
import { filesAct } from './actions/files';
import { decisionsAct } from './actions/decisions';
import { workersAct } from './actions/workers';
import { botsAct } from './actions/bots';
import { reposAct } from './actions/repos';
import { memoryAct } from './actions/memory';
import { settingsAct } from './actions/settings';
import { todayAct } from './actions/today';
import { monitorAct } from './actions/monitor';

// Each view's actions, asked in this order (an action has one owner: test/actions.test.ts).
setHandlers([frameAct, chatAct, dockAct, inspectorAct, filesAct, decisionsAct, workersAct, botsAct, reposAct, memoryAct, settingsAct, todayAct, monitorAct]);

function init() {
  // The panels a state update draws again. Each skips a write of what it already shows (ui/core.ts).
  for (const id of ['side', 'side-tabs', 'usage', 'chat-ins', 'ins-rail-tabs', 'wk-list', 'wk-ins', 'repo-main', 'repo-ins']) {
    const el = document.getElementById(id);
    if (el) skipSameHtml(el);
  }
  // Anything the user does makes the next draw a real one. Capture, so it counts before the handlers run.
  for (const type of ACTS) document.addEventListener(type, userActed, true);
  document.body.classList.add(`platform-${ide.platform}`);
  ide.onFullScreen((on) => document.body.classList.toggle('fullscreen', on));
  // Before the first paint, so a sidebar that was put away does not animate shut at launch.
  applyPanels();
  initResize();
  initTraySize();
  initDecisionLock();
  installStrips();
  initSwipe($('#chat-ins'), (nav) => clearOne(nav.startsWith('aa:') ? 'auto' : 'result', nav.slice(nav.indexOf(':') + 1)));
  initTip();
  // An image that fails to load does not bubble its error: listen while it goes down.
  document.addEventListener('error', markBrokenShot, true);
  wireShotZoom();
  document.addEventListener('click', windowClick);
  document.addEventListener('change', (e) => void windowChange(e));
  document.addEventListener('input', windowInput);
  document.querySelectorAll<HTMLButtonElement>('#views button').forEach((b) => b.addEventListener('click', () => go(viewTabTarget(ui, b.dataset.v as View))));
  // A press outside the right sidebar's drawer closes it, as a menu would; layers over it (dialogs, menus) keep it.
  document.addEventListener('pointerdown', (e) => {
    const at = e.target as Element | null;
    if (!at?.closest || at.closest('.inspector, #ins-toggle, #ins-rail')) return;
    if (at.closest('.content, .sidebar, .toolbar')) closeDrawer(false);
  }, true);
  // Mouse side buttons step through the screen history. Their default (the page's own history) is blocked.
  const sideButton = (e: MouseEvent) => e.button === 3 || e.button === 4;
  document.addEventListener('mousedown', (e) => { if (sideButton(e)) e.preventDefault(); });
  document.addEventListener('auxclick', (e) => { if (sideButton(e)) e.preventDefault(); });
  document.addEventListener('mouseup', (e) => {
    if (!sideButton(e)) return;
    e.preventDefault();
    navStep(e.button === 3 ? 'back' : 'forward', 'mouse');
  });
  ide.onNav((dir) => navStep(dir, 'os'));
  ide.onCloseKey(closeFocused);
  ide.onViewerZoom(zoomViewer);
  // Liquid Glass pills follow every change of selection, however the control was updated.
  // Controls that follow their width (pills, compact tabs and button rows) are picked up as they appear.
  new MutationObserver(() => glideSoon(true)).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'aria-pressed', 'aria-checked', 'aria-selected', 'hidden'] });
  window.addEventListener('resize', () => glideAll(false));
  void document.fonts.ready.then(() => glideAll(false));
  glideAll(false);
  void loadModels('cached');
  $('#sheet').addEventListener('scroll', () => closePop(), true);
  bindUsagePop();
  // A zoom changes the pixel ratio: the window's buttons over the strip are resized to match it (windowButtons).
  // Once at load too, for a page that comes back already zoomed (a reload keeps the zoom).
  let ratio = window.devicePixelRatio;
  void call('window:zoom');
  window.addEventListener('resize', () => { if (window.devicePixelRatio === ratio) return; ratio = window.devicePixelRatio; void call('window:zoom'); });
  // Scroll events don't bubble; capturing on document sees every scrolling element.
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  // The focus in the right sidebar's list selects nothing; it only makes that item the list's Tab stop.
  document.addEventListener('focusin', (e) => {
    const item = navItem(e.target as HTMLElement);
    if (!item) return;
    noteNav(item.dataset.nav ?? null);
    if (item.tabIndex !== 0) rove(listRootOf(item));
  });

  // Enter in an input runs the action named in data-enter.
  document.addEventListener('keydown', windowKeys);

  // A queued task moves with Alt+arrows and P where it has the focus; Shift+F10 opens its menu there, on the Mac too.
  $('#side').addEventListener('keydown', (e) => {
    if (queueKeys(e)) return;
    const row = (e.target as HTMLElement).closest<HTMLElement>('.q-row[data-id]');
    if (row && e.shiftKey && e.key === 'F10' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const r = row.getBoundingClientRect();
      openQueueMenu(row.dataset.id!, r.left + 16, r.bottom);
    }
  });
  bindQueueDrag();
  bindSideRail();
  bindRove();
  // The board (14A): arrows between cards; on a waiting card the queue's keys and Shift+F10, on a done card its menu.
  bindBoard();
  $('#board-main').addEventListener('keydown', (e) => {
    if (queueKeys(e) || boardKeys(e)) return;
    const card = (e.target as HTMLElement).closest<HTMLElement>('.bcard[data-ctx]');
    if (!card || !e.shiftKey || e.key !== 'F10' || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const r = card.getBoundingClientRect();
    if (card.dataset.ctx === 'queue') openQueueMenu(card.dataset.id!, r.left + 16, r.bottom);
    else if (rerunnable(card.dataset.task)) openResultMenu(card.dataset.task!, r.left + 16, r.bottom);
  });

  // Context menu on links, auto-answers, sidebar Worker rows and queued tasks
  document.addEventListener('contextmenu', windowMenu);
  // The menu keeps the keyboard: arrows move between its items, Tab closes it (L14).
  $('#ctxmenu').addEventListener('keydown', (e) => {
    if (menuKeys(e, $('#ctxmenu'))) e.stopPropagation();
    else if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); closeCtxMenu(true); }
  });

  bindComposer('chat', '#chat-form', '#chat-input', sendChat);
  // Text selected in a conversation is copied when the mouse is let go, as in a terminal; Ctrl/Cmd+C still works.
  // Only words this press selected: a click on a link or button with words still selected from before copies nothing
  // (shared/linkClick.ts).
  watchPresses();
  for (const sel of ['#chat-thread', '#ws-thread']) {
    const th = $(sel);
    th.addEventListener('mouseup', (e) => {
      if (e.button !== 0) return;
      setTimeout(() => {
        const s = getSelection(), now = selectionMark();
        if (!copiesSelection(lastPress(), now) || !s?.anchorNode || !th.contains(s.anchorNode)) return;
        void navigator.clipboard.writeText(now.text).then(() => toast(t('sel.copied')), () => {});
      });
    });
  }
  bindComposer('ws', '#ws-form', '#ws-input', sendWs);
  // The same button as the chat's: with nothing typed, it stops the Worker (L3).
  $('#ws-send').addEventListener('click', (e) => {
    if ($('#ws-send').classList.contains('stop') && ui.wSel && !voiceSubmit('ws')) { e.preventDefault(); void call('worker:stop', ui.wSel); }
  });
  bindDrop();
  bindThemeEdit();
  initVoice();

  let memTimer: number | undefined;
  $<HTMLInputElement>('#mem-q').addEventListener('input', (e) => {
    clearTimeout(memTimer);
    const q = (e.target as HTMLInputElement).value.trim();
    memTimer = window.setTimeout(() => void searchMem(q), 200);
  });
  // What is typed in the memory editor is the text the view draws again (a search, a page of hits).
  $('#mem-ins').addEventListener('input', (e) => {
    const box = e.target as HTMLTextAreaElement;
    if (box.id !== 'mem-edit' || box.dataset.id !== ui.memSel) return;
    ui.memText = box.value;
    ui.memDirty = true;
  });

  // The main process sends the parts of the state that changed; the panels that read them are drawn again.
  let accCards = '';
  // At launch: what happened since the app was last looked at, a quit included. Once, with whichever state comes
  // first, a pushed one or the one asked for below (T-0607).
  let launched = false;
  const launch = () => { if (!launched) { launched = true; checkAway(); } };
  const gotState = (msg: StateMsg) => {
    const got = readState(msg, gotState);
    if (!got) return;
    const { state: s } = got;
    const parts = S && !actedSinceWholeDraw() ? got.parts : null;
    const has = (...ps: Part[]) => !parts || ps.some((p) => parts.has(p));
    // The last account was removed: Settings opens on Accounts. A first start has its steps in the chat (T-0651).
    const firstSetup = !S && s.setupNeeded && !gettingStarted(s.setupNeeded, s.chat.length);
    const langChanged = S && S.settings.language !== s.settings.language;
    if (S && has('chat')) ui.chatOlder = slideOlder(ui.chatOlder, S.chat, s.chat, ui.chatFrom);
    setS(s);
    launch();
    awayHereToast(() => void switchAway(false));
    renderAll(false, parts);
    if (has('tasks', 'workers', 'decisions', 'away', 'accounts', 'sleep', 'settings')) syncMascot(s);
    if (has('tasks', 'workers', 'repos')) mentionsChanged();
    if (ui.settingsShown && has('update', 'settings')) drawUpdate();
    if (ui.settingsShown && has('settings')) drawVoicePane();
    if (ui.settingsShown && has('telegram')) drawTelegram();
    if (!has('accounts', 'setupNeeded', 'settings')) return;
    // The settings sheet only depends on accounts; re-render it only when they change. A usage reading changes only
    // the accounts' cards: they are patched, and the sheet stays as it is (shared/settingsKey.ts).
    const accKey = sheetKey(s.accounts, s.setupNeeded);
    const accChanged = accKey !== ui.accKey;
    ui.accKey = accKey;
    const cards = cardsKey(s.accounts);
    const cardsChanged = cards !== accCards;
    accCards = cards;
    if (firstSetup && !ui.settingsShown) openSettings('accounts');
    // An account update redraws Settings, but not under a list open on another pane (it would close it).
    else if (ui.settingsShown && accChanged && !langChanged) whenPopClosed(() => { if (ui.settingsShown) openSettings(); });
    else if (ui.settingsShown && cardsChanged && !langChanged && !patchAccCards()) whenPopClosed(() => { if (ui.settingsShown) openSettings(); });
  };
  ide.onState(gotState);
  exposeSnapshot();
  bindMascot();
  bindSide();
  bindTerm();
  bindDock();
  bindBranches();
  bindMarks();
  void loadMarks().then(() => { if (ui.insTab === 'mark') renderChatInspector(); });
  // The Changes tab's keys, and its redraw when the pane crosses the width side by side needs (item 10A).
  const diffWorker = () => (ui.view === 'worker' && ui.wOpen && ui.wTab === 'changes' ? worker(ui.wSel) ?? null : null);
  bindDiffKeys(diffWorker, renderDiff);
  watchDiffWidth(() => { const w = diffWorker(); if (w) renderDiff(w); });
  watchDiffWidth(() => renderPair(true), $('#wp-diff'));
  bindPanes();
  ide.onTermState(setTermView);
  void call('term:state').then((v) => { if (v) setTermView(v); });
  ide.onSideState(setSideView);
  void call('side:state').then((v) => { if (v) setSideView(v); });
  ide.onWorkerLog((id, item) => {
    const l = ui.logs.get(id);
    if (l) l.push(item);
    // The open Worker's new messages are read out; its thread is not a live region (L14).
    if (ui.view === 'worker' && ui.wOpen && ui.wSel === id && item.from !== 'user') announce(item.text);
    if (ui.view === 'worker' && ui.wSel === id) renderSession();
    if (ui.view === 'worker' && ui.pair?.id === id) renderPair();
  });
  ide.onOpenResult(gotoResult);
  // A decision's OS notification was clicked (T-0548): its card, as its row in the sidebar opens it.
  // Settings, a sheet over the window, closes first so the card is in view.
  ide.onOpenDecision((id) => {
    if (ui.settingsShown) closeSettings();
    const row = document.createElement('i'); row.dataset.action = 'goto-decision'; row.dataset.id = id; void act(row, new Event('click'));
  });
  ide.onUsageOpen(() => { if (!usagePop.pinned) toggleUsagePin(false); });
  initResources();
  // A task ended: its own sound, not the decision's, so the two are told apart by ear.
  ide.onDoneAlert(() => { if (S) void playSound(S.settings.doneSound, S.settings.soundVolume); });
  ide.onDecisionAlert((loud) => {
    // Quiet hours, or one more of a burst from the same Worker: it shows without the sound.
    if (S && loud) void playSound(S.settings.sound, S.settings.soundVolume, S.settings.customSound);
    pingDecisions();
    $('#dec-count')?.classList.add('pulse');
    // The right sidebar stays as it is when a decision arrives; the Next button's count pulses.
    const badge = $('#next-count');
    badge.classList.remove('pulse');
    void badge.offsetWidth;
    badge.classList.add('pulse');
  });
  // The state is drawn as it arrives, focused or not: coming back only moves the clocks on (F19 of T-0384).
  window.addEventListener('focus', () => { checkAway(); tickAges(); tickDecisions(); });
  document.addEventListener('visibilitychange', syncBell);
  // Looking away starts the clock; while the window has the focus it is kept current.
  window.addEventListener('blur', markSeen);
  setInterval(() => { if (document.hasFocus()) markSeen(); }, 60_000);
  setInterval(() => { if (S?.dispatcher.busy) tickDispatcher(); }, 1000);
  // Relative times move on as text; the lists are patched for what time changes in them (stalled, done today).
  setInterval(() => {
    if (!S || document.hidden) return;
    tickAges();
    renderSidebar();
    // The usage chip comes and goes with the time too (a forecast kept ten minutes, a reset: T-0579).
    renderUsage();
    if (ui.view === 'worker') renderWorkerList();
    // A new day moves the done cards out of the board's Done column.
    if (ui.view === 'board') renderBoard();
  }, 60_000);
  // The age and slot clock of decisions: their text only, so nothing is drawn again.
  setInterval(() => tickDecisions(), 15_000);

  void ide.call<StateMsg>('state:full').then(async (msg) => {
    const got = readState(msg, gotState);
    if (got) setS(got.state);
    if (!S) return;
    launch();
    renderAll(true);
    syncMascot(S);
    await restoreSession();
    setInterval(keepSession, 1000);
    window.addEventListener('beforeunload', keepSession);
    if (!S) return;
    if (gettingStarted(S.setupNeeded, S.chat.length)) { if (ui.view !== 'chat') go({ view: 'chat' }); }
    else if (S.setupNeeded) openSettings('accounts');
    // The app starts where its main work is: the message field (K1), unless the last screen it opened on has none.
    else if ((!document.activeElement || document.activeElement === document.body) && (ui.view === 'chat' || (ui.view === 'worker' && ui.wOpen))) focusComposer();
  });
}

init();

// Keeps this file an ES module for the build: with no export, esbuild reads it as CommonJS (package.json's "type")
// and wraps every module of the window in a lazy initialiser, which changes the order they run in (T-0587).
export {};
