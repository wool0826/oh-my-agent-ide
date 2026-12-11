// A small colour picker (T-0244): saturation and brightness, hue and opacity, a hex field and a reset, in a popover
// under the swatch that opened it. Its gradients are worked out here, so styles.css keeps to tokens.
import { fromHsva, isHex, toHsva, type Hsva } from '../../shared/contrast';
import { esc, sym, t } from './core';

interface Picker {
  el: HTMLElement;
  anchor: HTMLElement;
  c: Hsva;
  change: (hex: string) => void;
  reset: () => string;
}

let cur: Picker | null = null;
let frame = 0;

const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
const CHECKS = 'repeating-conic-gradient(#8a8a8a 0 25%, #f2f2f2 0 50%) 0 0 / 8px 8px';
const HUES = 'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)';

export const colorPickOpen = () => !!cur;

export function closeColorPick() {
  if (!cur) return;
  cur.el.remove();
  cur = null;
  cancelAnimationFrame(frame);
  window.removeEventListener('resize', closeColorPick);
  document.removeEventListener('pointerdown', outside, true);
  window.removeEventListener('keydown', onKey, true);
}

function outside(e: Event) {
  if (cur && !cur.el.contains(e.target as Node)) closeColorPick();
}

function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !cur) return;
  e.stopPropagation();
  e.preventDefault();
  const a = cur.anchor;
  closeColorPick();
  // A colour picked drew the swatch again: the focus goes to the one that took its place.
  const again = () => document.querySelector<HTMLElement>(`[data-te="${CSS.escape(a.dataset.te ?? '')}"][data-tok="${CSS.escape(a.dataset.tok ?? '')}"]`);
  (a.isConnected ? a : again())?.focus();
}

/** Draws the knobs, gradients and field for the colour now. */
function paint(sendHex = true) {
  if (!cur) return;
  const { el, c } = cur;
  const hex = fromHsva(c);
  const solid = fromHsva({ ...c, a: 1 });
  const sv = el.querySelector<HTMLElement>('[data-cp="sv"]')!;
  sv.style.background = `linear-gradient(to top, #000, rgba(0, 0, 0, 0)), linear-gradient(to right, #fff, rgba(255, 255, 255, 0)), ${fromHsva({ h: c.h, s: 1, v: 1, a: 1 })}`;
  sv.setAttribute('aria-valuetext', `${Math.round(c.s * 100)}%, ${Math.round(c.v * 100)}%`);
  (sv.firstElementChild as HTMLElement).style.cssText = `left:${c.s * 100}%;top:${(1 - c.v) * 100}%;background:${solid}`;
  const hue = el.querySelector<HTMLElement>('[data-cp="h"]')!;
  hue.style.background = HUES;
  hue.setAttribute('aria-valuenow', String(Math.round(c.h)));
  (hue.firstElementChild as HTMLElement).style.left = `${(c.h / 360) * 100}%`;
  const alpha = el.querySelector<HTMLElement>('[data-cp="a"]')!;
  alpha.style.background = `linear-gradient(to right, ${fromHsva({ ...c, a: 0 })}, ${solid}), ${CHECKS}`;
  alpha.setAttribute('aria-valuenow', String(Math.round(c.a * 100)));
  (alpha.firstElementChild as HTMLElement).style.left = `${c.a * 100}%`;
  el.querySelector<HTMLElement>('.cp-a')!.textContent = `${Math.round(c.a * 100)}%`;
  el.querySelector<HTMLElement>('.cp-cur')!.style.background = `linear-gradient(${hex}, ${hex}), ${CHECKS}`;
  const field = el.querySelector<HTMLInputElement>('.cp-hex')!;
  if (document.activeElement !== field) field.value = hex;
  field.classList.remove('bad');
  if (!sendHex) return;
  // Pointer moves come faster than the editor redraws: one change a frame.
  cancelAnimationFrame(frame);
  const p = cur;
  frame = requestAnimationFrame(() => { if (cur === p) p.change(fromHsva(p.c)); });
}

/** The colour at the pointer on one of the three areas. */
function moveTo(area: string, e: PointerEvent, box: HTMLElement) {
  if (!cur) return;
  const r = box.getBoundingClientRect();
  const x = clamp((e.clientX - r.left) / r.width), y = clamp((e.clientY - r.top) / r.height);
  if (area === 'sv') { cur.c.s = x; cur.c.v = 1 - y; } else if (area === 'h') cur.c.h = x * 360; else cur.c.a = Math.round(x * 100) / 100;
  paint();
}

function nudge(area: string, e: KeyboardEvent) {
  if (!cur) return false;
  const big = e.shiftKey ? 10 : 1;
  const dx = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  const dy = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
  const c = cur.c;
  if (area === 'sv') {
    if (!dx && !dy) return false;
    c.s = clamp(c.s + (dx * big) / 100);
    c.v = clamp(c.v + (dy * big) / 100);
  } else {
    const d = dx || dy;
    const ends = e.key === 'Home' ? -1 : e.key === 'End' ? 1 : 0;
    if (!d && !ends) return false;
    if (area === 'h') c.h = ends ? (ends < 0 ? 0 : 360) : clamp(c.h + d * big, 0, 360);
    else c.a = ends ? (ends < 0 ? 0 : 1) : clamp(Math.round(c.a * 100 + d * big) / 100);
  }
  paint();
  return true;
}

/** Opens the picker for `token` under `anchor`; `change` hears each new colour, `reset` gives back the value without the edit. */
export function openColorPick(anchor: HTMLElement, token: string, value: string, change: (hex: string) => void, reset: () => string) {
  closeColorPick();
  const el = document.createElement('div');
  el.className = 'cpick';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', t('theme.pickColor', { token: `--${token}` }));
  const slider = (area: string, label: string, max: number) => `<div class="cp-bar" role="slider" tabindex="0" data-cp="${area}" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="${max}"><i class="cp-knob"></i></div>`;
  el.innerHTML = `<header class="cp-hd"><b>--${esc(token)}</b><span class="gap"></span><button type="button" class="ubtn" data-cp="reset" aria-label="${esc(t('theme.resetColor'))}" data-tip="${esc(t('theme.resetColor'))}">${sym('s-undo')}</button></header>
    <div class="cp-sv" role="slider" tabindex="0" data-cp="sv" aria-label="${esc(t('theme.sv'))}"><i class="cp-knob"></i></div>
    ${slider('h', t('theme.hue'), 360)}${slider('a', t('theme.alpha'), 100)}
    <div class="cp-row"><i class="cp-cur"></i><input class="inp mono cp-hex" spellcheck="false" autocomplete="off" aria-label="${esc(t('theme.hex'))}"><output class="cp-a"></output></div>`;
  document.body.appendChild(el);
  cur = { el, anchor, c: toHsva(value), change, reset };
  paint(false);

  const r = anchor.getBoundingClientRect();
  const below = innerHeight - r.bottom - 8 >= el.offsetHeight;
  el.style.top = `${below ? r.bottom + 6 : Math.max(8, r.top - el.offsetHeight - 6)}px`;
  el.style.left = `${clamp(r.left, 8, innerWidth - el.offsetWidth - 8)}px`;

  el.addEventListener('pointerdown', (e) => {
    const box = (e.target as HTMLElement).closest<HTMLElement>('.cp-sv, .cp-bar');
    if (!box) return;
    e.preventDefault();
    box.focus();
    box.setPointerCapture(e.pointerId);
    moveTo(box.dataset.cp!, e, box);
    const move = (m: PointerEvent) => moveTo(box.dataset.cp!, m, box);
    const up = () => { box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up); box.removeEventListener('lostpointercapture', up); };
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerup', up);
    box.addEventListener('lostpointercapture', up);
  });
  el.addEventListener('keydown', (e) => {
    const box = (e.target as HTMLElement).closest<HTMLElement>('.cp-sv, .cp-bar');
    if (box && nudge(box.dataset.cp!, e)) e.preventDefault();
  });
  const field = el.querySelector<HTMLInputElement>('.cp-hex')!;
  const typed = () => {
    const v = field.value.trim();
    const hex = v.startsWith('#') ? v : `#${v}`;
    if (!isHex(hex)) { field.classList.add('bad'); return; }
    cur!.c = toHsva(hex);
    paint();
  };
  field.addEventListener('change', typed);
  field.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); typed(); } });
  el.querySelector('[data-cp="reset"]')!.addEventListener('click', () => {
    if (!cur) return;
    cancelAnimationFrame(frame);
    cur.c = toHsva(cur.reset());
    paint(false);
  });
  document.addEventListener('pointerdown', outside, true);
  // A scroll that moves the swatch, or a resize, closes it too (the popups' shared rule).
  // A resize leaves it at a place its swatch has left. Not a scroll: the editor redraws on a pick and puts its scroll back.
  window.addEventListener('resize', closeColorPick);
  window.addEventListener('keydown', onKey, true);
  el.querySelector<HTMLElement>('.cp-sv')!.focus();
}
