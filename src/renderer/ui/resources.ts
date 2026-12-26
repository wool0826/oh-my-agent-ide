// The resource monitor in the window (T-0390): the top bar's chip, its popover and the Monitor view. One store of
// readings (main/resources.ts sends each on `res-sample`) and one set of parts: every place that shows a value marks
// it with `data-r="<key>"`, and each reading only writes those values (`fill`), so nothing is drawn again and nothing
// flickers. A place's markup is drawn anew only when what it lists changes (the groups, a group opened).
import { viewHead } from './viewParts';
import { segHtml } from '../../shared/segments';
import { $, S, esc, ic, ide, patchInto, sym, t, ui, worker, workerTask } from './core';
import { workerIcon } from './sidebar';
import { workerState } from '../../shared/workerState';
import { anchoredPop, ubtn } from './popup';
import { loadUsage, onUsageDraw, usageBody, usagePeriodSeg, usageStale } from './usageTab';
import {
  appTotal, bytesShort, bytesText, chartSlots, chipCut, chipFontKey, cpuAxisMax, diskUsedPct, inRange, memAxisMax, pctText, pushRing, resHigh, REST_SLOT, spark,
  stackPaths, type Metric, type ResGroup, type ResHistory, type ResPush, type ResRange, type ResSample,
} from '../../shared/resources';

/** The popover under the chip. */
const resPop = anchoredPop({ name: 'resources', kind: 'popup', stays: true, refocus: 'inside', closed: syncResWant });

const R = {
  /** The Monitor view's tab: the PC's resources, or what the tasks cost (ui/usageTab.ts). */
  tab: 'res' as 'res' | 'usage',
  ring: [] as ResSample[],
  /** The last reading's values, worked out once for every place (values()). */
  vals: null as Vals | null,
  /** Each group's colour in the Monitor's chart and table (chartSlots), worked out with the values. */
  slots: new Map<string, string>(),
  last: null as ResPush | null,
  /** The Monitor view's range and metric, and the groups whose processes its table shows. */
  range: '5m' as ResRange,
  metric: 'cpu' as Metric,
  open: new Set<string>(),
  /** What each place was last drawn for: drawn again only when it changes. */
  popKey: '',
  monKey: '',
  wantSent: null as boolean | null,
  /** The font the chip's width was measured in (chipFontKey). */
  chipFont: '',
};

// ---------- values: one set of keys for every place ----------

/** A sparkline's box; its line and the area under it are drawn into it (preserveAspectRatio none: it fills its box). */
const SW = 100;
const SH = 24;
/** The stacked chart's box. */
const CW = 600;
const CH = 150;

type Val = string | { line: string; area: string } | { d: string } | { pct: number } | { text: string; level: string };
type Vals = Record<string, Val>;

const groupName = (g: Pick<ResGroup, 'id' | 'kind'>) => (g.kind === 'ide' ? t('res.ide') : g.id);
function groupSub(g: ResGroup): string {
  if (g.kind !== 'worker') return t('res.nProcs', { n: g.n });
  const w = worker(g.id);
  return (w && (workerTask(w)?.title ?? w.title)) || t('res.nProcs', { n: g.n });
}
/** A Worker's state as the sidebar draws it (shared/workerState.ts): the spinning ring only while it works (T-0405). */
const groupState = (g: Pick<ResGroup, 'id' | 'kind'>) => {
  if (g.kind !== 'worker') return '';
  const w = worker(g.id);
  return w ? workerState(w, workerTask(w)) : 'idle';
};
const glyph = (g: Pick<ResGroup, 'id' | 'kind'>) => {
  if (g.kind !== 'worker') return `<span class="ic rr-ic" aria-hidden="true">${sym(g.kind === 'dispatcher' ? 's-chat' : g.kind === 'codex' ? 's-cpu' : 's-pulse')}</span>`;
  const w = worker(g.id);
  return w ? workerIcon(w) : ic('idle');
};

/** The groups' trend lines share one scale (a tenth at least), so a busy Worker stands out from the quiet ones. */
function groupMax(range: ResRange): number {
  let most = 0;
  for (const s of inRange(R.ring, range)) for (const g of s.groups) most = Math.max(most, g.cpu);
  return Math.max(10, Math.ceil(most / 10) * 10);
}

/** Every value of the last reading, by key: worked out once a reading (or a range, metric or language change). */
function values(): Vals {
  const v = (R.vals ??= computeValues());
  // A group's second line follows the app's state (a Worker's task), not the readings: never kept.
  for (const g of R.last?.sample.groups ?? []) v[`g-${g.id}-sub`] = groupSub(g);
  return v;
}

const slotOf = (id: string) => R.slots.get(id) ?? REST_SLOT;
/** The groups with a colour of their own, and the rest. */
const chartGroups = (s: ResSample) => ({ own: s.groups.filter((g) => slotOf(g.id) !== REST_SLOT), rest: s.groups.filter((g) => slotOf(g.id) === REST_SLOT) });

function computeValues(): Vals {
  const p = R.last;
  if (!p) return {};
  const s = p.sample;
  const app = appTotal(s);
  const memPct = s.memTotal ? (s.mem / s.memTotal) * 100 : 0;
  const workers = s.groups.filter((g) => g.kind === 'worker').length;
  const v: Vals = {
    'pc-cpu': pctText(s.cpu),
    'pc-mem': pctText(memPct),
    'pc-mem-sub': t('res.ofTotal', { v: bytesText(s.mem), total: bytesText(s.memTotal) }),
    'pc-sub': `${t('res.cores', { n: p.cores })} · ${bytesText(s.memTotal)}`,
    'app-cpu': `${pctText(app.cpu)} ${t('res.app')}`,
    'app-mem': `${bytesText(app.mem)} ${t('res.app')}`,
    'app-n': t('res.nProcs', { n: app.n }),
    'app-n-v': String(app.n),
    'app-tot': `${pctText(app.cpu)} · ${bytesText(app.mem)}`,
    'app-workers': t('res.nWorkers', { n: workers }),
    'chip-mem': bytesShort(s.mem),
    'pc-cpu-s': spark(R.ring, '5m', 'cpu', 100, SW, SH),
    'pc-mem-s': spark(R.ring, '5m', 'mem', s.memTotal, SW, SH),
    'mon-cpu-s': spark(R.ring, R.range, 'cpu', 100, SW, SH),
    'mon-mem-s': spark(R.ring, R.range, 'mem', s.memTotal, SW, SH),
  };
  if (s.memCache !== undefined) v['mem-cache'] = bytesText(s.memCache);
  if (s.memPressure) v['mem-pr'] = { text: t(`res.p.${s.memPressure}`), level: s.memPressure };
  if (p.disk) {
    v['disk-free'] = `${t('res.disk', { root: p.disk.root })} · ${t('res.free', { v: bytesText(p.disk.free) })}`;
    v['disk-v'] = bytesText(p.disk.free);
    v['disk-sub'] = t('res.freeOf', { total: bytesText(p.disk.total) });
    v['disk-m'] = { pct: diskUsedPct(p.disk) };
  }
  const gmax = groupMax('5m');
  for (const g of s.groups) {
    v[`g-${g.id}-cpu`] = pctText(g.cpu);
    v[`g-${g.id}-mem`] = bytesText(g.mem);
    v[`g-${g.id}-n`] = String(g.n);
    v[`g-${g.id}-s`] = spark(R.ring, '5m', 'cpu', gmax, SW, SH, g.id);
  }
  // The stacked chart: a band for each group with a colour, one for the rest, and for CPU the whole computer's line over them.
  R.slots = chartSlots(R.ring, R.metric, R.slots);
  const { own, rest } = chartGroups(s);
  const max = R.metric === 'cpu' ? cpuAxisMax(R.ring, R.range) : memAxisMax(R.ring, R.range);
  stackPaths(R.ring, R.range, R.metric, [...own.map((g) => [g.id]), rest.map((g) => g.id)], max, CW, CH).forEach((d, i) => { v[own[i] ? `stk-${own[i].id}` : 'stk-rest'] = { d }; });
  v['stk-tl'] = { d: R.metric === 'cpu' ? spark(R.ring, R.range, 'cpu', max, CW, CH).line : '' };
  v['ax-top'] = R.metric === 'cpu' ? `${max}%` : bytesText(max);
  v['ax-mid'] = R.metric === 'cpu' ? `${max / 2}%` : bytesText(max / 2);
  return v;
}

/** Writes the values into a place: text, a sparkline's two paths, a path, a meter. Only what differs is touched. */
function fill(root: ParentNode, v: Vals) {
  for (const el of root.querySelectorAll<HTMLElement | SVGElement>('[data-r]')) {
    const x = v[el.dataset.r ?? ''];
    if (x === undefined) continue;
    if (typeof x === 'string') { if (el.textContent !== x) el.textContent = x; continue; }
    if ('line' in x) { setD(el.querySelector('.l'), x.line); setD(el.querySelector('.a'), x.area); continue; }
    if ('d' in x) { setD(el, x.d); continue; }
    if ('level' in x) {
      if (el.textContent !== x.text) el.textContent = x.text;
      if (el.dataset.level !== x.level) el.dataset.level = x.level;
      continue;
    }
    const bar = el.firstElementChild as HTMLElement | null;
    const w = `${x.pct}%`;
    if (bar && bar.style.width !== w) bar.style.width = w;
    el.setAttribute('aria-valuenow', String(x.pct));
    el.dataset.level = x.pct >= 90 ? 'critical' : x.pct >= 75 ? 'caution' : 'ok';
  }
}
function setD(el: Element | null, d: string) {
  if (el && el.getAttribute('d') !== d) el.setAttribute('d', d);
}

// ---------- parts: the same markup in the popover and the view ----------

const sparkSvg = (key: string, cls = '') => `<svg class="spk ${cls}" data-r="${key}" viewBox="0 0 ${SW} ${SH}" preserveAspectRatio="none" aria-hidden="true"><path class="a"/><path class="l"/></svg>`;
const meter = (key: string, label: string) => `<span class="meter" role="meter" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" data-r="${key}"><i></i></span>`;
const rangeSeg = () => segHtml({ label: t('res.range'), action: 'res-range', cur: R.range, cls: 'seg-s', opts: [{ v: '5m', label: t('res.5m') }, { v: '1h', label: t('res.1h') }] });
/** The view's header: its title, the resources / usage switch, and on the right what the open tab sets. */
const monHead = (right = '') => viewHead(t('nav.monitor'), segHtml({ label: t('nav.monitor'), action: 'mon-tab', cur: R.tab, cls: 'seg-s mon-tabs', opts: [{ v: 'res', label: t('res.title') }, { v: 'usage', label: t('usg.title') }] })
  + (right && `<span class="vhead-r">${right}</span>`));
const metricSeg = () => segHtml({ label: t('res.metric'), action: 'res-metric', cur: R.metric, cls: 'seg-s', opts: [{ v: 'cpu', label: t('res.cpu') }, { v: 'mem', label: t('res.mem') }] });

/** A group's row in the popover: its glyph and name, its trend, CPU and memory. A Worker's opens that Worker. */
function groupRow(g: ResGroup): string {
  const inner = `${glyph(g)}<span class="rn"><b>${esc(groupName(g))}</b><small data-r="g-${esc(g.id)}-sub"></small></span><span class="rs">${sparkSvg(`g-${esc(g.id)}-s`)}</span><b class="rc" data-r="g-${esc(g.id)}-cpu"></b><span class="rm" data-r="g-${esc(g.id)}-mem"></span>`;
  return g.kind === 'worker'
    ? `<button type="button" class="rr" data-action="open-worker" data-id="${esc(g.id)}" aria-label="${esc(t('res.openWorker', { id: g.id }))}">${inner}</button>`
    : `<div class="rr">${inner}</div>`;
}

/** What a place lists: the groups, and each Worker's state, so its glyph follows a Worker that starts or stops. */
const groupsKey = (s: ResSample | undefined) => (s ? s.groups.map((g) => `${g.id}:${g.kind}:${groupState(g)}`).join() : '');

// ---------- the chip ----------

/** Checks the chip's room when the strip, anything on it or the chip's figures change size (initResources). */
let chipWatch: ResizeObserver | null = null;

function drawChip() {
  const chip = document.getElementById('res-btn');
  const p = R.last;
  if (!chip || !p) return;
  if (!chip.firstElementChild) {
    chip.innerHTML = `<span class="rin"><span class="rk">${esc(t('res.cpu'))}</span><b data-r="pc-cpu"></b><span class="rk">${esc(t('res.memShort'))}</span><b data-r="chip-mem"></b></span>`;
    chipWatch?.observe(chip.firstElementChild!);
  }
  const v = values();
  fill(chip, v);
  // The memory in use with its total and share: in the label and the tooltip, as the chip has no room for them.
  const label = t('res.chip', { cpu: v['pc-cpu'] as string, mem: v['pc-mem-sub'] as string, pct: v['pc-mem'] as string });
  if (chip.getAttribute('aria-label') !== label) chip.setAttribute('aria-label', label);
  if (chip.dataset.tip !== label) chip.dataset.tip = label;
  const tone = resHigh(p.sample) ? 'warning' : '';
  if ((chip.dataset.tone ?? '') !== tone) { if (tone) chip.dataset.tone = tone; else delete chip.dataset.tone; }
  chip.hidden = false;
  fitChip();
  return v;
}

/** The widest the chip's values get (pctText, bytesShort): its width, so it never follows what it shows. */
const WIDEST: Vals[] = [{ 'pc-cpu': '100%', 'chip-mem': '999M' }, { 'pc-cpu': '100%', 'chip-mem': '99.9G' }];

/**
 * Sets the chip's width to what it needs with its widest values, measured in the font in use (T-0407): a width in
 * `ch` guessed in styles.css fell short where a font's `%` is wider, and the chip was never shown (CI on Windows).
 * False when the chip is not laid out (it measures 0).
 */
function sizeChip(chip: HTMLElement, inner: HTMLElement): boolean {
  const was = [...inner.querySelectorAll<HTMLElement>('[data-r]')].map((el) => [el, el.textContent] as const);
  const w = Math.max(...WIDEST.map((x) => { fill(chip, x); return Math.ceil(inner.scrollWidth); }));
  for (const [el, text] of was) el.textContent = text;
  if (w <= 0) return false;
  if (chip.style.flexBasis !== `${w}px`) chip.style.flexBasis = `${w}px`;
  return true;
}

/**
 * The chip is in the strip only when the strip gives it the room it needs whole (shared chipCut); otherwise it is out
 * of it (styles.css .reschip.cut), with no blank gap where it was (T-0446). It is laid out without the cut and checked in one go, so
 * nothing in between is painted. Its width is measured again when its font changes (`again`: a font that loaded).
 */
function fitChip(again = false) {
  const chip = document.getElementById('res-btn');
  const inner = chip?.querySelector<HTMLElement>('.rin');
  if (!chip || !inner || chip.hidden) return;
  if (chip.style.visibility) chip.style.visibility = '';
  if (chip.classList.contains('cut')) chip.classList.remove('cut');
  const font = chipFontKey(getComputedStyle(chip), window.devicePixelRatio);
  if ((again || font !== R.chipFont || !chip.style.flexBasis) && sizeChip(chip, inner)) R.chipFont = font;
  const cut = chipCut(chip.clientWidth, inner.scrollWidth);
  if (cut) chip.classList.add('cut');
  if (cut) hideResPop();
}

// ---------- the popover ----------

function popHtml(s: ResSample): string {
  return `<section class="ua"><header>${sym('s-cpu')}<span class="who"><b>${esc(t('res.pc'))}</b><small data-r="pc-sub"></small></span></header>
    <div class="uws">
      <div class="uw rw"><span class="wl">${esc(t('res.cpu'))}</span><b data-r="pc-cpu"></b><span class="rbox">${sparkSvg('pc-cpu-s')}</span><small data-r="app-cpu"></small></div>
      <div class="uw rw"><span class="wl">${esc(t('res.mem'))}</span><b data-r="pc-mem"></b><span class="rbox">${sparkSvg('pc-mem-s', 'mem')}</span><small data-r="pc-mem-sub"></small></div>
    </div></section>
  <section class="ua rgrp"><header>${sym('s-pulse')}<span class="who"><b>${esc(t('res.app'))}</b><small data-r="app-n"></small></span><time data-r="app-tot"></time></header>
    <div class="rlist">${s.groups.map(groupRow).join('')}</div></section>
  <footer class="ufoot"><span class="uft"><span data-r="disk-free"></span></span>${ubtn('res-monitor', 's-pulse', t('res.open'))}</footer>`;
}

function drawPop() {
  const el = $('#res-pop');
  const s = R.last?.sample;
  if (!s) { patchInto(el, `<section class="ua bare"><p>${esc(t('res.wait'))}</p></section>`); R.popKey = ''; return; }
  const key = `${groupsKey(s)}|${S?.settings.language}`;
  // Patched (ui/patch.ts, T-0395): rows that stay keep their elements, their focus and their hover.
  if (key !== R.popKey) { patchInto(el, popHtml(s)); R.popKey = key; }
  fill(el, values());
}

/** The chip's press: the popover opens under it, or closes. `keys`: it came from the keyboard, which goes into it. */
export function toggleResPop(keys = false) {
  if (resPop.isOpen()) { hideResPop(); return; }
  const el = $('#res-pop');
  R.popKey = '';
  drawPop();
  resPop.open(el, () => $('#res-btn'));
  syncResWant();
  if (keys) el.querySelector<HTMLElement>('button')?.focus();
}

export function hideResPop() {
  resPop.close();
}

// ---------- the Monitor view ----------

/** The memory card's last line: the file cache (not in the memory in use) and macOS's pressure, where the system gives them. */
function memFoot(s: ResSample): string {
  const kv = [
    s.memCache !== undefined ? `<span><span>${esc(t('res.cached'))}</span><b data-r="mem-cache"></b></span>` : '',
    s.memPressure ? `<span><span>${esc(t('res.pressure'))}</span><b class="mpr" data-r="mem-pr"></b></span>` : '',
  ].join('');
  return kv ? `<div class="mkv">${kv}</div>` : '';
}

const statCard = (label: string, value: string, sub: string, viz: string) =>
  `<div class="mcard mstat"><div class="rch-h"><span>${esc(label)}</span><b data-r="${value}"></b><small data-r="${sub}"></small></div>${viz}</div>`;

function tableBody(g: ResGroup, slot: string): string {
  const id = esc(g.id);
  const open = R.open.has(g.id);
  const exp = `<button type="button" class="btn btn-icon btn-sm btn-ghost mexp${open ? ' on' : ''}" data-action="res-expand" data-id="${id}" aria-expanded="${open}" aria-label="${esc(t('res.expand', { name: groupName(g) }))}" data-tip="${esc(t('res.procs'))}">${sym('s-chev')}</button>`;
  const act = g.kind === 'worker'
    ? `<button type="button" class="btn btn-icon btn-ghost row-act open" data-action="open-worker" data-id="${id}" aria-label="${esc(t('res.openWorker', { id: g.id }))}" data-tip="${esc(t('res.openWorker', { id: g.id }))}">${sym('s-arrow')}</button>`
    : '';
  return `<tbody class="mgrp" data-id="${id}"><tr class="mg"><td>${exp}</td><td><span class="mn">${glyph(g)}<span class="rn"><b>${esc(groupName(g))}</b><small data-r="g-${id}-sub"></small></span></span></td><td class="num" data-r="g-${id}-cpu"></td><td class="num" data-r="g-${id}-mem"></td><td class="num" data-r="g-${id}-n"></td><td class="mtrend">${sparkSvg(`g-${id}-s`, slot)}</td><td class="macts">${act}</td></tr></tbody>`;
}

function monHtml(s: ResSample): string {
  const { own, rest } = chartGroups(s);
  const legend = own.map((g) => `<span class="lg"><i class="${slotOf(g.id)}"></i>${esc(groupName(g))}</span>`).join('')
    + (rest.length ? `<span class="lg"><i class="${REST_SLOT}"></i>${esc(t('res.rest', { n: rest.length }))}</span>` : '')
    + (R.metric === 'cpu' ? `<span class="lg"><i class="tl"></i>${esc(t('res.pc'))}</span>` : '');
  const grid = [0.25, 0.5, 0.75, 1].map((k) => { const y = (CH - k * (CH - 2) - 1).toFixed(1); return `<line class="g" x1="0" x2="${CW}" y1="${y}" y2="${y}"/>`; }).join('');
  const layers = own.map((g) => `<path class="ly ${slotOf(g.id)}" data-r="stk-${esc(g.id)}"/>`).join('')
    + (rest.length ? `<path class="ly ${REST_SLOT}" data-r="stk-rest"/>` : '');
  return `${monHead(rangeSeg())}
  <div class="mon scroll">
    <div class="mon-stats">
      ${statCard(t('res.cpu'), 'pc-cpu', 'app-cpu', sparkSvg('mon-cpu-s'))}
      ${statCard(t('res.mem'), 'pc-mem', 'pc-mem-sub', sparkSvg('mon-mem-s', 'mem') + memFoot(s))}
      ${R.last?.disk ? statCard(t('res.disk', { root: R.last.disk.root }), 'disk-v', 'disk-sub', meter('disk-m', t('res.disk', { root: R.last.disk.root }))) : ''}
      ${statCard(t('res.procs'), 'app-n-v', 'app-workers', '')}
    </div>
    <section class="mcard mchart" aria-label="${esc(t('res.app'))}"><div class="mch-h">${metricSeg()}<span class="mlg">${legend}</span></div>
      <div class="mplot"><span class="ax"><i data-r="ax-top"></i><i data-r="ax-mid"></i><i>0</i></span><svg class="stk" viewBox="0 0 ${CW} ${CH}" preserveAspectRatio="none" aria-hidden="true">${grid}${layers}<path class="tl" data-r="stk-tl"/></svg></div></section>
    <section class="mcard mtbl"><table><thead><tr><th><span class="sr-only">${esc(t('res.procs'))}</span></th><th>${esc(t('res.name'))}</th><th class="num">${esc(t('res.cpu'))}</th><th class="num">${esc(t('res.mem'))}</th><th class="num">${esc(t('res.procs'))}</th><th class="mtrend">${esc(t('res.trend'))}</th><th></th></tr></thead>
      ${s.groups.map((g) => tableBody(g, slotOf(g.id))).join('')}</table></section>
  </div>`;
}

/** The processes of an opened group, by name, as rows under it: drawn anew with each reading (they hold no controls). */
function fillKids(root: HTMLElement) {
  const procs = R.last?.procs ?? {};
  for (const body of root.querySelectorAll<HTMLElement>('tbody.mgrp')) {
    const id = body.dataset.id ?? '';
    const rows = R.open.has(id) ? (procs[id] ?? []).map((p) => `<tr class="mk"><td></td><td><span class="kn">${esc(p.n > 1 ? `${p.name} × ${p.n}` : p.name)}</span></td><td class="num">${esc(pctText(p.cpu))}</td><td class="num">${esc(bytesText(p.mem))}</td><td class="num">${p.n}</td><td></td><td></td></tr>`).join('') : '';
    const n = R.open.has(id) ? (procs[id] ?? []).length : 0;
    if (body.dataset.kids === rows && body.querySelectorAll('tr.mk').length === n) continue;
    body.dataset.kids = rows;
    body.querySelectorAll('tr.mk').forEach((r) => r.remove());
    if (rows) body.insertAdjacentHTML('beforeend', rows);
  }
}

/** Draws the Monitor view: its markup when what it lists changed (or `force`), then the values. */
export function renderMonitor(force = false) {
  if (ui.view !== 'monitor') return;
  const root = $('#mon-main');
  if (R.tab === 'usage') {
    // Drawn whole each time (it holds no live figures); patched, so the switches keep their focus.
    patchInto(root, `${monHead(usagePeriodSeg())}${usageBody()}`);
    R.monKey = '';
    return;
  }
  const s = R.last?.sample;
  if (!s) {
    if (force || !root.querySelector('.mon-wait')) patchInto(root, `${monHead()}<div class="mon-wait empty" role="status">${esc(t('res.wait'))}</div>`);
    R.monKey = '';
    return;
  }
  // The values first: they work out the groups' colours, which the markup has.
  const v = values();
  const key = `${groupsKey(s)}|${[...R.slots.values()].join()}|${R.range}|${R.metric}|${[...R.open].join()}|${!!R.last?.disk}|${s.memCache !== undefined}|${!!s.memPressure}|${S?.settings.language}`;
  // Patched (ui/patch.ts, T-0395): what stays keeps its element, its focus and the list's scroll.
  if (force || key !== R.monKey) { patchInto(root, monHtml(s)); R.monKey = key; }
  fill(root, v);
  fillKids(root);
}

export function pickMonTab(v: string | undefined) {
  if ((v !== 'res' && v !== 'usage') || v === R.tab) return;
  R.tab = v;
  renderMonitor(true);
  if (v === 'usage') loadUsage();
}

export function pickResRange(v: string | undefined) {
  if (v !== '5m' && v !== '1h') return;
  R.range = v;
  R.vals = null;
  renderMonitor();
}

export function pickResMetric(v: string | undefined) {
  if (v !== 'cpu' && v !== 'mem') return;
  R.metric = v;
  R.vals = null;
  renderMonitor();
}

export function toggleResGroup(id: string | undefined) {
  if (!id) return;
  if (R.open.has(id)) R.open.delete(id); else R.open.add(id);
  renderMonitor();
}

// ---------- the readings ----------

/** Main reads every 5 s while the popover or the Monitor view shows the readings, else every 15 s. */
export function syncResWant() {
  const full = resPop.isOpen() || ui.view === 'monitor';
  if (full === R.wantSent) return;
  R.wantSent = full;
  void ide.call('res:want', full).catch(() => { R.wantSent = null; });
}

function take(p: ResPush) {
  if (p.ring) { R.ring = p.ring.slice(); R.slots = new Map(); } else pushRing(R.ring, p.sample);
  R.last = p;
  R.vals = null;
  // A group gone from the readings is no longer opened.
  for (const id of R.open) if (!p.sample.groups.some((g) => g.id === id)) R.open.delete(id);
  drawChip();
  if (resPop.isOpen()) drawPop();
  renderMonitor();
}

/** Starts listening, then takes what main kept so far. */
export function initResources() {
  onUsageDraw(() => renderMonitor(true));
  // Its width follows the strip, not what it shows: its room is checked whenever the strip or anything on it changes
  // size (a cut chip has no size of its own to watch), and its figures' width when the text changes size.
  const chip = document.getElementById('res-btn');
  const bar = chip?.parentElement;
  if (chip && bar && typeof ResizeObserver !== 'undefined') {
    // In the next frame, as the view tabs' fit (sidebar.ts viewTips): taking the chip out of the strip inside the
    // observer's call would resize what it watches again in the same round.
    let queued = false;
    const soon = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; fitChip(); }); };
    // Not painted clipped for that one frame: hidden in place (no size changes) until fitChip decides.
    chipWatch = new ResizeObserver(() => {
      const inner = chip.querySelector<HTMLElement>('.rin');
      if (inner && !chip.hidden && !chip.classList.contains('cut') && chipCut(chip.clientWidth, inner.scrollWidth)) chip.style.visibility = 'hidden';
      soon();
    });
    // And the left sidebar, whose column the view tabs start after: folding it into its rail or resizing it moves the
    // tabs without changing any size on the strip (with or without its transition, which reduced motion turns off).
    const side = document.querySelector('#win > .sidebar');
    for (const el of [bar, ...bar.children, ...(side ? [side] : [])]) chipWatch.observe(el);
  }
  // A font that loads later changes how wide the values are.
  void document.fonts?.ready.then(() => fitChip(true));
  document.fonts?.addEventListener?.('loadingdone', () => fitChip(true));
  ide.onResSample((p) => take(p as ResPush));
  void ide.call<ResHistory>('res:history').then((h) => {
    if (!h?.last) return;
    // Readings that came in while this was on its way stay after the ones kept.
    const after = R.ring.filter((s) => s.at > h.ring[h.ring.length - 1]?.at);
    R.ring = [...h.ring, ...after];
    R.last ??= h.last;
    R.vals = null;
    drawChip();
    if (resPop.isOpen()) drawPop();
    renderMonitor();
  }).catch(() => { /* the next reading draws it */ });
  syncResWant();
}

/** The language changed: every place is drawn again in it. */
/** The app's state changed (a Worker's task): the open places write their labels again. */
export function resStateChanged() {
  if (resPop.isOpen()) drawPop();
  if (ui.view === 'monitor' && R.tab === 'usage') usageStale();
  renderMonitor();
}

export function redrawResources() {
  R.vals = null;
  R.popKey = '';
  R.monKey = '';
  const chip = document.getElementById('res-btn');
  if (chip && R.last) drawChip();
  if (resPop.isOpen()) drawPop();
  renderMonitor(true);
}
