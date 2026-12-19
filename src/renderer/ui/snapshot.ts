// What the window shows now, for capture_app_screen (T-0511): main calls window.omaUiSnapshot() and keeps only the
// fields shared/appScreen.ts allows. It only reads: no state, no focus, no layout is changed, and no field's text is read.

import { LAYOUT_KEYS } from '../../shared/appScreen';
import { ui, worker, workerTask } from './core';

/** Each part of the layout: the window's columns and bars, the sidebar's two, and the dock under the chat. */
const REGIONS = '#win > *, #win > .sidebar > [id], #dock';
/** Dialogs, menus and popovers over the layout. */
const OVERLAYS = '#sheet, #ctxmenu, #away-pop, #res-pop, #usage-pop, #dlg, #cmdk, .pop, .menu';

const shown = (el: Element) => el.getClientRects().length > 0 && !el.closest('[hidden]');

function label(el: Element): string {
  const head = el.querySelector('[id$="-t"], h1, h2, h3, .dlg-t');
  return el.getAttribute('aria-label') ?? head?.textContent ?? '';
}

function uiSnapshot() {
  const w = worker(ui.wSel);
  const regions = [...new Set(document.querySelectorAll(REGIONS))].filter(shown).map((el) => {
    const r = el.getBoundingClientRect();
    // A view's column without an id goes by its view (`content:chat`).
    const id = el.id || `${el.classList[0] ?? el.tagName.toLowerCase()}${el instanceof HTMLElement && el.dataset.view ? `:${el.dataset.view}` : ''}`;
    return { id, x: r.left, y: r.top, w: r.width, h: r.height };
  });
  const open = [...new Set(document.querySelectorAll(OVERLAYS))].filter((el) => shown(el) && el.childElementCount > 0).map((el) => ({
    id: el.id || (el.className && typeof el.className === 'string' ? el.className.split(' ')[0] : el.tagName.toLowerCase()),
    kind: (el.id === 'dlg' ? el.firstElementChild?.className : el.className)?.toString() ?? '',
    label: label(el),
  }));
  const stored: Record<string, string> = {};
  for (const k of LAYOUT_KEYS) {
    try { const v = localStorage.getItem(k); if (v !== null) stored[k] = v; } catch { /* storage off */ }
  }
  return {
    view: ui.view, worker: ui.wSel, workerOpen: ui.wOpen, workerTab: ui.wTab, task: w ? workerTask(w)?.id ?? null : null,
    pair: ui.pair ? { worker: ui.pair.id, tab: ui.pair.tab } : null,
    repo: ui.repoSel, bot: ui.botSel, memory: ui.memSel, decision: ui.decSel, inspectorTab: ui.insTab,
    settings: ui.settingsShown ? ui.pane : null, theme: document.documentElement.dataset.theme ?? null,
    page: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio, scrollW: document.documentElement.scrollWidth },
    regions, open, stored,
  };
}

export function exposeSnapshot() {
  (window as unknown as { omaUiSnapshot: typeof uiSnapshot }).omaUiSnapshot = uiSnapshot;
}
