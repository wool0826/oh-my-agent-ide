// The Monitor view's usage tab (T-0578): what the tasks of a period cost (summary cards and a table grouped by task,
// Worker, repository or kind of work) and each account against its limits. The figures come from main in one read
// (`usage:report`, the same reading as the usage_report tool); the account limits are the account windows the window
// already has. A read that fails is shown as failed, never as an empty period.
import { S, esc, errLine, iconButton, ide, meterLevel, pct, sym, t } from './core';
import { clock, leftText, planName, winLabel } from './sidebar';
import { accountOutlook } from '../../shared/usageForecast';
import { formatTokens, formatUsd } from '../../shared/spend';
import { TAB_GROUPS, TAB_PERIODS, isTabGroup, isTabPeriod, type TabGroup, type TabPeriod, type TabRow, type UsageTabView } from '../../shared/usageReport';
import type { AccountView, UsageWindow } from '../../shared/types';

/** A reading is asked for again at most this often while the tab is open and the tasks change. */
const REREAD_MS = 3000;

const U = {
  period: 'today' as TabPeriod,
  group: 'task' as TabGroup,
  /** The last reading, kept while the next one is on its way; null before the first and after a period change. */
  view: null as UsageTabView | null,
  error: null as string | null,
  /** The read in flight, by its number: an answer for an older one is dropped. */
  seq: 0,
  busy: false,
  readAt: 0,
  timer: 0,
  redraw: () => {},
};

/** The Monitor draws the tab again when a reading comes in. */
export function onUsageDraw(fn: () => void) { U.redraw = fn; }

const seg = (action: string, label: string, cur: string, opts: readonly (readonly [string, string])[]) =>
  `<span class="seg seg-s" role="radiogroup" aria-label="${esc(label)}">${opts.map(([v, l]) =>
    `<button type="button" role="radio" data-action="${action}" data-v="${v}" aria-checked="${v === cur}" tabindex="${v === cur ? 0 : -1}">${esc(l)}</button>`).join('')}</span>`;

/** The period switch, in the view's header. */
export const usagePeriodSeg = () => seg('usage-period', t('usg.period'), U.period, TAB_PERIODS.map((p) => [p, t(`usg.p.${p}`)] as const));

const meter = (share: number, label: string, level = ' data-level="ok"') => {
  const v = Math.round(Math.min(100, Math.max(0, share)));
  return `<span class="meter" role="meter" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${v}"${level}><i style="width:${v}%"></i></span>`;
};

const card = (label: string, value: string, sub: string, extra = '', tip = '') =>
  `<div class="mcard mstat"><div class="rch-h"><span${tip ? ` tabindex="0" data-tip="${esc(tip)}"` : ''}>${esc(label)}</span><b>${esc(value)}</b><small>${esc(sub)}</small></div>${extra}</div>`;

function cards(v: UsageTabView): string {
  const s = v.spend;
  const day = v.today;
  return `<div class="mon-stats">
    ${card(t('usg.cost'), formatUsd(s.costUsd), t('usg.nTasks', { n: v.tasks }), '', t('usg.costTip'))}
    ${card(t('usg.tokens'), formatTokens(s.input + s.output + s.cacheRead + s.cacheWrite), t('usg.inOut', { in: formatTokens(s.input), out: formatTokens(s.output) }),
      `<div class="mkv"><span><span>${esc(t('usg.cacheRead'))}</span><b>${esc(formatTokens(s.cacheRead))}</b></span><span><span>${esc(t('usg.cacheWrite'))}</span><b>${esc(formatTokens(s.cacheWrite))}</b></span></div>`)}
    ${card(t('usg.today'), formatUsd(day.costUsd), day.budgetUsd ? `/ ${formatUsd(day.budgetUsd)}` : '', day.budgetUsd ? meter((day.costUsd / day.budgetUsd) * 100, t('usg.today'), meterLevel(Math.min(100, (day.costUsd / day.budgetUsd) * 100))) : '')}
    ${card(t('usg.over'), String(v.over), v.taskBudgetUsd ? t('usg.perTask', { v: formatUsd(v.taskBudgetUsd) }) : '')}
  </div>`;
}

/** A row's name: a kind in the app's language, and a word for the tasks with none. */
function rowName(r: TabRow, by: TabGroup): string {
  if (r.name === null) return t('usg.none');
  return by === 'kind' ? t(`usg.k.${r.name}` as Parameters<typeof t>[0]) : r.name;
}

function groupTable(v: UsageTabView): string {
  const by = U.group;
  const g = v.groups[by];
  const title = t(`usg.g.${by}`);
  const last = by === 'task' ? `<th><span class="sr-only">${esc(t('usg.over'))}</span></th>` : `<th class="num">${esc(t('usg.nCol'))}</th>`;
  const row = (r: TabRow) => {
    const name = rowName(r, by);
    const sub = r.task ? [r.task.id, r.task.repo, r.task.worker].filter(Boolean).join(' · ') : t('usg.nTasks', { n: r.n });
    const end = r.task ? (r.task.over ? `<span class="pill" data-tone="warning">${esc(t('usg.over'))}</span>` : '') : String(r.n);
    return `<tr class="mg"><td><span class="mn"><span class="rn"><b>${esc(name)}</b><small>${esc(sub)}</small></span></span></td><td class="num">${esc(formatUsd(r.cost))}</td><td class="mtrend ushare">${meter(r.share * 100, `${name}, ${t('usg.share')}`)}</td><td class="num">${end}</td></tr>`;
  };
  const more = g.more ? `<tr class="mg umore"><td>${esc(t('usg.more', { n: g.more.n }))}</td><td class="num">${esc(formatUsd(g.more.cost))}</td><td class="mtrend"></td><td></td></tr>` : '';
  const body = g.rows.length
    ? `<table><thead><tr><th>${esc(title)}</th><th class="num">${esc(t('usg.costCol'))}</th><th class="mtrend">${esc(t('usg.share'))}</th>${last}</tr></thead><tbody class="mgrp">${g.rows.map(row).join('')}${more}</tbody></table>`
    : `<div class="mon-wait empty" role="status">${esc(t('usg.empty'))}</div>`;
  return `<section class="mcard mtbl utbl" data-u="groups"><div class="mch-h">${seg('usage-group', t('usg.group'), by, TAB_GROUPS.map((x) => [x, t(`usg.g.${x}`)] as const))}</div>${body}</section>`;
}

/** An account's two windows as the popover has them: none for an Ollama server, ChatGPT's by their real length. */
function windows(a: AccountView): [{ label: string; w: UsageWindow } | null, { label: string; w: UsageWindow } | null] {
  if (a.provider === 'ollama') return [null, null];
  if (a.provider !== 'chatgpt') return [{ label: '5h', w: a.fiveHour }, { label: '7d', w: a.sevenDay }];
  return [a.windowMins?.[0] ? { label: winLabel(a.windowMins[0], '5h'), w: a.fiveHour } : null, { label: winLabel(a.windowMins?.[1], '7d'), w: a.sevenDay }];
}

/** A window's cell: its bar, its figure and the time to its reset; without a figure it says so, never 0%. */
function windowCell(win: { label: string; w: UsageWindow } | null, head: string): string {
  if (!win) return '<span class="ucell"><small>–</small></span>';
  const own = win.label !== head ? `<small>${esc(win.label)}</small>` : '';
  const v = win.w.utilization;
  if (v === null) return `<span class="ucell">${own}<span class="meter none" role="meter" aria-label="${esc(win.label)}" aria-valuemin="0" aria-valuemax="100" aria-valuetext="${esc(t('usage.noFigure'))}"></span><small>${esc(t('usage.noFigure'))}</small></span>`;
  const left = leftText(win.w.resetsAt);
  return `<span class="ucell">${own}${meter(v, win.label, meterLevel(v))}<b>${pct(v)}</b>${left ? `<small class="ureset">${esc(t('usage.resetsIn', { t: left }))}</small>` : ''}</span>`;
}

/**
 * The forecast cell (T-0579, usageForecast.ts accountOutlook): when the account runs out before its reset, that it
 * lasts, or that there is no forecast (too little data, no figure, switched off).
 */
function forecastCell(a: AccountView): string {
  const look = accountOutlook(a);
  if (look.kind === 'none') return `<span class="ucell ufc" data-fc="none"><small>${esc(t('usg.fcNone'))}</small></span>`;
  if (look.kind === 'ok') return `<span class="ucell ufc" data-fc="ok">${sym('s-check')}<span>${esc(t('usg.fcOk'))}</span></span>`;
  const win = look.win ? `<small>${esc(windows(a)[1]?.label ?? '7d')}</small>` : '';
  return `<span class="ucell ufc" data-fc="out">${sym('e-clock')}${win}<span>${esc(t('usage.runsOut', { t: clock(look.at) }))}</span></span>`;
}

/** The account table's columns, in order: a column is a heading and a cell; `on` leaves one out. */
interface AccountCol { head: string; cls?: string; on?: () => boolean; cell: (a: AccountView, v: UsageTabView) => string }
const ACCOUNT_COLS: AccountCol[] = [
  {
    head: 'usg.accounts',
    cell: (a) => `<span class="mn"><span class="rn"><b>${esc(a.label)}</b><small>${esc(planName(a) + (a.provider === 'claude' ? ` · ${t(a.kind === 'token' ? 'usage.token' : 'usage.login')}` : ''))}</small></span></span>`,
  },
  { head: '5h', cell: (a) => windowCell(windows(a)[0], '5h') },
  { head: '7d', cell: (a) => windowCell(windows(a)[1], '7d') },
  // Settings > Accounts > Run-out forecast switches it off with the chip's forecast.
  { head: 'usg.forecast', on: () => !!S?.settings.usageForecast, cell: (a) => forecastCell(a) },
  { head: 'usg.costCol', cls: 'num', cell: (a, v) => esc(formatUsd(v.accounts[a.id] ?? 0)) },
];

function accountTable(v: UsageTabView): string {
  const list = S?.accounts ?? [];
  if (!list.length) return '';
  const head = (c: AccountCol) => (c.head.startsWith('usg.') ? t(c.head as Parameters<typeof t>[0]) : c.head);
  const cls = (c: AccountCol) => (c.cls ? ` class="${c.cls}"` : '');
  const cols = ACCOUNT_COLS.filter((c) => c.on?.() ?? true);
  return `<section class="mcard mtbl utbl" data-u="accounts"><table><thead><tr>${cols.map((c) => `<th${cls(c)}>${esc(head(c))}</th>`).join('')}</tr></thead>
    <tbody class="mgrp">${list.map((a) => `<tr class="mg" data-id="${esc(a.id)}">${cols.map((c) => `<td${cls(c)}>${c.cell(a, v)}</td>`).join('')}</tr>`).join('')}</tbody></table></section>`;
}

/** The tab's body: the reading, or that it failed, or that it is on its way. */
export function usageBody(): string {
  if (U.error !== null && !U.view) {
    return `<div class="mon scroll" data-u="failed"><div class="mcard ufail" role="alert">${errLine(esc(t('usg.failed')), '', iconButton('usage-retry', 's-refresh', t('retry')))}<small>${esc(U.error)}</small></div></div>`;
  }
  const v = U.view;
  if (!v) return `<div class="mon-wait empty" role="status" data-u="wait">${esc(t('usg.wait'))}</div>`;
  const failed = U.error !== null ? `<div class="mcard ufail" role="alert">${errLine(esc(t('usg.failed')), '', iconButton('usage-retry', 's-refresh', t('retry')))}<small>${esc(U.error)}</small></div>` : '';
  return `<div class="mon scroll" data-u="${v.period}">${failed}${cards(v)}${groupTable(v)}${accountTable(v)}</div>`;
}

/** Reads the period's usage; the answer of a read that a newer one overtook is dropped. */
export function loadUsage() {
  const seq = ++U.seq;
  const period = U.period;
  clearTimeout(U.timer);
  U.timer = 0;
  U.busy = true;
  U.readAt = Date.now();
  void ide.call<UsageTabView>('usage:report', period).then((v) => {
    if (seq !== U.seq) return;
    U.view = v;
    U.error = null;
  }).catch((e: unknown) => {
    if (seq !== U.seq) return;
    U.error = e instanceof Error ? e.message : String(e);
  }).finally(() => {
    if (seq !== U.seq) return;
    U.busy = false;
    U.redraw();
  });
}

/** The tasks changed while the tab is open: read again, but not more often than every few seconds. */
export function usageStale() {
  if (U.busy || U.timer) return;
  const wait = U.readAt + REREAD_MS - Date.now();
  if (wait <= 0) loadUsage(); else U.timer = window.setTimeout(() => { U.timer = 0; loadUsage(); }, wait);
}

export function pickUsagePeriod(v: string | undefined) {
  if (!isTabPeriod(v) || v === U.period) return;
  U.period = v;
  // Another period's figures are not shown under this one's name.
  U.view = null;
  U.error = null;
  U.redraw();
  loadUsage();
}

export function pickUsageGroup(v: string | undefined) {
  if (!isTabGroup(v) || v === U.group) return;
  U.group = v;
  U.redraw();
}
