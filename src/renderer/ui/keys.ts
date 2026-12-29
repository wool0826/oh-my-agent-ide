// The window's keys: the shortcuts, Tab inside a dialog, the arrows in tab lists and lists, Enter on a field, Escape.
import { imeKey } from '../../shared/ime';
import { closeKeyEffect } from '../../shared/closeKey';
import { rovingIndex } from '../../shared/roving';
import { gridStep, listStep } from '../../shared/insPanes';
import { threadKeys } from './thread';
import { focusSelector } from '../../shared/focusKey';
import { VIEWS } from '../../shared/history';
import { addMemo, renderChatInspector, saveSug, markDecision } from './chat';
import { closeShortcuts, openShortcuts, shortcutsOpen } from './shortcuts';
import { secretKey } from './botTabs';
import { askKey } from './bots';
import { shotOpen, shotZoomKey, stepShot } from './shotview';
import { cardKey, keyAnswer } from '../../shared/decisionView';
import { onSummary, partKey, stepOf } from '../../shared/decisionParts';
import { sendsWords } from './opinion';
import { closePop, openFontPicker, pop, popKeys, stepValue } from './controls';
import { $, fileTarget, isMac, S, task, ui, worker } from './core';
import { go, navKey, navStep } from './history';
import { closePalette, cmdk, findSeed, openPalette, paletteKeys } from './palette';
import { addRepo } from './repos';
import { voiceTermKey } from './voiceSettings';
import { openSettings } from './settings';
import { openFolder } from './openWith';
import { openBesideOf, paneKey, toggleBesideKey } from './split';
import { openPublish } from './exportMd';
import { skillGo } from './skillPr';
import { endSure } from './sure';
import { roveKey } from './rove';
import { closeDrawer, togglePanel, toggleUsagePin } from './sidebar';
import { hideTerm, openTerm, term } from './terminal';
import { minimiseSide, openSide, sq } from './side';
import { listRootOf, navItem, navItems } from './panes';
import { addDiffNote, renderDiff } from './workers';
import { act } from './act';
import { closeLayer, layerShown } from './close';
import { closeFocused } from './closeKey';
import { dlgOpen } from './popup';
import { focusComposer, goWaiting, openWorker, switchAway } from './goto';
import { rowMenuKey } from './ctxmenu';
import { pickFiles } from './composer';
import { clearOne, focusNav, undoClear } from '../actions/inspector';

/**
 * Keys on an item of the right sidebar's list: ↑/↓, Home and End go to another item, which is selected when it can
 * be; on one that can be and is not selected yet, ↑/↓ select it first. Delete or Backspace clears a result or an auto-answer. True when the key was used.
 */
function listKeys(e: KeyboardEvent, el: HTMLElement): boolean {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || imeKey(e)) return false;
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

/** A stand-in button for an action started from the keyboard: `dataset` has no setter, so it is filled key by key. */
function actionAs(action: string, id?: string) {
  const b = document.createElement('button');
  b.dataset.action = action;
  if (id !== undefined) b.dataset.id = id;
  return b;
}

export function windowKeys(e: KeyboardEvent) {
  const el = e.target as HTMLElement;
  // Ctrl/Cmd+W closes what has the focus; the window catches it first (main/index.ts), this is for a page without it.
  const close = closeKeyEffect({ key: e.key, code: e.code, shift: e.shiftKey, control: e.ctrlKey, meta: e.metaKey, alt: e.altKey, repeat: e.repeat, composing: imeKey(e) }, isMac ? 'darwin' : 'win32');
  if (close !== 'pass') { e.preventDefault(); if (close === 'close') closeFocused(); return; }
  // Ctrl/Cmd+K opens the palette from anywhere, and closes it.
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyK') { e.preventDefault(); if (cmdk.open) closePalette(); else openPalette(); return; }
  // Ctrl/Cmd+F opens the same palette to find something said, with a short text selected on the page already in it.
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyF') { e.preventDefault(); if (cmdk.open) $('#cmdk-q').focus(); else openPalette(findSeed()); return; }
  if (cmdk.open) { paletteKeys(e); return; }
  if (voiceTermKey(e)) return;
  // Ctrl/Cmd+I: the next waiting decision, with Shift the previous one (T-0180). Not while Settings covers the window.
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.code === 'KeyI' && !ui.settingsShown && !dlgOpen()) { e.preventDefault(); goWaiting(e.shiftKey ? -1 : 1); return; }
  // Ctrl/Cmd+Shift+U: the usage popover, held open with the focus in it (T-0180), and closed again.
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === 'KeyU' && !ui.settingsShown && !dlgOpen()) { e.preventDefault(); toggleUsagePin(true); return; }
  // Ctrl/Cmd+Shift+A turns Away mode on or off (T-0316).
  // Held down, it switches once; behind a layer it stays on the screen it is on.
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === 'KeyA' && S) { e.preventDefault(); if (!e.repeat) void switchAway(!S.away?.on, layerShown()); return; }
  // Ctrl/Cmd+U: the file dialog for the composer on screen, as its + button.
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyU' && !dlgOpen()) { const box = fileTarget(); if (box) { e.preventDefault(); pickFiles(box); return; } }
  // Ctrl/Cmd+Shift+E: publish the open Worker's work (item 12A). Only on its screen, with nothing else on top.
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === 'KeyE' && !ui.settingsShown && !dlgOpen() && ui.view === 'worker' && ui.wOpen && worker(ui.wSel)) { e.preventDefault(); void openPublish(ui.wSel!); return; }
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
    // A colour picker, then a dialog over the Settings sheet, then the UI values over the sheet, then the sheet itself (L14).
    const shown = (d: HTMLElement) => !!d.getClientRects().length;
    const dlg = [...document.querySelectorAll<HTMLElement>('.cpick')].find(shown) ?? [...document.querySelectorAll<HTMLElement>('.dlg[aria-modal="true"]')].find(shown) ?? [...document.querySelectorAll<HTMLElement>('.settings-win[aria-modal="true"]')].reverse().find((d) => !d.hidden && shown(d));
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
  // Shift+F10 opens the menu of the row or card with the focus.
  if (rowMenuKey(e)) return;
  // A result row: Enter opens its Worker (4B).
  const ran = el.matches?.('#chat-ins .res[data-task]') ? task(el.dataset.task ?? '') : null;
  if (ran?.workerId && e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && !imeKey(e)) { e.preventDefault(); openWorker(ran.workerId); return; }
  // K1: the selected inbox card answers to keys while no text field has the focus. Enter on one of its buttons is
  // left to that button. A card that is not selected is selected first, by Enter or Space.
  const card = el.closest?.<HTMLElement>('#chat-tray [data-dec]');
  if (card && card.dataset.dec !== ui.decSel && el === card && (e.key === 'Enter' || e.key === ' ') && !imeKey(e)) {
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
    // Enter on a card with words, or an option marked for them, sends these (T-0682).
    const own = d && k?.act === 'enter' && !onSummary(d) && sendsWords(d, d.parts?.length ? stepOf(d) : undefined);
    const btn = own ? card.querySelector<HTMLButtonElement>('button[data-action="answer-custom"]') : val ? card.querySelector<HTMLButtonElement>(`button[data-action="answer"][data-val="${CSS.escape(val)}"]`)
      : part ? card.querySelector<HTMLButtonElement>(part.action === 'dec-send' ? 'button[data-action="dec-send"]' : `button[data-action="dec-pick"][data-val="${CSS.escape(part.val)}"]`) : null;
    if (btn) { e.preventDefault(); if (!btn.disabled) void act(btn, e); return; }
  }
  // A row that acts on a click does the same on Enter or Space; a link does on Enter.
  if ((e.key === 'Enter' || e.key === ' ') && !imeKey(e) && el.matches?.('div[data-action][tabindex], span[role="button"][data-action][tabindex]')) { e.preventDefault(); void act(el, e); return; }
  if (e.key === 'Enter' && !imeKey(e) && el.matches?.('a[data-action][tabindex]')) { e.preventDefault(); void act(el, e); return; }
  // Ctrl/Cmd+B puts the left sidebar away, with Alt the right one. Not while Settings covers them.
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyB' && !ui.settingsShown) { e.preventDefault(); togglePanel(e.altKey ? 'ins' : 'side'); return; }
  if (el.id === 'set-font' && e.key === 'ArrowDown') { e.preventDefault(); void openFontPicker(el as HTMLInputElement, true); return; }
  if (el.classList.contains('step-v') && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); stepValue(el.id, e.key === 'ArrowUp' ? 1 : -1); return; }
  if (e.key === 'Enter' && !imeKey(e) && el.dataset?.enter && !(e.shiftKey && el.tagName === 'TEXTAREA')) {
    e.preventDefault();
    if (el.dataset.enter === 'answer-custom') {
      // Its send button's press, so the field goes the way of every other answer.
      const send = el.closest('.reply')?.querySelector<HTMLElement>('[data-action="answer-custom"]');
      if (send) void act(send, e);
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
  if (el.id === 'skill-name' && e.key === 'Enter' && !imeKey(e)) { e.preventDefault(); void skillGo(); return; }
  if (el.id === 'acc-rename' && e.key === 'Enter' && !imeKey(e)) {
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
    // Only the box on screen: a comment kept for later (another tab, a folded file) is not what Escape closes.
    const dw = worker(ui.wSel);
    if (dw && ui.diffDraft.has(dw.id) && $(`#dnote-in[data-wid="${dw.id}"]`)?.offsetParent) { ui.diffDraft.delete(dw.id); renderDiff(dw); return; }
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
  const covered = ui.settingsShown || dlgOpen();
  if (mod && e.key === ',') { e.preventDefault(); if (!dlgOpen()) openSettings(); }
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
}
