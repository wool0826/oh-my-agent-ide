/**
 * One tooltip for the whole app, in place of the native `title`.
 *   data-tip="text"       the hint. Not shown when it only repeats the control's visible text.
 *   data-tip-key="Ctrl+B" a shortcut, drawn as a key after the text.
 *   data-tip-clip         show the hint only while the control, or a part of it, is cut.
 *   data-tip-kind="code"  what the hint is when its text cannot tell: "code" (a command) or "warn" (an error).
 *                         A file path and a web address are found from the text.
 *   data-tip-card="key"   a card instead of a line: the HTML an addTipCards maker gives for the key, beside the sidebar.
 * Text the layout cuts with an ellipsis needs no attribute: resting on it shows it in full.
 */
import { TIP_EDGE, TIP_GAP, cardPlace, tipAriaKey, tipBreaks, tipDescribes, tipJoin, tipKeys, tipKind, tipLeave, tipMeta, tipPlace, tipRepeats, tipSplit, tipWait } from '../../shared/tip';

const OWNER = '[data-tip], [data-tip-card]';
/** A press is followed by a redraw that puts a new element under the pointer; that is not a new hover. */
const AFTER_PRESS = 700;
/** A focused control says the cut text inside it, unless it is a whole list. */
const DEEP_MAX = 40;

interface Hit { at: HTMLElement; text: string; again: () => string; card?: string; own?: string }

/** The cards' HTML by key, read again while one shows so it follows its row. */
const cardMakers: ((key: string) => string)[] = [];
const cardOf = (key: string) => { for (const fn of cardMakers) { const html = fn(key); if (html) return html; } return ''; };

/** One more maker of cards: each answers for its own keys and gives '' for the rest. */
export function addTipCards(fn: (key: string) => string) {
  cardMakers.push(fn);
}

let el: HTMLElement | null = null;
let owner: HTMLElement | null = null;
let said = '';
/** The control the tip describes to assistive tech (aria-describedby), while it does. */
let described: HTMLElement | null = null;
/** Shown for the keyboard: it stays while its control has the focus, wherever the pointer goes. */
let byFocus = false;
let showTimer = 0;
let hideTimer = 0;
let goneTimer = 0;
let watch = 0;
// Nothing was hidden or pressed yet: the page's first moments are not "right after" either.
let hiddenAt = -Infinity;
let pressedAt = -Infinity;

const clipped = (x: HTMLElement) => x.scrollWidth > x.clientWidth + 1 || x.scrollHeight > x.clientHeight + 1;
const shown = (x: HTMLElement) => (x.innerText ?? x.textContent ?? '').trim();

/** The layout cuts this element's text (one line with an ellipsis, or a clamp) and it does not fit now. */
function isCut(x: HTMLElement): boolean {
  const cs = getComputedStyle(x);
  if (cs.textOverflow !== 'ellipsis' && cs.getPropertyValue('-webkit-line-clamp') === 'none') return false;
  return cs.overflowX !== 'visible' && clipped(x);
}

/** What the control's own hint says now, or nothing. */
function textOf(x: HTMLElement): string {
  if (x.dataset.tipCard) return cardOf(x.dataset.tipCard);
  const own = x.dataset.tip ?? '';
  if (!own) return '';
  if ('tipClip' in x.dataset) return clipped(x) || ([...x.children] as HTMLElement[]).some(clipped) ? own : '';
  return tipRepeats(own, shown(x)) ? '' : own;
}

/** The nearest control around the element that has a hint to show. */
function ownerOf(from: HTMLElement): HTMLElement | null {
  let x = from.closest<HTMLElement>(OWNER);
  while (x && !textOf(x)) x = x.parentElement?.closest<HTMLElement>(OWNER) ?? null;
  return x;
}

/** Cut text at the pointer: the element under it or one close around it. */
function cutAt(from: HTMLElement): HTMLElement[] {
  let x: HTMLElement | null = from;
  for (let i = 0; x && i < 3; i++, x = x.parentElement) if (isCut(x)) return [x];
  return [];
}

/** Cut text inside a focused control. */
function cutIn(from: HTMLElement): HTMLElement[] {
  if (isCut(from)) return [from];
  const all = from.querySelectorAll<HTMLElement>('*');
  return all.length > DEEP_MAX ? [] : [...all].filter(isCut);
}

function read(from: HTMLElement, deep: boolean): Hit | null {
  if (el?.contains(from)) return null;
  const at = ownerOf(from);
  // A card says the whole of its row: the row's cut text is in it already.
  const card = at?.dataset.tipCard;
  if (at && card) return { at, text: textOf(at), card, again: () => cardOf(card) };
  const cut = (deep ? cutIn(from) : cutAt(from)).filter((x) => x !== at);
  // A focused card has no hint of its own, but the exact time on its relative one is worth saying.
  const time = deep && !at ? from.querySelector<HTMLElement>('time[data-tip]')?.dataset.tip ?? '' : '';
  const own = at ? textOf(at) : time;
  const text = tipJoin(cut.map(shown), own);
  const anchor = at ?? (deep ? from : cut[0]);
  return text && anchor ? { at: anchor, text, own, again: () => read(from, deep)?.text ?? '' } : null;
}

function place(at: HTMLElement) {
  if (!el) return;
  if (at.dataset.tipCard) {
    // Beside the sidebar, not over it: the row's left edge to the sidebar's right one. In the right sidebar (a
    // Files tab tile) the whole sidebar is stepped over, so the card covers no other tile.
    const r = at.getBoundingClientRect();
    const ins = at.closest('#chat-ins')?.getBoundingClientRect();
    const left = ins ? ins.left : r.left;
    const right = ins?.right ?? at.closest('nav')?.getBoundingClientRect().right ?? r.right;
    const c = cardPlace({ left, top: r.top, width: Math.max(r.width, right - left), height: r.height }, el.offsetWidth, el.offsetHeight, window.innerWidth, window.innerHeight, TIP_GAP, TIP_EDGE);
    el.style.left = `${c.left}px`;
    el.style.top = `${c.top}px`;
    el.dataset.side = c.side;
    return;
  }
  const p = tipPlace(at.getBoundingClientRect(), el.offsetWidth, el.offsetHeight, window.innerWidth, window.innerHeight, !!at.closest('.toolbar, .pp-hd'), TIP_GAP, TIP_EDGE);
  el.style.left = `${p.left}px`;
  el.style.top = `${p.top}px`;
  el.dataset.side = p.below ? 'below' : 'above';
}

function show(hit: Hit, focus = false) {
  if (!el || !hit.at.isConnected) return;
  clearTimeout(showTimer);
  clearTimeout(hideTimer);
  clearTimeout(goneTimer);
  // The same card again (its row was drawn anew): it stays put, without fading in again.
  const again = !!hit.card && owner?.dataset.tipCard === hit.card && el.classList.contains('on');
  release();
  owner = hit.at;
  said = hit.text;
  byFocus = focus;
  el.classList.toggle('card', !!hit.card);
  if (hit.card) {
    el.innerHTML = hit.text;
    el.hidden = false;
    place(hit.at);
    delete el.dataset.kind;
    if (!again) hovIn(el);
    // The card describes the row's own button (the rail button is its own owner), which takes the focus.
    const own = hit.at.matches('button, .ftile, .tref[tabindex]') ? hit.at : hit.at.querySelector<HTMLElement>('button');
    if (own && !own.hasAttribute('aria-describedby')) { own.setAttribute('aria-describedby', 'tip'); described = own; }
    const key = hit.card;
    watch = window.setInterval(() => follow(key), 250);
    return;
  }
  draw(hit);
  el.hidden = false;
  el.classList.remove('on');
  place(hit.at);
  hovIn(el);
  // Cut text is in the page in full already; only a hint of its own describes the control.
  if (hit.at.dataset.tip === hit.text && tipDescribes(hit.text, hit.at.getAttribute('aria-label'), hit.at.textContent ?? '') && !hit.at.hasAttribute('aria-describedby')) {
    hit.at.setAttribute('aria-describedby', 'tip');
    described = hit.at;
  }
  // The control can go away or change under the tip without any event on it.
  watch = window.setInterval(() => { if (!owner?.isConnected || hit.again() !== said) hideTip(); }, 250);
}

const ICON = (id: string) => `<svg class="sym" aria-hidden="true"><use href="#${id}"/></svg>`;

/** Text that may break after each separator only. */
function broken(into: HTMLElement, text: string) {
  for (const part of tipBreaks(text)) into.append(part, document.createElement('wbr'));
}

/**
 * A line's content by what it is: words; a path as its file name over its folder; a web address as its host and
 * the rest; cut text over the control's own hint; an error after its icon; a shortcut as one cap for each key.
 */
function draw(hit: Hit) {
  if (!el) return;
  const { body, meta } = tipMeta(hit.text, hit.own ?? '');
  const told = hit.at.dataset.tip === hit.text ? hit.at.dataset.tipKind : undefined;
  const kind = told ?? (meta ? 'text' : tipKind(body));
  const col = document.createElement('div');
  col.className = 'tip-c';
  const main = document.createElement('span');
  if (kind === 'path' || kind === 'url') {
    const { head, rest } = tipSplit(body, kind);
    const strong = document.createElement('b');
    const dim = document.createElement('i');
    if (kind === 'path') {
      strong.insertAdjacentHTML('afterbegin', ICON(/\.[a-z0-9]{1,8}$/i.test(head) ? 's-doc' : 's-folder'));
      strong.append(head);
      broken(dim, rest);
      main.append(strong);
      if (rest) main.append(dim);
    } else {
      dim.textContent = head;
      broken(strong, rest);
      main.append(dim, strong);
    }
  } else main.textContent = body;
  col.append(main);
  if (meta) {
    const m = document.createElement('small');
    m.textContent = meta;
    col.append(m);
  }
  el.dataset.kind = kind;
  el.replaceChildren(col);
  if (kind === 'warn') el.insertAdjacentHTML('afterbegin', ICON('s-alert'));
  const key = hit.at.dataset.tipKey;
  if (key) {
    const k = document.createElement('kbd');
    k.dataset.key = key;
    for (const one of tipKeys(key)) {
      const cap = document.createElement('b');
      cap.textContent = one;
      k.append(cap);
    }
    el.append(k);
  }
}

/** Bring a hover popup in with the shared motion (`.on`); it must be in the page and placed already. */
export function hovIn(x: HTMLElement) {
  x.classList.remove('on');
  void x.offsetWidth;
  x.classList.add('on');
}

/** Take a hover popup out with the shared motion, then do `gone` (hide or remove it). The timer's id comes back. */
export function hovOut(x: HTMLElement, gone: () => void): number {
  x.classList.remove('on');
  return window.setTimeout(gone, 150);
}

/** A card's row is drawn anew on every change: the card moves to the new one and says what it says now. */
function follow(key: string) {
  if (!el || !owner) return;
  if (!owner.isConnected) {
    const next = document.querySelector<HTMLElement>(`[data-tip-card="${CSS.escape(key)}"]`);
    if (!next) { hideTip(); return; }
    owner = next;
  }
  const html = cardOf(key);
  if (!html) { hideTip(); return; }
  if (html !== said) { said = html; el.innerHTML = html; }
  place(owner);
}

/** Say a control's hint again now that it changed, when its tip is showing or the control is under the pointer or focused. */
export function retip(x: HTMLElement) {
  if (!el) return;
  const focused = x.matches(':focus-visible');
  if (owner !== x && !x.matches(':hover') && !focused) return;
  const hit = read(x, false);
  if (hit) show(hit, focused); else if (owner === x) hideTip();
}

/** Give the control back as it was. */
function release() {
  clearInterval(watch);
  described?.removeAttribute('aria-describedby');
  described = null;
  owner = null;
  said = '';
}

/** Take the tooltip away now. */
export function hideTip() {
  clearTimeout(showTimer);
  clearTimeout(hideTimer);
  if (!el || !owner) return;
  release();
  hiddenAt = performance.now();
  const node = el;
  goneTimer = hovOut(node, () => { node.hidden = true; });
}

/** The pointer is often on an icon's SVG: the element that counts is the HTML one around it. */
function htmlOf(target: EventTarget | null): HTMLElement | null {
  let x = target instanceof Element ? target : null;
  while (x && !(x instanceof HTMLElement)) x = x.parentElement;
  return x;
}

function hover(from: EventTarget | null) {
  const target = htmlOf(from);
  if (!target) { leave(); return; }
  // On the tooltip itself: it stays.
  if (el?.contains(target)) { clearTimeout(hideTimer); return; }
  const hit = read(target, false);
  if (!hit) { leave(); return; }
  clearTimeout(hideTimer);
  clearTimeout(showTimer);
  if (hit.at === owner && hit.text === said) return;
  const now = performance.now();
  const wait = tipWait(false, now, owner ? now : hiddenAt);
  if (!wait) { show(hit); return; }
  showTimer = window.setTimeout(() => {
    // Still there, and still with something to say.
    const fresh = target.isConnected && target.matches(':hover') ? read(target, false) : null;
    if (fresh) show(fresh);
  }, wait);
}

/** The pointer left: a short grace lets it cross the gap onto the tooltip. */
function leave() {
  clearTimeout(showTimer);
  if (!owner || (byFocus && owner.matches(':focus, :focus-within'))) return;
  clearTimeout(hideTimer);
  hideTimer = window.setTimeout(hideTip, tipLeave(false));
}

/** Set or clear a control's hint (and its shortcut) from code. */
export function setTip(x: HTMLElement, text: string, key = '') {
  if (text) x.dataset.tip = text; else delete x.dataset.tip;
  if (key) x.dataset.tipKey = key; else delete x.dataset.tipKey;
  // The key is drawn, not written in the name: a screen reader gets it here.
  if (key) x.setAttribute('aria-keyshortcuts', tipAriaKey(key)); else x.removeAttribute('aria-keyshortcuts');
}

let quiet = false;
/** Moves the focus without the hint of what gets it: a dialog that opens has not been asked what its first button does. */
export function quietly(focus: () => void) {
  quiet = true;
  try { focus(); } finally { quiet = false; }
}

export function initTip() {
  el = document.getElementById('tip');
  if (!el) return;
  document.addEventListener('mouseover', (e) => { if (performance.now() - pressedAt >= AFTER_PRESS) hover(e.target); });
  document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) leave(); });
  // The keyboard gets the hint at once; a click's focus is not a request for it.
  document.addEventListener('focusin', (e) => {
    const x = htmlOf(e.target);
    if (!x || quiet || performance.now() - pressedAt < 100 || !x.matches(':focus-visible')) return;
    const hit = read(x, true);
    if (hit) show(hit, true);
  });
  document.addEventListener('focusout', (e) => { if (owner && e.target instanceof Node && (owner.contains(e.target) || e.target.contains(owner))) hideTip(); });
  document.addEventListener('pointerdown', (e) => { if (el?.contains(e.target as Node)) return; pressedAt = performance.now(); hideTip(); }, true);
  // A key means the user has moved on; a modifier alone is only the start of one.
  document.addEventListener('keydown', (e) => { if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) hideTip(); }, true);
  document.addEventListener('scroll', (e) => { if (owner && e.target instanceof Node && e.target.contains(owner)) hideTip(); }, true);
  window.addEventListener('blur', hideTip);
  window.addEventListener('resize', hideTip);
}
