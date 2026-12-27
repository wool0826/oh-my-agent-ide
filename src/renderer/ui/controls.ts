// Controls built by hand: the popover list and the font picker.
/* eslint-disable @typescript-eslint/no-explicit-any -- queryLocalFonts is not in the DOM types yet. */
import { FONT_SUGGESTIONS, normalizeFontFamily } from '../../shared/font';
import type { Key } from '../../shared/i18n';
import { rovingIndex } from '../../shared/roving';
import { esc, markBad, sym, t } from './core';
import { setTip } from './tip';
import { MENU_SEP, anchoredPop, mrow } from './popup';
import { MENU_EDGE, POP_GAP } from '../../shared/menu';
import { previewFont } from './settings';

/** One entry of a popover list. `icon` goes before its words (the tick then goes after them); `group` starts a headed
 * group where it changes. `html` (an editor's badge) goes between the tick and the words. `sub` is cut where the row is
 * narrow, `tag` never is. */
export type Opt = { value: string; label: string; font?: string; sub?: string; tag?: string; tip?: string; icon?: string; html?: string; group?: string; sep?: boolean };

const list = anchoredPop({ name: 'list', kind: 'menu', closed: listClosed });
/** Hears the open list's item under the pointer or the focus. */
let hovers: ((v: string | null) => void) | null = null;
/** The open list and the control it hangs from. */
export const pop = { get el() { return list.el; }, get owner() { return list.owner; } };

/** Work that would redraw under an open list waits until it closes (then runs after the close is done). */
let afterPop: (() => void)[] = [];
export function whenPopClosed(fn: () => void) {
  if (pop.el) afterPop.push(fn); else fn();
}

function listClosed() {
  const later = afterPop;
  afterPop = [];
  if (later.length) queueMicrotask(() => { for (const fn of later) fn(); });
  const hover = hovers;
  hovers = null;
  hover?.(null);
}

export function closePop(focusOwner = false) {
  list.close(focusOwner);
}

export function placePop(el: HTMLElement, anchor: HTMLElement, minWidth: number) {
  const r = anchor.getBoundingClientRect();
  // Never under the menus' own least width (--pop-min-w), however short the owner or its rows.
  el.style.minWidth = `max(var(--pop-min-w), ${Math.max(minWidth, r.width)}px)`;
  // The room beside the owner: past the gap, and the edge kept free inside the window.
  const below = innerHeight - r.bottom - POP_GAP - MENU_EDGE;
  const want = Math.min(el.scrollHeight, 360);
  if (below < want && r.top > below) {
    const h = Math.min(want, r.top - POP_GAP - MENU_EDGE);
    el.style.maxHeight = `${h}px`;
    el.style.top = `${r.top - h - POP_GAP}px`;
  } else {
    el.style.maxHeight = `${Math.min(360, below)}px`;
    el.style.top = `${r.bottom + POP_GAP}px`;
  }
  el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8))}px`;
}

/** `hover` hears the item under the pointer or the focus, and null when the pointer leaves the list or it closes. */
export function openPop(owner: HTMLElement, items: Opt[], selected: string, onPick: (v: string) => void, minWidth = 160, focusList = true, hover?: (v: string | null) => void) {
  closePop();
  const el = document.createElement('div');
  el.className = 'menu pop';
  el.setAttribute('role', 'listbox');
  el.innerHTML = items.map((o, i) => {
    const head = o.group && o.group !== items[i - 1]?.group ? `${i ? MENU_SEP : ''}<span class="menu-h">${esc(o.group)}</span>` : o.sep && i ? MENU_SEP : '';
    return head + mrow({ label: o.label, icon: o.icon, badge: o.html, role: 'option', checked: o.value === selected, sub: o.sub, tag: o.tag && `<small class="mtag">${esc(o.tag)}</small>`, attrs: ` data-v="${esc(o.value)}"${o.tip ? ` data-tip="${esc(o.tip)}" data-tip-clip` : ''}${o.font ? ` style="font-family:&quot;${esc(o.font)}&quot;, var(--font)"` : ''}` });
  }).join('');
  list.open(el, () => owner, (e, o) => placePop(e, o, minWidth));
  el.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in a combobox input
  if (hover) {
    hovers = hover;
    const at = (e: Event) => { const v = (e.target as HTMLElement).closest<HTMLElement>('.menu-item')?.dataset.v; if (v !== undefined) hover(v); };
    el.addEventListener('mouseover', at);
    el.addEventListener('focusin', at);
    el.addEventListener('mouseleave', () => hover(null));
  }
  el.addEventListener('click', (e) => {
    const it = (e.target as HTMLElement).closest<HTMLElement>('.menu-item');
    if (!it) return;
    onPick(it.dataset.v!);
    closePop(owner.matches('.dd-btn, .uevery'));
  });
  const on = el.querySelector<HTMLElement>('.menu-item[aria-selected="true"]') ?? el.querySelector<HTMLElement>('.menu-item');
  on?.scrollIntoView({ block: 'nearest' });
  if (focusList) on?.focus();
}

/** Installed font families, read once from the OS. */
export let fontList: string[] | null = null;

export async function installedFonts(): Promise<string[]> {
  if (fontList) return fontList;
  try {
    const fonts: { family: string }[] = await (window as any).queryLocalFonts();
    fontList = [...new Set(fonts.map((f) => f.family))].sort((x, y) => x.localeCompare(y));
  } catch {
    fontList = FONT_SUGGESTIONS.filter((f) => document.fonts.check(`12px "${f}"`));
  }
  return fontList;
}

export async function openFontPicker(input: HTMLInputElement, focusList: boolean) {
  const all = await installedFonts();
  if (!input.isConnected) return;
  const q = input.value.split(',').pop()!.trim().toLowerCase();
  const exact = all.some((f) => f.toLowerCase() === q);
  const list = (q && !exact ? all.filter((f) => f.toLowerCase().includes(q)) : all).slice(0, 300);
  const items: Opt[] = [{ value: '', label: t('set.fontSystem') }, ...list.map((f) => ({ value: f, label: f, font: f }))];
  openPop(input, items, normalizeFontFamily(input.value), (v) => {
    input.value = v;
    markFont(input);
    previewFont();
  }, 260, focusList);
}

/** Outline the font field when a typed name is not installed. */
export function markFont(input: HTMLInputElement) {
  const names = input.value.split(',').map((x) => x.trim()).filter(Boolean);
  const bad = !!fontList && names.some((n) => !fontList!.some((f) => f.toLowerCase() === n.toLowerCase()));
  markBad(input, bad);
  setTip(input, bad ? t('set.fontMissing') : '');
}

/** Arrow keys, Home and End over a menu's rows (shared/roving.ts: round at the ends): the same in every menu and popover list (C4, C5). */
export function menuKeys(e: KeyboardEvent, root: HTMLElement) {
  const items = [...root.querySelectorAll<HTMLElement>('.menu-item:not(:disabled)')];
  const n = rovingIndex(items.indexOf(document.activeElement as HTMLElement), e.key, items.length, true);
  if (n === null) return false;
  e.preventDefault();
  items[n]!.focus();
  items[n]!.scrollIntoView({ block: 'nearest' });
  return true;
}

/** Arrow keys, Enter and Escape inside an open popover. Returns true when handled. */
export function popKeys(e: KeyboardEvent) {
  if (!pop.el) return false;
  const items = [...pop.el.querySelectorAll<HTMLElement>('.menu-item')];
  const i = items.indexOf(document.activeElement as HTMLElement);
  if (e.key === 'Escape') { e.preventDefault(); closePop(true); return true; }
  if (e.key === 'Tab') { closePop(); return false; }
  if (menuKeys(e, pop.el)) return true;
  if ((e.key === 'Enter' || e.key === ' ') && i >= 0) { e.preventDefault(); items[i].click(); return true; }
  return false;
}

/**
 * A number with - and +. `unit` goes beside the number ("min", "days"), and 0 then reads "Never" (G1) or `zero`: the
 * label names the setting only. `unitOn` keeps the unit beside that word, for a stepper with no label by it. With
 * `attrs` (the field's own) its buttons keep the focus through a redraw.
 */
export function stepField(id: string, value: number, min: number, max: number, label: string, o: { unit?: Key; zero?: Key; unitOn?: boolean; attrs?: string } = {}) {
  const { unit } = o;
  const never = !!unit && value === 0;
  const zero = esc(t(o.zero ?? 'set.never'));
  const extra = unit ? ` data-never="${zero}"${o.unitOn ? ' data-unit-on' : ''} aria-describedby="${id}-u"` : '';
  const focus = (by: number) => o.attrs ? ` data-focus="${id}:${by}"` : '';
  const u = unit ? `<span class="step-u" id="${id}-u"${never && !o.unitOn ? ' hidden' : ''}>${t(unit)}</span>` : '';
  return `<span class="step${unit ? ' unit' : ''}" role="group" aria-label="${esc(label)}"><button type="button" data-step="-1" data-for="${id}" aria-label="${t('set.stepDown')}" data-tip="${t('set.stepDown')}"${focus(-1)}>${sym('s-minus')}</button><input id="${id}" class="step-v${never ? ' never' : ''}" inputmode="numeric" value="${never ? zero : value}" data-min="${min}" data-max="${max}"${extra}${o.attrs ?? ''} aria-label="${esc(label)}">${u}<button type="button" data-step="1" data-for="${id}" aria-label="${t('set.stepUp')}" data-tip="${t('set.stepUp')}"${focus(1)}>${sym('s-plus')}</button></span>`;
}

export function stepValue(id: string, delta: number) {
  const el = document.getElementById(id) as HTMLInputElement | null;
  if (!el) return;
  const min = Number(el.dataset.min), max = Number(el.dataset.max);
  el.value = String(Math.max(min, Math.min(max, (stepNum(el) || min) + delta)));
  syncStep(el, true);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** A stepper's number; one that can be off reads "Never" at 0 (stepField). */
export function stepNum(el: HTMLInputElement) {
  const v = el.dataset.never ? el.value.replace(el.dataset.never, '').trim() : el.value;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** Shows "Never" for 0 and the unit for any other number. `word`: put the word in the field too (not while typing). */
export function syncStep(el: HTMLInputElement, word: boolean) {
  if (!el.dataset.never) return;
  // A digit typed into "Never" replaces the word.
  if (el.value !== el.dataset.never && el.value.includes(el.dataset.never)) el.value = el.value.replace(el.dataset.never, '');
  const never = stepNum(el) === 0;
  if (never && word) el.value = el.dataset.never;
  el.classList.toggle('never', never && el.value === el.dataset.never);
  const u = document.getElementById(`${el.id}-u`);
  if (u && !('unitOn' in el.dataset)) u.hidden = never;
}
