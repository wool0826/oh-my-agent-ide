// The popups' shared parts in the window: menu rows, key caps, dialog headers, the one way a dialog opens and closes,
// the one way a popup that is not modal closes (a press outside, a scroll that moves its owner, a resize), and the one
// popup that hangs from a button (anchoredPop). The rules are in shared/popup.ts.
import type { LayerKind } from '../../shared/layers';
import { POP_GAP } from '../../shared/menu';
import { capsHtml, dlgHeadHtml, menuHeadHtml, menuRowHtml, popCloses, type DlgHead, type MenuRow } from '../../shared/popup';
import { dropPlace } from '../../shared/tip';
import { addLayer } from './close';
import { $, iconButton, sym, t } from './core';
import { layerClose, layerOpen } from './layer';
import { hovIn, hovOut, quietly } from './tip';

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
  quietly(() => root.querySelector<HTMLElement>(d.focus)?.focus());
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

/** How many frames an owner keeps its place before a popup that follows it stops looking. */
const REST_FRAMES = 4;

/** What the context menu was last opened on: a press in it is one inside the popup that holds that (a field's Paste). */
let menuFrom: Element | null = null;
export const menuOpenedFrom = (x: Element | null) => { menuFrom = x; };

/**
 * Watches an open popup: `close()` is called when a press lands outside it and its owner, when something that
 * holds the owner scrolls it away from where it was, and when the window is resized. A scroll that leaves the owner
 * in its place does not count: a list that is drawn again puts its scroll back, and that is an event too. With
 * `follow`, a resize calls that in place of `close`, until the owner is at rest. Returns the way to stop watching.
 */
export function watchPop(el: HTMLElement, owner: () => Element | null, close: () => void, owns?: (n: Element) => boolean, follow?: () => void): () => void {
  const act = (closes: boolean) => { if (closes) close(); };
  const place = (o: Element | null) => { const r = o?.getBoundingClientRect(); return r ? `${Math.round(r.left)},${Math.round(r.top)}` : ''; };
  let was = place(owner());
  let frame = 0, ended = false;
  // The strip fits its parts to the new width over the frames after a resize (resources.ts fitChip), which moves the
  // owner once more: followed until it has kept its place for a few frames.
  const track = (rest: number) => {
    follow?.();
    const now = place(owner()), still = now === was;
    was = now;
    if (!ended && rest) frame = requestAnimationFrame(() => track(still ? rest - 1 : REST_FRAMES));
  };
  const down = (e: Event) => {
    const n = e.target instanceof Element ? e.target : null;
    act(popCloses({ type: 'pointerdown', inside: !!n && (el.contains(n) || (!!n.closest('#ctxmenu') && el.contains(menuFrom))), onOwner: !!n && (!!owner()?.contains(n) || !!owns?.(n)) }));
  };
  const scroll = (e: Event) => {
    const n = e.target, o = owner();
    act(popCloses({ type: 'scroll', inside: n instanceof Node && el.contains(n), movesOwner: !!o && n instanceof Node && n !== o && n.contains(o) && place(o) !== was }));
  };
  const resize = () => {
    if (popCloses({ type: 'resize', follows: !!follow })) { close(); return; }
    cancelAnimationFrame(frame);
    track(REST_FRAMES);
  };
  document.addEventListener('pointerdown', down, true);
  document.addEventListener('scroll', scroll, true);
  window.addEventListener('resize', resize);
  return () => {
    ended = true;
    cancelAnimationFrame(frame);
    document.removeEventListener('pointerdown', down, true);
    document.removeEventListener('scroll', scroll, true);
    window.removeEventListener('resize', resize);
  };
}

type Owner = () => HTMLElement | null;
/** Sets the popup's place (left and top) by its owner's box. */
export type Place = (el: HTMLElement, owner: HTMLElement) => void;

/** Under the owner, the right edges in line, inside the window. */
export const dropUnder: Place = (el, owner) => {
  const at = dropPlace(owner.getBoundingClientRect(), el.offsetWidth, el.offsetHeight, innerWidth, innerHeight, POP_GAP);
  el.style.left = `${at.left}px`;
  el.style.top = `${at.top}px`;
};

export interface PopSpec {
  /** Its layer (shared/layers.ts). */
  name: string;
  kind: LayerKind;
  /** Its element stays in the page, hidden while closed, and moves in and out (.pop-mv). Without it the element is new each time and removed. */
  stays?: boolean;
  /** It stays open when the window is resized, and keeps to its owner. */
  follows?: boolean;
  /** A press here is the owner's to answer, as one on the owner is. */
  owns?: (n: Element) => boolean;
  /** When the focus goes back: when the keys close it (keys), the same but only from inside it (inside), or however it closes (always). */
  refocus?: 'keys' | 'inside' | 'always';
  /** Where the focus goes back, when that is not the owner. */
  back?: Owner;
  /** The owner does not say whether it is open (aria-expanded). */
  silent?: boolean;
  /** It has closed. */
  closed?: () => void;
  /** Its way out has ended (`stays`). */
  gone?: (el: HTMLElement) => void;
}

export interface AnchoredPop {
  readonly el: HTMLElement | null;
  readonly owner: HTMLElement | null;
  isOpen: () => boolean;
  /** Opens `el` at its owner. The owner is asked for each time, as a redraw may put a new element in its place. Open already: `el` takes over. */
  open: (el: HTMLElement, owner: Owner, place?: Place) => void;
  /** Places it again: what it shows has changed its size. */
  place: () => void;
  close: (refocus?: boolean) => void;
}

/**
 * The one popup that hangs from a button (or a field, or a swatch): it opens at its owner, is placed there, closes by
 * the shared rule (watchPop) and as a layer (Escape, Ctrl/Cmd+W, Back), and gives the focus back. Called once per popup
 * while the modules load; the popup's own file only draws it.
 */
export function anchoredPop(spec: PopSpec): AnchoredPop {
  let cur: { el: HTMLElement; owner: Owner; place: Place; unwatch: () => void } | null = null;
  let timer = 0;
  const place = () => { const o = cur?.owner(); if (cur && o) cur.place(cur.el, o); };
  const expanded = (v: boolean) => { if (!spec.silent) cur?.owner()?.setAttribute('aria-expanded', String(v)); };
  const close = (refocus = false) => {
    const c = cur;
    if (!c) return;
    const when = spec.refocus ?? 'keys';
    const gives = when === 'always' || (refocus && (when === 'keys' || c.el.contains(document.activeElement)));
    c.unwatch();
    if (!spec.stays) c.el.remove();
    expanded(false);
    // Still open while the focus moves, so an owner that opens on focus does not open it again. What hears the focus
    // move may close it first.
    if (gives) (spec.back ?? c.owner)()?.focus();
    if (cur !== c) return;
    cur = null;
    if (spec.stays) timer = hovOut(c.el, () => { c.el.hidden = true; spec.gone?.(c.el); });
    spec.closed?.();
  };
  // An owner that the new size takes off the screen takes its popup with it.
  const follow = () => { if (cur?.owner()?.getClientRects().length) place(); else close(); };
  addLayer({ name: spec.name, kind: spec.kind, open: () => !!cur, close });
  return {
    get el() { return cur?.el ?? null; },
    get owner() { return cur?.owner() ?? null; },
    isOpen: () => !!cur,
    open: (el, owner, put = dropUnder) => {
      cur?.unwatch();
      clearTimeout(timer);
      if (!el.isConnected) document.body.append(el);
      el.hidden = false;
      cur = { el, owner, place: put, unwatch: () => {} };
      place();
      expanded(true);
      cur.unwatch = watchPop(el, owner, () => close(), spec.owns, spec.follows ? follow : undefined);
      if (spec.stays) hovIn(el);
    },
    place,
    close,
  };
}
