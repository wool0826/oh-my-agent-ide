// The context menu (#ctxmenu): one menu for the whole window, opened by a right click, Shift+F10 or a ⋯ button.
// It remembers the control it was opened from, through a redraw too.
import { focusSelector } from '../../shared/focusKey';
import { imeKey } from '../../shared/ime';
import { menuPlace } from '../../shared/menu';
import { stopMenuHtml } from './loops';
import { queueMenuHtml } from './queue';
import { rerunMenuHtml, rerunnable } from './rerun';
import { addLayer } from './close';
import { MENU_SEP, menuOpenedFrom, mrow, watchPop } from './popup';
import { $, esc, t, ui, worker, workerTask } from './core';
import type { Task, Worker as AgentWorker } from '../../shared/types';
import { editMenu } from './editMenu';
import { folderGone, folderThere, revealLabel, rowOpenItems } from './openWith';
import { besideKey } from './split';
import { canStop } from '../../shared/canStop';
import { pauseAction } from '../../shared/pause';
import { rovingIndex } from '../../shared/roving';

/**
 * Shows the context menu and moves the focus into it (not with `enter` false); closing gives the focus back (L14). It
 * goes at (x, y), each a number or worked out from the menu's measured size, and stays inside the window.
 */
let ctxReturn: HTMLElement | null = null;
/** How to find that control again when a draw made it anew (F18 of T-0384). */
let ctxReturnKey = '';
/** What the menu was opened on (a scroll that moves it closes the menu), and the way to stop watching for that. */
let ctxAnchor: Element | null = null;
let ctxWatch: (() => void) | null = null;
/** The buttons that open the menu: a press on one is theirs to answer (it closes the menu it opened). */
export const CTX_OWNERS = '#chat-ctx, #tm-shell, .osplit, [data-action="export-menu"], [data-action="queue-menu"], [data-action="res-menu"], [data-action="loop-stop"], [data-action="fv-more"], [data-fv="toc"]';
type MenuAt = number | ((size: number) => number);
export function openCtxMenu(x: MenuAt, y: MenuAt, back = document.activeElement as HTMLElement | null, anchor: Element | null = back, enter = true) {
  const menu = $('#ctxmenu');
  ctxReturn = back;
  ctxReturnKey = back ? focusSelector(back.tagName, back.dataset) ?? '' : '';
  ctxAnchor = anchor;
  menuOpenedFrom(anchor);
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
  if (enter) menu.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
}
/** A queued task's menu (11B): start next, to the top, pin, cancel. */
export function openQueueMenu(id: string, x: MenuAt, y: MenuAt, back = document.activeElement as HTMLElement | null) {
  const menu = $('#ctxmenu');
  menu.dataset.for = `queue:${id}`;
  menu.innerHTML = queueMenuHtml(id);
  openCtxMenu(x, y, back);
}
/** A result row's menu (4B): run again now, edit and run again, duplicate, copy the request. */
export function openResultMenu(id: string, x: MenuAt, y: MenuAt, back = document.activeElement as HTMLElement | null) {
  const menu = $('#ctxmenu');
  menu.dataset.for = `result:${id}`;
  menu.innerHTML = rerunMenuHtml(id);
  openCtxMenu(x, y, back);
}
/** A loop's Stop (T-0687): after this round, or now. */
export function openLoopMenu(id: string, x: MenuAt, y: MenuAt, back = document.activeElement as HTMLElement | null) {
  const menu = $('#ctxmenu');
  menu.dataset.for = `loop:${id}`;
  menu.innerHTML = stopMenuHtml(id);
  openCtxMenu(x, y, back);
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
/** The open menu's button reads as closed again. */
export function menuGone() {
  ui.openMenu = null;
  document.querySelector('[data-action="open-menu"][aria-expanded="true"], [data-action="export-menu"][aria-expanded="true"], [data-action="res-menu"][aria-expanded="true"], [data-action="loop-stop"][aria-expanded="true"]')?.setAttribute('aria-expanded', 'false');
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
addLayer({ name: 'menu', kind: 'menu', open: () => !$('#ctxmenu').hidden, close: closeCtxMenu });

/** The control the open menu belongs to: the one it was opened from, or the one a draw put in its place. */
function menuOwner(): HTMLElement | null {
  if (ctxReturn?.isConnected) return ctxReturn;
  return ctxReturnKey ? document.querySelector<HTMLElement>(ctxReturnKey) : null;
}

/** After a draw: an open menu's control still reads as open, and the menu still follows it. */
export function keepMenuOwner() {
  if ($('#ctxmenu').hidden || !ctxReturn) return;
  const own = menuOwner();
  if (!own) return;
  if (ctxAnchor === ctxReturn && own !== ctxReturn) ctxAnchor = own;
  ctxReturn = own;
  if (own.hasAttribute('aria-expanded') && own.getAttribute('aria-expanded') !== 'true') own.setAttribute('aria-expanded', 'true');
}

/** The Worker menu's Pause or Resume row for its open task (T-0494), or ''. */
function pauseRow(w: AgentWorker, cur: Task | null) {
  const p = pauseAction(w, cur);
  if (!p || !cur) return '';
  return MENU_SEP + mrow({ label: t(p === 'pause' ? 'wk.pause' : 'wk.resume'), icon: p === 'pause' ? 'e-pause' : 's-play', action: `task-${p}`, attrs: ` data-id="${esc(cur.id)}"`, close: true });
}

/** The rows and cards with a menu of their own. */
const ROWS = '[data-ctx="aa"], [data-ctx="worker"], [data-ctx="queue"], [data-ctx="result"], [data-ctx="file"]';

/** A Worker's menu, the same on its row in the sidebar and in the Workers list and on its card on the board. */
function workerMenuHtml(id: string) {
  const w = worker(id);
  const cur = w ? workerTask(w) : null;
  const wid = ` data-id="${esc(id)}"`;
  return (w ? rowOpenItems(w) : '')
    + mrow({ label: t('open.worker'), icon: 's-arrow', action: 'open-worker', attrs: wid, close: true })
    + mrow({ label: t('pane.beside'), icon: 's-side-r', action: 'open-beside', attrs: wid, key: besideKey(), close: true })
    + (w ? pauseRow(w, cur) : '')
    + (w && canStop(w, cur) ? MENU_SEP + mrow({ label: t('wk.stop'), icon: 's-stop16', action: 'worker-stop', attrs: wid, danger: true, close: true }) : '');
}

function openWorkerMenu(el: HTMLElement, id: string, x: number, y: number) {
  const menu = $('#ctxmenu');
  const key = `worker:${id}`;
  menu.dataset.for = key;
  menu.innerHTML = workerMenuHtml(id);
  openCtxMenu(x, y, undefined, el);
  // The ways into its folder are off when it is gone; the menu does not wait for the disk.
  const was = folderGone(id);
  void folderThere(id).then(() => {
    if (menu.hidden || menu.dataset.for !== key || folderGone(id) === was) return;
    const at = [...menu.querySelectorAll('button')].indexOf(document.activeElement as HTMLButtonElement);
    menu.innerHTML = workerMenuHtml(id);
    if (at < 0) return;
    const now = menu.querySelectorAll('button')[at];
    (now && !now.disabled ? now : menu.querySelector<HTMLButtonElement>('button:not(:disabled)'))?.focus();
  });
}

/** Opens the menu of the row or card `el` at (x, y). */
function openRowMenu(el: HTMLElement, x: number, y: number) {
  const menu = $('#ctxmenu');
  const id = el.dataset.id!;
  switch (el.dataset.ctx) {
    case 'queue': openQueueMenu(id, x, y); return;
    case 'file': openFileMenu(el, x, y); return;
    case 'result': if (rerunnable(el.dataset.task)) openResultMenu(el.dataset.task!, x, y); else menu.hidden = true; return;
    case 'worker': openWorkerMenu(el, id, x, y); return;
  }
  menu.dataset.for = 'aa';
  menu.innerHTML = mrow({ label: `${t('aa.correct')}…`, icon: 's-pencil', action: 'aa-edit', attrs: ` data-id="${esc(id)}"` }) + mrow({ label: t('aa.viewMemory'), icon: 's-doc', action: 'view', attrs: ' data-v="memory"' });
  openCtxMenu(x, y, undefined, el);
}

/** Shift+F10 on a row or card with a menu opens it there, on the Mac too. True when the key was used. */
export function rowMenuKey(e: KeyboardEvent): boolean {
  if (e.key !== 'F10' || !e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return false;
  const at = e.target as HTMLElement;
  const el = at.closest?.<HTMLElement>(ROWS);
  // A link, a file or a field in the row has a menu of its own (windowMenu).
  if (!el || at.closest('[data-action="open-url"], [data-ctx="att"], input, textarea')) return false;
  e.preventDefault();
  const r = el.getBoundingClientRect();
  openRowMenu(el, r.left + 16, r.bottom);
  return true;
}

/** The keys of a text field's open menu, before the field gets them. The focus is in the field: the item is only marked. */
export function fieldMenuKeys(e: KeyboardEvent) {
  const menu = $('#ctxmenu');
  if (menu.hidden || menu.dataset.for !== 'edit' || imeKey(e) || e.ctrlKey || e.metaKey || e.altKey) return;
  const items = [...menu.querySelectorAll<HTMLElement>('.menu-item:not(:disabled)')];
  const at = items.findIndex((x) => 'at' in x.dataset);
  const to = rovingIndex(at, e.key, items.length, true);
  const picks = e.key === 'Enter' || (e.key === ' ' && at >= 0);
  if (to === null && !picks && e.key !== 'Escape' && e.key !== 'Tab') return;
  e.preventDefault();
  e.stopPropagation();
  if (to !== null) {
    if (at >= 0) delete items[at].dataset.at;
    items[to].dataset.at = '';
  } else if (picks && at >= 0) items[at].click();
  else closeCtxMenu();
}

/** A right click, the Menu key or Shift+F10: the menu of the text field, link, file, row or card under it. */
export function windowMenu(e: MouseEvent) {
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
  // A text field: cut, copy, paste. The focus stays in the field (it moving out would save what is half typed), so
  // fieldMenuKeys has the menu's keys; typing on closes the menu.
  const edit = editMenu(e.target as HTMLElement);
  if (edit) {
    e.preventDefault();
    const r = edit.field.getBoundingClientRect();
    menu.dataset.for = 'edit';
    menu.innerHTML = edit.html;
    openCtxMenu(e.clientX || r.left + 16, e.clientY || r.bottom, edit.field, edit.field, false);
    edit.field.addEventListener('input', () => { if (menu.dataset.for === 'edit') closeCtxMenu(); }, { once: true });
    return;
  }
  const el = (e.target as HTMLElement).closest<HTMLElement>(ROWS);
  if (!el) { menu.hidden = true; return; }
  e.preventDefault();
  // Opened from the keyboard (the Menu key), it shows at the row instead of at the pointer.
  const r = el.getBoundingClientRect();
  openRowMenu(el, e.clientX || r.left + 16, e.clientY || r.bottom);
}
