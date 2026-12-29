// The handles on the inner edges of both sidebars: drag, double-click or arrow keys change the panel's width,
// kept in this window's storage. The rules (limits, fitting to the window) are in shared/panelWidth.
import { clampWidth, fitWidths, keyWidth, maxWidth, PANELS, parseWidth, type Layout, type Panel, type Widths } from '../../shared/panelWidth';
import { insWidths, VIEW_INS_W } from '../../shared/fileView';
import { $, placeToasts, t, ui } from './core';
import { viewing } from './fileView';
import { dragFrom } from './drag';
import { glideAll } from './segments';
import { applyNarrow, viewTips } from './sidebar';

/** The right sidebar keeps a width of its own while it shows the file viewer (T-0504): the `view` slot. */
type Slot = Panel | 'view';
const KEY: Record<Slot, string> = { side: 'oma.sideW', ins: 'oma.insW', view: 'oma.viewW' };
const VAR: Record<Panel, string> = { side: '--sidebar-w', ins: '--inspector-w' };
const PANEL_LIST: Panel[] = ['side', 'ins'];

const stored = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };

function save(p: Panel) {
  const k = slot(p);
  try { localStorage.setItem(KEY[k], String(want[k])); } catch { /* not kept */ }
}

/** The widths the user chose; the window may show them narrower (fitWidths). */
const want: Record<Slot, number> = (() => {
  const r = insWidths(stored(KEY.ins), stored(KEY.view), !!stored('oma.fileViewSeen'));
  if (r.moved) try { localStorage.setItem(KEY.ins, String(r.ins)); localStorage.setItem(KEY.view, String(r.view)); } catch { /* not kept */ }
  return { side: parseWidth('side', stored(KEY.side)), ins: r.ins, view: r.view };
})();

/** The chat's right sidebar shows a file in the viewer. */
const viewerShown = () => ui.view === 'chat' && ui.insTab === 'files' && !!viewing();
const slot = (p: Panel): Slot => (p === 'ins' && viewerShown() ? 'view' : p);
/** The widths in use: the right sidebar's is the viewer's while it shows one. */
const widths = (): Widths => ({ side: want.side, ins: want[slot('ins')] });

function layout(): Layout {
  const win = $('#win');
  return { winW: win.clientWidth || window.innerWidth, sideMin: win.classList.contains('side-min'), insMin: win.classList.contains('ins-min') || win.classList.contains('ins-over'), insRail: win.classList.contains('rail-on') };
}

const shownWidth = (p: Panel) => fitWidths(widths(), layout())[p];

let shownSlot: Slot = 'ins';

/** Sets both widths on the window and the handles' values. Called whenever a panel opens, closes or is resized. */
export function applyWidths() {
  const win = $('#win');
  const l = layout();
  shownSlot = slot('ins');
  const w = widths();
  const shown = fitWidths(w, l);
  for (const p of PANEL_LIST) {
    win.style.setProperty(VAR[p], `${shown[p]}px`);
    const h = $(`#rz-${p}`);
    h.setAttribute('aria-valuenow', String(shown[p]));
    h.setAttribute('aria-valuemin', String(PANELS[p].min));
    h.setAttribute('aria-valuemax', String(maxWidth(p, w, l)));
    h.setAttribute('aria-label', t(p === 'side' ? 'rz.side' : 'rz.ins'));
  }
}

/** The right sidebar's width again when the viewer opens or closes, or its tab changes: drawn with the sidebar. */
export function syncViewerWidth() {
  if (slot('ins') !== shownSlot) applyWidths();
}

/** The widths the user chose for the two panels; the file viewer's own is not among them. */
export const panelWidths = (): Widths => ({ side: want.side, ins: want.ins });

/** Shows and keeps both widths, set as numbers in Settings › UI values (T-0760). */
export function setPanelWidths(w: Widths) {
  still();
  for (const p of PANEL_LIST) {
    want[p] = w[p];
    try { localStorage.setItem(KEY[p], String(w[p])); } catch { /* not kept */ }
  }
  applyWidths();
  glideAll(false);
}

function setWidth(p: Panel, w: number) {
  want[slot(p)] = w;
  applyWidths();
}

/** Width changes that follow the pointer or the window are not animated. */
let stillTimer: number | undefined;
function still() {
  const win = $('#win');
  win.classList.add('rz-still');
  clearTimeout(stillTimer);
  stillTimer = window.setTimeout(() => win.classList.remove('rz-still'), 200);
}

function startDrag(p: Panel, h: HTMLElement, e: PointerEvent) {
  if (e.button !== 0) return;
  // No text selection starts from the press (.rz-drag keeps it off while dragging).
  e.preventDefault();
  const win = $('#win');
  const x0 = e.clientX;
  const w0 = shownWidth(p);
  win.classList.add('rz-drag', 'rz-still');
  h.classList.add('active');
  dragFrom(h, e, (ev) => {
    const dx = ev.clientX - x0;
    setWidth(p, clampWidth(p, w0 + (p === 'side' ? dx : -dx), widths(), layout()));
  }, () => {
    win.classList.remove('rz-drag', 'rz-still');
    h.classList.remove('active');
    save(p);
    glideAll(false);
  });
}

export function initResize() {
  for (const p of PANEL_LIST) {
    const h = $(`#rz-${p}`);
    h.addEventListener('pointerdown', (e) => startDrag(p, h, e));
    h.addEventListener('dblclick', () => { setWidth(p, slot(p) === 'view' ? VIEW_INS_W : PANELS[p].def); save(p); glideAll(false); });
    h.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const w = keyWidth(p, e.key, e.shiftKey, shownWidth(p), widths(), layout());
      if (w == null) return;
      e.preventDefault();
      e.stopPropagation();
      setWidth(p, w);
      save(p);
    });
  }
  window.addEventListener('resize', () => { still(); if (!applyNarrow()) applyWidths(); viewTips(); if ($('#toasts').childElementCount) placeToasts(); });
  applyNarrow();
  applyWidths();
}
