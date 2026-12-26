// The dock under the chat (T-0081, G1 of the T-0079 audit; shared/dock.ts): the side terminal and the side question
// as two tabs of one panel between the chat and its composer. The chat gets shorter instead of being covered, and the
// two never sit on each other. Its top edge sets its height; it spans the chat's width.
import { dragFrom } from './drag';
import { clampDockH, DOCK_DEF, DOCK_MIN, dockMove, keyDockH, parseDockH, type DockMove, type DockTab } from '../../shared/dock';
import { $, swapIn, t } from './core';
import { ms } from './sidebar';
import { setTip } from './tip';

const H_KEY = 'oma.dockH';

export const dock = {
  /** The tab showing; null while the dock is put away. */
  tab: null as DockTab | null,
};

let h = (() => { try { return parseDockH(localStorage.getItem(H_KEY)); } catch { return DOCK_DEF; } })();

/** Drawn again when the tab changes: the terminal and the side question each keep their own content and button. */
const renders: (() => void)[] = [];
export const onDock = (fn: () => void) => { renders.push(fn); };

/** The tab still drawn while the dock sinks back as it is put away (T-0310); null once it is gone. */
let leaving: DockTab | null = null;
let leaveTimer = 0;

/** The panel of `tab` is drawn: its tab shows, or the dock is still going with it. */
export const dockShows = (tab: DockTab) => dock.tab === tab || leaving === tab;

/** Show `tab` in the dock, or put the dock away (null). */
export function setDock(tab: DockTab | null) {
  if (dock.tab === tab) return;
  const was = dock.tab;
  dock.tab = tab;
  renderDock(dockMove(was, tab), was);
  for (const fn of renders) fn();
}

/** The dock is gone: out of the layout, and the chat takes its room back. */
function gone(el: HTMLElement) {
  window.clearTimeout(leaveTimer);
  leaving = null;
  el.hidden = true;
  el.classList.remove('closing');
  el.removeAttribute('inert');
  $('#chat-thread').parentElement!.classList.remove('dock-open');
}

/** Put away: it sinks back into the composer as Settings closes, out of reach meanwhile; at once without motion or off screen. */
function sink(el: HTMLElement, was: DockTab) {
  const d = ms('--dur-fast');
  if (!d || !el.offsetParent) { gone(el); return; }
  leaving = was;
  el.setAttribute('inert', '');
  el.classList.add('closing');
  leaveTimer = window.setTimeout(() => {
    gone(el);
    for (const fn of renders) fn();
  }, d);
}

/** How high the decision tray over the composer is: the dock gives it its foot (styles.css, .dock), so its set height is this much more than it shows. */
const trayAt = () => parseFloat($('#dock').parentElement!.style.getPropertyValue('--tray-at')) || 0;

/** The room the dock has: the chat's height less its composer (without its tray) and the least of the chat kept above it. */
function room() {
  const main = $('#dock').parentElement!;
  const composer = document.getElementById('chat-form');
  return main.clientHeight - (composer?.offsetHeight ?? 0) + trayAt() - 160;
}

function applyH() {
  const s = clampDockH(h, room());
  $('#dock').style.setProperty('--dock-h', `${s}px`);
  const grip = $('#dock-rz');
  grip.setAttribute('aria-valuenow', String(s));
  grip.setAttribute('aria-valuemin', String(DOCK_MIN));
  grip.setAttribute('aria-valuemax', String(Math.max(DOCK_MIN, Math.round(room()))));
}

function saveH(v: number) {
  h = clampDockH(v, room());
  applyH();
  try { localStorage.setItem(H_KEY, String(h)); } catch { /* not kept */ }
}

/** `move` is how the tab just changed (shared/dock.ts dockMove), from `was`: the motion plays only then. */
export function renderDock(move: DockMove = null, was: DockTab | null = null) {
  const el = $('#dock');
  const tab = dock.tab;
  if (!tab) {
    if (move === 'out' && was) sink(el, was); else gone(el);
    return;
  }
  // It comes up as it is shown (styles.css, #dock). Opened again while it sinks: it goes first, so it comes up again.
  if (leaving) { gone(el); void el.offsetWidth; }
  el.hidden = false;
  $('#chat-thread').parentElement!.classList.add('dock-open');
  if (move === 'swap') swapIn($(`#${tab}`));
  for (const b of el.querySelectorAll<HTMLElement>('.dock-tab')) {
    const on = b.dataset.v === tab;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  for (const g of el.querySelectorAll<HTMLElement>('.dock-tools')) g.hidden = g.dataset.for !== tab;
  const hide = $('#dock-hide');
  hide.setAttribute('aria-label', t('dock.hide'));
  setTip(hide, t('dock.hide'), 'Esc');
  applyH();
}

/** The grip on the top edge: drag, double-click or keys. The arrows between the tabs are every tab list's (ui/keys.ts). */
export function bindDock() {
  const el = $('#dock');
  const grip = $('#dock-rz');
  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const y0 = e.clientY;
    const h0 = el.offsetHeight + trayAt();
    el.classList.add('sizing');
    grip.classList.add('active');
    // The dock sits on the composer and grows up.
    dragFrom(grip, e, (m) => { h = clampDockH(h0 - (m.clientY - y0), room()); applyH(); }, (cancelled) => {
      el.classList.remove('sizing');
      grip.classList.remove('active');
      if (cancelled) { h = h0; applyH(); } else saveH(h);
    });
  });
  // A double-click goes back to the first height.
  grip.addEventListener('dblclick', () => saveH(DOCK_DEF));
  grip.addEventListener('focus', applyH);
  grip.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const next = keyDockH(e.key, e.shiftKey, el.offsetHeight + trayAt(), room());
    if (next == null) return;
    e.preventDefault();
    e.stopPropagation();
    saveH(next);
  });
  window.addEventListener('resize', () => { if (dock.tab) applyH(); });
}
