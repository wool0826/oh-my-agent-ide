// Screen history: every navigation goes through go(), so Back and Forward can retrace it.
import { History, NavInput, sameScreen, type NavDir, type NavSource, type Screen } from '../../shared/history';
import { onePerPane } from '../../shared/split';
import { autosize, swapDraft } from './composer';
import { setView } from './draw';
import { closePop } from './controls';
import { $, call, isMac, S, ui, worker } from './core';
import { renderMemory } from './memory';
import { closeSettings } from './settings';
import { closePublish, publishOpen } from './exportMd';
import { botDlgOpen, closeBotDialog } from './bots';
import { viewerBack } from './fileView';
import { loadLog, renderCancelDialog, renderConfirmDialog } from './workers';

export const nav = new History<Screen>(sameScreen);

export const navInput = new NavInput();

export function screen(): Screen {
  return { view: ui.view, wSel: ui.wSel, wOpen: ui.wOpen, wTab: ui.wTab, repoSel: ui.repoSel, memSel: ui.memSel, wFilter: ui.wFilter, pair: ui.pair };
}

/**
 * Every user navigation goes through here: a view tab, a Worker's conversation opened or closed, its
 * Chat/Changes tab, a repository or memory file picked, a Worker list filter. The screen it leaves goes
 * on the Back stack. A new view (a tab, a list filter) adds its field to Screen and navigates with go().
 */

export function go(next: Partial<Screen>) {
  const from = screen();
  const to = { ...from, ...next };
  nav.push(from, to);
  show(to, from);
}

/**
 * In the Bots view the sidebar's Bots section is the list of bots, so it is scrolled to: the section's head, then the
 * selected bot's row if that is still out of sight (T-0352).
 */
export function revealBotsSide() {
  requestAnimationFrame(() => {
    const sec = document.querySelector<HTMLElement>('#side-sec-bots');
    if (!sec || !sec.getClientRects().length) return;
    sec.scrollIntoView({ block: 'nearest' });
    sec.querySelector<HTMLElement>('.bot-row.sel')?.scrollIntoView({ block: 'nearest' });
  });
}

/** Puts a screen on the window, loading what it needs that `from` did not show. */
export function show(to: Screen, from: Screen) {
  const conv = (s: Screen) => (s.view === 'worker' && s.wOpen ? s.wSel : null);
  // One Worker is never in both panes (15A): opening the other pane's selects that pane.
  to = { ...to, ...onePerPane(from, to) };
  Object.assign(ui, to);
  if (to.wSel !== from.wSel) swapDraft(from.wSel, to.wSel);
  const opened = conv(to);
  // The other pane's Worker, selected, is on screen already: its conversation and changes stay as they are drawn.
  const beside = !!opened && from.pair?.id === opened && conv(from) !== null;
  if (opened && opened !== conv(from) && !(beside && ui.logs.has(opened))) { ui.lastLogKey = ''; void loadLog(opened); }
  if (to.wTab !== from.wTab || opened !== conv(from)) ui.lastLogKey = '';
  // Fresh changes each time a Worker's Changes tab comes on screen.
  const shown = beside && from.pair?.tab === to.wTab;
  if (to.wTab === 'changes' && to.wSel && (from.wTab !== 'changes' || from.wSel !== to.wSel) && !shown) ui.diffs.delete(to.wSel);
  if (to.memSel !== from.memSel) {
    ui.memText = '';
    ui.memBase = '';
    ui.memDirty = false;
    ui.memLoaded = false;
    ui.memTidy = null;
    if (to.memSel) void readMemFile(to.memSel);
  }
  setView(to.view);
  if (to.view === 'bots' && from.view !== 'bots') revealBotsSide();
  // The composer fits the draft that came back, measured now that it is on screen.
  if (opened && (to.wSel !== from.wSel || !conv(from))) autosize($<HTMLTextAreaElement>('#ws-input'));
}

export async function readMemFile(id: string) {
  const text = await call<string>('memory:read', id);
  // Not read: the editor stays read-only, so an empty text is not saved over the file.
  if (text === undefined) return;
  // As the editor holds it (a textarea keeps \n only), so the text read and the text typed compare.
  if (ui.memSel === id && !ui.memDirty) { ui.memBase = ui.memText = text.replace(/\r\n?/g, '\n'); ui.memLoaded = true; renderMemory(); }
}

/** What a saved screen looks like now: a removed repository is deselected; a Worker that is gone too, and its conversation dropped. */
export function stillThere(s: Screen): Screen | null {
  if (s.repoSel && !S?.repos.some((r) => r.name === s.repoSel)) s = { ...s, repoSel: null };
  if (s.pair && !worker(s.pair.id)) s = { ...s, pair: null };
  if (!s.wSel || worker(s.wSel)) return s;
  return s.view === 'worker' && s.wOpen ? null : { ...s, wSel: null, wOpen: false };
}

/** Back or Forward, from a mouse side button, the OS, or a shortcut. */
export function navStep(dir: NavDir, src: NavSource) {
  if (!navInput.accept(src, dir, performance.now())) return;
  closePop();
  $('#ctxmenu').hidden = true;
  // A sheet or dialog on top: Back closes it first, Forward waits until it is gone. Neither is a history entry.
  if (publishOpen()) { if (dir === 'back') closePublish(); return; }
  if (botDlgOpen()) { if (dir === 'back') closeBotDialog(); return; }
  if (ui.settingsShown || ui.cancelAsk || ui.confirmAsk) {
    if (dir === 'forward') return;
    if (ui.cancelAsk) { ui.cancelAsk = null; renderCancelDialog(); } else if (ui.confirmAsk) { ui.confirmAsk = null; renderConfirmDialog(); } else closeSettings();
    return;
  }
  // The file viewer on screen: Back goes to its list first (T-0517), not a history entry either.
  if (dir === 'back' && viewerBack()) return;
  const cur = screen();
  const to = dir === 'back' ? nav.goBack(cur, stillThere) : nav.goForward(cur, stillThere);
  if (to) show(to, cur);
}

/** The Back/Forward shortcut: ⌘[ and ⌘] on macOS; Alt+← and Alt+→ elsewhere, but not while typing in a field. */
export function navKey(e: KeyboardEvent): NavDir | null {
  if (e.isComposing || e.shiftKey || e.ctrlKey) return null;
  if (isMac) return e.metaKey && !e.altKey ? (e.code === 'BracketLeft' ? 'back' : e.code === 'BracketRight' ? 'forward' : null) : null;
  if (!e.altKey || e.metaKey || (e.target as HTMLElement).matches?.('input, textarea, select, [contenteditable]')) return null;
  return e.key === 'ArrowLeft' ? 'back' : e.key === 'ArrowRight' ? 'forward' : null;
}
