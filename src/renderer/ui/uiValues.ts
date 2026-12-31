// Settings › UI values (T-0760): the values on the left, an example of the app on the right. What is changed here is a
// draft that only the example shows (ui/uiExample.ts); "Apply" hands it to the main process, which saves it and tells
// every window. Which values there are and what they do is in shared/uiValues.ts.
import { isHex } from '../../shared/contrast';
import { PANELS, type Widths } from '../../shared/panelWidth';
import { segHtml, type Seg } from '../../shared/segments';
import type { Look } from '../../shared/themes';
import {
  MAX_CUSTOM_THEMES, TRIAL_MS, UI_GROUPS, UI_SCREENS, UI_VALUES, changeCount, colorOf, copyDraft, defaultColor, draftWidths, dropValue, emptyDraft, fixLow, inRange,
  isChanged, lowContrast, lowCount, nextChange, numberOf, reachedWidth, rebase, readDraft, readNumber, sameDraft, setColor, setNumber, showNumber, stepNumber, uiMatches, uiThemes, uiValue, undone,
  type Change, type UiColor, type UiDraft, type UiGroup, type UiNews, type UiNumber, type UiScreen, type UiValue,
} from '../../shared/uiValues';
import { imeKey } from '../../shared/ime';
import type { Key } from '../../shared/i18n';
import { addLayer } from './close';
import { closeColorPick, openColorPick } from './colorPick';
import { S, call, dropToastId, esc, iconButton, ide, markBad, sym, t, toast, ui } from './core';
import { layerClose, layerOpen } from './layer';
import { caps } from './popup';
import { panelWidths, setPanelWidths } from './resize';
import { glideSoon } from './segments';
import { applyFont, openSettings, saveSettingsNow } from './settings';
import { iconBtn } from './settingsRows';
import { showSettings } from './themeEdit';
import { systemDark } from './themes';
import { ExampleFrame } from './uiExample';
import { applyValues } from './values';

const WINDOWS = [900, 1280, 1920, 2560];
const TRIAL = 'uv-trial';
/** The panel widths from before a change on trial, for a start after the app quit in the middle of it. */
const TRIAL_WIDTHS = 'uv-trial-widths';

/** What the app uses now, and the themes its colours are edited over. */
const inUse = () => readDraft(S!.settings, systemDark.matches, panelWidths());
const themes = () => uiThemes(S!.settings, systemDark.matches);

/* ---------- The row in Settings › Display ---------- */

export function uiValuesRow(): string {
  const n = changeCount(inUse());
  return `<div class="srow uv-entry"><span class="lbl">${t('uv.title')}</span>${n ? `<span class="pill" data-tone="accent">${t('uv.changedN', { n })}</span>${iconBtn('', 's-undo', t('uv.resetAll')).replace('<button', '<button data-uv="reset-app"')}` : ''}<button type="button" class="btn btn-lg" data-uv="open">${sym('s-edit')}${t('uv.edit')}</button></div>`;
}

/* ---------- The editor ---------- */

interface Editor {
  root: HTMLElement;
  example: ExampleFrame;
  saved: UiDraft;
  draft: UiDraft;
  side: 'before' | 'after';
  look: Look;
  tab: UiGroup;
  screen: UiScreen;
  win: number;
  full: boolean;
  q: string;
  /** Only the changed values are listed. */
  only: boolean;
  /** The value touched last, ringed in the list. */
  on: string;
  /** The width a bubble of the example may take. */
  room: number;
  sizes: ResizeObserver;
}
let ed: Editor | null = null;
const part = <T extends HTMLElement = HTMLElement>(sel: string) => ed!.root.querySelector<T>(sel)!;
const btn = (action: string, icon: string, label: string, cls = '') => iconButton('', icon, label, { cls, attrs: ` data-uv="${action}"` });
const isNumber = (v: UiValue): v is UiNumber => v.kind === 'number';
const label = (v: UiValue) => t(v.label);
const theme = () => themes()[ed!.look];
const colors = () => ed!.draft.colors[ed!.look];
/** A value's text in its field. */
const shown = (v: UiValue) => (isNumber(v) ? showNumber(v, numberOf(ed!.draft, v.id)) : colorOf(theme(), colors(), v));
const changed = (v: UiValue) => isChanged(ed!.draft, v, ed!.look);

function rowHtml(v: UiValue, low = lowContrast(theme(), colors())): string {
  const e = ed!, id = `uv-${v.id}`, name = esc(label(v)), text = shown(v);
  const def = isNumber(v) ? `${showNumber(v, v.def)}${v.unit}` : defaultColor(theme(), colors(), v);
  const undo = btn('undo', 's-undo', t('uv.reset', { v: def }), 'uv-undo');
  // The name with what the row says about it: this part wraps, the field after it keeps its place (T-0873).
  const head = (notes: string, unit = '') => `<div class="uv-name"><label class="lbl" for="${id}" data-tip="${esc(`${v.token} · ${def}`)}"><i class="uv-dot"></i>${name}${unit ? `&nbsp;<small>${unit}</small>` : ''}</label>${notes}</div>`;
  const open = `<div class="uv-row${changed(v) ? ' ch' : ''}${e.on === v.id ? ' on' : ''}" data-id="${v.id}"><div class="uv-l">`;
  if (!isNumber(v)) {
    const ratio = low[v.id]?.toFixed(1);
    const warn = ratio ? `<span class="uv-warn" role="img" aria-label="${esc(t('uv.low', { n: ratio }))}" data-tip="${esc(t('uv.low', { n: ratio }))}">${sym('s-alert')}${ratio}</span>${btn('fix', 's-sparkle', t('theme.fix'))}` : '';
    const pick = esc(t('uv.pick', { name: label(v) }));
    return `${open}${head(`<span class="uv-lim">${warn}</span>`)}${undo}<span class="te-hex"><button type="button" class="te-sw" data-uv="pick" data-te="uv" data-tok="${v.id}" style="background:${esc(text)}" aria-label="${pick}" data-tip="${pick}"></button><input class="mono uv-in" id="${id}" value="${esc(text)}" spellcheck="false" autocomplete="off"></span></div></div>`;
  }
  const n = numberOf(e.draft, v.id), real = v.id === 'chatMax' ? reachedWidth(e.draft, e.room) : 0;
  // Its room is kept while it is hidden, so nothing moves when it comes and goes under a drag.
  const pill = v.id === 'chatMax' ? `<span class="pill${real ? '' : ' off'}" data-tone="warning" data-tip="${esc(`${t('uv.win')} ${e.win}px`)}">${t('uv.real', { n: real || n })}</span>` : '';
  const at = Math.max(0, Math.min(100, (n - v.min) / (v.max - v.min) * 100));
  return `${open}${head(`<span class="uv-lim">${pill}</span><span class="uv-err" role="alert"></span>`, v.unit)}${undo}<span class="step" role="group" aria-label="${name}"><button type="button" data-uv="less" aria-label="${t('uv.less')}" data-tip="${t('uv.less')}">${sym('s-minus')}</button><input class="step-v uv-in" id="${id}" inputmode="decimal" value="${text}" autocomplete="off"><button type="button" data-uv="more" aria-label="${t('uv.more')}" data-tip="${t('uv.more')}">${sym('s-plus')}</button></span></div><span class="slider-wrap"><input class="slider" type="range" min="${v.min}" max="${v.max}" step="${v.step}" value="${n}" style="--val:${at}%" aria-label="${name}"></span></div>`;
}

const groupName = (g: UiGroup) => t(`uv.g.${g}`);
const listed = () => UI_VALUES.filter((v) => (!ed!.only || isChanged(ed!.draft, v)) && uiMatches(ed!.q, [label(v), v.token, groupName(v.group), shown(v)]));

function drawRows() {
  const e = ed!, all = !!e.q.trim() || e.only, rows = listed(), low = lowContrast(theme(), colors());
  part('.uv-rows').innerHTML = UI_GROUPS.filter((g) => all || g === e.tab).map((g) => {
    const l = rows.filter((v) => v.group === g);
    const look = g === 'color' ? ` <small>${t(e.look === 'dark' ? 'theme.dark' : 'theme.light')}</small>` : '';
    return l.length ? `<div class="sgrp-wrap"><h3 class="scap">${groupName(g)}${look}</h3><div class="sgrp">${l.map((v) => rowHtml(v, low)).join('')}</div></div>` : '';
  }).join('') || `<div class="uv-none">${t('uv.none')}</div>`;
}

const seg = (name: string, key: Key, cur: string | null, opts: Seg[], cls = '') => segHtml({ label: t(key), cur, opts, cls, attrs: ` data-uv="${name}"` });
/** The controls around the list and the example, again only where one changed: the focus and the pills stay. */
function drawFrame() {
  const e = ed!, n = changeCount(e.draft), same = sameDraft(e.saved, e.draft), off = same ? ' disabled' : '';
  const put = (sel: string, html: string) => {
    const box = part(sel);
    if (box.dataset.html === html) return;
    const had = box.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset : null;
    box.innerHTML = box.dataset.html = html;
    if (had?.uv) box.querySelector<HTMLElement>(`[data-uv="${had.uv}"]${had.v ? `[data-v="${had.v}"]` : ''}`)?.focus({ preventScroll: true });
  };
  put('.uv-tabbar', seg('tab', 'uv.groups', e.q.trim() || e.only ? null : e.tab, UI_GROUPS.map((g) => {
    const c = UI_VALUES.filter((v) => v.group === g && isChanged(e.draft, v)).length;
    return { v: g, html: `${groupName(g)}${c ? `<span class="count">${c}</span>` : ''}` };
  }), 'uv-tabs'));
  put('.uv-foot', `<button type="button" class="btn btn-lg uv-only" data-uv="only" aria-pressed="${e.only}"${n || e.only ? '' : ' disabled'}>${t('uv.changedN', { n })}</button>${n ? iconBtn('', 's-undo', t('uv.resetAll')).replace('<button', '<button data-uv="reset-draft"') : ''}<span class="sp"></span><button type="button" class="btn btn-lg" data-uv="cancel"${off}>${t('uv.cancel')}</button><button type="button" class="btn btn-lg btn-primary" data-uv="apply"${off}>${t('uv.apply')}</button>`);
  put('.uv-bar', `${seg('side', 'uv.compare', e.side, [{ v: 'before', label: t('uv.before') }, { v: 'after', label: t('uv.after') }], 'uv-ba')}${seg('look', 'uv.look', e.look, [{ v: 'dark', html: sym('s-moon'), tip: t('uv.look.dark') }, { v: 'light', html: sym('s-sun'), tip: t('uv.look.light') }])}<span class="sp"></span>${seg('screen', 'uv.screen', e.screen, UI_SCREENS.map((s) => ({ v: s, label: t(`uv.s.${s}`) })))}<span class="sp"></span>${seg('win', 'uv.win', String(e.win), WINDOWS.map((w) => ({ v: String(w), label: String(w) })))}${seg('zoom', 'uv.zoom', e.full ? 'full' : 'fit', [{ v: 'fit', label: t('uv.fit') }, { v: 'full', label: '100%' }])}`);
  part('.uv-fr').classList.toggle('after', e.side === 'after');
  part('.uv-tag').textContent = t(e.side === 'after' ? 'uv.after' : 'uv.before');
  glideSoon(true);
}

const drawExample = () => { const e = ed!; e.example.draw({ draft: e.side === 'after' ? e.draft : e.saved, look: e.look, theme: theme(), family: S!.settings.fontFamily }); };
const drawAll = () => { drawFrame(); drawRows(); drawExample(); };
function showScreen(s: UiScreen) {
  ed!.screen = s;
  ed!.example.show(s);
}

/** A value was touched: the example shows it changed, on the screen it is on, with a ring on the part it changes. */
function touch(v: UiValue) {
  const e = ed!;
  e.on = v.id;
  e.root.querySelectorAll<HTMLElement>('.uv-row').forEach((r) => r.classList.toggle('on', r.dataset.id === v.id));
  e.side = 'after';
  if (v.mark && v.screen !== e.screen) showScreen(v.screen);
  drawFrame();
  drawExample();
  e.example.mark(v.mark);
}

const rowOf = (el: Element | null) => el?.closest<HTMLElement>('.uv-row') ?? null;
const valueOf = (el: Element | null) => uiValue(rowOf(el)?.dataset.id);
/** Marks what was typed as unusable, with the range it must be in. */
function bad(row: HTMLElement, v: UiValue, on: boolean) {
  row.querySelector('.step, .te-hex')!.classList.toggle('bad', on);
  markBad(row.querySelector('.uv-in'), on);
  const err = row.querySelector('.uv-err');
  if (err) err.textContent = on && isNumber(v) ? `${showNumber(v, v.min)}–${showNumber(v, v.max)}` : '';
}
/** Draws a row again around the field in use, so typing and dragging go on. */
function redrawRow(v: UiValue, low = lowContrast(theme(), colors())) {
  const row = part(`.uv-row[data-id="${v.id}"]`), at = document.activeElement;
  if (!row) return;
  const box = document.createElement('div');
  box.innerHTML = rowHtml(v, low);
  const next = box.firstElementChild as HTMLElement;
  row.className = next.className;
  const field = row.querySelector<HTMLInputElement>('.uv-in')!, slide = row.querySelector<HTMLInputElement>('.slider'), sw = row.querySelector<HTMLElement>('.te-sw');
  if (at !== field) { field.value = shown(v); bad(row, v, false); }
  if (slide) { const to = next.querySelector<HTMLInputElement>('.slider')!; if (at !== slide) slide.value = to.value; slide.style.cssText = to.style.cssText; }
  if (sw) sw.style.background = shown(v);
  for (const sel of ['.uv-lim', '.uv-undo', '.lbl']) {
    const was = row.querySelector(sel)!, to = next.querySelector(sel)!;
    if (was.outerHTML !== to.outerHTML) was.replaceWith(to);
  }
}
/** The draft with a value changed, on the page: one colour may move others, and the share the width that is reached. */
function put(v: UiValue, d: UiDraft) {
  ed!.draft = d;
  if (isNumber(v)) { redrawRow(v); if (v.id === 'chatShare') redrawRow(uiValue('chatMax')!); } else { const low = lowContrast(theme(), colors()); for (const c of UI_VALUES) if (!isNumber(c)) redrawRow(c, low); }
  touch(v);
}
const putNumber = (v: UiNumber, n: number) => put(v, setNumber(ed!.draft, v, n));
const putColor = (v: UiColor, hex: string) => put(v, setColor(ed!.draft, ed!.look, theme(), v, hex));

/* ---------- Open and close ---------- */

async function openEditor() {
  if (ed || !S) return;
  await saveSettingsNow(); // a pick of a moment ago is part of what is edited
  if (ed || !ui.settingsShown) return;
  const root = document.createElement('div');
  root.id = 'uv';
  root.className = 'settings-win uv swap';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'uv-title');
  root.innerHTML = `<header class="stopbar drag"><button type="button" class="btn btn-lg sback" data-uv="close">${sym('s-back')}${t('set.title')}${caps('Esc')}</button><h1 id="uv-title">${sym('s-textsize')}<span>${t('uv.title')}</span></h1></header>
    <div class="sbody"><nav class="snav uv-list" aria-label="${t('uv.title')}"><label class="search">${sym('s-search')}<input id="uv-q" type="search" placeholder="${t('set.search')}" aria-label="${t('uv.find')}" autocomplete="off" spellcheck="false"></label><div class="uv-tabbar"></div><div class="uv-rows"></div><div class="uv-foot"></div></nav>
    <div class="uv-stage"><div class="uv-bar"></div><div class="uv-box"><div class="uv-fr"><span class="uv-tag"></span></div></div></div></div>`;
  layerOpen('ui-values');
  document.body.append(root);
  const saved = inUse(), look = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  const example = new ExampleFrame(root.querySelector('.uv-box')!, t('uv.example'), (room) => {
    if (!ed || !room || room === ed.room) return;
    ed.room = room;
    redrawRow(uiValue('chatMax')!);
  }, () => { if (ed) { drawExample(); ed.example.mark(uiValue(ed.on)!.mark); } }, () => {
    if (ed) part('.uv-box').innerHTML = `<div class="uv-none" role="alert">${t('uv.errFrame')}</div>`;
  });
  ed = {
    root, example, saved, draft: copyDraft(saved), side: 'after', look, tab: 'width', screen: 'chat', win: 1920, full: false, q: '', only: false, on: 'chatMax', room: 0,
    sizes: new ResizeObserver(() => ed?.example.size(ed.win, ed.full)),
  };
  drawFrame();
  drawRows();
  example.open();
  example.size(ed.win, ed.full);
  ed.sizes.observe(root.querySelector('.uv-box')!);
  root.querySelector<HTMLElement>('#uv-q')!.focus({ preventScroll: true });
}

function closeEditor() {
  if (!ed) return;
  closeColorPick();
  ed.sizes.disconnect();
  ed.example.close();
  ed.root.remove();
  ed = null;
  layerClose('ui-values');
}

function endSearch() {
  const e = ed!;
  e.q = '';
  e.only = false;
  part<HTMLInputElement>('#uv-q').value = '';
}
// By its name over what asks in Settings under it (shared/layers.ts). Escape ends a search first.
addLayer({ name: 'edit-values', kind: 'ask', open: () => !!ed, close: () => {
  if (ed!.q || ed!.only) { endSearch(); drawFrame(); drawRows(); } else closeEditor();
} });

/* ---------- Apply, undo and reset in the app ---------- */

/** The last change of the panel widths, which only this window stores; undone with the main process's. */
let moved: Change<Widths> | null = null;
/** The widths before the ones an apply just set, until its news comes. */
let before: Widths | null = null;
function setMoved(c: Change<Widths> | null) {
  moved = c;
  try { if (c?.trial) localStorage.setItem(TRIAL_WIDTHS, JSON.stringify(c.was)); else localStorage.removeItem(TRIAL_WIDTHS); } catch { /* not kept */ }
}
/** The app quit with a change on trial: its widths go back as its colours did. */
function dropTrialWidths() {
  try {
    const w = JSON.parse(localStorage.getItem(TRIAL_WIDTHS) ?? 'null') as Widths | null;
    if (w && Number.isFinite(w.side) && Number.isFinite(w.ins)) setPanelWidths({ side: w.side, ins: w.ins });
  } catch { /* nothing to go back to */ }
  setMoved(null);
}
let tick: number | undefined;

async function apply() {
  const e = ed!, d = e.draft, was = panelWidths();
  // Before the main process answers: its news comes first, and says "apply" for these widths.
  before = was;
  setPanelWidths(draftWidths(d));
  const r = await call<'ok' | 'full'>('ui:apply', d, was);
  if (r === 'ok') { if (ed === e) closeEditor(); return; }
  before = null;
  setPanelWidths(was);
  if (r === 'full') toast(t('theme.errFull', { max: MAX_CUSTOM_THEMES }), true);
}

/** The open editor stands on what is in use now; what was edited stays edited. */
function follow() {
  if (!ed) return;
  const to = inUse();
  ed.draft = rebase(ed.draft, ed.saved, to);
  ed.saved = to;
  drawAll();
}

/** The values changed, from here or by the recovery key: everything on the page that holds one follows. */
function heard(news: UiNews) {
  if (!S) return;
  const was = before ?? panelWidths();
  before = null;
  if (news.kind === 'revert') {
    if (moved) setPanelWidths(undone(moved, was));
    setMoved(null);
  } else {
    if (news.kind === 'reset') setPanelWidths({ side: PANELS.side.def, ins: PANELS.ins.def });
    setMoved(nextChange(moved, news.kind, was, panelWidths(), news.trial));
  }
  showSettings({ ...news.patch });
  applyFont(S.settings.fontFamily, S.settings.fontSize);
  applyValues(S.settings.uiValues);
  if (news.kind === 'reset') closeEditor();
  const size = document.getElementById('set-fsize') as HTMLInputElement | null;
  if (size) size.value = String(S.settings.fontSize);
  if (ui.settingsShown) openSettings();
  follow();
  tell(news);
}

function tell(news: UiNews) {
  clearInterval(tick);
  dropToastId(TRIAL);
  const undo = { label: t('uv.undo'), run: () => void call('ui:revert') };
  if (news.kind === 'revert') { toast(t('uv.undone'), false, undefined, 'done'); return; }
  const d = inUse();
  if (!news.trial) { const n = changeCount(d); toast(news.kind === 'reset' || !n ? t('uv.allDefault') : t('uv.applied', { n }), false, undo, 'done'); return; }
  const until = Date.now() + TRIAL_MS, n = lowCount(themes(), d);
  // Its ✕ takes the change back too: only "Keep" keeps it.
  const show = () => toast(`${t('uv.low', { n })} · ${t('uv.back', { n: Math.max(0, Math.ceil((until - Date.now()) / 1000)) })}`, false,
    { label: t('uv.keep'), run: () => { clearInterval(tick); if (moved) setMoved({ ...moved, trial: false }); void call('ui:keep'); } }, 'wait', { id: TRIAL, until, close: undo });
  show();
  tick = window.setInterval(() => { if (Date.now() < until) show(); else clearInterval(tick); }, 1000);
}

/* ---------- Presses and keys ---------- */

function press(b: HTMLElement) {
  const what = b.dataset.uv!, x = b.dataset.v!;
  if (what === 'open') { void openEditor(); return; }
  if (what === 'reset-app') { void call('ui:reset'); return; }
  const e = ed;
  if (!e) return;
  const v = valueOf(b);
  switch (what) {
    case 'close': closeEditor(); break;
    case 'side': e.side = x as Editor['side']; drawFrame(); drawExample(); break;
    case 'look': e.look = x as Look; closeColorPick(); drawAll(); break;
    case 'screen': showScreen(x as UiScreen); drawFrame(); drawExample(); break;
    case 'win': e.win = Number(x); e.example.size(e.win, e.full); drawFrame(); redrawRow(uiValue('chatMax')!); break;
    case 'zoom': e.full = x === 'full'; e.example.size(e.win, e.full); drawFrame(); break;
    case 'tab':
      e.tab = x as UiGroup;
      endSearch();
      e.on = UI_VALUES.find((o) => o.group === x)!.id;
      drawFrame();
      drawRows();
      part('.uv-rows').scrollTop = 0;
      break;
    case 'only': { const on = !e.only; endSearch(); e.only = on; drawFrame(); drawRows(); break; }
    case 'reset-draft': e.draft = emptyDraft(); e.side = 'after'; e.only = false; closeColorPick(); drawAll(); break;
    case 'cancel': e.draft = copyDraft(e.saved); e.only = false; closeColorPick(); drawAll(); break;
    case 'apply': void apply(); break;
    case 'undo': if (v) { put(v, dropValue(e.draft, v, e.look)); rowOf(b)?.querySelector<HTMLElement>('.uv-in')?.focus({ preventScroll: true }); } break;
    case 'fix': if (v) put(v, fixLow(e.draft, e.look, theme(), v.id)); break;
    case 'less': case 'more': if (v && isNumber(v)) putNumber(v, stepNumber(v, numberOf(e.draft, v.id), what === 'more' ? 1 : -1)); break;
    case 'pick':
      if (!v || isNumber(v)) break;
      touch(v);
      openColorPick(b, v.token.slice(2), shown(v), (hex) => { if (ed) putColor(v, hex); }, () => { put(v, dropValue(ed!.draft, v, ed!.look)); return shown(v); });
      break;
  }
}

function typed(el: HTMLInputElement) {
  const e = ed!;
  if (el.id === 'uv-q') { e.q = el.value; e.only = false; drawFrame(); drawRows(); return; }
  const v = valueOf(el), row = rowOf(el);
  if (!v || !row) return;
  if (!isNumber(v)) {
    const ok = isHex(el.value.trim());
    bad(row, v, !ok);
    if (ok) putColor(v, el.value);
    return;
  }
  const n = el.type === 'range' ? stepNumber(v, Number(el.value), 0) : readNumber(v, el.value);
  if (el.type !== 'range') bad(row, v, n === null);
  if (n !== null && inRange(v, n)) putNumber(v, n);
}

function keyed(e: KeyboardEvent) {
  const el = e.target as HTMLElement;
  if (!ed?.root.contains(el) || !el.classList.contains('uv-in') || imeKey(e)) return;
  if (e.key === 'Enter') { e.preventDefault(); el.blur(); return; }
  const v = valueOf(el), by = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
  if (!v || !isNumber(v) || !by) return;
  e.preventDefault();
  e.stopPropagation(); // the steppers of the Settings form take these keys too (ui/keys.ts)
  const n = stepNumber(v, numberOf(ed.draft, v.id), by);
  (el as HTMLInputElement).value = showNumber(v, n);
  bad(rowOf(el)!, v, false);
  putNumber(v, n);
}

export function bindUiValues() {
  document.addEventListener('click', (e) => {
    const el = e.target as HTMLElement, b = el.closest<HTMLElement>('[data-uv]');
    if (b) { press(b); return; }
    const v = ed?.root.contains(el) && !el.closest('input') ? valueOf(el) : undefined;
    if (v) touch(v);
  });
  document.addEventListener('input', (e) => { const el = e.target as HTMLInputElement; if (ed?.root.contains(el)) typed(el); });
  document.addEventListener('focusin', (e) => { const el = e.target as HTMLElement, v = ed?.root.contains(el) && el.matches('.uv-row input') ? valueOf(el) : undefined; if (v && ed!.on !== v.id) touch(v); });
  // What cannot be used is not kept: the field goes back to its value.
  document.addEventListener('focusout', (e) => {
    const el = e.target as HTMLInputElement, v = ed?.root.contains(el) && el.classList.contains('uv-in') && el.isConnected ? valueOf(el) : undefined;
    if (v) { el.value = shown(v); bad(rowOf(el)!, v, false); }
  });
  window.addEventListener('keydown', keyed, true);
  systemDark.addEventListener('change', follow);
  ide.onUiValues(heard);
  dropTrialWidths();
}
