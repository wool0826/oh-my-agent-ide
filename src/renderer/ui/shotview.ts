// A report's screenshots (T-0102): thumbnails on the result card, and one opened over the window at full size, with
// the report's other shots a click or an arrow key away. A screen shows one before/after pair; its other parts
// (wide/narrow, dark/light) are switches above it, on the card and in the opened view alike (decision 232).
import type { Key } from '../../shared/i18n';
import { firstPick, isImagePath, isLocalPath, pickShot, setView, shotOf, shotSets, shotTags, shotUrl, SHOT_AXES, type Shot, type ShotAxis, type ShotPick, type ShotRole, type ShotSet } from '../../shared/shots';
import { fitView, isFit, panBy, stepZoom, toggleZoom, wheelZoom, zoomLabel, ZOOM_MAX, type Size, type ZoomView } from '../../shared/zoom';
import { optionPictures } from '../../shared/decisionRefs';
import type { Decision } from '../../shared/types';
import { $, base, esc, nameHtml, sentChip, sym, t } from './core';
import { layerClose, layerOpen } from './layer';
import { strip } from './strip';
import { diffStacksHtml, diffSumHtml } from './chatDiff';

const ROLE_KEY: Record<ShotRole, Key> = { before: 'shot.before', after: 'shot.after' };
const AXIS_KEY: Record<ShotAxis | 'role', Key> = { role: 'shot.version', width: 'shot.width', theme: 'shot.theme' };
const VALUE_KEY: Record<string, Key> = { before: 'shot.before', after: 'shot.after', wide: 'shot.wide', narrow: 'shot.narrow', dark: 'shot.dark', light: 'shot.light' };
const AXES = Object.keys(SHOT_AXES) as ShotAxis[];

/** "After · inbox · narrow · dark"; a name without any of those parts is its file name. */
const label = (s: Shot) => [s.role ? t(ROLE_KEY[s.role]) : '', s.screen.replace(/-/g, ' '), ...AXES.map((a) => (s[a] ? t(VALUE_KEY[s[a]!]) : ''))].filter(Boolean).join(' · ') || base(s.path);

/** The sets each place drew, by its key, so a switch or the opened view finds them without reading the report again. */
const placed = new Map<string, ShotSet[]>();
/** The switches of each set, by place and screen: they stay as they were when the card is drawn again. */
const picks = new Map<string, ShotPick>();
const pickId = (key: string, set: ShotSet) => `${key}|${set.screen}`;
/** The kept switches, less a value the set no longer has. */
function pickOf(key: string, set: ShotSet): ShotPick {
  const pick = firstPick(set), kept = picks.get(pickId(key, set)) ?? {};
  for (const a of AXES) if (kept[a] && set.axes[a]?.includes(kept[a]!)) pick[a] = kept[a];
  return pick;
}

/**
 * A report's files split into its screenshots, as thumbnails, and the rest, which stay files. `key` names the place
 * (a card, an inbox row, a summary) so its switches are its own.
 */
export function shotsOf(files: string[], key: string) {
  const { sets, rest } = place(files, key);
  if (!sets.length) return { html: '', rest };
  return { html: `<div class="shots" data-key="${esc(key)}">${sets.map((s, i) => setHtml(key, i, s)).join('')}</div>`, rest };
}

/** A list's images grouped into sets and kept under `key`, for the opened view to step through. */
function place(files: string[], key: string) {
  const out = shotSets(files);
  placed.delete(key);
  if (!out.sets.length) return out;
  placed.set(key, out.sets);
  // Places drawn long ago and gone from the screen are forgotten first, with their switches.
  if (placed.size > 400) {
    const old = placed.keys().next().value!;
    placed.delete(old);
    for (const p of picks.keys()) if (p.startsWith(`${old}|`)) picks.delete(p);
  }
  return out;
}

/**
 * The files a user sent with a message: its images as thumbnails, like a report's, and the rest as chips, each kind
 * in one row that scrolls sideways (T-0241).
 */
export function sentFiles(files: string[], key: string) {
  const { sets, rest } = place(files, key);
  const shots = sets.length ? strip(sets.map((s, i) => setHtml(key, i, s)).join(''), 'shots', `data-key="${esc(key)}"`) : '';
  return `${shots}${rest.length ? strip(rest.map(sentChip).join(''), 'sent-files') : ''}`;
}

/**
 * The images of a composer's attachments, kept under `key` so a chip's preview opens them. The function it returns
 * gives a chip its preview, or nothing for a file that is not an image.
 */
export function placeAttached(files: string[], key: string) {
  place(files, key);
  return (f: string) => {
    const p = f.trim();
    if (!isImagePath(p) || !isLocalPath(p) || broken.has(p)) return '';
    return `<button type="button" class="fthumb" data-action="shot-open" data-key="${esc(key)}" data-path="${esc(p)}" aria-label="${esc(base(p))}"><img src="${esc(shotUrl(p))}" alt="" draggable="false"></button>`;
  };
}

/**
 * Files that are not screenshots, as one-line chips that open them. With `key` (a result card), a patch's chip is
 * followed by its counts and a button that opens it in the card, under the chips (ui/chatDiff.ts).
 */
export function fileChips(files: string[], key?: string) {
  if (!files.length) return '';
  const chip = (f: string) => `<a class="fchip" tabindex="0" role="link" data-action="open-file" data-path="${esc(f)}" data-tip="${esc(f)}">${sym('s-doc')}<span class="fn nm">${nameHtml(base(f))}</span></a>`;
  const one = (f: string) => {
    const sum = key === undefined ? '' : diffSumHtml(key, f);
    return sum ? `<span class="fdiff">${chip(f)}${sum}</span>` : chip(f);
  };
  return `<span class="rfiles">${files.map(one).join('')}</span>${key === undefined ? '' : diffStacksHtml(key, files)}`;
}

function setHtml(key: string, i: number, set: ShotSet) {
  const pick = pickOf(key, set);
  const v = setView(set, pick);
  const sw = AXES.filter((a) => set.axes[a]).map((a) => `<span class="seg" role="radiogroup" aria-label="${esc(t(AXIS_KEY[a]))}">${set.axes[a]!.map((val) => `<button type="button" data-action="shot-axis" data-key="${esc(key)}" data-i="${i}" data-axis="${a}" data-v="${val}" role="radio" aria-checked="${pick[a] === val}" tabindex="${pick[a] === val ? 0 : -1}">${t(VALUE_KEY[val])}</button>`).join('')}</span>`);
  // The count is of the shots behind the switches; the others are all in sight.
  const n = set.shots.length - v.extras.length;
  const count = v.hidden ? `<span class="gap"></span><span class="shot-n" data-tip="${esc(t('shot.count', { n }))}">${sym('s-image')}${n}</span>` : '';
  // A screen told by its name's words gets its name above it; a lone image with nothing to tell it by is captioned
  // with its file name instead.
  const tagged = set.shots.some((s) => shotTags(s).length);
  const row = (tagged && set.screen) || sw.length || count ? `<div class="shot-row">${tagged && set.screen ? `<b>${esc(set.screen.replace(/-/g, ' '))}</b>` : ''}${sw.join('')}${count}</div>` : '';
  const head = (text: string) => `<span class="shot-h">${esc(text)}</span>`;
  // Two columns on every row: the before/after pair first, then each shot without a role, labelled by its own parts.
  const cols = [
    ...v.cols.map((c) => `<div class="shot-col">${head(t(ROLE_KEY[c.role]))}${c.shot ? thumb(c.shot, '') : '<span class="shot none"></span>'}</div>`),
    ...v.extras.map((x) => {
      const tags = shotTags(x).map((w) => t(VALUE_KEY[w])).join(' · ');
      return `<div class="shot-col">${tags ? head(tags) : ''}${thumb(x, tags ? '' : base(x.path))}</div>`;
    }),
  ].join('');
  return `<div class="shot-set" data-i="${i}">${row}<div class="shot-grid">${cols}</div></div>`;
}

/** Files that failed to load, so a redrawn card does not try them again. */
const broken = new Set<string>();

function thumb(s: Shot, cap: string) {
  const l = label(s);
  const capHtml = cap ? `<span class="shot-l nm">${nameHtml(cap)}</span>` : '';
  if (broken.has(s.path)) return `<span class="shot broken" data-path="${esc(s.path)}" data-tip="${esc(s.path)}"><img alt="">${capHtml}</span>`;
  return `<button type="button" class="shot" data-action="shot-open" data-path="${esc(s.path)}" data-tip="${esc(s.path)}" aria-label="${esc(`${l}, ${base(s.path)}`)}"><img src="${esc(shotUrl(s.path))}" alt="" loading="lazy" draggable="false">${capHtml}</button>`;
}

/** A thumbnail whose file is gone keeps its place, without a broken image. */
export function markBrokenShot(e: Event) {
  const img = e.target;
  const el = img instanceof HTMLImageElement ? img.closest<HTMLElement>('.shot, .fthumb') : null;
  if (!el?.dataset.path) return;
  broken.add(el.dataset.path);
  // An attachment whose image cannot be read is a file chip like any other.
  if (el.classList.contains('fthumb')) { el.outerHTML = sym('s-doc'); return; }
  el.classList.add('broken');
  el.removeAttribute('data-action');
  el.setAttribute('aria-disabled', 'true');
}

/** A switch above a set: shows the pair it picks, with the focus kept on the switch. */
export function pickAxis(el: HTMLElement) {
  if (el.closest('#dlg')) { dlgAxis(el.dataset.axis ?? '', el.dataset.v ?? ''); return; }
  const key = el.dataset.key ?? '', i = Number(el.dataset.i), axis = el.dataset.axis as ShotAxis;
  const set = placed.get(key)?.[i];
  const box = el.closest<HTMLElement>('.shot-set');
  if (!set || !box || !set.axes[axis]) return;
  picks.set(pickId(key, set), { ...pickOf(key, set), [axis]: el.dataset.v });
  box.outerHTML = setHtml(key, i, set);
  document.querySelector<HTMLElement>(`.shots[data-key="${CSS.escape(key)}"] > .shot-set[data-i="${i}"] [data-action="shot-axis"][data-axis="${axis}"][data-v="${CSS.escape(el.dataset.v ?? '')}"]`)?.focus();
}

/** A decision option's picture (T-0366): the decision, the option it shows, and that option's page if it has one. */
type Opt = { dec: string; option: string; url: string | null };
type Item = { shot: Shot; set: ShotSet; opt?: Opt };

let items: Item[] = [];
let at = 0;

export function shotOpen() {
  const root = $('#dlg');
  return !root.hidden && root.dataset.key === 'shot';
}

/** Opens the clicked thumbnail; every shot of the same report comes along. */
export function openShot(el: HTMLElement) {
  const root = $('#dlg');
  if (!root.hidden && !shotOpen()) return;
  const sets = placed.get(el.dataset.key ?? el.closest<HTMLElement>('.shots')?.dataset.key ?? '') ?? [];
  items = sets.flatMap((set) => set.shots.map((shot) => ({ shot, set })));
  at = items.findIndex((x) => x.shot.path === el.dataset.path);
  if (at < 0) return;
  if (!shotOpen()) layerOpen('shot');
  root.dataset.key = 'shot';
  root.classList.add('opening');
  root.hidden = false;
  renderShot();
  root.querySelector<HTMLButtonElement>('[data-action="shot-close"].ubtn')?.focus();
}

/**
 * A decision's option pictures (T-0366), opened at `option`'s first: every option's come along, and its foot answers
 * with the option shown.
 */
export function openOptionShots(d: Decision, option: string) {
  const root = $('#dlg');
  if (!root.hidden && !shotOpen()) return;
  const list: Item[] = optionPictures(d.refs, d.options).map((p) => {
    const shot = shotOf(p.path);
    return { shot, set: { screen: shot.screen, shots: [shot], roles: [], axes: {} }, opt: { dec: d.id, option: p.option, url: p.url } };
  });
  const i = list.findIndex((x) => x.opt?.option === option);
  if (i < 0) return;
  items = list;
  at = i;
  if (!shotOpen()) layerOpen('shot');
  root.dataset.key = 'shot';
  root.classList.add('opening');
  root.hidden = false;
  renderShot();
  root.querySelector<HTMLButtonElement>('[data-action="answer"]')?.focus();
}

export function stepShot(d: number) {
  if (!shotOpen() || items.length < 2) return;
  showShot((at + d + items.length) % items.length);
}

export function showShot(i: number) {
  if (!shotOpen() || !items[i]) return;
  at = i;
  const a = document.activeElement;
  const keep = a instanceof HTMLElement && $('#dlg').contains(a) ? a : null;
  const back = keep?.dataset.action === 'shot-pick' ? `[data-action="shot-pick"][data-i="${at}"]`
    : keep?.dataset.action === 'shot-axis' ? `[data-action="shot-axis"][data-axis="${keep.dataset.axis}"][data-v="${keep.dataset.v}"]`
      : keep?.dataset.action === 'shot-zoom' ? `[data-action="shot-zoom"][data-d="${keep.dataset.d}"]`
        : keep?.dataset.action ? `[data-action="${keep.dataset.action}"]` : '';
  renderShot();
  $('#dlg').classList.remove('opening');
  if (back) $('#dlg').querySelector<HTMLElement>(back)?.focus();
}

/** A switch in the opened view: the shot of the same screen that differs only in that part. */
function dlgAxis(axis: string, v: string) {
  const { shot, set } = items[at] ?? {};
  if (!shot || !set) return;
  const role = axis === 'role' ? (v as ShotRole) : shot.role;
  const pick: ShotPick = {};
  for (const a of AXES) if (set.axes[a] && shot[a]) pick[a] = shot[a]!;
  if (axis !== 'role') pick[axis as ShotAxis] = v;
  const to = pickShot(set, role, pick);
  const i = to ? items.findIndex((x) => x.shot === to) : -1;
  if (i >= 0) showShot(i);
}

function renderShot() {
  const { shot: x, set, opt } = items[at];
  const seg = (axis: ShotAxis | 'role', vals: string[], on: string | null) => `<span class="seg" role="radiogroup" aria-label="${esc(t(AXIS_KEY[axis]))}">${vals.map((val) => `<button type="button" data-action="shot-axis" data-axis="${axis}" data-v="${val}" role="radio" aria-checked="${on === val}" tabindex="${on === val ? 0 : -1}">${t(VALUE_KEY[val])}</button>`).join('')}</span>`;
  const segs = [set.roles.length > 1 ? seg('role', set.roles, x.role) : '', ...AXES.map((a) => (set.axes[a] ? seg(a, set.axes[a]!, x[a]) : ''))].join('');
  const strip = items.length > 1
    ? `<div class="shot-strip">${items.map((s, i) => `<button type="button" data-action="shot-pick" data-i="${i}" aria-pressed="${i === at}" aria-label="${esc(s.opt?.option ?? label(s.shot))}" data-tip="${esc(s.opt?.option ?? label(s.shot))}"><img src="${esc(shotUrl(s.shot.path))}" alt="" loading="lazy" draggable="false"></button>`).join('')}</div>`
    : '';
  $('#dlg').innerHTML = `<div class="dlg-back" data-action="shot-close"></div>
  <div class="dlg shot-view" role="dialog" aria-modal="true" aria-labelledby="shot-t">
    <header class="pp-hd shot-bar"><h2 id="shot-t"${opt ? '' : ' class="mono"'}>${esc(opt ? opt.option : label(x))}</h2>${items.length > 1 ? `<small>${at + 1} / ${items.length}</small>` : ''}<span class="gap"></span>
      <span class="shot-zoom" role="group" aria-label="${esc(t('shot.zoom'))}">
        <button type="button" class="ubtn" data-action="shot-zoom" data-d="-1" data-tip="${esc(t('shot.zoomOut'))}" aria-label="${esc(t('shot.zoomOut'))}"><svg aria-hidden="true"><use href="#s-minus"/></svg></button>
        <output class="shot-pct"></output>
        <button type="button" class="ubtn" data-action="shot-zoom" data-d="1" data-tip="${esc(t('shot.zoomIn'))}" aria-label="${esc(t('shot.zoomIn'))}"><svg aria-hidden="true"><use href="#s-plus"/></svg></button>
        <button type="button" class="ubtn" data-action="shot-zoom" data-d="0" data-tip="${esc(t('shot.zoomFit'))}" aria-label="${esc(t('shot.zoomFit'))}"><svg aria-hidden="true"><use href="#s-fit"/></svg></button>
      </span>
      ${opt?.url ? `<button type="button" class="ubtn" data-action="open-url" data-href="${esc(opt.url)}" data-tip="${esc(opt.url)}" aria-label="${esc(t('dec.openPage'))}"><svg aria-hidden="true"><use href="#s-globe"/></svg></button>` : ''}
      <button type="button" class="ubtn" data-action="open-file" data-path="${esc(x.path)}" data-tip="${esc(x.path)}" aria-label="${esc(t('shot.openFile'))}"><svg aria-hidden="true"><use href="#s-external"/></svg></button>
      <button type="button" class="ubtn" data-action="shot-close" data-tip="${esc(t('close'))}" aria-label="${esc(t('close'))}"><svg aria-hidden="true"><use href="#s-x"/></svg></button>
    </header>
    ${segs ? `<div class="shot-segs">${segs}</div>` : ''}
    <div class="shot-img"><img src="${esc(shotUrl(x.path))}" alt="${esc(base(x.path))}" draggable="false"></div>
    ${strip}
    ${opt ? `<div class="shot-foot"><button type="button" class="btn btn-primary" data-action="answer" data-id="${esc(opt.dec)}" data-val="${esc(opt.option)}">${esc(t('dec.choose', { option: opt.option }))}</button></div>` : ''}
  </div>`;
  // Every image opens fitted (T-0201).
  view = null;
  const img = $('#dlg').querySelector<HTMLImageElement>('.shot-img img')!;
  if (img.complete && img.naturalWidth) fitShot();
  else img.addEventListener('load', fitShot, { once: true });
  paintZoom();
}

// Zoom and pan of the opened image (T-0201). The math is shared/zoom.ts; here it is read from and drawn on the page.
let view: ZoomView | null = null;
/** The box the view was laid out for, so a resize keeps a fitted image fitted. */
let laidFor: Size = { w: 0, h: 0 };
let resizer: ResizeObserver | null = null;

/** The image's own size and the box it is drawn in, or nothing before it has loaded. */
function sizes() {
  const pane = $('#dlg').querySelector<HTMLElement>('.shot-img');
  const el = pane?.querySelector<HTMLImageElement>('img');
  if (!pane || !el?.naturalWidth || !pane.clientWidth) return null;
  return { img: { w: el.naturalWidth, h: el.naturalHeight }, box: { w: pane.clientWidth, h: pane.clientHeight }, el, pane };
}

function fitShot() {
  const s = sizes();
  if (!shotOpen() || !s) return;
  view = fitView(s.img, s.box);
  paintZoom();
  resizer ??= new ResizeObserver(refit);
  resizer.disconnect();
  resizer.observe(s.pane);
}

/** The box changed size: a fitted image stays fitted, a zoomed one stays inside the new limits. */
function refit() {
  const s = sizes();
  if (!s || !view || (s.box.w === laidFor.w && s.box.h === laidFor.h)) return;
  view = isFit(view, s.img, laidFor) ? fitView(s.img, s.box) : panBy(view, 0, 0, s.img, s.box);
  paintZoom();
}

function paintZoom() {
  const root = $('#dlg'), s = sizes();
  const pct = root.querySelector<HTMLOutputElement>('.shot-pct');
  const btn = (d: string) => root.querySelector<HTMLButtonElement>(`[data-action="shot-zoom"][data-d="${d}"]`);
  const fit = !s || !view || isFit(view, s.img, s.box);
  const had = document.activeElement;
  for (const [d, off] of [['-1', fit], ['0', fit], ['1', !s || !view || view.scale >= ZOOM_MAX - 1e-6]] as const) {
    const b = btn(d);
    if (b) b.disabled = off;
  }
  // A button disabled by its own press hands the focus to one that still works, so it stays in the view.
  if (had instanceof HTMLButtonElement && had.disabled && had.dataset.action === 'shot-zoom') {
    (root.querySelector<HTMLButtonElement>('[data-action="shot-zoom"]:not(:disabled)') ?? root.querySelector<HTMLButtonElement>('[data-action="shot-close"].ubtn'))?.focus();
  }
  if (pct) pct.textContent = s && view ? zoomLabel(view.scale) : '';
  if (!s || !view) return;
  laidFor = s.box;
  s.pane.classList.add('z');
  s.pane.classList.toggle('pan', s.img.w * view.scale > s.box.w + 0.5 || s.img.h * view.scale > s.box.h + 0.5);
  s.el.style.width = `${s.img.w}px`;
  s.el.style.height = `${s.img.h}px`;
  s.el.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
}

/** A button or key: +1 in, -1 out, 0 back to fit. */
export function zoomShot(d: number) {
  const s = sizes();
  if (!shotOpen() || !s || !view) return;
  view = d === 0 ? fitView(s.img, s.box) : stepZoom(view, d > 0 ? 1 : -1, s.img, s.box);
  paintZoom();
}

/** The window point (x, y) in the box. */
function inBox(pane: HTMLElement, x: number, y: number) {
  const r = pane.getBoundingClientRect();
  return [x - r.left - pane.clientLeft, y - r.top - pane.clientTop] as const;
}

/** The sizes when the event is on the opened image. */
const onImage = (e: Event) => {
  const s = shotOpen() ? sizes() : null;
  return s && view && e.target instanceof Node && s.pane.contains(e.target) ? s : null;
};

/** Wheel, pinch, double click and drag on the opened image; the page behind it never scrolls or zooms. */
export function wireShotZoom() {
  const root = $('#dlg');
  root.addEventListener('wheel', (e) => {
    if (!shotOpen()) return;
    const s = onImage(e);
    // Outside the image only a list that scrolls (the strip of shots) keeps its wheel.
    if (!s && !e.ctrlKey && e.target instanceof Element && e.target.closest('.shot-strip')) return;
    e.preventDefault();
    if (!s || !view) return;
    const [cx, cy] = inBox(s.pane, e.clientX, e.clientY);
    view = wheelZoom(view, e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY, e.ctrlKey, cx, cy, s.img, s.box);
    paintZoom();
  }, { passive: false });
  root.addEventListener('dblclick', (e) => {
    const s = onImage(e);
    if (!s || !view) return;
    const [cx, cy] = inBox(s.pane, e.clientX, e.clientY);
    view = toggleZoom(view, cx, cy, s.img, s.box);
    paintZoom();
  });
  let drag: { id: number; x: number; y: number } | null = null;
  root.addEventListener('pointerdown', (e) => {
    const s = onImage(e);
    if (!s || e.button !== 0 || !s.pane.classList.contains('pan')) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    s.pane.setPointerCapture(e.pointerId);
    s.pane.classList.add('grabbing');
    e.preventDefault();
  });
  root.addEventListener('pointermove', (e) => {
    const s = drag?.id === e.pointerId ? sizes() : null;
    if (!drag || !s || !view) return;
    view = panBy(view, e.clientX - drag.x, e.clientY - drag.y, s.img, s.box);
    drag = { id: drag.id, x: e.clientX, y: e.clientY };
    paintZoom();
  });
  const end = (e: PointerEvent) => {
    if (drag?.id !== e.pointerId) return;
    drag = null;
    root.querySelector('.shot-img')?.classList.remove('grabbing');
  };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
}

/** + (or =) zooms in, - out, 0 back to fit; true when the key was one of them. */
export function shotZoomKey(e: KeyboardEvent) {
  if (!shotOpen() || !view || e.ctrlKey || e.metaKey || e.altKey) return false;
  const d = e.key === '+' || e.key === '=' ? 1 : e.key === '-' || e.key === '_' ? -1 : e.key === '0' ? 0 : null;
  if (d === null) return false;
  e.preventDefault();
  zoomShot(d);
  return true;
}

export function closeShot() {
  if (!shotOpen()) return;
  const root = $('#dlg');
  root.hidden = true;
  root.innerHTML = '';
  root.dataset.key = '';
  items = [];
  view = null;
  resizer?.disconnect();
  layerClose('shot');
}
