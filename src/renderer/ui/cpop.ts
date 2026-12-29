// The popover over a composer (decisions 1B, 275, 7C): one list at a time, the text field keeps the focus and the
// keys, and the row chosen is marked with aria-activedescendant. Up on an empty composer opens the prompt history.
import { imeKey } from '../../shared/ime';
import { chosenRow, filterSent, historyKey, historyRows, historyStep, matchParts, opensHistory, sentAge, type MatchPart, type SentPrompt } from '../../shared/quickInput';
import type { Key } from '../../shared/i18n';
import { rovingIndex } from '../../shared/roving';
import { addLayer } from './close';
import { $, call, esc, sym, t, ui } from './core';
import type { Box } from './chat';
import { markedHtml } from './viewParts';

/** One row: an icon, its text (parts marked where they match), and a word or a value at its end. */
export interface CpopRow {
  id: string;
  icon: string;
  label: string | MatchPart[];
  meta?: string;
  mono?: boolean;
  /** The group heading this row comes under; a row with another group starts a new heading. */
  group?: string;
  /** In a list that picks several (skills): this row is picked, and shows a check mark. */
  check?: boolean;
}

export interface CpopList {
  kind: 'history' | 'slash' | 'mentions' | 'skills';
  /** The heading of the rows with no group, with `count` after it when given. */
  title?: string;
  count?: number;
  rows: CpopRow[];
  /** What an empty list says. */
  empty: string;
  /** Said under the heading when the rows there are none but the list goes on (nothing matches). */
  note?: string;
  /** The keys at the foot: [keys, what they do]. None while the list is empty. */
  hints: [string[], Key][];
  /** 'history': rows oldest first, the newest chosen; Up goes up to older rows, Down back, and past the newest closes (shared/quickInput.ts historyStep). */
  nav: 'history' | 'list';
  /** Tab takes the row too (mentions). */
  tab?: boolean;
  /** Taking a row leaves the list open (a list that picks several); `pick` draws it again. */
  keep?: boolean;
  /** No row chosen at first, so Enter does what it does without the list (a "/word" that matches nothing is sent). */
  none?: boolean;
  /** A line under the rows while they are still coming (files being read) or could not all be read, with a retry. */
  status?: { icon: string; text: string; busy?: boolean; retry?: () => void };
  pick: (row: CpopRow) => void;
}

/** `moved`: the arrows chose the row at `at`. */
type Open = { list: CpopList; at: number; moved: boolean; el: HTMLElement };
const open: Partial<Record<Box, Open>> = {};
/** Counts each opening asked for and each close, so a history read late opens only if nothing came after it. */
const asked: Partial<Record<Box, number>> = {};

const inputOf = (box: Box) => $<HTMLTextAreaElement>(box === 'chat' ? '#chat-input' : '#ws-input');
const formOf = (box: Box) => $<HTMLFormElement>(box === 'chat' ? '#chat-form' : '#ws-form');

export function cpopOpen(box: Box, kind?: CpopList['kind']) {
  const o = open[box];
  return !!o && (!kind || o.list.kind === kind);
}

export function closeCpop(box: Box) {
  // A history still on its way is not opened after this.
  asked[box] = (asked[box] ?? 0) + 1;
  const o = open[box];
  if (!o) return;
  o.el.remove();
  delete open[box];
  const input = inputOf(box);
  input.removeAttribute('aria-activedescendant');
  input.setAttribute('aria-expanded', 'false');
}
for (const box of ['chat', 'ws'] as const) addLayer({ name: `composer-${box}`, kind: 'popup', open: () => cpopOpen(box), close: () => closeCpop(box) });

const labelHtml = (l: CpopRow['label']) => (typeof l === 'string' ? esc(l) : markedHtml(l));

function draw(box: Box) {
  const o = open[box]!;
  const { list } = o;
  let group: string | undefined;
  const rows = list.rows.map((r, i) => {
    const head = r.group && r.group !== group ? `<div class="cpop-h">${esc(r.group)}</div>` : '';
    group = r.group;
    const check = r.check === undefined ? '' : ` aria-checked="${r.check}"`;
    const tick = r.check === undefined ? '' : `<svg class="sym cpop-tick" aria-hidden="true"><use href="#s-tick"/></svg>`;
    return `${head}<div class="cpop-it${i === o.at ? ' on' : ''}" role="option" id="cpop-${box}-${i}" data-i="${i}" aria-selected="${i === o.at}"${check}>${sym(r.icon)}<span>${labelHtml(r.label)}</span>${r.meta ? `<small${r.mono ? ' class="mono"' : ''}>${esc(r.meta)}</small>` : ''}${tick}</div>`;
  }).join('');
  const head = list.title !== undefined ? `<div class="cpop-h">${esc(list.title)}<span class="gap"></span>${list.count !== undefined ? `<small>${list.count}</small>` : ''}</div>` : '';
  const note = list.note ? `<div class="cpop-none">${esc(list.note)}</div>` : '';
  const body = list.rows.length ? note + rows : `<div class="cpop-none">${esc(list.empty)}</div>`;
  const st = list.status;
  const status = st
    ? `<div class="cpop-st${st.retry ? ' err' : ''}">${sym(st.icon, st.busy ? 'busy' : '')}<span>${esc(st.text)}</span>${st.retry ? `<button type="button" class="cpop-retry">${esc(t('mention.retry'))}</button>` : ''}</div>`
    : '';
  const foot = list.rows.length && list.hints.length
    ? `<div class="cpop-foot">${list.hints.map(([keys, what]) => `<span>${keys.map((k) => `<kbd>${esc(k)}</kbd>`).join('')}${esc(t(what))}</span>`).join('')}</div>`
    : '';
  o.el.innerHTML = head + `<div class="cpop-l">${body}${status}</div>` + foot;
  const input = inputOf(box);
  if (o.at >= 0 && list.rows.length) input.setAttribute('aria-activedescendant', `cpop-${box}-${o.at}`);
  else input.removeAttribute('aria-activedescendant');
  o.el.querySelector<HTMLElement>('.cpop-it.on')?.scrollIntoView({ block: 'nearest' });
}

/**
 * Opens a list over the composer, or puts a new one in the one open; the first row is chosen (the last in a history),
 * unless `none`. `stay`: the row chosen stays chosen, wherever it is now (a list drawn again after a pick in it, or
 * because what it lists changed); 'moved': only one the arrows chose.
 */
export function showCpop(box: Box, list: CpopList, stay: boolean | 'moved' = false) {
  let o = open[box];
  if (!o) {
    const el = document.createElement('div');
    el.className = 'cpop';
    el.id = `cpop-${box}`;
    el.setAttribute('role', 'listbox');
    // A press on a row keeps the focus in the text field; the click takes the row.
    el.addEventListener('mousedown', (e) => e.preventDefault());
    el.addEventListener('click', (e) => {
      const cur = open[box];
      if ((e.target as HTMLElement).closest('.cpop-retry')) { cur?.list.status?.retry?.(); return; }
      const it = (e.target as HTMLElement).closest<HTMLElement>('.cpop-it');
      if (!it || !cur) return;
      take(box, Number(it.dataset.i));
    });
    formOf(box).appendChild(el);
    o = open[box] = { list, at: 0, moved: false, el };
    const input = inputOf(box);
    input.setAttribute('aria-controls', el.id);
    input.setAttribute('aria-expanded', 'true');
  }
  const was = o.at;
  const before = o.list.rows;
  o.list = list;
  o.el.dataset.kind = list.kind;
  o.moved &&= !!stay;
  const first = !list.rows.length || list.none ? -1 : list.nav === 'history' ? list.rows.length - 1 : 0;
  o.at = chosenRow({ stay, moved: o.moved, before: before.map((r) => r.id), at: was, now: list.rows.map((r) => r.id), first });
  if (list.keep) o.el.setAttribute('aria-multiselectable', 'true'); else o.el.removeAttribute('aria-multiselectable');
  o.el.setAttribute('aria-label', list.title ?? '');
  draw(box);
}

function take(box: Box, i: number) {
  const o = open[box];
  const row = o?.list.rows[i];
  if (!o || !row) return;
  if (o.list.keep) { o.at = i; o.list.pick(row); return; }
  closeCpop(box);
  o.list.pick(row);
}

/** Keys in a composer while a list is open. Returns true when the key was the list's. */
export function cpopKeys(e: KeyboardEvent, box: Box): boolean {
  const o = open[box];
  if (!o || imeKey(e)) return false;
  const n = o.list.rows.length;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeCpop(box); return true; }
  if (e.altKey || e.ctrlKey || e.metaKey) return false;
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    if (!n) return true;
    o.moved = true;
    if (o.list.nav === 'history') {
      const next = historyStep(n, o.at, e.key === 'ArrowUp' ? 'up' : 'down');
      if (next < 0) { closeCpop(box); return true; }
      o.at = next;
    } else o.at = rovingIndex(o.at, e.key, n, true) ?? o.at;
    draw(box);
    return true;
  }
  if ((e.key === 'Enter' && !e.shiftKey) || (e.key === 'Tab' && o.list.tab && !e.shiftKey)) {
    // No row chosen: the list closes and the key does what it does without it (Enter sends).
    if (o.at < 0 || !n) { closeCpop(box); return false; }
    e.preventDefault();
    take(box, o.at);
    return true;
  }
  return false;
}

// The prompt history (1B).

/** The prompts sent from each composer target, as last read from main. */
const sent = new Map<string, SentPrompt[]>();

function ageWord(at: string) {
  const a = sentAge(at, new Date());
  if (a.kind === 'now') return t('time.now');
  if (a.kind === 'yesterday') return t('day.yesterdayShort');
  if (a.kind === 'date') return `${a.month}/${a.day}`;
  return t(a.kind === 'min' ? 'time.min' : 'time.hour', { n: a.n });
}

const boxKey = (box: Box) => historyKey(box === 'ws' ? ui.wSel : null);

function historyList(box: Box): CpopList {
  const input = inputOf(box);
  const q = input.value;
  const all = historyRows(filterSent(sent.get(boxKey(box)) ?? [], q));
  return {
    kind: 'history',
    title: t('hist.title'),
    count: all.length,
    rows: all.map((p, i) => ({ id: String(i), icon: 'e-clock', label: matchParts(p.text, q), meta: ageWord(p.at) })),
    empty: t('hist.empty'),
    hints: [[['↑', '↓'], 'cpop.move'], [['↵'], 'cpop.insert'], [['Esc'], 'close']],
    nav: 'history',
    pick: (row) => {
      const p = all[Number(row.id)];
      if (!p) return;
      input.value = p.text;
      input.setSelectionRange(p.text.length, p.text.length);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    },
  };
}

/** Up in an empty composer: the prompts sent from it, newest at the bottom. */
export async function openHistory(box: Box) {
  const key = boxKey(box);
  const mine = (asked[box] = (asked[box] ?? 0) + 1);
  if (!sent.has(key)) {
    const got = await call<SentPrompt[]>('history:list', key);
    if (Array.isArray(got)) sent.set(key, got);
  }
  // Typed into, closed, sent or moved to another Worker meanwhile: it stays shut.
  if (asked[box] !== mine || boxKey(box) !== key || document.activeElement !== inputOf(box) || !opensHistory(inputOf(box).value) || cpopOpen(box)) return;
  showCpop(box, historyList(box));
}

/** The text changed while the history is open: it keeps the prompts holding it, and closes when none does. */
export function historyTyped(box: Box) {
  if (!cpopOpen(box, 'history')) return;
  const list = historyList(box);
  if (!list.rows.length && inputOf(box).value.trim()) { closeCpop(box); return; }
  showCpop(box, list);
}

/** Up in a composer with nothing open: the history, when the composer is empty. */
export function historyKeys(e: KeyboardEvent, box: Box, shell: boolean): boolean {
  if (e.key !== 'ArrowUp' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || imeKey(e) || shell) return false;
  const input = inputOf(box);
  if (!opensHistory(input.value)) return false;
  e.preventDefault();
  if (!cpopOpen(box)) void openHistory(box);
  return true;
}

/** A prompt went: it is first in its composer's history. */
export async function rememberSent(box: Box, worker: string | null, text: string) {
  if (!text.trim()) return;
  const key = historyKey(box === 'ws' ? worker : null);
  sent.delete(key);
  await call('history:add', key, text);
  // Read again after it is kept: a list read while it went would miss it.
  sent.delete(key);
}
