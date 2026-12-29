// Drawing the window: the view on screen, and every panel of it from the state (shared/stateSync.ts).
import { panelsFor, type Panel, type Part } from '../../shared/stateSync';
import { focusSelector } from '../../shared/focusKey';
import { type View } from '../../shared/history';
import { renderChat, renderChatInspector, renderChatTray, renderDispatcherStatus } from './chat';
import { renderBoard } from './board';
import { renderToday } from './today';
import { renderBots, syncBotSel } from './bots';
import { syncVoice } from './voice';
import { applyStaticText, lang, revealView, S, ui } from './core';
import { loadMemory, readMemFile, renderMemory, renderMemSync } from './memory';
import { renderRepos } from './repos';
import { syncMascot } from './mascot';
import { applyFont, applyTheme } from './settings';
import { applyValues } from './values';
import { renderSleep } from './sleep';
import { renderAway } from './away';
import { keepPanes, renderPair } from './split';
import { applyPanels, boardRail, renderAccountsOff, renderSidebar, renderUsage } from './sidebar';
import { renderTerm } from './terminal';
import { renderSide } from './side';
import { renderCancelDialog, renderSession, renderWorkerInspector, renderWorkerList } from './workers';
import { redrawResources, resStateChanged, syncResWant } from './resources';
import { keepMenuOwner } from './ctxmenu';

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
  if (v === 'memory') {
    void loadMemory();
    // The open file too: an entry may have come into it while another view was shown.
    if (ui.memSel && ui.memLoaded && !ui.memDirty) void readMemFile(ui.memSel);
  }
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
  applyValues(S.settings.uiValues);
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
