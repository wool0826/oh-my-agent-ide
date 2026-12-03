// Rows of attachments that scroll sideways (T-0241): the composer's chips, a sent message's images and its files.
// The ends fade where more items are past them, and ‹ › buttons show there on hover. A mouse wheel moves the
// composer's row, a touchpad's sideways swipe or Shift+wheel scrolls any row natively, Tab and the arrow keys bring
// the focused item into sight.
//
// The ends are the attributes `data-l` and `data-r`, not classes: the body's MutationObserver watches classes.

import { arrowItem, stepLeft, stripEdges, wheelLeft, type Track } from '../../shared/hstrip';
import { esc, sym, t } from './core';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const box = (el: HTMLElement): Track => ({ left: el.scrollLeft, view: el.clientWidth, full: el.scrollWidth });

/**
 * `items` in one row that scrolls sideways. `cls` and `attrs` go on the row itself (the element whose children are
 * the items). The buttons are for the mouse; the keyboard reaches every item by Tab and the arrow keys.
 */
export function strip(items: string, cls = '', attrs = '') {
  const btn = (dir: -1 | 1) => {
    const label = t(dir < 0 ? 'strip.prev' : 'strip.next');
    // data-tip is the app's tooltip, in place of a native title.
    return `<button type="button" class="hs-b" data-action="hs-step" data-dir="${dir}" tabindex="-1" aria-label="${esc(label)}" data-tip="${esc(label)}">${sym('s-chev')}</button>`;
  };
  return `<div class="hs"><div class="hs-track${cls ? ` ${cls}` : ''}"${attrs ? ` ${attrs}` : ''}>${items}</div>${btn(-1)}${btn(1)}</div>`;
}

/** Marks which ends of a row have more past them. */
export function syncStrip(track: HTMLElement) {
  const hs = track.parentElement;
  if (!hs) return;
  const { l, r } = stripEdges(box(track));
  hs.toggleAttribute('data-l', l);
  hs.toggleAttribute('data-r', r);
}

const watched = new WeakSet<Element>();
const sizes = new ResizeObserver((entries) => { for (const e of entries) syncStrip(e.target as HTMLElement); });

/** Follows every row not followed yet, measured at once. Called once a frame at most, from glideAll. */
export function stripAll() {
  document.querySelectorAll<HTMLElement>('.hs-track').forEach((el) => {
    if (watched.has(el)) return;
    watched.add(el);
    sizes.observe(el);
    syncStrip(el);
  });
}

/** A ‹ or › button: the row moves by most of its width. */
export function stepStrip(btn: HTMLElement) {
  const track = btn.parentElement?.querySelector<HTMLElement>(':scope > .hs-track');
  if (!track) return;
  track.scrollTo({ left: stepLeft(box(track), Number(btn.dataset.dir) < 0 ? -1 : 1), behavior: still() ? 'auto' : 'smooth' });
}

/** The control of an item the focus lands on: a set's thumbnail before its switches, else its first control. */
const stop = (item: Element) => (item.matches('a[tabindex], button') ? item : item.querySelector('button.shot') ?? item.querySelector('a[tabindex], button:not([tabindex="-1"])')) as HTMLElement | null;

export function installStrips() {
  document.addEventListener('scroll', (e) => {
    const el = e.target;
    if (el instanceof HTMLElement && el.classList.contains('hs-track')) syncStrip(el);
  }, { capture: true, passive: true });
  // A mouse wheel over the composer's row moves the row until its end. A message's rows leave it to the thread, which
  // must keep scrolling under the pointer; Shift+wheel, a touchpad's sideways swipe and ‹ › move those.
  document.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.shiftKey) return;
    const track = (e.target as Element | null)?.closest?.<HTMLElement>('.hs-track[data-wheel]');
    if (!track) return;
    const to = wheelLeft(box(track), e.deltaX, e.deltaY);
    if (to === null) return;
    e.preventDefault();
    track.scrollLeft = to;
  }, { passive: false });
  // ← → Home End move the focus between a row's items; the browser scrolls the new one into sight.
  document.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const el = e.target as HTMLElement;
    const track = el.closest?.<HTMLElement>('.hs-track');
    // A switch above a set of shots keeps its own arrow keys.
    if (!track || el.matches('input, textarea, [contenteditable]') || el.closest('.seg')) return;
    const items = [...track.children].filter((c) => stop(c));
    const i = items.findIndex((c) => c.contains(el));
    const to = i < 0 ? null : arrowItem(i, items.length, e.key);
    if (to === null) return;
    e.preventDefault();
    stop(items[to])?.focus();
  });
}
