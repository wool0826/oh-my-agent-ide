// The tray of decisions over a composer (T-0254): a popup of its own just above the composer, over the end of the
// conversation (T-0330). It slides up when a card comes and back down once the last one is answered. The phases are in
// shared/decisionTray.ts; the motion is the CSS of .dtray (grid rows 0fr -> 1fr from its bottom edge), off under
// prefers-reduced-motion.
import { TRAY_MIN, trayDrag, trayGap, trayKey, trayMax, traySizeOf, trayPhase, type TrayPhase, type TraySize } from '../../shared/decisionTray';
import { endTop, following } from '../../shared/trayRoom';
import { esc, scrollQuietly, sym, t, threadView } from './core';

const phases = new WeakMap<HTMLElement, TrayPhase>();
const timers = new WeakMap<HTMLElement, number>();
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Folding ends here: the tray is emptied and leaves the layout. */
function close(el: HTMLElement) {
  if (phases.get(el) !== 'closing') return;
  phases.set(el, trayPhase('closing', 'end'));
  window.clearTimeout(timers.get(el));
  el.hidden = true;
  el.classList.remove('open');
  el.firstElementChild!.innerHTML = '';
}

/**
 * Shows the tray with what `draw` puts in its inner box, or folds it when `on` is false (the cards it had stay while
 * it folds). `el` is the .dtray; its first child holds the content.
 */
export function setTray(el: HTMLElement, on: boolean, draw: (box: HTMLElement) => void) {
  const was = phases.get(el) ?? 'closed';
  const now = trayPhase(was, on ? 'items' : 'empty');
  phases.set(el, now);
  if (now === 'open') {
    window.clearTimeout(timers.get(el));
    draw(el.firstElementChild as HTMLElement);
    el.removeAttribute('inert');
    fitTray(el);
    if (was === 'open') return;
    el.hidden = false;
    // From its folded height: the layout takes it in at 0fr first, so the rows grow.
    void getComputedStyle(el).gridTemplateRows;
    el.classList.add('open');
    // A sized card is fitted now as well, not only by the observer: that one waits for a frame, which a window not on
    // screen may not draw. An unsized tray is left to grow untouched.
    if (el.classList.contains('sized')) fitTray(el);
    return;
  }
  if (now !== 'closing' || was === 'closing') return;
  el.setAttribute('inert', '');
  el.classList.remove('open');
  // Nothing moves when motion is off or the tray is not on screen: it closes at once.
  if (still() || !el.offsetParent) { close(el); return; }
  el.addEventListener('transitionend', function end(e) {
    // Its rows, not the margin that moves with them and may end a moment sooner.
    if (e.target !== el || e.propertyName !== 'grid-template-rows') return;
    el.removeEventListener('transitionend', end);
    close(el);
  });
  // A transition that never runs (the view hidden meanwhile) still ends the fold.
  timers.set(el, window.setTimeout(() => close(el), 1000));
}

/* The tray's height (T-0258, option A): a handle on its top edge is dragged, stepped with the arrow keys or Home and
   End, folded with Enter and set back to the height of its cards with a double-click. One size for both composers,
   kept in this window's storage; the rules are in shared/decisionTray.ts. */
const SIZE_KEY = 'oma.traySize';
let size: TraySize = (() => { try { return traySizeOf(JSON.parse(localStorage.getItem(SIZE_KEY) ?? 'null')); } catch { return traySizeOf(null); } })();

function keep() {
  try { localStorage.setItem(SIZE_KEY, JSON.stringify(size)); } catch { /* not kept */ }
}

/** The handle and the fold button a tray's head carries. */
export function trayGrabHtml() {
  const label = esc(t('dtray.size'));
  return `<div class="dtray-grab" role="separator" aria-orientation="horizontal" tabindex="0" aria-label="${label}" data-tip="${label}" data-rz></div>`;
}
export function trayFoldHtml() {
  return `<button type="button" class="btn btn-icon btn-sm btn-ghost dtray-fold" data-tray-fold>${sym('s-chev')}</button>`;
}

/** The highest this tray may be: its column less the room kept for the conversation and the composer under it. */
function maxOf(el: HTMLElement) {
  const form = el.parentElement!;
  const col = form.parentElement!;
  return trayMax(col.clientHeight - form.offsetHeight);
}

/**
 * Puts the size on the tray: its height, fold, the handle's values and the fold button. A sized card spreads what is
 * left of the height over its gaps and then grows to it, its buttons at the foot; one taller than the height scrolls.
 */
export function fitTray(el: HTMLElement) {
  const max = maxOf(el);
  const sized = size.h != null && !size.fold;
  const h = Math.min(max, size.h ?? max);
  el.classList.toggle('sized', sized);
  el.classList.toggle('fold', size.fold);
  if (sized) el.style.setProperty('--tray-h', `${h}px`); else el.style.removeProperty('--tray-h');
  const grab = el.querySelector<HTMLElement>('[data-rz]');
  if (grab) {
    grab.setAttribute('aria-valuemin', String(TRAY_MIN));
    grab.setAttribute('aria-valuemax', String(max));
    grab.setAttribute('aria-valuenow', String(Math.max(TRAY_MIN, Math.round(sized ? h : size.h ?? el.offsetHeight))));
    grab.setAttribute('aria-expanded', String(!size.fold));
  }
  const fold = el.querySelector<HTMLElement>('[data-tray-fold]');
  if (fold) {
    const label = esc(t(size.fold ? 'dtray.unfold' : 'dtray.fold'));
    fold.setAttribute('aria-expanded', String(!size.fold));
    fold.setAttribute('aria-label', label);
    fold.dataset.tip = label;
  }
  const box = el.querySelector<HTMLElement>('.dtray-box');
  if (!box) return;
  const cards = box.querySelectorAll<HTMLElement>('.dec');
  const card = box.querySelector<HTMLElement>('.dec.sel') ?? (cards.length === 1 ? cards[0] : null);
  for (const c of cards) { c.style.removeProperty('--g'); c.style.minHeight = ''; }
  // Measured only once it is laid out; while it grows or is sized again the observer in initTraySize fits it again.
  if (!sized || !card || !el.classList.contains('open')) return;
  const inner = box.firstElementChild as HTMLElement | null;
  if (!inner) return;
  const cs = getComputedStyle(box);
  const room = () => box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - inner.offsetHeight;
  const parts = [...card.children].filter((c) => (c as HTMLElement).offsetParent !== null).length;
  const base = parseFloat(getComputedStyle(card).rowGap) || 0;
  card.style.setProperty('--g', `${trayGap(room(), parts - 1, base)}px`);
  const left = room();
  if (left > 0) card.style.minHeight = `${card.offsetHeight + left}px`;
}

function setSize(s: TraySize) {
  size = s;
  keep();
  for (const tr of document.querySelectorAll<HTMLElement>('.dtray:not([hidden])')) fitTray(tr);
}

/** The handle's pointer, keys and double-click, and the fold button, for every tray (their heads are drawn again often). */
export function initTraySize() {
  document.addEventListener('pointerdown', (e) => {
    const grab = (e.target as HTMLElement).closest<HTMLElement>('.dtray [data-rz]');
    if (!grab || e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    // The keys go on from where the pointer left it.
    grab.focus({ preventScroll: true });
    const el = grab.closest<HTMLElement>('.dtray')!;
    const y0 = e.clientY;
    const h0 = el.querySelector<HTMLElement>('.dtray-in')!.offsetHeight;
    let moved = false;
    el.classList.add('drag');
    document.documentElement.classList.add('tray-drag');
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!moved && Math.abs(ev.clientY - y0) <= 2) return;
      moved = true;
      setSize(trayDrag(h0 + (y0 - ev.clientY), maxOf(el)));
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      el.classList.remove('drag');
      document.documentElement.classList.remove('tray-drag');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  });
  document.addEventListener('dblclick', (e) => {
    const grab = (e.target as HTMLElement).closest<HTMLElement>('.dtray [data-rz]');
    if (grab) setSize({ h: null, fold: false });
  });
  document.addEventListener('keydown', (e) => {
    const grab = (e.target as HTMLElement).closest?.<HTMLElement>('.dtray [data-rz]');
    if (!grab || e.ctrlKey || e.metaKey || e.altKey) return;
    const el = grab.closest<HTMLElement>('.dtray')!;
    const s = trayKey(size, e.key, el.querySelector<HTMLElement>('.dtray-in')!.offsetHeight, maxOf(el));
    if (!s) return;
    e.preventDefault();
    e.stopPropagation();
    setSize(s);
  }, true);
  document.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.dtray [data-tray-fold]');
    if (b) setSize({ h: size.h, fold: !size.fold });
  });
  // The tray growing, folding or moving to a new height, and its column changing (the window, a sidebar's width): a
  // sized card fits again, under a cap that moved with them. Fitting changes neither size, so it does not run again.
  const sizes = new ResizeObserver(() => { for (const tr of document.querySelectorAll<HTMLElement>('.dtray:not([hidden])')) fitTray(tr); });
  for (const tr of document.querySelectorAll<HTMLElement>('.dtray')) {
    sizes.observe(tr.firstElementChild!);
    sizes.observe(tr.parentElement!.parentElement!);
  }
}

/* The tray is a popup over the end of its thread (T-0330, replacing decisions 360 and 375): it is out of the
   composer's flow, so the composer keeps its height, and the thread keeps no room for it and is never scrolled for it
   as it comes, grows or goes. It is folded to read what it covers: only then the thread keeps room for its head
   (--tray-room), and a thread at its end comes up so its last message is above the head. */

/** How far the tray reaches above the composer: its box and the gap under it; nothing while it is closed. */
function trayHeight(form: HTMLElement, tray: HTMLElement | null) {
  if (!tray || tray.hidden || !tray.offsetHeight) return 0;
  return Math.max(0, form.getBoundingClientRect().top - tray.getBoundingClientRect().top);
}

/**
 * Keeps the sizes on `form`'s column: --composer-h is the composer's height (the thread's room under its last
 * message), --tray-at how far the tray reaches above it (what a dock or a diff gives it, styles.css) and --tray-room
 * the room the thread keeps for a folded tray's head.
 */
export function floatTray(form: HTMLElement) {
  const host = form.parentElement!;
  const thread = host.querySelector<HTMLElement>('.thread');
  const tray = form.querySelector<HTMLElement>(':scope > .dtray');
  let composer = '';
  let at = 0;
  let room = 0;
  const sizes = new ResizeObserver(() => {
    const was = at;
    at = Math.round(trayHeight(form, tray));
    host.style.setProperty('--tray-at', `${at}px`);
    const r = at && tray!.classList.contains('fold') ? at : 0;
    const h = `${Math.round(form.offsetHeight)}px`;
    if (r === room && h === composer) return;
    const follow = !!thread && following(threadView(thread));
    // Folded from its full height (not opened folded, which moves nothing): a following thread shows its last message
    // above the head. Opened again or gone, the room goes; the composer's own height keeps a following thread at its end.
    // The fold is read from the height drop in one frame: folding drops `.sized` and has no height transition.
    const fold = r > room && was > r;
    const grew = h !== composer;
    room = r;
    composer = h;
    host.style.setProperty('--tray-room', `${r}px`);
    host.style.setProperty('--composer-h', h);
    if (thread && follow && (fold || grew)) scrollQuietly(thread, endTop(thread));
  });
  sizes.observe(form);
  if (tray) sizes.observe(tray);
}
