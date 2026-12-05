// The popups' shared parts in the window: menu rows, key caps, dialog headers, and the one way a popup that is not
// modal closes (a press outside, a scroll that moves its owner, a resize). The rules are in shared/popup.ts.
import { capsHtml, dlgHeadHtml, menuHeadHtml, menuRowHtml, popCloses, type DlgHead, type MenuRow } from '../../shared/popup';
import { esc, sym, t } from './core';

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
export const ubtn = (action: string, icon: string, label: string, attrs = '') =>
  `<button type="button" class="ubtn" data-action="${esc(action)}"${attrs} aria-label="${esc(label)}" data-tip="${esc(label)}">${sym(icon)}</button>`;

/** A dialog's header. `close` names the action of its ✕; a dialog that asks has none. */
export function dlgHead(o: Omit<DlgHead, 'close'> & { close?: string }): string {
  return dlgHeadHtml({ ...o, close: o.close ? ubtn(o.close, 's-x', t('close')) : undefined });
}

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
