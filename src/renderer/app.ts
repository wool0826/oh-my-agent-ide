// The window's entry: drawing every screen, what each control does, and start-up.
import './ui/sprite';
import { panelsFor, type Panel, type Part, type StateMsg } from '../shared/stateSync';
import { hasSpend } from '../shared/spend';
import { parseBasePort } from '../shared/runEnv';
import { insTabOf } from '../shared/insRail';
import { showsInRightSidebar, viewTabTarget } from '../shared/viewTabs';
import { reviewMessage } from '../shared/diffComment';
import { MERGE_SENT_MS, readyToQueue } from '../shared/mergeQueue';
import { issueMessage } from '../shared/issues';
import { jiraMessage } from '../shared/jira';
import { normalizeQuickKey } from '../shared/quickKey';
import { closeAction, closeKeyEffect, type CloseWhere } from '../shared/closeKey';
import { ptyLabel } from '../shared/pty';
import { cleanTime, typedTime } from '../shared/notifyRules';
import { rovingIndex } from '../shared/roving';
import { focusAfter, gridStep, listStep } from '../shared/insPanes';
import { threadKeys } from './ui/thread';
import { cardsKey, sheetKey } from '../shared/settingsKey';
import { focusSelector } from '../shared/focusKey';
import { PAGE, pagesFor, slideOlder } from '../shared/paging';
import { FONT_SIZE_DEFAULT } from '../shared/font';
import { DISPATCHER_DRAFT, Drafts, parseDraft } from '../shared/drafts';
import { readReply } from '../shared/reply';
import { VIEWS, restoreScreen, type Screen, type View, type WorkerFilter } from '../shared/history';
import { menuPlace, POP_GAP } from '../shared/menu';
import { revealInPanel } from '../shared/panelWidth';
import { chatAll, addFiles, addMemo, pasteFiles, askMemoDel, Box, checkAway, markSeen, olderChat, removeMemo, bindBranches, renderChat, renderChatInspector, renderChatTray, rootEl, renderChips, renderDispatcherStatus, tickDispatcher, saveSug, setAway, spendHtml, updateSendButton, visibleAutos, markDecision, decisionCard, tickDecisions, forgetChatTray } from './ui/chat';
import { closeShortcuts, openShortcuts, shortcutsOpen } from './ui/shortcuts';
import { bindQueueDrag, moveTask, queueKeys, queueMenuHtml, startHeld, startNow } from './ui/queue';
import { bindBoard, boardKeys, pickBoardCol, renderBoard } from './ui/board';
import { renderToday, todayGroup, todayPick, todayRefresh, todayRepo, todayRetry, todayUnfold, todayStep } from './ui/today';
import { openCardFiles, pickCardFile, trialFromCard } from './ui/botCard';
import { applyTidy, rejectTidy, setNightly as setMemNightly, tidyMemory, checkClis, closeRun, cancelSecret, editSecret, refreshMcp, rerunTrigger, setMcpTool, openFolder as openBotFolder, pickFile, pickRun, pickTab, retryRead, rollback, saveSecret, secretKey, setSecretFrom, setRunFilter, showFailedRun, setRunView, toggleCompare, trialBot } from './ui/botTabs';
import { addBotTrigger, askBot, askKey, botDlgOpen, botNameTyped, copyBotCli, closeBotDialog, dropBotTrigger, newBotMenu, openBot, openBotDialog, openBuilderFor, pickBotModel, pickBotRepo, pickBotTemplate, removeBot, renderBots, runBot, saveBot, syncBotSel, trigMenu } from './ui/bots';
import { copyRequest, leaveRerun, rerun, rerunInComposer, rerunMenuHtml, rerunnable } from './ui/rerun';
import { startTry, stopTry } from './ui/tryBranch';
import { askRevert } from './ui/revert';
import { closeShot, markBrokenShot, openOptionShots, openShot, pickAxis, shotOpen, shotZoomKey, showShot, stepShot, wireShotZoom, zoomShot } from './ui/shotview';
import { cardKey, keyAnswer } from '../shared/decisionView';
import { partKey } from '../shared/decisionParts';
import { colorPickOpen, escColorPick } from './ui/colorPick';
import { closePop, markFont, menuKeys, openFontPicker, pop, popKeys, stepValue, syncStep, whenPopClosed } from './ui/controls';
import { MENU_SEP, menuHead, mrow, watchPop } from './ui/popup';
import { leaveShell, pickShellFolder, pickShellTo, shellInput, shellKeys, shellRepo, shellWorktree, toggleShellAsk } from './ui/shell';
import { initVoice, syncVoice, voiceCancel, voiceSubmit } from './ui/voice';
import { closeCpop, cpopKeys, cpopOpen, historyKeys, historyTyped, rememberSent } from './ui/cpop';
import { $, ACTS, announce, fileTarget, isMac, applyStaticText, call, esc, hhmm, ide, lang, markBad, onScroll, Pane, playSound, readState, actedSinceWholeDraw, renderReply, revealView, tickAges, replyText, S, scrollQuietly, setS, setSendErr, shownOf, store, swapIn, t, task, toast, tryCall, ui, worker, workerTask, skipSameHtml, userActed } from './ui/core';
import { midPath } from '../shared/pathText';
import type { Mention, Task, Worker as AgentWorker } from '../shared/types';
import type { SideSec } from '../shared/sideRail';
import { namesOtherWorker } from '../shared/mentions';
import { drawComposerChips, dropMentionChip, mentionKeys, mentionsChanged, mentionsSent, mentionTyped, openMentionChips, withMentions } from './ui/mentions';
import { go, navKey, navStep, readMemFile, screen, show } from './ui/history';
import { loadMemory, renderMemory, renderMemSync, searchMem, tidyMemFile, undoTidy } from './ui/memory';
import { closeFind, findOpen, stepFind } from './ui/find';
import { closePalette, cmdk, findSeed, jumpToChat, openPalette, paletteKeys, renderPalette, runPalette } from './ui/palette';
import { afterMergeAct, afterMergeLimit, pickAfterMerge } from './ui/afterMerge';
import { addRepo, jira, loadJira, loadPreflight, refreshRepoSkills, renderRepos, setJira, setRepoSkill, syncPorts } from './ui/repos';
import { copyStatus, toggleStatus } from './ui/status';
import { drawVoicePane, voiceAction, voiceTermKey } from './ui/voiceSettings';
import { bindThemeEdit } from './ui/themeEdit';
import { bindMascot, syncMascot } from './ui/mascot';
import { exposeSnapshot } from './ui/snapshot';
import { mascotAction, openMascotPicker } from './ui/mascotSettings';
import { applyFont, applyTheme, closeSettings, closeSettingsAsk, drawUpdate, filterPanes, glideAll, glideSoon, hostOnly, loadModels, markQuiet, openModelPicker, openSettings, openThemeList, openWorkspacePicker, patchAccCards, pickSeg, previewFont, readSettingsForm, saveSettingsNow, saveSoon, showPane, syncAccRows, syncSlider, syncSoundRows, themeModeChanged } from './ui/settings';
import { drawTelegram, telegramAction, telegramChange } from './ui/telegram';
import { ollamaAction } from './ui/ollama';
import { renderSleep, setSleep } from './ui/sleep';
import { awayHereToast, awaySeen, closeAwayPop, popOpen as awayPopOpen, renderAway, setAwayHours, setAwayOn, setAwayRule, toggleAwayPop } from './ui/away';
import type { AwayChoice } from '../shared/awayMode';
import { copyValue, folderThere, loadEditors, openFolder, openMenuHtml, revealLabel, rowOpenItems } from './ui/openWith';
import { filesInOrder, pickFileDay, recheckFiles } from './ui/files';
import { focusViewer, openViewer, outline, shownList, tocAsColumn, viewerAct, viewerZoom, zoomViewer } from './ui/fileView';
import { fileOpens } from '../shared/fileView';
import { bindMarks, loadMarks, openMark, removeMark, toggleMark } from './ui/marks';
import { besideKey, bindPanes, closePaneOf, keepPanes, openBesideOf, paneKey, panesShown, renderPair, toggleBesideKey } from './ui/split';
import { bindDiffKeys, foldAll, goTo, setLayout, setSeen, showFocused, startFileComment, toggleFold, watchDiffWidth } from './ui/diffView';
import { diffAction, foldCode } from './ui/chatDiff';
import { closePublish, copyExport, exportMenuHtml, exportPartChanged, openPublish, publishGo, publishOpen, saveExport } from './ui/exportMd';
import { closeSkillPr, openSkillPr, skillGo, skillNameTyped, skillPicked, skillPrOpen } from './ui/skillPr';
import { scrollMotion } from './ui/motion';
import { armSure, endSure, settleSure } from './ui/sure';
import { bindRove, roveKey } from './ui/rove';
import { applyPanels, bindSideRail, boardRail, pickUsageEvery, closeDrawer, jumpTo, pingDecisions, hideUsagePop, hideUsageSoon, hoverUsage, renderAccountsOff, renderSidebar, renderUsage, showUsagePop, togglePanel, toggleUsagePin, usageListOpen, usagePop } from './ui/sidebar';
import { initResize, syncViewerWidth } from './ui/resize';
import { floatTray, initTraySize } from './ui/tray';
import { endTop } from '../shared/trayRoom';
import { initSwipe } from './ui/swipe';
import { installStrips, stepStrip } from './ui/strip';
import { initTip } from './ui/tip';
import { copyText } from './ui/copy';
import { lastPress, selectionMark, watchPresses } from './ui/press';
import { copiesSelection, opensLink } from '../shared/linkClick';
import { cancelScriptEdit, editScript, pickScriptFolder, runScript, saveScript } from './ui/scripts';
import { chatPreset, dropPreset, setPreset, slashTyped, wsPreset, wsPresetSent } from './ui/slash';
import { openSkills } from './ui/skills';
import { bindDock, dock } from './ui/dock';
import { bindTerm, hideTerm, newTermTab, openTerm, pickTermFolder, renderTerm, setTermView, term, toggleTerm } from './ui/terminal';
import { clearPty, closeTab, closeTermFind, openTermFind, pty, ptyOn, restartTab, selectTab, termFindStep } from './ui/xterm';
import { bindSide, closeSide, minimiseSide, openSide, pickSideFolder, pickSideModel, renderSide, setSideView, sideToDispatcher, sideToMemo, sq, toggleSide } from './ui/side';
import { listRootOf, navItem, navItems, noteNav, rove, waitingStop } from './ui/panes';
import { refJump } from '../shared/taskRefs';
import { addDiffNote, archiveWorker, askRepoRemove, confirmCancel, confirmOk, forgetWsTray, olderLog, openCheckpoints, renderCancelDialog, renderComposerDecision, renderConfirmDialog, renderDiff, renderSession, renderWorkerInspector, renderWorkerList } from './ui/workers';
import { canStop } from '../shared/canStop';
import { pauseAction } from '../shared/pause';
import { loadUsage, pickUsageGroup, pickUsagePeriod } from './ui/usageTab';
import { hideResPop, initResources, pickMonTab, pickResMetric, pickResRange, redrawResources, resPopOpen, resStateChanged, syncResWant, toggleResGroup, toggleResPop } from './ui/resources';

/** Closes the top layer, as Escape does: a popover or menu, the palette, a dialog, the Settings sheet, the find bar.
 *  `byClose` is Ctrl/Cmd+W: the colour picker is part of what it closes, not a layer of its own (T-0323). */
function closeLayer(byClose = false): boolean {
  if (cmdk.open) { closePalette(); return true; }
  if (!byClose && colorPickOpen()) { escColorPick(); return true; }
  if (pop.el) { closePop(true); return true; }
  if (awayPopOpen()) { closeAwayPop(true); return true; }
  if (resPopOpen()) { hideResPop(true); return true; }
  const box = (['chat', 'ws'] as const).find((b) => cpopOpen(b));
  if (box) { closeCpop(box); return true; }
  if (shortcutsOpen()) { closeShortcuts(); return true; }
  if (publishOpen()) { closePublish(); return true; }
  if (botDlgOpen()) { closeBotDialog(); return true; }
  if (skillPrOpen()) { closeSkillPr(); return true; }
  if (shotOpen()) { closeShot(); return true; }
  if (!$('#ctxmenu').hidden) { closeCtxMenu(true); return true; }
  if (ui.cancelAsk) { ui.cancelAsk = null; renderCancelDialog(); return true; }
  if (ui.confirmAsk) { ui.confirmAsk = null; renderConfirmDialog(); return true; }
  if (usagePop.shown) {
    // From inside the popover, the focus goes back to the rings without opening it again.
    // Opened with the warning chip, it goes back to the chip.
    const back = usagePop.pinned && !$('#usage-warn').hidden ? $('#usage-warn') : $('#usage');
    if ($('#usage-pop').contains(document.activeElement)) { usagePop.quiet = true; back.focus(); usagePop.quiet = false; }
    hideUsagePop();
    return true;
  }
  if (ui.settingsShown && (ui.accRemove || ui.accMenu || ui.accRename)) { ui.accRemove = ui.accMenu = ui.accRename = null; openSettings(); return true; }
  if (ui.settingsShown && closeSettingsAsk()) return true;
  if (ui.settingsShown) { closeSettings(); return true; }
  if (findOpen()) { closeFind(); return true; }
  return false;
}

/** A layer is open over the window (closeLayer would close one). */
function layerShown() {
  return cmdk.open || !!pop.el || awayPopOpen() || cpopOpen('chat') || cpopOpen('ws') || !$('#dlg').hidden || !$('#ctxmenu').hidden || usagePop.shown || ui.settingsShown || findOpen();
}

/** Where the focus is, for Ctrl/Cmd+W (shared/closeKey.ts). */
function closeWhere(el: Element | null): CloseWhere {
  if (el?.closest('#dock')) return dock.tab === 'sq' ? 'side' : dock.tab === 'tm' ? 'terminal' : 'other';
  // The right sidebar and its rail, while its panel shows.
  if (el?.closest('.inspector, #ins-rail') && !ui.insMin) return 'inspector';
  if (el?.closest('#wk-pair')) return 'pair';
  if (el?.closest('#wk-session')) return 'session';
  return 'other';
}

/** Ctrl/Cmd+W: closes the closable part with the focus (T-0313); the keys then go to the composer. */
export function closeFocused() {
  const tab = pty.view.tabs.find((x) => x.id === pty.active);
  const a = closeAction({
    layer: layerShown(),
    where: closeWhere(document.activeElement),
    split: panesShown(),
    tabs: ptyOn() ? pty.view.tabs.length : 0,
    tabLive: !!tab?.live,
  });
  switch (a.do) {
    case 'layer': closeLayer(true); return;
    case 'side': minimiseSide(); return;
    case 'terminal': hideTerm(); return;
    case 'tab':
      if (!tab) return;
      if (a.ask) {
        ui.confirmAsk = { title: t('term.closeAsk', { name: ptyLabel(tab) }), body: `<p>${esc(t('term.closeAskBody'))}</p>`, ok: t('term.stopClose'), action: 'pty-close', id: tab.id };
        renderConfirmDialog();
        return;
      }
      void closeTab(tab.id, true);
      return;
    case 'inspector':
      if (!closeDrawer(false)) { if (!ui.insMin) togglePanel('ins'); }
      focusComposer();
      return;
    case 'split':
      closePaneOf(a.close);
      $<HTMLTextAreaElement>('#ws-input').focus({ preventScroll: true });
      return;
    default:
  }
}

/**
 * The message field of the view: the open Worker's in the Worker view, the Dispatcher's otherwise (the chat is shown
 * for it). An open drawer closes, so it does not cover the field.
 */
export function focusComposer() {
  closeDrawer(false);
  if (ui.view === 'worker' && ui.wOpen) { $('#ws-input').focus(); return; }
  if (ui.view !== 'chat') go({ view: 'chat' });
  $('#chat-input').focus();
}

/** The board was on screen at the last setView (ui.view is already the new one when it is called from go()). */
let onBoard = false;

/** Shows a view tab. Navigation goes through go(), which calls this. */

export function setView(v: View) {
  ui.view = v;
  // The board lists what the sidebar does: the sidebar folds to its rail while the board is on (14A), and goes back to
  // the user's choice after it.
  const enter = v === 'board' && !onBoard;
  if ((v === 'board') !== onBoard) { onBoard = v === 'board'; boardRail(); }
  // One Tab stop (K1): the chosen view's tab; ←/→, Home and End choose another (the tablist keys below).
  // The Monitor has no tab (T-0390): the first tab keeps the Tab stop then.
  const tabbed = !!document.querySelector(`#views button[data-v="${v}"]`);
  document.querySelectorAll<HTMLButtonElement>('#views button').forEach((b, i) => { b.setAttribute('aria-selected', String(b.dataset.v === v)); b.tabIndex = b.dataset.v === v || (!tabbed && i === 0) ? 0 : -1; });
  document.querySelectorAll<HTMLElement>('.view').forEach((el) => revealView(el, el.dataset.view === v));
  if (v === 'memory') void loadMemory();
  syncResWant();
  renderAll(true);
  // Over the chat or not: the mascot's band is only there.
  syncMascot();
  // The focus left in the view just hidden (or on nothing) goes to the board's start card; one on the view tabs stays.
  // Again a frame later: the hidden view's control can still hold it at the first try.
  if (enter) {
    const focusStart = () => {
      const a = document.activeElement;
      if (ui.view !== 'board' || (a && a !== document.body && !a.closest('[hidden]'))) return;
      document.querySelector<HTMLElement>('#board-main .bmain[tabindex="0"]')?.focus({ preventScroll: true });
    };
    focusStart();
    requestAnimationFrame(focusStart);
  }
}

/**
 * Draws the screen from the state. `parts`: only these parts changed since the last draw, so only the panels that
 * read them are drawn (shared/stateSync.ts); without it every panel is.
 */
export function renderAll(force = false, parts: ReadonlySet<Part> | null = null) {
  if (!S) return;
  const langChanged = ui.langApplied !== lang();
  applyStaticText();
  // Don't overwrite the preview while Settings is open.
  applyTheme(S.settings);
  if (!ui.settingsShown) applyFont(S.settings.fontFamily, S.settings.fontSize);
  if (langChanged) force = true;
  const due = parts && !force ? panelsFor(parts) : null;
  const draw = (p: Panel) => !due || due.has(p);
  // A focused control (a row, a button, a link) is drawn again as a new element; the focus goes to the one that took its place.
  const focused = document.activeElement instanceof HTMLElement && document.activeElement.matches('[data-action]') ? document.activeElement : null;
  const focusKey = focused ? focusSelector(focused.tagName, focused.dataset) ?? '' : '';
  const focusRoot = focused?.closest<HTMLElement>('.sidebar, .view');
  // The bot the view shows is picked first: the sidebar rings the same one (T-0321).
  if (ui.view === 'bots') syncBotSel();
  if (draw('frame')) { applyPanels(); renderSidebar(); renderSleep(); renderAway(); }
  if (draw('usage')) renderUsage();
  // The chat's line for every account switched off counts the queue too: drawn with any change (it writes only a change).
  renderAccountsOff();
  syncVoice();
  if (draw('dispatcher')) renderDispatcherStatus();
  if (draw('memSync')) renderMemSync();
  if (ui.cancelAsk && draw('cancel')) renderCancelDialog();
  if (ui.view === 'chat') {
    if (draw('chat')) renderChat(force);
    if (draw('chatIns')) { renderChatInspector(); renderChatTray(); }
    if (draw('side')) renderSide();
    if (draw('term')) renderTerm();
  }
  if (ui.view === 'worker' && draw('workers')) { keepPanes(); renderWorkerList(); renderSession(force); renderPair(force); renderWorkerInspector(); }
  if (ui.view === 'bots' && draw('bots')) renderBots();
  if (ui.view === 'repo' && draw('repos')) renderRepos();
  if (ui.view === 'memory' && force) renderMemory();
  if (ui.view === 'board' && (draw('frame') || draw('workers'))) renderBoard();
  if (ui.view === 'today' && (draw('frame') || draw('workers'))) renderToday();
  if (langChanged) redrawResources(); else if (force || draw('workers')) resStateChanged();
  if (focused && focusKey && !focused.isConnected && document.activeElement === document.body) focusRoot?.querySelector<HTMLElement>(focusKey)?.focus({ preventScroll: true });
  keepMenuOwner();
}

/** Puts back a cleared list: the one given (its toast's Undo), else the last one cleared (Ctrl/Cmd+Z). */
function undoClear(u?: (typeof ui.undo)[number]) {
  const i = u ? ui.undo.indexOf(u) : ui.undo.length - 1;
  if (i < 0) return false;
  const [x] = ui.undo.splice(i, 1);
  void call('chat:unclear', x.kind, x.ids);
  toast(t('toast.undone'));
  return true;
}

export function openWorker(id: string) {
  if (!id) return;
  ui.qSel = null;
  go({ view: 'worker', wSel: id, wOpen: true });
}

/** Bring a card into view and flash it once. */
function flashCard(card: HTMLElement | null) {
  card?.scrollIntoView({ block: 'nearest', behavior: scrollMotion() });
  card?.classList.remove('flash'); void card?.offsetWidth; card?.classList.add('flash');
}

/**
 * A task-end notification was clicked: its result card in the inbox, newest first. When the card is gone (cleared,
 * or on a later page), the task's Worker instead.
 */
export function gotoResult(taskId: string) {
  ui.insTab = 'inbox';
  if (ui.insMin) togglePanel('ins');
  go({ view: 'chat' });
  renderChatInspector();
  const card = document.querySelector<HTMLElement>(`#chat-ins .res[data-task="${CSS.escape(taskId)}"]`);
  if (card) return flashCard(card);
  const w = S?.tasks.find((x) => x.id === taskId)?.workerId;
  if (w) openWorker(w);
}

/** A task id's chip was pressed (T-0487): its Worker or its own waiting card, with the task's card flashed once. */
function jumpToTask(id: string) {
  const x = S?.tasks.find((y) => y.id === id);
  const j = x ? refJump(x) : null;
  if (!j) return;
  if (j.to === 'queued') { ui.qSel = id; go({ view: 'worker', wSel: null, wOpen: false }); } else openWorker(j.id);
  renderWorkerInspector();
  // A closed right sidebar sits just past the window's edge: scrolling to its card would slide the window (T-0560).
  if (!revealInPanel(ui)) return;
  flashCard(document.querySelector<HTMLElement>(`#wk-ins .qcard[data-task="${CSS.escape(id)}"]`) ?? document.querySelector<HTMLElement>('#wk-ins .group.kv'));
}

/**
 * A Merge button asks before it merges, in place: a redraw that is not forced, so a thread the user scrolled up in
 * stays where it is and the button stays under the pointer for the second click.
 */
function askMerge(key: string | null) {
  // The shared two-step ask (ui/sure.ts): it lapses, and Escape or a press elsewhere takes it back.
  if (key) armSure('merge', () => ui.mergeAsk === key, () => askMerge(null)); else settleSure('merge');
  ui.mergeAsk = key;
  renderAll();
}

/**
 * A confirmed Merge: the tasks' buttons say "In line" from now until the queue shows them (`mergeGoing`), and go back
 * to what they wait for if it refuses them or never shows them.
 */
async function sendMerge(ids: string[]) {
  const at = Date.now();
  for (const id of ids) ui.mergeSent.set(id, at);
  const done = () => { for (const id of ids) if (ui.mergeSent.get(id) === at) ui.mergeSent.delete(id); renderAll(); };
  setTimeout(done, MERGE_SENT_MS);
  askMerge(null);
  const r = await tryCall('mq:add', ids);
  if (!r.ok) { toast(r.error, true); done(); }
}

/**
 * Selects an item of the right sidebar's Inbox, Memos or Scripts: a click on its card, or on the row of "New script".
 * A switch, a link or a button inside a card does its own thing.
 */
async function pick(el: HTMLElement, e: Event) {
  const tgt = e.target as HTMLElement;
  if (tgt !== el && tgt.closest('input, a, button, textarea')) return;
  const id = el.dataset.id ?? '';
  const row = el.classList.contains('li');
  if (el.dataset.tab === 'inbox') { markDecision(id); (row ? el : decisionCard(id))?.focus(); return; }
  if (el.dataset.tab === 'memo') {
    if (ui.memoSel === id) return;
    // A memo being edited stays open with its draft; it is only no longer the selected one.
    ui.memoSel = id;
  } else if (el.dataset.tab === 'script') {
    if (ui.scriptSel === id) return;
    ui.scriptSel = id;
  } else return;
  ui.memoDel = null;
  renderChatInspector();
  const slot = document.querySelector<HTMLElement>(`#chat-ins .pk[data-pick="${CSS.escape(id)}"]`);
  const card = slot?.querySelector<HTMLElement>(':scope > .pk-c');
  (row ? slot?.querySelector<HTMLElement>(':scope > .li') : card?.querySelector<HTMLElement>('textarea, input, button, a'))?.focus({ preventScroll: !row });
}

/** Focuses the list item with key `nav`. */
function focusNav(nav: string | null, root?: HTMLElement) {
  const el = navItems(root).find((x) => x.dataset.nav === nav);
  el?.focus();
  el?.scrollIntoView({ block: 'nearest' });
}

/**
 * Keys on an item of the right sidebar's list: ↑/↓, Home and End go to another item, which is selected when it can
 * be; on one that can be and is not selected yet, ↑/↓ select it first. Delete or Backspace clears a result or an auto-answer. True when the key was used.
 */
function listKeys(e: KeyboardEvent, el: HTMLElement): boolean {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return false;
  const item = navItem(el);
  if (!item) return false;
  const nav = item.dataset.nav ?? '';
  const del = (e.key === 'Delete' || e.key === 'Backspace') && /^(res|aa):/.test(nav);
  // On the row itself; Delete also on the row's own ✕.
  if (el !== item && !(del && el.matches('.row-x'))) return false;
  if (del) {
    e.preventDefault();
    if (!e.repeat) void clearOne(nav.startsWith('aa:') ? 'auto' : 'result', nav.slice(nav.indexOf(':') + 1));
    return true;
  }
  const root = listRootOf(item);
  const items = navItems(root);
  const at = items.indexOf(item);
  // The Files tab's tiles are a grid: the arrows follow its rows and columns.
  let to = item.classList.contains('ftile') ? gridStep(items.map((x) => { const r = x.getBoundingClientRect(); return { left: r.left, top: r.top }; }), at, e.key) : listStep(items.length, at, e.key);
  if (to === null) return false;
  e.preventDefault();
  const can = (x: HTMLElement) => x.matches('[data-action="pick"], [data-dec]');
  const chosen = (x: HTMLElement) => x.classList.contains('sel') || x.getAttribute('aria-current') === 'true' || !!x.closest('.pk.sel');
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && can(item) && !chosen(item)) to = at;
  const next = items[to];
  if (!can(next)) { if (next !== item) focusNav(next.dataset.nav ?? null, root); return true; }
  if (!chosen(next)) {
    if (next.matches('[data-dec]')) markDecision(next.dataset.dec ?? null);
    else void act(next, e);
  }
  focusNav(next.dataset.nav ?? null, root);
  return true;
}

/** Clears one result or auto-answer, with Undo; the focus on it goes to the next item (the one before it at the end). */
/** A planned run on Bot Home: its bot's settings, where its triggers are added and removed (T-0421). */
function openAutoEdit(id: string) {
  const botId = S!.automations.find((a) => a.id === id)?.botId;
  if (botId) openBotDialog(botId);
}

async function clearOne(kind: 'result' | 'auto', id: string) {
  const key = `${kind === 'auto' ? 'aa' : 'res'}:${id}`;
  if (navItem(document.activeElement)?.dataset.nav === key) {
    const next = focusAfter(navItems().map((x) => x.dataset.nav ?? ''), key);
    // The last one gone: the focus waits on the sidebar's tab rather than being lost.
    if (next) focusNav(next); else document.querySelector<HTMLElement>('#ins-rail [role="tab"][aria-selected="true"]')?.focus();
  }
  const u = { kind, ids: [id] };
  await call('chat:clear', kind, [id]);
  ui.undo.push(u);
  toast(t(kind === 'auto' ? 'toast.clearedOneAuto' : 'toast.clearedOneResult'), false, { label: t('toast.undo'), run: () => undoClear(u) });
}

/* ---------- actions ---------- */

/**
 * Next (dir 1) or previous (dir -1) waiting decision: its card is selected and takes the focus, in the inbox (the
 * drawer opens when the window is narrow) or in the asking Worker's own panel. With nothing waiting, a toast says so.
 */
/** Away mode on or off by the user (T-0316). Turned off, the digest of what happened leads the inbox, which is shown. */
export async function switchAway(on: boolean, behind = false) {
  await setAwayOn(on);
  if (on) return;
  ui.insTab = 'inbox';
  // Behind Settings or a dialog the screen stays as it is; the inbox leads with the digest when it shows.
  if (behind) { syncViewerWidth(); return; }
  if (ui.insMin) togglePanel('ins');
  go({ view: 'chat' });
  renderChatInspector();
}

export function goWaiting(dir: 1 | -1) {
  const id = waitingStop(dir);
  if (!id) { toast(t('next.none'), false, undefined, 'done'); return; }
  ui.decSel = id;
  const row = document.createElement('i');
  row.dataset.action = 'goto-decision';
  row.dataset.id = id;
  void act(row, new Event('click'));
}

/** The Worker menu's Pause or Resume row for its open task (T-0494), or ''. */
function pauseRow(w: AgentWorker, cur: Task | null) {
  const p = pauseAction(w, cur);
  if (!p || !cur) return '';
  return MENU_SEP + mrow({ label: t(p === 'pause' ? 'wk.pause' : 'wk.resume'), icon: p === 'pause' ? 'e-pause' : 's-play', action: `task-${p}`, attrs: ` data-id="${esc(cur.id)}"`, close: true });
}

export async function act(el: HTMLElement, e: Event) {
  const a = el.dataset.action!;
  const id = el.dataset.id ?? '';
  // A row whose item shows in the right sidebar opens it when folded (T-0369).
  if (showsInRightSidebar(a) && ui.insMin) togglePanel('ins');
  if (a.startsWith('tg-') && await telegramAction(a, el, () => openSettings())) return;
  if (a.startsWith('voice-') && voiceAction(a, el)) return;
  if (a.startsWith('acc-ollama-') && await ollamaAction(a, el, () => openSettings())) return;
  if (a.startsWith('msc-') && await mascotAction(a, el)) return;
  switch (a) {
    case 'view': go({ view: el.dataset.v as View }); break;
    case 'worker-filter': go({ view: 'worker', wOpen: false, wFilter: (el.dataset.v || null) as WorkerFilter | null }); break;
    case 'open-settings': openSettings(el.dataset.v as Pane | undefined); break;
    case 'side-toggle': togglePanel('side'); break;
    case 'side-jump': jumpTo(el.dataset.v as SideSec); break;
    case 'reply': {
      const box = el.dataset.box === 'ws' ? 'ws' : 'chat';
      const r = { who: el.dataset.who ?? '', quote: el.dataset.quote ?? '', ...(box === 'chat' && el.dataset.task ? { task: el.dataset.task } : {}), ...(el.dataset.src ? { src: el.dataset.src } : {}) };
      if (box === 'ws') ui.reply.ws = { ...r, wid: ui.wSel ?? '' }; else ui.reply.chat = r;
      renderReply(box);
      $(box === 'chat' ? '#chat-input' : '#ws-input').focus();
      break;
    }
    case 'shell-cwd': pickShellFolder(el); break;
    case 'shell-ask': toggleShellAsk(); break;
    case 'shell-to': pickShellTo(el); break;
    case 'shell-stop': (el as HTMLButtonElement).disabled = true; void tryCall('shell:stop', id); break;
    case 'shell-fold': if (!ui.shellOpen.delete(id)) ui.shellOpen.add(id); renderChat(true); break;
    case 'shell-copy': {
      const r = S?.chat.find((c) => c.id === id)?.shell;
      if (r) void copyText(el, `$ ${r.cmd}\n${r.out}`);
      break;
    }
    // A reported patch opened in its result card, and a long diff block folded (ui/chatDiff.ts, T-0367).
    case 'cdiff': case 'cdiff-file': case 'cdiff-big': case 'cdiff-all': diffAction(a, el); break;
    case 'code-fold': foldCode(el); break;
    case 'code-copy': {
      const pre = el.closest('.code')?.querySelector('pre');
      if (pre) void copyText(el, pre.textContent ?? '', pre);
      break;
    }
    case 'shell-again': {
      const r = S?.chat.find((c) => c.id === id)?.shell;
      if (r) void tryCall('shell:run', r.cmd, r.repo || null, r.worktree ?? null).then((x) => { if (!x.ok) toast(x.error, true); });
      break;
    }
    // The repository's after-merge script (ui/afterMerge.ts); "am-review" is the way there from a block in the thread.
    case 'am-pick': if (id) pickAfterMerge(el, id, renderRepos); break;
    case 'am-approve': case 'am-resume': case 'am-off': case 'am-cancel': await afterMergeAct(a, id ?? '', () => { if (ui.view === 'repo') renderRepos(); }); break;
    case 'am-review': if (id) { ui.repoAdd = false; go({ view: 'repo', repoSel: id }); renderRepos(); document.getElementById('repo-am')?.scrollIntoView({ block: 'nearest' }); } break;
    case 'sq-toggle': toggleSide(); break;
    // The side terminal (ui/terminal.ts).
    case 'tm-toggle': toggleTerm(); break;
    // The dock under the chat (ui/dock.ts): its tabs, and putting it away.
    case 'dock-tab': if (el.dataset.v === 'sq') openSide(); else openTerm(); break;
    case 'dock-hide': if (sq.open) minimiseSide(); else hideTerm(); break;
    // A stretch of stderr opened past its first line, or folded back (G2): in the chat's runs and the terminal's.
    case 'out-err': {
      const k = el.dataset.k ?? '';
      if (!ui.errOpen.delete(k)) ui.errOpen.add(k);
      renderChat(true);
      renderTerm();
      document.querySelector<HTMLElement>(`[data-action="out-err"][data-k="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
      break;
    }
    case 'tm-clear': if (ptyOn()) clearPty(); else { await call('term:clear'); $('#tm-input').focus(); } break;
    // The real terminal's tabs (ui/xterm.ts).
    case 'pty-new': void newTermTab(id); break;
    case 'pty-shells': {
      const menu = $('#ctxmenu');
      if (!menu.hidden && menu.dataset.for === 'pty') { menu.hidden = true; break; }
      menu.dataset.for = 'pty';
      menu.innerHTML = pty.shells.map((s) => mrow({ label: s.name, icon: 's-term', action: 'pty-new', attrs: ` data-id="${esc(s.id)}"`, close: true })).join('');
      // Below the button, its left edge on the button's.
      const r = el.getBoundingClientRect();
      openCtxMenu(r.left, r.bottom + POP_GAP, el);
      break;
    }
    case 'pty-tab': selectTab(id); break;
    case 'pty-close': void closeTab(id); break;
    case 'pty-restart': void restartTab(id); break;
    case 'tm-find': openTermFind(); break;
    case 'tm-find-prev': termFindStep(-1); break;
    case 'tm-find-next': termFindStep(1); break;
    case 'tm-find-close': closeTermFind(); break;
    case 'tm-stop': (el as HTMLButtonElement).disabled = true; void tryCall('term:stop', id); break;
    case 'tm-cwd': pickTermFolder(el); break;
    case 'sq-close': void closeSide(); break;
    case 'sq-model': pickSideModel(el); break;
    case 'sq-folder': pickSideFolder(el); break;
    case 'sq-to-dispatcher': sideToDispatcher(); break;
    case 'sq-memo': void sideToMemo(); break;
    case 'reply-cancel': {
      const box = el.dataset.box === 'ws' ? 'ws' : 'chat';
      if (box === 'chat') leaveRerun();
      ui.reply[box] = null;
      renderReply(box);
      $(box === 'chat' ? '#chat-input' : '#ws-input').focus();
      break;
    }
    // An item on the rail opens on one press, with the panel put away too (T-0229).
    // The open item's button again puts the sidebar away; another item's switches to it, open (T-0256).
    case 'ins-tab': if (!ui.insMin && ui.insTab === insTabOf(el.dataset.v)) { togglePanel('ins'); break; }
      ui.insTab = insTabOf(el.dataset.v); if (ui.insTab === 'files') recheckFiles(); ui.memoEdit = null; cancelScriptEdit(); ui.memoDel = null; if (ui.insMin) togglePanel('ins'); renderChatInspector(); swapIn($('#chat-ins')); break;
    case 'preset-x': dropPreset(el.dataset.v ?? '', el.dataset.box === 'ws' ? 'ws' : 'chat'); break;
    case 'skills-open': openSkills(); break;
    case 'mention-x': dropMentionChip(el.dataset.box as Box, Number(el.dataset.i)); break;
    case 'mention-more': openMentionChips(el.dataset.box as Box); break;
    case 'send-err-x': { const box = el.dataset.box === 'ws' ? 'ws' : 'chat'; setSendErr(box, ''); $(box === 'chat' ? '#chat-input' : '#ws-input').focus(); break; }
    case 'form-err-x': if (id === 'memo' || id === 'script') { ui.formErr[id] = ''; renderChatInspector(); } break;
    // The Worker composer: send a normal message past the open decision, or answer it after all (M7).
    case 'ws-fwd': if (ui.wSel) setFwd(ui.wSel, !ui.wFwd.has(ui.wSel)); $('#ws-input').focus(); break;
    case 'dec-as-message': if (id) { ui.decAsMessage.add(id); renderComposerDecision(); $('#ws-input').focus(); } break;
    case 'dec-answer-it': if (id) { ui.decAsMessage.delete(id); renderComposerDecision(); $('#ws-input').focus(); } break;
    case 'memo-add': await addMemo(); break;
    case 'pick': await pick(el, e); break;
    case 'open-chat': if (id && (await jumpToChat(id)) === false) toast(t('auto.runGone')); break;
    // Saved scripts (ui/scripts.ts). Run is the only way one starts.
    case 'script-save': await saveScript(id ?? 'new'); renderChatInspector(); break;
    case 'script-run': if (id) await runScript(id, el as HTMLButtonElement); break;
    case 'script-copy': {
      const cmd = S?.scripts?.find((x) => x.id === id)?.cmd;
      // The open card shows all of it, so its text can be selected when the clipboard says no.
      if (cmd != null) void copyText(el, cmd, el.closest('.memo.script.open')?.querySelector<HTMLElement>('.script-cmd') ?? null);
      break;
    }
    case 'script-cwd': pickScriptFolder(el, renderChatInspector); break;
    // Bookmarks (ui/marks.ts): a message's button, and the tab's rows.
    case 'mark': void toggleMark(el).then(() => { if (ui.insTab === 'mark') renderChatInspector(); }); break;
    case 'mark-open': void openMark(id, renderChatInspector); break;
    case 'mark-del': void removeMark(id).then(() => renderChatInspector()); break;
    // The Files tab (ui/files.ts).
    case 'file-copy': void copyText(el, el.dataset.path ?? ''); break;
    case 'file-result': {
      const c = resultChatId(el.dataset.id ?? '');
      if (c) void jumpToChat(c); else if (el.dataset.worker) openWorker(el.dataset.worker);
      break;
    }
    case 'script-edit': if (id) { editScript(id); renderChatInspector(); document.querySelector<HTMLInputElement>(`#chat-ins [data-keep="script-name-${CSS.escape(id)}"]`)?.focus(); } break;
    case 'script-edit-cancel': cancelScriptEdit(); renderChatInspector(); break;
    case 'script-remove': if (ui.memoDel === id) { askMemoDel(null); await call('script:remove', id); } else askMemoDel(id ?? null); break;
    case 'cmp-changes': if (id) go({ view: 'worker', wSel: id, wOpen: true, wTab: 'changes' }); break;
    case 'cmp-pick': (el as HTMLButtonElement).disabled = true; await call('compare:pick', id); break;
    case 'memo-share': { const m = S!.memos.find((x) => x.id === id); if (m) await call('memo:update', id, { shared: !m.shared }); break; }
    case 'memo-edit': ui.memoEdit = id; ui.memoSel = id; ui.memoDel = null; renderChatInspector(); document.querySelector<HTMLTextAreaElement>(`[data-keep="memo-${id}"]`)?.focus(); break;
    case 'memo-edit-cancel': ui.memoEdit = null; renderChatInspector(); break;
    case 'memo-save': {
      const field = document.querySelector<HTMLTextAreaElement>(`[data-keep="memo-${id}"]`);
      const text = field?.value ?? '';
      // An emptied memo is not saved: the field stays open for the text, and Delete is the way to remove it.
      if (!text.trim()) { field?.focus(); break; }
      ui.memoEdit = null;
      await call('memo:update', id, { text });
      renderChatInspector();
      break;
    }
    case 'memo-remove': if (ui.memoDel === id) await removeMemo(id!); else askMemoDel(id ?? null); break;
    case 'open-today': go({ view: 'today' }); break;
    case 'today-day': todayStep(el.dataset.v === 'next' ? 1 : -1); break;
    case 'today-pick': todayPick(el); break;
    case 'today-refresh': todayRefresh(); break;
    case 'today-retry': todayRetry(); break;
    case 'today-unfold': todayUnfold(id); break;
    case 'today-repo': todayRepo(el.dataset.v ?? ''); break;
    case 'today-group': todayGroup(el.dataset.v ?? ''); break;
    case 'ins-toggle': togglePanel('ins'); break;
    case 'sleep-toggle': await setSleep(!S?.sleep?.armed); break;
    // Away mode (T-0316): the strip's toggle opens its popover; the length and each rule's setting are set there.
    case 'away-pop': toggleAwayPop(); break;
    case 'away-hours': await setAwayHours(Number(el.dataset.v)); break;
    case 'away-rule': await setAwayRule(el.dataset.rule ?? '', el.dataset.v as AwayChoice); break;
    case 'away-seen': await awaySeen(); break;
    case 'away-dismiss': setAway(null); renderChatInspector(); break;
    case 'cmdk-open': openPalette(); break;
    case 'cmdk-close': closePalette(); break;
    case 'find-prev': stepFind(-1); break;
    case 'find-next': stepFind(1); break;
    case 'find-close': closeFind(); break;
    case 'cmdk-run': runPalette(Number(el.dataset.i)); break;
    case 'reveal-memory': await call('open:path', `${S!.settings.home}/memory`); break;
    case 'reveal-claude': if (ui.claude) await call('open:path', ui.claude.home); break;
    case 'ctx-menu': {
      const menu = $('#ctxmenu');
      if (!menu.hidden && menu.dataset.for === 'ctx') { menu.hidden = true; break; }
      menu.dataset.for = 'ctx';
      const spent = hasSpend(S!.dispatcher.spend) ? menuHead(t('spend.dispatcher'), spendHtml(S!.dispatcher.spend)) : '';
      // With no context there is nothing to compact or to start again: only what was spent is left to show.
      const items = S!.dispatcher.contextTokens ? mrow({ label: t('ctx.compact'), icon: 's-box', action: 'ctx-compact' }) + mrow({ label: `${t('ctx.clear')}…`, icon: 's-plus', action: 'ctx-clear' }) : '';
      menu.innerHTML = `${spent}${spent && items ? MENU_SEP : ''}${items}`;
      // Above the composer the meter sits in and its decision tray (as the "/" list), its right edge on the meter's.
      const r = el.getBoundingClientRect(), form = el.closest<HTMLElement>('.composer');
      const top = form ? form.getBoundingClientRect().top - (parseFloat(form.parentElement?.style.getPropertyValue('--tray-at') ?? '') || 0) : r.top;
      openCtxMenu((w) => r.right - w, (h) => top - h - POP_GAP, el);
      break;
    }
    case 'ctx-compact': closeCtxMenu(); await call('dispatcher:compact'); break;
    case 'ctx-clear':
      // The Dispatcher's context is gone for good: ask first (B2). The meter has the focus again, for the dialog to
      // give back.
      closeCtxMenu(true);
      ui.confirmAsk = { title: t('ctx.clearTitle'), body: `<p>${esc(t('ctx.clearBody'))}</p>`, ok: t('ctx.clear'), action: 'ctx-clear', id: '' };
      renderConfirmDialog();
      break;
    case 'close-settings': closeSettings(); break;
    case 'pane': showPane(id as Pane); break;
    case 'next-waiting': goWaiting(1); break;
    // The pager of the Dispatcher's decision tray (T-0254).
    case 'dec-step': goWaiting(el.dataset.v === '-1' ? -1 : 1); break;
    // The usage warning chip (T-0180): the popover, held open; from the keyboard the focus goes into it.
    case 'usage-warn': toggleUsagePin(e instanceof MouseEvent && e.detail === 0); break;
    // The resource monitor (T-0390): the chip's popover, its way into the Monitor view, and the view's controls.
    case 'res-pop': toggleResPop(e instanceof MouseEvent && e.detail === 0); break;
    case 'res-monitor': hideResPop(); go({ view: 'monitor' }); break;
    case 'res-range': pickResRange(el.dataset.v); break;
    case 'mon-tab': pickMonTab(el.dataset.v); break;
    case 'usage-period': pickUsagePeriod(el.dataset.v); break;
    case 'usage-group': pickUsageGroup(el.dataset.v); break;
    case 'usage-retry': loadUsage(); break;
    case 'res-metric': pickResMetric(el.dataset.v); break;
    case 'res-expand': toggleResGroup(id); break;
    case 'goto-decision': {
      // In the view of the Worker that asks, its own panel shows the card.
      const here = ui.view === 'worker' && ui.wOpen && !!document.getElementById(`wdec-${id}`);
      if (!here) {
        // The card is in the tray over the Dispatcher's composer.
        go({ view: 'chat' });
        renderChatTray();
        // The card becomes the selected one and takes the focus, so its keys work at once.
        markDecision(id);
        const card = decisionCard(id);
        card?.focus({ preventScroll: true });
        card?.scrollIntoView({ block: 'nearest' });
      }
      flashCard(document.getElementById(`${here ? 'wdec' : 'dec'}-${id}`));
      break;
    }
    case 'open-worker': openWorker(id); break;
    case 'task-ref': jumpToTask(id); break;
    // Bots (T-0317): the view, Bot Home's buttons and the new-bot dialog.
    case 'bot-open': if (id) openBot(id, el.dataset.v); break;
    case 'bots-view': go({ view: 'bots' }); break;
    // The Bots view shows its own list while the sidebar's section is folded (T-0342).
    case 'bots-fold': ui.botsFold = !ui.botsFold; store('oma.botsFold', ui.botsFold); renderSidebar(); if (ui.view === 'bots') renderBots(); break;
    case 'bot-new': newBotMenu(el); break;
    case 'bot-edit': if (id) openBotDialog(id); break;
    case 'bot-run': if (id) await runBot(id); break;
    case 'bot-ask': if (id) await askBot(id); break;
    case 'bot-cli-copy': copyBotCli(el); break;
    case 'bot-pause': if (id) await call('bot:pause', id, el.dataset.v === '1'); break;
    case 'bot-memory': if (id) go({ view: 'memory', memSel: id }); break;
    case 'bot-auto': if (id) openAutoEdit(id); break;
    case 'bot-trig-menu': trigMenu(el); break;
    case 'bot-dlg-close': closeBotDialog(); break;
    case 'bot-tpl': pickBotTemplate(el.dataset.v); break;
    case 'bot-repo': pickBotRepo(el); break;
    case 'bot-model': pickBotModel(el); break;
    case 'bot-trig-add': addBotTrigger(el); break;
    case 'bot-trig-x': dropBotTrigger(Number(el.dataset.v)); break;
    case 'bot-save': await saveBot(); break;
    case 'bot-remove': await removeBot(); break;
    // A bot builder's proposal card (T-0315): another file, a dry run, its folder.
    case 'bot-card-file': if (id) { pickCardFile(id, el.dataset.v); renderAll(true); } break;
    case 'bot-card-trial': if (id) await trialFromCard(id, () => renderAll(true)); break;
    case 'bot-card-files': if (id) await openCardFiles(id); break;
    // Bot Home's tabs (T-0315): Runs (filter, a run's detail) and Script (dry run, builder, versions, secrets, files).
    case 'bot-tab': pickTab(el.dataset.v); break;
    case 'bot-runs-f': if (id) setRunFilter(id, el.dataset.v); break;
    case 'bot-run-pick': if (id) pickRun(id, el.dataset.v); break;
    case 'bot-err-out': if (id) showFailedRun(id, el.dataset.v); break;
    case 'bot-rerun': if (id) await rerunTrigger(id, el.dataset.v); break;
    case 'bot-cli-check': if (id) checkClis(id); break;
    case 'bot-mem-tidy': if (id) await tidyMemory(id); break;
    case 'bot-mem-reject': if (id) rejectTidy(id); break;
    case 'bot-mem-apply': if (id) await applyTidy(id); break;
    case 'bot-mcp-refresh': if (id) void refreshMcp(id, el.dataset.v); break;
    case 'bot-retry': if (id) retryRead(id, el.dataset.v); break;
    case 'bot-run-view': if (id) setRunView(id, el.dataset.v); break;
    case 'bot-run-close': if (id) closeRun(id); break;
    case 'bot-folder': if (id) await openBotFolder(id, el.dataset.v); break;
    case 'bot-trial': if (id) await trialBot(id); break;
    case 'bot-fix': if (id) openBuilderFor(id); break;
    case 'bot-compare': if (id) toggleCompare(id, el.dataset.v); break;
    case 'bot-rollback': if (id) await rollback(id, el.dataset.v); break;
    case 'bot-file': if (id) pickFile(id, el.dataset.v); break;
    case 'bot-secret-edit': if (id) editSecret(id, el.dataset.v); break;
    case 'bot-secret-go': if (id) setSecretFrom(id, el.dataset.v); break;
    case 'bot-secret-cancel': if (id) cancelSecret(id); break;
    case 'bot-secret-save': if (id) await saveSecret(id, el.dataset.v); break;
    case 'bot-secret-clear': if (id) await saveSecret(id, el.dataset.v, true); break;
    // Two Workers side by side (item 15A).
    case 'open-beside': closeCtxMenu(); openBesideOf(id); break;
    case 'pane-close': closePaneOf(el.dataset.v === 'pair' ? 'pair' : 'sel'); break;
    // A Worker's folder in the editor, a terminal or the file manager (item 3A).
    case 'open-editor': closeCtxMenu(); void openFolder(id, 'editor', () => openSettings('workspace')); break;
    case 'open-with': void openFolder(id, el.dataset.v ?? 'editor', () => openSettings('workspace')); break;
    case 'open-copy': {
      const text = copyValue(id, el.dataset.v ?? 'path');
      if (text) await navigator.clipboard.writeText(text).then(() => toast(t('sel.copied')), () => toast(t('copy.failed'), true));
      break;
    }
    case 'open-menu': {
      const menu = $('#ctxmenu');
      if (!menu.hidden && menu.dataset.for === 'open') { closeCtxMenu(true); break; }
      const w = worker(id);
      if (!w) break;
      const [, there] = await Promise.all([loadEditors(), folderThere(id)]);
      menu.dataset.for = 'open';
      menu.innerHTML = openMenuHtml(w, !there);
      ui.openMenu = id;
      el.setAttribute('aria-expanded', 'true');
      // Below the split button, its left edge on the button's.
      const r = (el.closest('.osplit') ?? el).getBoundingClientRect();
      openCtxMenu(r.left, r.bottom + POP_GAP, el);
      break;
    }
    // Exporting a Worker's work (item 12A): the header ⋯ menu and the publish dialog.
    case 'export-menu': {
      const menu = $('#ctxmenu');
      if (!menu.hidden && menu.dataset.for === 'export') { closeCtxMenu(true); break; }
      if (!worker(id)) break;
      menu.dataset.for = 'export';
      menu.innerHTML = exportMenuHtml(id);
      el.setAttribute('aria-expanded', 'true');
      const r = el.getBoundingClientRect();
      openCtxMenu(r.left, r.bottom + POP_GAP, el);
      break;
    }
    case 'export-copy': void copyExport(id); break;
    case 'export-save': void saveExport(id); break;
    case 'export-publish': void openPublish(id); break;
    case 'export-go': void publishGo(); break;
    case 'export-close': closePublish(); break;
    case 'export-copy-url': await navigator.clipboard.writeText(el.dataset.v ?? '').then(() => toast(t('sel.copied')), () => toast(t('copy.failed'), true)); break;
    case 'export-open-url': await call('open:external', el.dataset.v); break;
    case 'open-queued': ui.qSel = id; go({ view: 'worker', wSel: null, wOpen: false }); renderWorkerInspector(); break;
    case 'chat-stop': {
      const b = el as HTMLButtonElement;
      b.disabled = true;
      void Promise.resolve(call('chat:stop')).finally(() => { b.disabled = false; });
      break;
    }
    case 'chat-start': {
      // A start fills the composer for the user to finish; it is not sent.
      const input = $<HTMLTextAreaElement>('#chat-input');
      input.value = `${el.dataset.text ?? ''}: `;
      input.dispatchEvent(new Event('input'));
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
      break;
    }
    // A reply's tag or line: back to the message it answers, which flashes once.
    case 'reply-root': {
      const at = rootEl(id);
      if (at) flashCard(at); else toast(t('reply.gone'));
      break;
    }
    // A quote at the top of a reply: back to the message it quotes, the nearest one above with those words.
    case 'goto-quote': {
      const th = el.closest('.thread');
      const src = [...(th?.querySelectorAll<HTMLElement>('[data-action="reply"]') ?? [])]
        .filter((b) => b.dataset.who === el.dataset.who && b.dataset.quote === el.dataset.quote && b.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).pop();
      const msg = src?.closest<HTMLElement>('.attach') ?? src?.closest('.bline')?.querySelector<HTMLElement>('.bub') ?? null;
      if (msg) flashCard(msg); else toast(t('reply.gone'));
      break;
    }
    case 'evs-fold': {
      if (!ui.evOpen.delete(id)) ui.evOpen.add(id);
      renderChat();
      document.querySelector<HTMLElement>(`.evs-h[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      break;
    }
    case 'hand-fold': {
      if (!ui.handToggled.delete(id)) ui.handToggled.add(id);
      renderChat();
      document.querySelector<HTMLElement>(`.hand-h[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      break;
    }
    case 'files-day': pickFileDay(el, renderChatInspector); break;
    case 'res-more': {
      if (!ui.resOpen.delete(id)) ui.resOpen.add(id);
      renderChatInspector();
      document.querySelector<HTMLElement>(`[data-action="res-more"][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      break;
    }
    case 'select-worker': openWorker(id); break;
    case 'close-session': go({ wOpen: false }); break;
    case 'ws-tab': go({ wTab: el.dataset.v as Screen['wTab'] }); break;
    case 'diff-refresh': ui.diffs.delete(id); renderSession(true); break;
    case 'issues-refresh': if (id) { ui.issues.delete(id); renderRepos(); } break;
    case 'repo-skills-refresh': if (id) refreshRepoSkills(id); break;
    case 'issue-assign': {
      const list = id ? ui.issues.get(id) : undefined;
      const issue = Array.isArray(list) ? list.find((i) => i.number === Number(el.dataset.n)) : undefined;
      if (!id || !issue) break;
      (el as HTMLButtonElement).disabled = true;
      await call('chat:send', issueMessage(id, issue), []);
      toast(t('issue.sent', { n: issue.number }));
      go({ view: 'chat' });
      break;
    }
    case 'grant-revoke': await call('task:revoke', id, el.dataset.key); break;
    case 'diag-export': {
      (el as HTMLButtonElement).disabled = true;
      const file = await call<string | null>('diag:export');
      (el as HTMLButtonElement).disabled = false;
      if (file) toast(t('set.diagSaved'));
      break;
    }
    case 'preflight-run': void loadPreflight(); break;
    case 'status-fold': toggleStatus(el.dataset.v ?? ''); break;
    case 'status-copy': copyStatus(el); break;
    case 'jira-token-clear': await call('jira:token', ''); setJira(undefined); S!.settings.jiraTokenSet = false; openSettings(); break;
    case 'jira-refresh': void loadJira(); renderRepos(); break;
    case 'jira-assign': {
      const issue = Array.isArray(jira) ? jira.find((i) => i.key === id) : undefined;
      if (!issue) break;
      (el as HTMLButtonElement).disabled = true;
      await call('chat:send', jiraMessage(issue), []);
      toast(t('jira.sent', { key: issue.key }));
      go({ view: 'chat' });
      break;
    }
    case 'run-start': await call('run:start', id); break;
    case 'run-stop': await call('run:stop', id); break;
    case 'run-clear': await call('run:clear', id); break;
    case 'pr-merge': {
      if (!id) break;
      if (ui.mergeAsk !== id) { askMerge(id); break; }
      // Into the merge queue: with nothing ahead of it and the base in its branch, it is merged at once.
      await sendMerge([id]);
      break;
    }
    case 'pr-merge-all': {
      if (ui.mergeAsk !== '*') { askMerge('*'); break; }
      // One after another, each on the base the one before it left (shared/mergeQueue.ts).
      await sendMerge(readyToQueue(S!.tasks, S!.mergeQueue).map((x) => x.id));
      break;
    }
    case 'mq-remove': if (id) await call('mq:remove', id); break;
    case 'mq-again': if (id) await call('mq:add', [id]); break;
    case 'mq-unwaive': await call('mq:unwaive', el.dataset.v ?? 'today', id || undefined); break;
    case 'diff-note': {
      // Selecting text in the diff is not a click on its line.
      if (String(getSelection() ?? '')) break;
      const w = worker(ui.wSel);
      if (!w || !id) break;
      ui.diffDraft = { wid: w.id, path: id.slice(w.id.length + 1), at: Number(el.dataset.i) };
      renderDiff(w);
      $<HTMLTextAreaElement>('#dnote-in')?.focus();
      break;
    }
    case 'ckpt-menu': if (id) await openCheckpoints(el, id); break;
    case 'ckpt-cancel': { ui.ckptAsk = null; const w = worker(ui.wSel); if (w) renderDiff(w); break; }
    case 'ckpt-restore': {
      const a = ui.ckptAsk;
      if (!a) break;
      (el as HTMLButtonElement).disabled = true;
      const done = await call('worker:restore', a.wid, a.ref).then(() => true, () => false);
      ui.ckptAsk = null;
      ui.diffs.delete(a.wid);
      if (done !== false) toast(t('ckpt.done', { t: hhmm(a.at) }));
      renderSession(true);
      break;
    }
    case 'diff-note-add': addDiffNote(); break;
    case 'diff-note-cancel': { ui.diffDraft = null; const w = worker(ui.wSel); if (w) renderDiff(w); break; }
    case 'diff-note-del': {
      const w = worker(ui.wSel);
      if (!w || !id) break;
      const path = id.slice(w.id.length + 1), at = Number(el.dataset.i);
      ui.diffNotes.set(w.id, (ui.diffNotes.get(w.id) ?? []).filter((n) => !(n.path === path && n.at === at)));
      renderDiff(w);
      break;
    }
    case 'diff-notes-send': {
      const w = worker(ui.wSel);
      const msg = w ? reviewMessage(ui.diffNotes.get(w.id) ?? []) : '';
      if (!w || !msg) break;
      (el as HTMLButtonElement).disabled = true;
      // A failed send keeps the notes to send again (L8).
      const r = await tryCall('worker:send', w.id, msg, []);
      if (!r.ok) { (el as HTMLButtonElement).disabled = false; toast(r.error, true); break; }
      ui.diffNotes.delete(w.id);
      ui.diffDraft = null;
      go({ wTab: 'chat' });
      break;
    }
    case 'diff-file': case 'diff-goto': case 'diff-comment': case 'diff-big': case 'diff-layout': case 'diff-fold-all': {
      const w = worker(ui.wSel);
      if (!w) break;
      if (a === 'diff-file') toggleFold(w, id);
      else if (a === 'diff-goto') goTo(w, id);
      else if (a === 'diff-comment') startFileComment(w, id);
      else if (a === 'diff-big') ui.diffBig.add(id);
      else if (a === 'diff-layout') setLayout(el.dataset.v === 'split' ? 'split' : 'unified');
      else foldAll(w);
      renderDiff(w);
      if (a === 'diff-goto') showFocused();
      if (a === 'diff-comment') $<HTMLTextAreaElement>('#dnote-in')?.focus();
      break;
    }
    case 'answer': {
      // The viewer's button answers for its card (T-0366): the card's buttons go off as if pressed there, and the
      // viewer closes once the answer is taken.
      const inDlg = !!el.closest('#dlg');
      const cards = inDlg ? [...document.querySelectorAll<HTMLElement>(`#dec-${CSS.escape(id)}, #wdec-${CSS.escape(id)}, #tdec-${CSS.escape(id)}`), el] : [el.closest<HTMLElement>('.dec')];
      if (el.closest('[data-dec]') || (inDlg && document.querySelector(`[data-dec="${CSS.escape(id)}"]`))) ui.decAnswered = { id, at: Date.now() };
      for (const c of cards) (c?.matches('button') ? [c] : [...c?.querySelectorAll('button') ?? []]).forEach((b) => ((b as HTMLButtonElement).disabled = true));
      const r = await tryCall('decision:answer', id, el.dataset.val);
      if (r.ok && inDlg) closeShot();
      if (!r.ok) {
        (el as HTMLButtonElement).disabled = false;
        // Under a Today row the card is not drawn again by a tray: its buttons go back on here (T-0581).
        for (const c of cards) if (c?.closest('.tdy-card-in')) c.querySelectorAll('button').forEach((b) => { b.disabled = false; });
        toast(r.error, true);
        // The card is drawn again with its buttons on: its html is what the trays last drew, so they forget it (T-0323).
        if (ui.decAnswered?.id === id) ui.decAnswered = null;
        forgetChatTray();
        forgetWsTray();
        renderChatInspector();
        renderChatTray();
        renderComposerDecision();
      }
      break;
    }
    // A card with several questions (T-0500): a pick or a move is kept in main, and send answers every question.
    case 'dec-pick': { const r = await tryCall('decision:step', id, { act: 'pick', q: Number(el.dataset.q), label: el.dataset.val ?? '' }); if (!r.ok) toast(r.error, true); break; }
    case 'dec-part': {
      const v = el.dataset.v ?? '';
      const r = await tryCall('decision:step', id, v.startsWith('go:') ? { act: 'go', step: Number(v.slice(3)) } : { act: v });
      if (!r.ok) toast(r.error, true);
      break;
    }
    case 'dec-send': {
      // The inbox moves its focus to the next card; a card under a Today row gives it back to its row.
      const inRow = el.closest<HTMLElement>('.tdy-card-in');
      if (!inRow) ui.decAnswered = { id, at: Date.now() };
      el.closest('.dec')?.querySelectorAll('button').forEach((b) => ((b as HTMLButtonElement).disabled = true));
      const r = await tryCall('decision:send', id);
      if (!r.ok) {
        inRow?.querySelectorAll('button').forEach((b) => { b.disabled = false; });
        toast(r.error, true);
        ui.decAnswered = null;
        forgetChatTray();
        renderChatTray();
      }
      break;
    }
    case 'answer-custom': {
      const field = el.closest('.reply')?.querySelector<HTMLTextAreaElement>('textarea');
      if (field && !answerCustom(field)) field.focus();
      break;
    }
    case 'queue-prompt': {
      if (!ui.qOpen.delete(id)) ui.qOpen.add(id);
      renderWorkerInspector();
      document.querySelector<HTMLButtonElement>(`[data-action="queue-prompt"][data-id="${CSS.escape(id)}"]`)?.focus();
      break;
    }
    case 'plan-toggle': {
      if (!ui.planOpen.delete(id)) ui.planOpen.add(id);
      // A card in the tray over the composer is drawn with it, not with the right sidebar (T-0254); a Worker's tray too.
      const box = el.closest<HTMLElement>('#chat-tray, #ws-tray, #chat-ins, .tdy-card-in');
      renderChatInspector();
      renderChatTray();
      renderComposerDecision();
      if (ui.view === 'today') renderToday();
      // The focus stays on the button pressed, not on the same card's in another tray.
      (box ?? document).querySelector<HTMLButtonElement>(`[data-action="plan-toggle"][data-id="${CSS.escape(id)}"]`)?.focus();
      break;
    }
    case 'usage-every': pickUsageEvery(el, (mins) => void call('settings:save', { usageRefreshMins: mins })); break;
    case 'dec-open': markDecision(id); decisionCard(id)?.focus(); break;
    case 'dec-fold': {
      // In place, without a redraw: the card's details, its whole command, or its text field (then focused).
      const fold = el.dataset.fold ?? '';
      const key = `${fold}:${id}`;
      const kept = !ui.decOpen.delete(key);
      if (kept) ui.decOpen.add(key);
      // A plan's risk list starts open, so its key is kept while it is folded away.
      const open = fold === 'risk' ? !kept : kept;
      el.setAttribute('aria-expanded', String(open));
      const card = el.closest('.dec');
      if (fold === 'risk') { const list = card?.querySelector<HTMLElement>(':scope > .pb-risks'); if (list) list.hidden = !open; }
      if (fold === 'steps') el.closest('ol')?.setAttribute('data-open', String(open));
      // One step of a structured plan: its files, change, reason and test under its row.
      if (/^step\d+$/.test(fold)) {
        const det = document.getElementById(el.getAttribute('aria-controls') ?? '');
        if (det) det.hidden = !open;
        el.closest('li')?.classList.toggle('on', open);
      }
      if (fold === 'more') {
        card?.classList.toggle('open', open);
        const more = card?.querySelector<HTMLElement>(':scope > .more'); if (more) more.hidden = !open;
      }
      if (fold === 'cmd') card?.querySelector(':scope > .cmd')?.classList.toggle('open', open);
      // The question's other refs (T-0366): they take the "+N" chip's place, the focus on the first of them.
      if (fold === 'refs') {
        const hid = [...el.parentElement?.querySelectorAll<HTMLElement>('.fchip[hidden]') ?? []];
        hid.forEach((c) => { c.hidden = false; });
        el.remove();
        hid[0]?.focus();
      }
      if (fold === 'reply') {
        const reply = card?.querySelector<HTMLElement>(':scope > .reply');
        if (reply) { reply.hidden = !open; if (open) reply.querySelector('textarea')?.focus(); }
      }
      break;
    }
    case 'open-url': e.preventDefault();
      // A drag that selected the link's words copies them and opens nothing; words selected before never stop it
      // (shared/linkClick.ts). The keyboard and the link's menu open it as they are.
      if (e instanceof MouseEvent && e.detail > 0 && !opensLink(lastPress(), { ...selectionMark(), x: e.clientX, y: e.clientY })) break;
      getSelection()?.removeAllRanges();
      await call('open:external', el.dataset.href); break;
    case 'copy-url': await navigator.clipboard.writeText(el.dataset.href ?? '').then(() => toast(t('sel.copied')), () => toast(t('copy.failed'), true)); break;
    // A report the viewer shows opens in the right sidebar's viewer (T-0502), from any screen (T-0550); the rest, and
    // a Ctrl/Cmd+click, in its app.
    case 'open-file': e.preventDefault();
      if (fileOpens(el.dataset.path ?? '', e instanceof MouseEvent && (e.ctrlKey || e.metaKey)) === 'viewer') {
        if (ui.view !== 'chat') go({ view: 'chat' });
        openInViewer(el.dataset.path!.trim(), el); break;
      }
      await call('open:path', el.dataset.path); break;
    case 'open-file-app': e.preventDefault(); await call('open:path', el.dataset.path); break;
    // The viewer's buttons; the outline is a menu while the viewer is too narrow for its column.
    case 'fv':
      if (el.dataset.fv === 'toc' && !tocAsColumn()) {
        const menu = $('#ctxmenu');
        if (!menu.hidden && menu.dataset.for === 'fv-toc') { menu.hidden = true; break; }
        menu.dataset.for = 'fv-toc';
        menu.innerHTML = outline().map((h) => mrow({ label: h.text, action: 'fv', attrs: ` data-fv="go" data-id="${esc(h.id)}"`, close: true })).join('');
        const r = el.getBoundingClientRect();
        openCtxMenu((w) => r.right - w, r.bottom + POP_GAP, el);
        break;
      }
      viewerAct(el); break;
    case 'fv-more': {
      const menu = $('#ctxmenu');
      if (!menu.hidden && menu.dataset.for === 'fv-more') { menu.hidden = true; break; }
      const p = esc(el.dataset.path ?? '');
      menu.dataset.for = 'fv-more';
      const zr = (d: number, icon: string, label: string) => mrow({ label, icon, action: 'fv', attrs: ` data-fv="zoom" data-d="${d}"`, close: true });
      menu.innerHTML = zr(1, 's-plus', t('files.zoomIn')) + zr(-1, 's-minus', t('files.zoomOut')) + zr(0, 's-fit', `${t('files.zoomReset')} · ${viewerZoom()}%`)
        + mrow({ label: t('files.openApp'), icon: 's-external', action: 'open-file-app', attrs: ` data-path="${p}"`, close: true })
        + mrow({ label: revealLabel(), icon: 's-folder', action: 'reveal', attrs: ` data-path="${p}"`, close: true })
        + mrow({ label: t('open.copyPath'), icon: 's-copy', action: 'copy-url', attrs: ` data-href="${p}"`, close: true });
      const r = el.getBoundingClientRect();
      openCtxMenu((w) => r.right - w, r.bottom + POP_GAP, el);
      break;
    }
    case 'reveal': e.preventDefault(); await call('reveal:path', el.dataset.path); break;
    case 'att-reveal': e.preventDefault(); await call('attach:reveal', el.dataset.path); break;
    case 'unattach': {
      const box = el.dataset.box as Box;
      ui.attach[box].splice(Number(el.dataset.i), 1);
      renderChips(box);
      break;
    }
    case 'page-more': {
      // A "Show more" button (moreBtn): the next page of its list. Focus moves to the button that replaces it,
      // below the new items, without scrolling there, so the list stays where the new items start.
      const key = el.dataset.page ?? '';
      if (key === 'mem-hits') await searchMem(ui.memQ, ui.memHits?.length ?? 0);
      else {
        const n = Number(el.dataset.n) || 1;
        ui.pages.set(key, shownOf(key, n) + n);
        renderAll();
      }
      document.querySelector<HTMLElement>(`[data-action="page-more"][data-page="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
      break;
    }
    case 'page-older': if (el.dataset.v === 'chat') void olderChat(); else if (ui.wSel) void olderLog(ui.wSel); break;
    case 'clear-one': void clearOne(el.dataset.kind === 'auto' ? 'auto' : 'result', id); break;
    case 'clear': {
      const kind = el.dataset.kind as 'result' | 'auto';
      const ids = kind === 'auto' ? S!.autoAnswers.filter((x) => !x.cleared).map((x) => x.id) : S!.results.map((c) => c.id);
      const u = { kind, ids };
      ui.undo.push(u);
      await call('chat:clear', kind);
      toast(t(kind === 'auto' ? 'toast.clearedAuto' : 'toast.clearedResults'), false, { label: t('toast.undo'), run: () => undoClear(u) });
      break;
    }
    case 'aa-select': {
      if (ui.view !== 'chat') go({ view: 'chat' });
      ui.aaSel = id;
      // An older one may be past the pages shown.
      const at = visibleAutos().findIndex((x) => x.id === id);
      if (at >= 0) ui.pages.set('autos', pagesFor(at, shownOf('autos', PAGE.autos), PAGE.autos));
      renderChatInspector();
      if (revealInPanel(ui)) document.getElementById(`aa-${id}`)?.scrollIntoView({ block: 'nearest', behavior: scrollMotion() });
      break;
    }
    case 'aa-edit': ui.aaEdit = id; ui.aaSel = id; renderChatInspector(); (document.querySelector(`[data-keep="aa-${id}"]`) as HTMLTextAreaElement | null)?.focus(); break;
    case 'aa-cancel': ui.aaEdit = null; renderChatInspector(); break;
    case 'sug-edit': ui.sugEdit = id; renderChatInspector(); document.querySelector<HTMLTextAreaElement>(`[data-keep="sug-${id}"]`)?.focus(); break;
    case 'sug-cancel': ui.sugEdit = null; renderChatInspector(); break;
    case 'sug-save': await saveSug(id); break;
    case 'sug-replace': await saveSug(id, true); break;
    case 'sug-dismiss': await call('suggest:dismiss', id); break;
    case 'aa-send': {
      const inp = document.querySelector<HTMLTextAreaElement>(`[data-keep="aa-${id}"]`);
      const v = inp?.value.trim();
      if (!v) { inp?.focus(); return; }
      const scope = ((document.getElementById(`scope-${id}`) as HTMLInputElement | null)?.value ?? 'once') as 'once' | 'preference';
      ui.aaEdit = null;
      await call('auto:correct', id, v, scope);
      break;
    }
    case 'worker-stop':
      if (ui.stopping.has(id)) break;
      ui.stopping.add(id); renderSidebar();
      try { await call('worker:stop', id); } finally { ui.stopping.delete(id); renderSidebar(); }
      break;
    case 'task-pause':
    case 'task-resume':
      if (ui.pausing.has(id)) break;
      ui.pausing.add(id); renderSidebar();
      try { await call(a === 'task-pause' ? 'task:pause' : 'task:resume', id); } finally { ui.pausing.delete(id); renderSidebar(); }
      break;
    case 'worker-continue': {
      // A message to a Worker whose last task failed reopens that task (workers.ts, reopenLast). Once it is sent the
      // Worker runs and the screen is drawn again without the button, so only a failed send gives it back.
      (el as HTMLButtonElement).disabled = true;
      const r = await tryCall('worker:send', id, t('wk.continueMsg'), []);
      if (!r.ok) { (el as HTMLButtonElement).disabled = false; toast(r.error, true); }
      break;
    }
    case 'task-cancel': ui.cancelAsk = { ids: [id], all: false }; renderCancelDialog(); break;
    // A queued task's ⋯ (11B): its menu below the button, its right edge on the button's.
    case 'queue-menu': {
      const menu = $('#ctxmenu');
      if (!menu.hidden && menu.dataset.for === `queue:${id}`) { closeCtxMenu(true); break; }
      // Shown only on hover or focus: a button that is not drawn puts the menu at its row.
      const r = (el.offsetParent ? el : el.closest<HTMLElement>('.q-row, .bcard') ?? el).getBoundingClientRect();
      openQueueMenu(id, (w) => r.right - w, r.bottom + POP_GAP, el);
      break;
    }
    // A result's run actions (4B): its ⋯ opens the menu below the button, its right edge on the button's.
    case 'res-menu': {
      const menu = $('#ctxmenu');
      if (!menu.hidden && menu.dataset.for === `result:${id}`) { closeCtxMenu(true); break; }
      const r = el.getBoundingClientRect();
      openResultMenu(id, (w) => r.right - w, r.bottom + POP_GAP, el);
      el.setAttribute('aria-expanded', 'true');
      break;
    }
    case 'res-rerun': void rerun(id, 'again'); break;
    case 'task-try': void startTry(id); break;
    case 'task-revert': askRevert(id); renderConfirmDialog(); break;
    case 'task-try-stop': stopTry(id); break;
    // From the board (14A) the request goes to the Dispatcher's composer, on the chat.
    case 'res-rerun-edit': if (ui.view !== 'chat') go({ view: 'chat' }); rerunInComposer(id, 'again'); break;
    case 'res-duplicate': if (ui.view !== 'chat') go({ view: 'chat' }); rerunInComposer(id, 'copy'); break;
    case 'board-col': pickBoardCol(el.dataset.v); break;
    case 'res-copy-request': copyRequest(id); break;
    case 'queue-move': { const v = el.dataset.v; if (v === 'next' || v === 'top' || v === 'pin') void moveTask(id, v); break; }
    case 'queue-start': void startHeld(id); break;
    case 'queue-start-now': void startNow(id); break;
    case 'queue-clear': ui.cancelAsk = { ids: [], all: true }; renderCancelDialog(); break;
    case 'cancel-dismiss': ui.cancelAsk = null; renderCancelDialog(); break;
    case 'cancel-ok': await confirmCancel(); break;
    case 'worker-archive': await archiveWorker(id); break;
    case 'confirm-dismiss': ui.confirmAsk = null; renderConfirmDialog(); break;
    case 'keys-close': closeShortcuts(); break;
    case 'shot-open': openShot(el); break;
    case 'dec-view': { const d = S?.decisions.find((x) => x.id === id); if (d) openOptionShots(d, el.dataset.val ?? ''); break; }
    case 'hs-step': stepStrip(el); break;
    case 'shot-pick': showShot(Number(el.dataset.i)); break;
    case 'shot-axis': pickAxis(el); break;
    case 'shot-close': closeShot(); break;
    case 'shot-zoom': zoomShot(Number(el.dataset.d)); break;
    case 'confirm-ok': await confirmOk(); break;
    case 'worker-unarchive': await call('worker:unarchive', id); break;
    case 'repo-select': if (!ui.repoAdding) ui.repoAdd = false; go({ repoSel: id }); renderRepos(); break;
    case 'repo-add-open': ui.repoAdd = true; ui.repoAddError = ''; renderRepos(); $('#repo-add-url').focus(); break;
    // The first-run step: the Repositories view with its add form open, in a right sidebar that shows.
    case 'setup-repo':
      ui.repoAdd = true; ui.repoAddError = '';
      go({ view: 'repo' });
      if (ui.insMin) togglePanel('ins');
      renderRepos(); $('#repo-add-url').focus(); break;
    case 'repo-add-cancel':
      // During a clone, Cancel stops it; the form stays with what was typed.
      if (ui.repoAdding) { await call('repo:addCancel'); break; }
      ui.repoAdd = false; renderRepos(); break;
    case 'repo-add-pick': {
      const p = await call<string | null>('repo:pickFolder');
      if (p) { $<HTMLInputElement>('#repo-add-url').value = p; $<HTMLInputElement>('#repo-add-url').focus(); }
      break;
    }
    case 'repo-add': await addRepo(); break;
    case 'repo-save': {
      const port = $<HTMLInputElement>('#repo-port');
      if (parseBasePort(port.value) === 'bad') { port.focus(); break; }
      await call('repo:update', id, $<HTMLTextAreaElement>('#repo-desc').value, $<HTMLTextAreaElement>('#repo-setup').value, $<HTMLTextAreaElement>('#repo-run').value, { basePort: port.value, portStep: Number($<HTMLInputElement>('#repo-step').value) });
      toast(t('toast.descSaved'));
      break;
    }
    case 'repo-remove': askRepoRemove(id); break;
    // Picking the open file again reads it again (a Worker may have changed it).
    // Edits not saved yet are kept: the file is not read over them.
    case 'mem-select': if (ui.memSel !== id) go({ memSel: id }); else if (!ui.memDirty) void readMemFile(id); break;
    case 'mem-sync': await call('memory:sync'); break;
    case 'mem-tidy': await tidyMemFile(); break;
    case 'mem-untidy': undoTidy(); break;
    case 'mem-save': {
      if (!ui.memSel) return;
      const saved = ui.memText = $<HTMLTextAreaElement>('#mem-edit').value;
      await call('memory:write', ui.memSel, saved);
      // What was typed while it was being written stays an edit.
      if (ui.memText === saved) { ui.memDirty = false; ui.memTidy = null; }
      toast(t('toast.memSaved'));
      void loadMemory();
      break;
    }
    case 'mem-promote': {
      if (!S!.repos.some((r) => r.name === id)) { toast(t('err.noRepo', { name: id }), true); return; }
      const tid = await call<string>('memory:promote', id);
      if (tid) toast(t('toast.promoted', { id: tid }));
      break;
    }
    case 'mem-skill': {
      if (!S!.repos.some((r) => r.name === id)) { toast(t('err.noRepo', { name: id }), true); return; }
      await openSkillPr(id);
      break;
    }
    case 'skill-go': void skillGo(); break;
    case 'skill-close': closeSkillPr(); break;
    case 'acc-add': {
      const r = await call('account:add', $<HTMLInputElement>('#acc-label').value, 'token', $<HTMLInputElement>('#acc-token').value, $<HTMLInputElement>('#acc-plan').value);
      if (r) { $<HTMLInputElement>('#acc-token').value = ''; $<HTMLInputElement>('#acc-label').value = ''; toast(t('toast.accAdded')); }
      break;
    }
    case 'acc-add-login': {
      const r = await call('account:add', $<HTMLInputElement>('#acc-label').value || t('acc.loginName'), 'login', '', $<HTMLInputElement>('#acc-plan').value);
      if (r) { $<HTMLInputElement>('#acc-label').value = ''; ui.accKind = 'token'; toast(t('toast.loginAdded')); }
      break;
    }
    case 'acc-add-chatgpt': {
      const r = await call('account:addChatgpt', $<HTMLInputElement>('#acc-label').value);
      if (r) { $<HTMLInputElement>('#acc-label').value = ''; ui.accKind = 'token'; toast(t('toast.chatgptAdded')); void loadModels('now'); }
      break;
    }
    case 'acc-menu': ui.accMenu = ui.accMenu === id ? null : id; ui.accRename = null; openSettings(); break;
    case 'acc-dismiss': ui.accMenu = null; ui.accRename = null; openSettings(); break;
    case 'acc-rename': ui.accMenu = null; ui.accRename = id; openSettings(); break;
    case 'acc-rename-cancel': ui.accRename = null; openSettings(); break;
    case 'acc-rename-save': {
      const nv = ($('#acc-rename') as HTMLInputElement | null)?.value.trim();
      ui.accRename = null;
      if (nv) await call('account:rename', id, nv);
      openSettings();
      break;
    }
    case 'acc-refresh': ui.accMenu = null; openSettings(); await call('usage:refresh'); break;
    case 'usage-refresh': await call('usage:refresh'); break;
    case 'acc-plan': ui.accMenu = null; openSettings(); await call('account:plan', id, el.dataset.v); break;
    case 'acc-permit': ui.accMenu = null; openSettings(); await call('account:permit', id, el.dataset.v); break;
    case 'acc-resume-all': await call('account:resumeAll'); break;
    case 'acc-remove': ui.accMenu = null; ui.accRemove = id; openSettings(); break;
    case 'acc-remove-cancel': ui.accRemove = null; openSettings(); break;
    case 'acc-remove-ok': ui.accRemove = null; openSettings(); await call('account:remove', id); break;
    case 'pick-home': {
      const p = await call<string | null>('settings:pickHome');
      if (p) {
        $<HTMLInputElement>('#set-home').value = p;
        const v = $('#set-home-v');
        v.textContent = midPath(p);
        v.dataset.tip = p;
        void saveSettingsNow();
      }
      break;
    }
    case 'pick-sound': {
      const p = await call<string | null>('sound:pick');
      if (p) { $<HTMLInputElement>('#set-sfile').value = p; void saveSettingsNow(); }
      break;
    }
    case 'restart-later': ui.restartAsk = false; openSettings(); break;
    case 'restart-now': await call('app:relaunch'); break;
    case 'update-apply': await call('update:apply'); break;
    case 'update-build': await call('update:build'); break;
    case 'update-check': await call('update:check'); break;
    case 'update-log': await call('update:log'); break;
    case 'models-refresh': void loadModels('now'); break;
    case 'font-reset': {
      $<HTMLInputElement>('#set-font').value = '';
      $<HTMLInputElement>('#set-fsize').value = String(FONT_SIZE_DEFAULT);
      previewFont();
      void saveSettingsNow();
      break;
    }
    case 'sound-test': {
      const f = readSettingsForm();
      await playSound(el.dataset.v === 'done' ? f.doneSound : f.sound, f.soundVolume, f.customSound);
      break;
    }
  }
}

/**
 * Shows the context menu and moves the focus into it; closing gives the focus back (L14). It goes at (x, y), each a
 * number or worked out from the menu's measured size, and stays inside the window.
 */
let ctxReturn: HTMLElement | null = null;
/** How to find that control again when a draw made it anew (F18 of T-0384). */
let ctxReturnKey = '';
/** What the menu was opened on (a scroll that moves it closes the menu), and the way to stop watching for that. */
let ctxAnchor: Element | null = null;
let ctxWatch: (() => void) | null = null;
/** The buttons that open the menu: a press on one is theirs to answer (it closes the menu it opened). */
const CTX_OWNERS = '#chat-ctx, #tm-shell, .osplit, #ws-more, [data-action="queue-menu"], [data-action="res-menu"]';
type MenuAt = number | ((size: number) => number);
function openCtxMenu(x: MenuAt, y: MenuAt, back = document.activeElement as HTMLElement | null, anchor: Element | null = back) {
  const menu = $('#ctxmenu');
  ctxReturn = back;
  ctxReturnKey = back ? focusSelector(back.tagName, back.dataset) ?? '' : '';
  ctxAnchor = anchor;
  ctxWatch?.();
  // Some paths hide the menu themselves: then there is nothing left to close, only the watch to end.
  ctxWatch = watchPop(menu, () => ctxAnchor, () => { if (menu.hidden) { ctxWatch?.(); ctxWatch = null; ctxAnchor = null; } else closeCtxMenu(); }, (n) => !!n.closest(CTX_OWNERS));
  // Measured at the corner: where it was last, near an edge, it would be squeezed.
  menu.style.left = '0';
  menu.style.top = '0';
  menu.hidden = false;
  const w = menu.offsetWidth, h = menu.offsetHeight;
  const p = menuPlace(typeof x === 'number' ? x : x(w), typeof y === 'number' ? y : y(h), w, h, innerWidth, innerHeight);
  menu.style.left = `${p.left}px`;
  menu.style.top = `${p.top}px`;
  menu.querySelector<HTMLElement>('button')?.focus();
}
/** A queued task's menu (11B): start next, to the top, pin, cancel. */
function openQueueMenu(id: string, x: MenuAt, y: MenuAt, back = document.activeElement as HTMLElement | null) {
  const menu = $('#ctxmenu');
  menu.dataset.for = `queue:${id}`;
  menu.innerHTML = queueMenuHtml(id);
  openCtxMenu(x, y, back);
}
/** A result row's menu (4B): run again now, edit and run again, duplicate, copy the request. */
function openResultMenu(id: string, x: MenuAt, y: MenuAt, back = document.activeElement as HTMLElement | null) {
  const menu = $('#ctxmenu');
  menu.dataset.for = `result:${id}`;
  menu.innerHTML = rerunMenuHtml(id);
  openCtxMenu(x, y, back);
}
/** A report file in the right sidebar's viewer (T-0502): its Files tab, opened, at the viewer's own width (T-0504). */
function openInViewer(p: string, from?: HTMLElement) {
  // Taken before the Files tab gives way to the viewer: Left and Right follow the list as it is shown (T-0558).
  const list = from ? shownList(from, p, filesInOrder) : null;
  const other = ui.insTab !== 'files';
  ui.insTab = 'files';
  if (other) recheckFiles();
  if (ui.insMin) togglePanel('ins');
  void openViewer(p, renderChatInspector, list);
  if (from) focusViewer();
  if (other) swapIn($('#chat-ins'));
}
/** A Files tab row's menu: open, show in its folder, copy its path, and go to the task's result. */
function openFileMenu(row: HTMLElement, x: MenuAt, y: MenuAt) {
  const menu = $('#ctxmenu');
  const p = esc(row.dataset.path ?? ''), gone = row.classList.contains('gone');
  const item = (action: string, icon: string, label: string, attrs = '') => mrow({ label, icon, action, attrs, close: true });
  menu.dataset.for = 'file';
  menu.innerHTML = (gone ? '' : item('open-file-app', 's-external', t('files.open'), ` data-path="${p}"`) + item('reveal', 's-folder', revealLabel(), ` data-path="${p}"`))
    + item('copy-url', 's-copy', t('open.copyPath'), ` data-href="${p}"`)
    + item('file-result', 's-chat', t('files.toResult'), ` data-id="${esc(row.dataset.task ?? '')}" data-worker="${esc(row.dataset.worker ?? '')}"`);
  openCtxMenu(x, y, undefined, row);
}
/** An attached file's menu (T-0230): show it in Explorer or Finder, copy its path. */
function openAttachMenu(path: string, x: MenuAt, y: MenuAt, anchor: Element | null = null) {
  const menu = $('#ctxmenu');
  const p = esc(path);
  const item = (action: string, icon: string, label: string, attrs: string) => mrow({ label, icon, action, attrs, close: true });
  menu.dataset.for = 'att';
  menu.innerHTML = item('att-reveal', 's-folder', revealLabel(), ` data-path="${p}"`) + item('copy-url', 's-copy', t('open.copyPath'), ` data-href="${p}"`);
  openCtxMenu(x, y, undefined, anchor);
}
/** The chat item of a task's result: in the inbox, else in the chat loaded so far. */
function resultChatId(taskId: string): string | null {
  return (S!.results.find((c) => c.ref === taskId) ?? chatAll().find((c) => c.kind === 'result' && c.ref === taskId))?.id ?? null;
}
/** The open menu's button reads as closed again. */
function menuGone() {
  ui.openMenu = null;
  document.querySelector('[data-action="open-menu"][aria-expanded="true"], [data-action="export-menu"][aria-expanded="true"], [data-action="res-menu"][aria-expanded="true"]')?.setAttribute('aria-expanded', 'false');
}
export function closeCtxMenu(refocus = false) {
  const menu = $('#ctxmenu');
  ctxWatch?.();
  ctxWatch = null;
  ctxAnchor = null;
  menuGone();
  if (menu.hidden) return;
  menu.hidden = true;
  const own = menuOwner();
  if (own?.getAttribute('aria-expanded') === 'true') own.setAttribute('aria-expanded', 'false');
  if (refocus) own?.focus();
  ctxReturn = null;
}

/** The control the open menu belongs to: the one it was opened from, or the one a draw put in its place. */
function menuOwner(): HTMLElement | null {
  if (ctxReturn?.isConnected) return ctxReturn;
  return ctxReturnKey ? document.querySelector<HTMLElement>(ctxReturnKey) : null;
}

/** After a draw: an open menu's control still reads as open, and the menu still follows it. */
function keepMenuOwner() {
  if ($('#ctxmenu').hidden || !ctxReturn) return;
  const own = menuOwner();
  if (!own) return;
  if (ctxAnchor === ctxReturn && own !== ctxReturn) ctxAnchor = own;
  ctxReturn = own;
  if (own.hasAttribute('aria-expanded') && own.getAttribute('aria-expanded') !== 'true') own.setAttribute('aria-expanded', 'true');
}

/** What is written for each Worker that is not on screen: the Worker composer is one field for all of them. */
const wsDrafts = new Drafts<NonNullable<typeof ui.reply.ws>>();

/** What is written for Worker `id` while it is not the selected one: the pane beside shows it (15A). */
export const draftOf = (id: string) => wsDrafts.peek(id);

/**
 * Another Worker is selected: the composer's text, files and reply stay with the Worker it leaves, and what was
 * written for the one it comes to is back.
 */
export function swapDraft(from: string | null, to: string | null) {
  if (from === to) return;
  closeCpop('ws');
  // A recording for the Worker going off screen ends first, so its draft is the text from before it.
  voiceCancel('ws');
  const input = $<HTMLTextAreaElement>('#ws-input');
  if (from) wsDrafts.put(from, { text: input.value, files: ui.attach.ws, reply: ui.reply.ws, mentions: ui.mentions.ws });
  wsDrafts.keep((id) => !!worker(id));
  const d = to ? wsDrafts.take(to) : { text: '', files: [], reply: null };
  input.value = d.text;
  ui.attach.ws = d.files;
  ui.reply.ws = d.reply;
  ui.mentions.ws = d.mentions ?? [];
  ui.mentionSel.ws = -1;
  ui.mentionOpen.ws = false;
  drawFwd();
  drawComposerChips('ws');
  // A failed send is said where it failed; what was not sent is in that Worker's draft.
  setSendErr('ws', '');
  renderReply('ws');
  renderChips('ws');
}

/** The Worker composer's "forward to the Dispatcher" toggle (T-0219): per Worker, on until turned off (T-0550). */
function setFwd(wid: string, on: boolean) {
  if (on) ui.wFwd.add(wid); else ui.wFwd.delete(wid);
  drawFwd();
}

/** The toggle as the selected Worker has it. */
function drawFwd() {
  const on = !!ui.wSel && ui.wFwd.has(ui.wSel);
  const b = $('#ws-fwd');
  b.setAttribute('aria-pressed', String(on));
  b.classList.toggle('on', on);
}

/** The screen and the drafts as the next start opens them (5A), with what the composers on screen hold now. */
function sessionNow() {
  const shown: Record<string, { text: string; files: string[]; reply: unknown; mentions: Mention[] }> = {
    [DISPATCHER_DRAFT]: { text: $<HTMLTextAreaElement>('#chat-input').value, files: ui.attach.chat, reply: ui.reply.chat, mentions: ui.mentions.chat },
  };
  if (ui.wSel) shown[ui.wSel] = { text: $<HTMLTextAreaElement>('#ws-input').value, files: ui.attach.ws, reply: ui.reply.ws, mentions: ui.mentions.ws };
  return { screen: screen(), drafts: wsDrafts.saved(shown as Parameters<typeof wsDrafts.saved>[0]) };
}

let sessionKept = '';
/** Sends the session to main when it changed since it was last sent; main writes it with the state. */
export function keepSession() {
  if (!S) return;
  const s = sessionNow();
  const json = JSON.stringify(s);
  if (json === sessionKept) return;
  sessionKept = json;
  ide.call('session:save', s).catch(() => { sessionKept = ''; });
}

/**
 * At launch: the last run's drafts go back into their composers and its screen comes back (5A). A Worker that is gone
 * loses its draft and is deselected; an archived one opens as it was.
 */
async function restoreSession() {
  const saved = await ide.call<{ screen?: unknown; drafts?: Record<string, unknown> } | null>('session:get').catch(() => null);
  if (!S || !saved) return;
  const wsReply = (r: unknown) => {
    const x = readReply(r);
    const wid = (r as { wid?: unknown }).wid;
    return x && typeof wid === 'string' ? { ...x, wid } : null;
  };
  wsDrafts.load(saved.drafts, (id) => id !== DISPATCHER_DRAFT && !!worker(id), wsReply);
  const chat = parseDraft(saved.drafts?.[DISPATCHER_DRAFT], readReply);
  const input = $<HTMLTextAreaElement>('#chat-input');
  if (chat && !input.value) {
    input.value = chat.text;
    ui.attach.chat = chat.files;
    ui.reply.chat = chat.reply;
    ui.mentions.chat = chat.mentions ?? [];
    renderReply('chat');
    renderChips('chat');
    drawComposerChips('chat');
    autosize(input);
  }
  const to = restoreScreen(saved.screen, { worker: (id) => !!worker(id), repo: (name) => !!S?.repos.some((r) => r.name === name), archived: (id) => worker(id)?.status === 'archived' });
  if (to) show(to, { ...screen(), wSel: null });
  sessionKept = JSON.stringify(sessionNow());
}

/** A stand-in button for an action started from the keyboard: `dataset` has no setter, so it is filled key by key. */
function actionAs(action: string, id?: string) {
  const b = document.createElement('button');
  b.dataset.action = action;
  if (id !== undefined) b.dataset.id = id;
  return b;
}

/** A decision's own answer from its text field; false when there is none to send. */
function answerCustom(field: HTMLTextAreaElement) {
  const v = field.value.trim();
  if (!v) return false;
  // A second Enter or click before the card goes sends nothing more.
  if (field.readOnly) return true;
  field.readOnly = true;
  if (field.closest('[data-dec]')) ui.decAnswered = { id: field.dataset.id!, at: Date.now() };
  void call('decision:answer', field.dataset.id, v).finally(() => { field.readOnly = false; });
  return true;
}

/** The composer grows with its text up to half the window; past that it scrolls with no visible bar. */
export function autosize(el: HTMLTextAreaElement) {
  el.style.height = 'auto';
  el.style.height = Math.min(Math.round(window.innerHeight * 0.5), el.scrollHeight) + 'px';
}

/** `send` resolves to null once the text went, or to why it did not; then the text, files and reply stay (L8). */
export function bindComposer(box: Box, formSel: string, inputSel: string, send: (text: string, files: string[], mentions: Mention[]) => Promise<string | null>) {
  // Who a send is on its way to ('' for the Dispatcher): a second Enter for the same one waits, another Worker's does not.
  const sending = new Set<string>();
  const form = $<HTMLFormElement>(formSel);
  const input = $<HTMLTextAreaElement>(inputSel);
  // The composer floats over the end of its thread, so the thread keeps that much room below the last message; its
  // decision tray is a popup over the thread that keeps none (ui/tray.ts).
  floatTray(form);
  // Its end: the last message just above the composer.
  const toEnd = (th: HTMLElement) => endTop(th);
  const thread = form.parentElement!.querySelector<HTMLElement>('.thread');
  input.addEventListener('input', () => { if (box === 'chat') shellInput(input); autosize(input); updateSendButton(); historyTyped(box); slashTyped(box); mentionTyped(box); });
  // The list over the composer goes with the focus; a press on one of its rows keeps the focus here.
  input.addEventListener('blur', () => closeCpop(box));
  // Files copied in Explorer or Finder attach as if dropped here.
  input.addEventListener('paste', (e) => pasteFiles(box, e));
  // The + at the left of the bar picks files with the system's dialog; they attach as a drop does.
  const att = form.querySelector<HTMLButtonElement>('.att');
  if (att) { att.dataset.tipKey = isMac ? '⌘U' : 'Ctrl+U'; att.addEventListener('click', () => pickFiles(box)); }
  input.addEventListener('keydown', (e) => {
    if (cpopKeys(e, box)) return;
    if (mentionKeys(e, box)) return;
    if (box === 'chat' && shellKeys(e, input)) { updateSendButton(); return; }
    if (historyKeys(e, box, box === 'chat' && ui.shell)) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener('submit', (e) => void (async () => {
    e.preventDefault();
    if (voiceSubmit(box)) return;
    // The Worker composer is shared: what comes after the send belongs to the Worker it went to.
    const target = box === 'ws' ? ui.wSel : null;
    const to = target ?? '';
    if (sending.has(to)) return;
    // A shell line takes no files and no reply: they stay for the next message.
    const sh = box === 'chat' && ui.shell;
    const files = sh ? [] : [...ui.attach[box]];
    const mentions = sh ? [] : [...ui.mentions[box]];
    const typed = input.value;
    const text = typed.trim() || (files.length ? t('attach.defaultText') : '');
    if (!text) return;
    const reply = ui.reply[box];
    closeCpop(box);
    sending.add(to);
    // Sending goes to the end of the thread, scrolled up or not, and follows what comes after it.
    if (thread) {
      if (box === 'chat') renderChat(true); else renderSession(true);
      scrollQuietly(thread, toEnd(thread));
    }
    const err = await send(text, files, mentions);
    sending.delete(to);
    if (!err && !sh) void rememberSent(box, target, typed);
    if (box === 'ws' && ui.wSel !== target) {
      // Another Worker is on screen by now: what went leaves the draft kept for the one it went to.
      if (err) toast(err, true); else if (target) wsDrafts.sent(target, typed, files, reply as typeof ui.reply.ws, mentions);
      return;
    }
    setSendErr(box, err ?? '');
    if (err) return;
    if (thread) scrollQuietly(thread, toEnd(thread));
    if (!sh && ui.reply[box] === reply) { ui.reply[box] = null; renderReply(box); }
    // What was typed while it went stays.
    if (input.value === typed) input.value = '';
    ui.attach[box] = ui.attach[box].filter((f) => !files.includes(f));
    renderChips(box);
    if (!sh) mentionsSent(box, mentions);
    autosize(input);
    updateSendButton();
    if (box === 'ws') renderComposerDecision();
  })());
}


/** The system's file dialog for a composer (item 1A): the files it picks attach as dropped ones do, and the field gets the focus back. */
// The Worker composer is shared: the files are for the Worker that was on screen when the dialog opened.
let pickFor: { box: Box; worker: string | null } = { box: 'chat', worker: null };
export function pickFiles(box: Box) {
  // A shell line takes no files, so the + is hidden then and Ctrl/Cmd+U does nothing.
  if (box === 'chat' && ui.shell) return;
  pickFor = { box, worker: box === 'ws' ? ui.wSel : null };
  $<HTMLInputElement>('#att-file').click();
}

function bindPicker() {
  const fi = $<HTMLInputElement>('#att-file');
  fi.addEventListener('change', () => {
    const { box, worker } = pickFor;
    const files = fi.files;
    // Another Worker on screen by now: its composer does not take them.
    if (box === 'ws' && ui.wSel !== worker) { fi.value = ''; return; }
    addFiles(box, files);
    fi.value = '';
    if (fileTarget() === box) $(box === 'chat' ? '#chat-input' : '#ws-input').focus();
  });
}

/** Files dropped anywhere go to the visible composer; never let the window navigate to them. */
export function bindDrop() {
  let depth = 0;
  const target = fileTarget;
  bindPicker();
  const setHot = (on: boolean) => {
    const box = target();
    document.querySelectorAll('.composer').forEach((c) => c.classList.remove('drop'));
    if (on && box) $(box === 'chat' ? '#chat-form' : '#ws-form').classList.add('drop');
  };
  document.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files')) { depth++; setHot(true); } });
  document.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) setHot(false); });
  document.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = target() ? 'copy' : 'none';
  });
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    depth = 0;
    setHot(false);
    const box = target();
    if (!box) { toast(t('attach.where'), true); return; }
    addFiles(box, e.dataTransfer?.files ?? null);
    $(box === 'chat' ? '#chat-input' : '#ws-input').focus();
  });
}

export function init() {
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
  installStrips();
  initSwipe($('#chat-ins'), (nav) => clearOne(nav.startsWith('aa:') ? 'auto' : 'result', nav.slice(nav.indexOf(':') + 1)));
  initTip();
  // An image that fails to load does not bubble its error: listen while it goes down.
  document.addEventListener('error', markBrokenShot, true);
  wireShotZoom();
  document.addEventListener('click', (e) => {
    const tgt = e.target as HTMLElement;
    const segBtn = tgt.closest<HTMLButtonElement>('[data-segc]');
    if (segBtn) { pickSeg(segBtn); return; }
    const dd = tgt.closest<HTMLElement>('[data-dd]');
    if (dd) { if (dd.dataset.pick === 'theme') openThemeList(dd); else if (dd.dataset.pick === 'mascot') openMascotPicker(dd); else if (dd.dataset.pick) openWorkspacePicker(dd); else openModelPicker(dd); return; }
    const combo = tgt.closest<HTMLElement>('[data-combo]');
    if (combo) {
      const inp = document.getElementById(combo.dataset.combo!) as HTMLInputElement;
      if (pop.owner === inp) closePop(); else { inp.focus(); void openFontPicker(inp, false); }
      return;
    }
    if (tgt.id === 'set-font' && pop.owner !== tgt) { void openFontPicker(tgt as HTMLInputElement, false); return; }
    const step = tgt.closest<HTMLElement>('[data-step]');
    if (step) { stepValue(step.dataset.for!, Number(step.dataset.step)); return; }
    if (pop.el && !pop.el.contains(tgt) && !pop.owner?.contains(tgt)) closePop();
    // A press anywhere but on the asking button takes a two-step ask back (C2).
    if (!tgt.closest('.sure')) endSure();
    const el = tgt.closest<HTMLElement>('[data-action]');
    if (el) void act(el, e);
    if (!(e.target as HTMLElement).closest(`#ctxmenu, ${CTX_OWNERS}`) || el?.hasAttribute('data-close')) { $('#ctxmenu').hidden = true; menuGone(); }
  });
  document.addEventListener('change', (e) => void (async () => {
    const el = e.target as HTMLSelectElement;
    if (el.id === 'repo-step') syncPorts();
    if (el.id === 'am-limit') { await afterMergeLimit(el as unknown as HTMLInputElement); return; }
    if (el.dataset.change === 'sound-kind') syncSoundRows();
    if (el.dataset.change === 'away-on') { await switchAway((el as unknown as HTMLInputElement).checked); return; }
    if (el.dataset.change === 'theme-mode') { themeModeChanged((el as unknown as HTMLInputElement).value); return; }
    if (el.dataset.change === 'export-part') { exportPartChanged(); return; }
    if (el.dataset.change === 'skill-pick') { skillPicked(el as unknown as HTMLInputElement); return; }
    if (el.dataset.change === 'diff-seen') {
      const w = worker(ui.wSel);
      if (w && el.dataset.id) { setSeen(w, el.dataset.id, (el as unknown as HTMLInputElement).checked); renderDiff(w); }
      return;
    }
    if (el.classList?.contains('step-v')) syncStep(el as unknown as HTMLInputElement, true);
    // The Jira token goes to the main process by itself and is cleared from the field: it is never part of the page's state.
    if (el.id?.startsWith('tg-') && await telegramChange(el as unknown as HTMLInputElement, () => openSettings())) return;
    if (el.id === 'set-jtok') {
      const tok = (el as unknown as HTMLInputElement).value.trim();
      if (!tok) return;
      (el as unknown as HTMLInputElement).value = '';
      await call('jira:token', tok);
      setJira(undefined);
      S!.settings.jiraTokenSet = true;
      openSettings();
      toast(t('set.jiraSaved'));
      return;
    }
    if (el.dataset.change === 'bot-mem-nightly') { void setMemNightly(el.dataset.id ?? '', (el as unknown as HTMLInputElement).checked); return; }
    if (el.dataset.change === 'bot-mcp-tool') { void setMcpTool(el.dataset.id ?? '', el.dataset.v, el.dataset.tool, (el as unknown as HTMLInputElement).checked); return; }
    if (el.dataset.change === 'repo-skill') { void setRepoSkill(el.dataset.id ?? '', el.dataset.v ?? '', (el as unknown as HTMLInputElement).checked); return; }
    if (el.dataset.change === 'acc-kind') { ui.accKind = el.value as typeof ui.accKind; syncAccRows(); }
    if (el.dataset.change === 'acc-assign') { void call('account:assign', el.dataset.id, el.value); return; }
    if (el.id === 'set-gh') el.value = hostOnly(el.value);
    // A time that does not read as one gives way to the one in use, which is what stays saved.
    if ((el.id === 'set-qfrom' || el.id === 'set-qto') && S) { el.value = typedTime(el.value, el.id === 'set-qfrom' ? S.settings.quietFrom : S.settings.quietTo); markBad(el, false); markQuiet(); }
    if (el.id === 'set-nres') syncSoundRows();
    if (el.closest?.('#sheet')) void saveSettingsNow();
  })());
  document.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.id === 'cmdk-q') { renderPalette(el.value); return; }
    if (el.id === 'skill-name') { skillNameTyped(el.value); return; }
    if (el.id === 'set-qkey') markBad(el, normalizeQuickKey(el.value) === null);
    if (el.id === 'repo-port') syncPorts();
    if (el.id === 'set-qfrom' || el.id === 'set-qto') markBad(el, !!el.value.trim() && !cleanTime(el.value));
    if (el.id === 'set-vol') syncSlider(el);
    if (el.classList.contains('step-v')) syncStep(el, false);
    if (el.id === 'set-fsize') previewFont();
    if (el.id === 'bh-ask') autosize(el as unknown as HTMLTextAreaElement);
    if (el.id === 'bd-name') botNameTyped(el.value);
    if (el.id === 'set-font') { markFont(el); previewFont(); void openFontPicker(el, false); }
    if (el.id === 'set-q') { ui.setQ = el.value; filterPanes(); return; }
    if (el.id === 'files-q') { ui.filesQ = el.value; ui.pages.delete('files'); ui.fileFolds.clear(); renderChatInspector(); return; }
    if (el.id === 'marks-q') { ui.marksQ = el.value; ui.pages.delete('marks'); renderChatInspector(); return; }
    if (el.closest('#sheet') && el.id !== 'set-home') saveSoon(el.matches('.step-v, .slider') ? 300 : 600);
  });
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
  const usage = $('#usage');
  usage.addEventListener('mouseover', (e) => {
    if (!usage.classList.contains('usage')) return;
    showUsagePop();
    hoverUsage((e.target as HTMLElement).closest<HTMLElement>('.uacct')?.dataset.id ?? null);
  });
  // The popover holds a refresh button and the interval: the pointer may cross to it, and the keyboard goes in with ↓.
  const upop = $('#usage-pop');
  usage.addEventListener('mouseleave', hideUsageSoon);
  upop.addEventListener('mouseenter', showUsagePop);
  upop.addEventListener('mouseleave', hideUsageSoon);
  usage.addEventListener('focus', () => { if (!usagePop.quiet && usage.matches(':focus-visible')) { showUsagePop(); usagePop.keys = true; } });
  usage.addEventListener('blur', (e) => { if (!upop.contains(e.relatedTarget as Node | null)) hideUsagePop(); });
  upop.addEventListener('focusout', (e) => {
    const to = e.relatedTarget as Node | null;
    if (to && (upop.contains(to) || to === usage || (usageListOpen() && pop.el?.contains(to)))) return;
    // The focus left with a redraw of the popover (refreshUsagePop puts it back), or went elsewhere.
    if (!to) return;
    hideUsagePop();
  });
  // A click in the popover (its refresh button, say) leaves the focus there; the pointer still closes it as it leaves.
  upop.addEventListener('pointerdown', () => { usagePop.keys = false; });
  upop.addEventListener('keydown', (e) => {
    if (usagePop.shown && e.key !== 'Escape') usagePop.keys = true;
    // The arrows open the interval's list from its chip, as they do a list box. The key stops here: the window's
    // handler would move in the list that has just opened.
    const chip = (e.target as HTMLElement).closest<HTMLElement>('.uevery');
    if (chip && !pop.el && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); e.stopPropagation(); chip.click(); }
  });
  // A press anywhere else closes it, focused or not (a press on nothing focusable moves no focus to close it with).
  document.addEventListener('pointerdown', (e) => {
    const at = e.target as Node | null;
    if (usagePop.shown && !(at && (upop.contains(at) || usage.contains(at) || $('#usage-warn').contains(at) || (usageListOpen() && pop.el?.contains(at))))) hideUsagePop();
  }, true);
  usage.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'Enter' && e.key !== ' ') return;
    if (!usage.classList.contains('usage')) return;
    e.preventDefault();
    showUsagePop();
    usagePop.keys = true;
    upop.querySelector<HTMLElement>('.ubtn:not(:disabled), .uevery')?.focus();
  });
  window.addEventListener('resize', () => { closePop(); hideUsagePop(); });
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
  document.addEventListener('keydown', (e) => {
    const el = e.target as HTMLElement;
    // Ctrl/Cmd+W closes what has the focus; the window catches it first (main/index.ts), this is for a page without it.
    const close = closeKeyEffect({ key: e.key, code: e.code, shift: e.shiftKey, control: e.ctrlKey, meta: e.metaKey, alt: e.altKey, repeat: e.repeat, composing: e.isComposing }, isMac ? 'darwin' : 'win32');
    if (close !== 'pass') { e.preventDefault(); if (close === 'close') closeFocused(); return; }
    // Ctrl/Cmd+K opens the palette from anywhere, and closes it.
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyK') { e.preventDefault(); if (cmdk.open) closePalette(); else openPalette(); return; }
    // Ctrl/Cmd+F opens the same palette to find something said, with a short text selected on the page already in it.
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyF') { e.preventDefault(); if (cmdk.open) $('#cmdk-q').focus(); else openPalette(findSeed()); return; }
    if (cmdk.open) { paletteKeys(e); return; }
    if (voiceTermKey(e)) return;
    // Ctrl/Cmd+I: the next waiting decision, with Shift the previous one (T-0180). Not while Settings covers the window.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.code === 'KeyI' && !ui.settingsShown && $('#dlg').hidden && !shotOpen()) { e.preventDefault(); goWaiting(e.shiftKey ? -1 : 1); return; }
    // Ctrl/Cmd+Shift+U: the usage popover, held open with the focus in it (T-0180), and closed again.
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === 'KeyU' && !ui.settingsShown && $('#dlg').hidden) { e.preventDefault(); toggleUsagePin(true); return; }
    // Ctrl/Cmd+Shift+A turns Away mode on or off (T-0316).
    // Held down, it switches once; behind a layer it stays on the screen it is on.
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === 'KeyA' && S) { e.preventDefault(); if (!e.repeat) void switchAway(!S.away?.on, layerShown()); return; }
    // Ctrl/Cmd+U: the file dialog for the composer on screen, as its + button.
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyU' && $('#dlg').hidden && !shotOpen()) { const box = fileTarget(); if (box) { e.preventDefault(); pickFiles(box); return; } }
    // Ctrl/Cmd+Shift+E: publish the open Worker's work (item 12A). Only on its screen, with nothing else on top.
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === 'KeyE' && !ui.settingsShown && $('#dlg').hidden && !shotOpen() && ui.view === 'worker' && ui.wOpen && worker(ui.wSel)) { e.preventDefault(); void openPublish(ui.wSel!); return; }
    // An open screenshot goes to the report's previous or next one with the arrow keys.
    if (shotOpen() && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); stepShot(e.key === 'ArrowLeft' ? -1 : 1); return; }
    // + - 0 zoom an open screenshot in, out and back to fit (T-0201).
    if (shotZoomKey(e)) return;
    // Ctrl/Cmd+/ opens the list of keys, and closes it.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.code === 'Slash') { e.preventDefault(); if (shortcutsOpen()) closeShortcuts(); else if (!ui.settingsShown) openShortcuts(); return; }
    // Ctrl/Cmd+J: the side question, over the chat. Again from inside it, it goes back behind its button.
    // Ctrl+` opens the side terminal, and hides it from inside; Ctrl on the Mac too, as in other editors.
    if (e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.code === 'Backquote' && !ui.settingsShown) {
      e.preventDefault();
      if (term.open && $('#dock').contains(document.activeElement)) hideTerm();
      else { if (ui.view !== 'chat') go({ view: 'chat' }); openTerm(); }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyJ' && !ui.settingsShown) {
      e.preventDefault();
      if (sq.open && $('#dock').contains(document.activeElement)) minimiseSide();
      else { if (ui.view !== 'chat') go({ view: 'chat' }); openSide(); }
      return;
    }
    // A dialog that asks keeps the keyboard inside it: Tab goes round its own controls.
    if (e.key === 'Tab') {
      // An open list closes first, and Tab goes on from the control that opened it.
      let from = document.activeElement as HTMLElement | null;
      if (pop.el) {
        if (pop.el.contains(from) && pop.owner?.isConnected) { from = pop.owner; from.focus(); }
        closePop();
      }
      // A colour picker, then a dialog over the Settings sheet, then the sheet itself (L14).
      const shown = (d: HTMLElement) => !!d.getClientRects().length;
      const dlg = [...document.querySelectorAll<HTMLElement>('.cpick')].find(shown) ?? [...document.querySelectorAll<HTMLElement>('.dlg[aria-modal="true"]')].find(shown) ?? [...document.querySelectorAll<HTMLElement>('#sheet[aria-modal="true"]')].find((d) => !d.hidden && shown(d));
      if (dlg) {
        const stops = [...dlg.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]')].filter((x) => x.tabIndex >= 0 && shown(x));
        const at = stops.indexOf(from as HTMLElement);
        e.preventDefault();
        // From outside it, Tab comes in at the first control and Shift+Tab at the last.
        const to = at < 0 ? (e.shiftKey ? stops.length - 1 : 0) : (at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length;
        stops[to]?.focus();
        return;
      }
    }
    if (popKeys(e)) return;
    if (secretKey(e)) return;
    if (askKey(e)) return;
    // A tab list or a group of choices is one Tab stop: ←/→, Home and End move in it and choose (↑/↓ too among choices).
    const set = !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && el.matches?.('button[role="tab"], button[role="radio"]') ? el.closest<HTMLElement>('[role="tablist"], [role="radiogroup"]') : null;
    if (set) {
      const all = [...set.querySelectorAll<HTMLButtonElement>('button[role="tab"], button[role="radio"]')].filter((b) => !b.disabled);
      const to = rovingIndex(all.indexOf(el as HTMLButtonElement), e.key, all.length, set.matches('[role="radiogroup"], [aria-orientation="vertical"]'));
      if (to !== null) {
        e.preventDefault();
        const next = all[to];
        if (next === el) return;
        // Choosing may draw the list again: the choice is then found by what it is.
        const again = next.dataset.segc ? `[data-segc="${next.dataset.segc}"][data-v="${CSS.escape(next.dataset.v ?? '')}"]` : focusSelector(next.tagName, next.dataset);
        next.focus();
        next.click();
        if (document.activeElement !== next && again) document.querySelector<HTMLElement>(again)?.focus();
        return;
      }
    }
    // A conversation is one Tab stop, and ↑/↓ move between its messages.
    if (threadKeys(e)) return;
    // The right sidebar's list: ↑/↓, Home and End move between its items at any width and select one that can be.
    if (listKeys(e, el)) return;
    if (roveKey(e)) return;
    // A result row: Shift+F10 opens its menu when it can run again, Enter opens its Worker (4B).
    const res = el.matches?.('#chat-ins .res[data-ctx="result"]') ? rerunnable(el.dataset.task) : null;
    if (res && e.shiftKey && e.key === 'F10' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      openResultMenu(res.id, r.left + 16, r.bottom);
      return;
    }
    const ran = el.matches?.('#chat-ins .res[data-task]') ? task(el.dataset.task ?? '') : null;
    if (ran?.workerId && e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing) { e.preventDefault(); openWorker(ran.workerId); return; }
    // K1: the selected inbox card answers to keys while no text field has the focus. Enter on one of its buttons is
    // left to that button. A card that is not selected is selected first, by Enter or Space.
    const card = el.closest?.<HTMLElement>('#chat-tray [data-dec]');
    if (card && card.dataset.dec !== ui.decSel && el === card && (e.key === 'Enter' || e.key === ' ') && !e.isComposing) {
      e.preventDefault();
      if (!e.repeat) markDecision(card.dataset.dec ?? null);
      return;
    }
    if (card && card.dataset.dec === ui.decSel && !el.matches('input, textarea, [contenteditable="true"]')) {
      const k = cardKey(e);
      // A held key repeats: it must not go on to answer the card that takes the focus next.
      if (k && e.repeat) { e.preventDefault(); return; }
      const d = k && !(k.act === 'enter' && el !== card) ? S?.decisions.find((x) => x.id === card.dataset.dec) : null;
      const val = d && k ? keyAnswer(d, k) : null;
      // A card with several questions: a number picks on the question shown, Enter sends from the summary (T-0500).
      const part = d?.parts?.length && k ? partKey(d, k) : null;
      const btn = val ? card.querySelector<HTMLButtonElement>(`button[data-action="answer"][data-val="${CSS.escape(val)}"]`)
        : part ? card.querySelector<HTMLButtonElement>(part.action === 'dec-send' ? 'button[data-action="dec-send"]' : `button[data-action="dec-pick"][data-val="${CSS.escape(part.val)}"]`) : null;
      if (btn) { e.preventDefault(); if (!btn.disabled) void act(btn, e); return; }
    }
    // A row that acts on a click does the same on Enter or Space; a link does on Enter.
    if ((e.key === 'Enter' || e.key === ' ') && !e.isComposing && el.matches?.('div[data-action][tabindex], span[role="button"][data-action][tabindex]')) { e.preventDefault(); void act(el, e); return; }
    if (e.key === 'Enter' && !e.isComposing && el.matches?.('a[data-action][tabindex]')) { e.preventDefault(); void act(el, e); return; }
    // Ctrl/Cmd+B puts the left sidebar away, with Alt the right one. Not while Settings covers them.
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyB' && !ui.settingsShown) { e.preventDefault(); togglePanel(e.altKey ? 'ins' : 'side'); return; }
    if (el.id === 'set-font' && e.key === 'ArrowDown') { e.preventDefault(); void openFontPicker(el as HTMLInputElement, true); return; }
    if (el.classList.contains('step-v') && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); stepValue(el.id, e.key === 'ArrowUp' ? 1 : -1); return; }
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && el.dataset?.enter && !(e.shiftKey && el.tagName === 'TEXTAREA')) {
      e.preventDefault();
      if (el.dataset.enter === 'answer-custom') {
        answerCustom(el as HTMLTextAreaElement);
      } else if (el.dataset.enter === 'repo-add') {
        void addRepo();
      } else if (el.dataset.enter === 'diff-note-add') {
        addDiffNote();
      } else if (el.dataset.enter === 'memo-add') {
        void addMemo();
      } else if (el.dataset.enter === 'script-save') {
        void act(actionAs('script-save', el.dataset.id), e);
      } else if (el.dataset.enter === 'memo-save') {
        void act(actionAs('memo-save', el.dataset.id), e);
      } else if (el.dataset.enter === 'sug-save') {
        void saveSug(el.dataset.id ?? '');
      } else if (el.dataset.enter === 'aa-send') {
        void act(actionAs('aa-send', el.dataset.id), e);
      }
      return;
    }
    if (el.id === 'skill-name' && e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); void skillGo(); return; }
    if (el.id === 'acc-rename' && e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      void act(actionAs('acc-rename-save', el.dataset.id), e);
      return;
    }
    // Escape closes one layer at a time, the top one first (L14).
    if (e.key === 'Escape') {
      // On the asking button, Escape takes the ask back before it closes the layer the button is in (C2).
      if ((e.target as HTMLElement).closest?.('.sure') && endSure()) return;
      if (closeLayer()) return;
      if (endSure()) return;
      if (ui.diffDraft) { ui.diffDraft = null; const w = worker(ui.wSel); if (w) renderDiff(w); return; }
      if (ui.aaEdit) { ui.aaEdit = null; renderChatInspector(); return; }
      if (ui.sugEdit) { ui.sugEdit = null; renderChatInspector(); return; }
      // Then the right sidebar's drawer in a narrow window (I1).
      if (closeDrawer()) return;
    }
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      if (el.matches('input, textarea')) return;
      if (undoClear()) e.preventDefault();
    }
    // Under an open dialog or the Settings sheet, the view does not change behind it (L14).
    const covered = ui.settingsShown || !$('#dlg').hidden;
    if (mod && e.key === ',') { e.preventDefault(); if ($('#dlg').hidden) openSettings(); }
    // Ctrl/Cmd+L: to the message field of the view (K1).
    if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyL') { e.preventDefault(); if (!covered) focusComposer(); return; }
    // Ctrl/Cmd+O: the sidebar Worker row with the focus, or the Worker on screen, in the default editor (item 3A).
    if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyO') {
      e.preventDefault();
      const row = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-ctx="worker"]')?.dataset.id;
      const id = row ?? (ui.view === 'worker' && ui.wOpen ? ui.wSel : null);
      if (!covered && id) void openFolder(id, 'editor', () => openSettings('workspace'));
      return;
    }
    // Ctrl/Cmd+\: the sidebar Worker row with the focus beside the Worker on screen; elsewhere, a second pane on or off (item 15A).
    if (mod && !e.shiftKey && !e.altKey && e.code === 'Backslash') {
      e.preventDefault();
      const row = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-ctx="worker"]')?.dataset.id;
      if (!covered) { if (row) openBesideOf(row); else toggleBesideKey(); }
      return;
    }
    // F6 and Shift+F6: the other pane.
    if (e.key === 'F6' && !mod && !e.altKey && !covered && paneKey()) { e.preventDefault(); return; }
    // Ctrl/Cmd+1…8: the views in VIEWS order, Today last (Ctrl/Cmd+0 is the zoom's reset).
    if (mod && /^[1-8]$/.test(e.key) && covered) e.preventDefault();
    else if (mod && /^[1-8]$/.test(e.key)) { e.preventDefault(); go({ view: VIEWS[Number(e.key) - 1] }); }
    const dir = navKey(e);
    if (dir) { e.preventDefault(); navStep(dir, 'key'); }
  });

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
  document.addEventListener('contextmenu', (e) => {
    const menu = $('#ctxmenu');
    // A link has its own menu, also inside a card that has one: open it, or copy its address.
    const link = (e.target as HTMLElement).closest<HTMLElement>('[data-action="open-url"][data-href]');
    if (link && !menu.contains(link)) {
      e.preventDefault();
      const r = link.getBoundingClientRect(), href = esc(link.dataset.href ?? '');
      menu.dataset.for = 'link';
      menu.innerHTML = mrow({ label: t('export.openUrl'), icon: 's-external', action: 'open-url', attrs: ` data-href="${href}"`, close: true }) + mrow({ label: t('export.copyUrl'), icon: 's-copy', action: 'copy-url', attrs: ` data-href="${href}"`, close: true });
      openCtxMenu(e.clientX || r.left + 16, e.clientY || r.bottom, undefined, link);
      return;
    }
    // An attached file, as a chip or a sent image: show it in its folder, or copy its path (T-0230).
    const att = (e.target as HTMLElement).closest<HTMLElement>('[data-ctx="att"], .bub.me .shot[data-path]');
    if (att && !menu.contains(att)) {
      e.preventDefault();
      const r = att.getBoundingClientRect();
      openAttachMenu(att.dataset.path ?? '', e.clientX || r.left + 16, e.clientY || r.bottom, att);
      return;
    }
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-ctx="aa"], [data-ctx="worker"], [data-ctx="queue"], [data-ctx="result"], [data-ctx="file"]');
    if (!el) { menu.hidden = true; return; }
    e.preventDefault();
    const id = el.dataset.id!;
    // Opened from the keyboard (the Menu key, Shift+F10), it shows at the row instead of at the pointer.
    const r = el.getBoundingClientRect();
    const x = e.clientX || r.left + 16, y = e.clientY || r.bottom;
    if (el.dataset.ctx === 'queue') { openQueueMenu(id, x, y); return; }
    if (el.dataset.ctx === 'file') { openFileMenu(el, x, y); return; }
    if (el.dataset.ctx === 'result') { if (rerunnable(el.dataset.task)) openResultMenu(el.dataset.task!, x, y); else menu.hidden = true; return; }
    if (el.dataset.ctx === 'worker') {
      const w = worker(id);
      const cur = w ? workerTask(w) : null;
      menu.dataset.for = 'worker';
      const wid = ` data-id="${esc(id)}"`;
      menu.innerHTML = (w ? rowOpenItems(w) : '')
        + mrow({ label: t('open.worker'), icon: 's-arrow', action: 'open-worker', attrs: wid, close: true })
        + mrow({ label: t('pane.beside'), icon: 's-side-r', action: 'open-beside', attrs: wid, key: besideKey(), close: true })
        + (w ? pauseRow(w, cur) : '')
        + (w && canStop(w, cur) ? MENU_SEP + mrow({ label: t('wk.stop'), icon: 's-stop16', action: 'worker-stop', attrs: wid, danger: true, close: true }) : '');
      openCtxMenu(x, y, undefined, el);
      return;
    }
    menu.dataset.for = 'aa';
    menu.innerHTML = mrow({ label: `${t('aa.correct')}…`, icon: 's-pencil', action: 'aa-edit', attrs: ` data-id="${esc(id)}"` }) + mrow({ label: t('aa.viewMemory'), icon: 's-doc', action: 'view', attrs: ' data-v="memory"' });
    openCtxMenu(x, y, undefined, el);
  });
  // The menu keeps the keyboard: arrows move between its items, Tab closes it (L14).
  $('#ctxmenu').addEventListener('keydown', (e) => {
    if (menuKeys(e, $('#ctxmenu'))) e.stopPropagation();
    else if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); closeCtxMenu(true); }
  });

  bindComposer('chat', '#chat-form', '#chat-input', async (text, files, mentions) => {
    if (ui.shell) {
      const r = await tryCall<string>('shell:run', text, shellRepo(), shellWorktree());
      if (r.ok) leaveShell();
      return r.ok ? null : r.error;
    }
    // Under a rerun chip (4B) the text is that task's new request, not a message to the Dispatcher.
    const again = ui.reply.chat?.rerun;
    if (again) return rerun(again.of, again.mode, withMentions(text, mentions), files);
    // The open screen is one of the likely targets of a short request (T-0423).
    const r = await tryCall('chat:send', withMentions(replyText('chat', text), mentions), files, ui.reply.chat?.task ?? null, chatPreset(), { view: ui.view, worker: ui.wOpen ? ui.wSel : null, repo: ui.repoSel });
    // The chips went with it.
    if (r.ok) setPreset(null);
    return r.ok ? null : r.error;
  });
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
  bindComposer('ws', '#ws-form', '#ws-input', async (text, files, mentions) => {
    if (!ui.wSel) return null;
    // The decision the strip above the text names, if any; otherwise a normal message (M7). Main answers it only
    // while it is still open.
    const wid = ui.wSel;
    // A message naming another Worker goes to the Dispatcher too, which can pass it on (shared/mentions.ts): it is a
    // message then, not the answer to the decision the chip names, which goes to the Worker alone.
    const other = namesOtherWorker(mentions, wid);
    const answers = !other && ui.decShown?.wid === wid ? ui.decShown.id : null;
    const forward = ui.wFwd.has(wid) || other;
    // Skill chips go with a message, not into an answer; they stay for the next message.
    const preset = answers ? null : wsPreset(wid);
    const r = await tryCall('worker:send', wid, withMentions(replyText('ws', text), mentions), files, answers, forward, preset);
    if (r.ok && preset) wsPresetSent(wid);
    return r.ok ? null : r.error;
  });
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
  const gotState = (msg: StateMsg) => {
    const got = readState(msg, gotState);
    if (!got) return;
    const { state: s } = got;
    const parts = S && !actedSinceWholeDraw() ? got.parts : null;
    const has = (...ps: Part[]) => !parts || ps.some((p) => parts.has(p));
    const firstSetup = !S && s.setupNeeded;
    const langChanged = S && S.settings.language !== s.settings.language;
    if (S && has('chat')) ui.chatOlder = slideOlder(ui.chatOlder, S.chat, s.chat, ui.chatFrom);
    const first = !S;
    setS(s);
    // At launch: what happened since the app was last looked at, a quit included.
    if (first) checkAway();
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
  bindDock((tab) => { if (tab === 'sq') openSide(); else openTerm(); });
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
    renderAll(true);
    syncMascot(S);
    await restoreSession();
    setInterval(keepSession, 1000);
    window.addEventListener('beforeunload', keepSession);
    if (!S) return;
    if (S.setupNeeded) openSettings('accounts');
    // The app starts where its main work is: the message field (K1), unless the last screen it opened on has none.
    else if ((!document.activeElement || document.activeElement === document.body) && (ui.view === 'chat' || (ui.view === 'worker' && ui.wOpen))) focusComposer();
  });
}

init();
