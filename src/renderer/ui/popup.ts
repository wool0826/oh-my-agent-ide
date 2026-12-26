// The popups' shared parts in the window: menu rows, key caps, dialog headers, the one way a dialog opens and closes,
// and the one way a popup that is not modal closes (a press outside, a scroll that moves its owner, a resize). The rules
// are in shared/popup.ts.
import { capsHtml, dlgHeadHtml, menuHeadHtml, menuRowHtml, popCloses, type DlgHead, type MenuRow } from '../../shared/popup';
import { addLayer } from './close';
import { $, iconButton, sym, t } from './core';
import { layerClose, layerOpen } from './layer';

export const caps = capsHtml;
export const menuHead = menuHeadHtml;
export const MENU_SEP = '<div class="menu-sep" role="separator"></div>';

/** A menu row. `icon` is a symbol's name; `badge` is ready markup that takes the icon's place (an editor's badge). */
export function mrow(o: Omit<MenuRow, 'icon' | 'tick'> & { icon?: string; badge?: string }): string {
  const { badge, icon, ...row } = o;
  return menuRowHtml({ ...row, icon: badge ?? (icon ? sym(icon, 'mi') : undefined), tick: sym('s-tick', 'tick') });
}

/** The tile that leads a dialog's header. */
export const tile = (icon: string, tone: '' | 'dan' | 'acc' = '') => `<span class="pp-ico${tone ? ` ${tone}` : ''}">${sym(icon)}</span>`;

/** An icon-only button of a popup: its name is both its label and its tooltip. */
export const ubtn = (action: string, icon: string, label: string, attrs = '') => iconButton(action, icon, label, { cls: 'ubtn', attrs });

/** A dialog's header. `close` names the action of its ✕; a dialog that asks has none. */
export function dlgHead(o: Omit<DlgHead, 'close'> & { close?: string }): string {
  return dlgHeadHtml({ ...o, close: o.close ? ubtn(o.close, 's-x', t('close')) : undefined });
}

export interface Dlg {
  /** The dialog's own name; it is on #dlg as data-key. */
  key: string;
  html: string;
  /** What has the focus first. */
  focus: string;
  /** How Escape, Ctrl/Cmd+W and Back close it: the dialog's own way, which ends in closeDlg. */
  close: () => void;
}
let dlg: Dlg | null = null;

/** A dialog is open: the one named `key`, or any. */
export const dlgOpen = (key?: string) => !!dlg && (!key || dlg.key === key);

/**
 * Opens a dialog in #dlg, the focus in it. One dialog is open at a time: the open one stays, as something may be typed
 * in it, and another is refused (false). A dialog may open anew over itself. Check dlgOpen() before setting up its state.
 */
export function openDlg(d: Dlg): boolean {
  if (dlg && dlg.key !== d.key) return false;
  const root = $('#dlg');
  layerOpen(d.key);
  dlg = d;
  root.dataset.key = d.key;
  root.innerHTML = d.html;
  root.classList.add('opening');
  root.hidden = false;
  root.querySelector<HTMLElement>(d.focus)?.focus();
  return true;
}

/** Draws an open dialog again in place: it does not play its opening again. */
export function drawDlg(key: string, html: string) {
  if (!dlgOpen(key)) return;
  const root = $('#dlg');
  root.classList.remove('opening');
  root.innerHTML = html;
}

/** Closes the dialog `key` if it is the one open; the focus goes back to where it was. */
export function closeDlg(key: string) {
  if (!dlgOpen(key)) return;
  dlg = null;
  const root = $('#dlg');
  root.hidden = true;
  root.innerHTML = '';
  root.dataset.key = '';
  layerClose(key);
}

addLayer({ name: 'dialog', kind: 'dialog', open: () => dlgOpen(), close: () => dlg?.close() });

/**
 * Watches an open popup: `close()` is called when a press lands outside it and its owner, when something that
 * holds the owner scrolls it away from where it was, and when the window is resized. A scroll that leaves the owner
 * in its place does not count: a list that is drawn again puts its scroll back, and that is an event too. Returns
 * the way to stop watching.
 */
export function watchPop(el: HTMLElement, owner: () => Element | null, close: () => void, owns?: (n: Element) => boolean): () => void {
  const act = (closes: boolean) => { if (closes) close(); };
  const place = (o: Element | null) => { const r = o?.getBoundingClientRect(); return r ? `${Math.round(r.left)},${Math.round(r.top)}` : ''; };
  const was = place(owner());
  const down = (e: Event) => {
    const n = e.target instanceof Element ? e.target : null;
    act(popCloses({ type: 'pointerdown', inside: !!n && el.contains(n), onOwner: !!n && (!!owner()?.contains(n) || !!owns?.(n)) }));
  };
  const scroll = (e: Event) => {
    const n = e.target, o = owner();
    act(popCloses({ type: 'scroll', inside: n instanceof Node && el.contains(n), movesOwner: !!o && n instanceof Node && n !== o && n.contains(o) && place(o) !== was }));
  };
  const resize = () => act(popCloses({ type: 'resize' }));
  document.addEventListener('pointerdown', down, true);
  document.addEventListener('scroll', scroll, true);
  window.addEventListener('resize', resize);
  return () => {
    document.removeEventListener('pointerdown', down, true);
    document.removeEventListener('scroll', scroll, true);
    window.removeEventListener('resize', resize);
  };
}
