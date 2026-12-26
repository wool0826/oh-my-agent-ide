// Bot Home's tabs (T-0315, mock-up A): Overview (what bots.ts drew before), Runs (a script's runs, a filter, one run's
// diff, output and stderr; a trigger bot's turns, T-0343), Script (the version in use, earlier versions, its Run and
// Analysis settings and files, a dry run), Tools (the programs it requires, its env values and secrets, T-0343) and
// Memory (its memory file against the budget, a tidy proposed with Reject and Apply, the nightly switch, T-0346).
// Rules are in shared/botRuns.ts; main/botWatch.ts keeps the runs and versions, main/bots.ts a trigger bot's turns.

import { segHtml, type Seg } from '../../shared/segments';
import { imeKey } from '../../shared/ime';
import { analysesToday, type WatchRun } from '../../shared/botWatch';
import { SETTING_BOXES, isDefaultSetting, manifestValue, runRows, runValue, settingLabel, shownValue, type ProposalKey } from '../../shared/botBuild';
import { serverKind, serverSecrets, serverTools, type McpServerDef, type McpStatus } from '../../shared/botMcp';
import {
  RUN_FILTERS, TRIGGER_FILTERS, botTabs, byteSize, filterRuns, filterTriggerRuns, numbered, runAnalysis, runCounts, runKind, runResult, runSecs, shownTab,
  triggerCounts, triggerResult, turnMs, turnTasks, turnTime,
  type BotTab, type RunFilter, type RunOutput, type RunResult, type ScriptError, type ScriptView, type TriggerFilter,
} from '../../shared/botRuns';
import { botAutos, botMemoryFile } from '../../shared/bots';
import { budgetLabel, memoryBudget, overBudget } from '../../shared/memoryBudget';
import { usedPct } from '../../shared/memoryTidy';
import type { TriggerChoice } from '../../shared/automations';
import { clockText, fullClockText } from '../../shared/clockText';
import type { Bot, BotRun } from '../../shared/types';
import type { Key } from '../../shared/i18n';
import { armSure, settleSure } from './sure';
import { sureCls } from '../../shared/controlSize';
import { $, errLine, iconButton, esc, locale, S, skel, sym, t, toast, tryCall, ui, switchHtml } from './core';
import { autosize } from './composer';
import { restoreFields, stashFields } from './fieldDrafts';
import { focusFirst, focusLost } from './layer';
import { diffHtml, trialHtml, type Trial } from './botCard';
import { TRIG_ICON, triggerLabel } from './chat';

/** Runs the Runs tab lists; the sidebar's card counts today's among them. */
export const RUNS_SHOWN = 100;

/** How long a rollback asked once waits for its second press. */

type RunView = 'diff' | 'out' | 'stderr';

/** What each bot's tabs show: the filter, the run open below the table, the file, the version compared, the secret typed, a rollback asked once. */
interface TabState {
  /** A script's filter, or a trigger bot's (T-0343). */
  filter: RunFilter | TriggerFilter; run: string | null; view: RunView; file: string | null; compare: number | null; secret: string | null;
  /** The version a rollback was asked for once, and the versions list it was asked on: another list forgets it (T-0321). */
  sure: number | null; sureOn?: string;
  /** The last dry run, of the version it ran (T-0321). */
  trial?: Trial; trialV?: number;
}
const state = new Map<string, TabState>();
const of = (id: string) => {
  let s = state.get(id);
  if (!s) state.set(id, s = { filter: 'all', run: null, view: 'out', file: null, compare: null, secret: null, sure: null });
  return s;
};

/**
 * Data fetched from main, kept while its key holds (a new run or version changes it); the old value shows while the new
 * one loads. A failed read keeps its error, shown with a retry, until the key changes or the user retries (T-0323).
 */
interface Loaded<T> { key: string; v?: T; busy: boolean; error?: string }
/** A run's output or an earlier version that could not be read: the error, shown with a retry. */
interface Failed { failed: string }
const runsOf = new Map<string, Loaded<WatchRun[]>>();
const scriptOf = new Map<string, Loaded<ScriptView | ScriptError | null>>();
const outputs = new Map<string, RunOutput | Failed | 'loading'>();
const versions = new Map<string, { name: string; text: string }[] | null | Failed | 'loading'>();
/** The programs the version in use requires, found or not (T-0343); Check again reads them anew. */
const clisOf = new Map<string, Loaded<{ name: string; found: boolean }[]>>();
/** A bot's memory file (T-0346), read again when its size or its last tidy changes. */
const memOf = new Map<string, Loaded<string>>();
/** A tidy asked on the Memory tab: under way, its proposal (the file it was made from and the shorter text) or its error. */
const tidies = new Map<string, { busy?: boolean; before?: string; text?: string; error?: string }>();
/** Bumped after a secret is set or cleared: the Script tab reads its secrets again. */
let secretsRev = 0;
let redraw: () => void = () => {};
/** The sidebar's Bots section reads the same runs (T-0317) and is drawn again when they arrive. */
let sideRedraw: () => void = () => {};

function load<T>(c: Map<string, Loaded<T>>, id: string, key: string, fetch: () => Promise<{ ok: true; v: T } | { ok: false; error: string }>): Loaded<T> {
  let e = c.get(id);
  if (!e || e.key !== key) {
    const mine: Loaded<T> = { key, v: e?.v, busy: true };
    c.set(id, mine);
    e = mine;
    void fetch().then((r) => {
      if (c.get(id) !== mine) return;
      mine.busy = false;
      if (r.ok) mine.v = r.v;
      else mine.error = r.error;
      redraw();
      if (c === runsOf) sideRedraw();
      focusSecret();
    });
  }
  return e;
}

const watchKey = (b: Bot) => { const w = b.watch!; return [w.version, w.sha256, w.lastRunAt, w.nextRunAt, w.fails, w.blocked, w.pending].join('|'); };
const runsLoaded = (b: Bot) => load(runsOf, b.id, watchKey(b), () => tryCall<WatchRun[]>('bot:runs', b.id, RUNS_SHOWN));
const runsFor = (b: Bot) => { const e = runsLoaded(b); return e.error ? undefined : e.v; };
/** A script's newest runs for the sidebar (T-0317), newest first; read once a run or version changes, `draw` when they arrive. */
export function sideRuns(b: Bot, draw: () => void): WatchRun[] | undefined {
  sideRedraw = draw;
  return b.watch ? runsFor(b) : undefined;
}

/** The day's analysis limit, once the Script tab has read the bot's manifest; the sidebar does not read it for this. */
export function knownMax(b: Bot): number | null {
  const v = scriptOf.get(b.id)?.v;
  return v && !('error' in v) ? v.manifest.maxAnalysesPerDay : null;
}

const scriptLoaded = (b: Bot) => load(scriptOf, b.id, `${b.watch!.version}|${b.watch!.sha256}|${b.watch!.blocked}|${secretsRev}`, () => tryCall<ScriptView | ScriptError | null>('bot:script', b.id));
const scriptFor = (b: Bot) => { const e = scriptLoaded(b); return e.error ? undefined : e.v; };
let clisRev = 0;
/** Bots whose MCP servers are being listed now (Refresh), and the versions listed once by themselves (T-0344). */
const mcpBusy = new Set<string>();
const mcpAsked = new Set<string>();
const MCP_TONE: Record<McpStatus, string> = { connected: 'success', signin: 'warning', unreachable: 'danger' };
const clisLoaded = (b: Bot) => load(clisOf, b.id, `${b.watch!.version}|${b.watch!.sha256}|${(b.watch!.noCli ?? []).join()}|${clisRev}`, () => tryCall<{ name: string; found: boolean }[]>('bot:clis', b.id));

const clock = (at: string) => clockText(at, { locale: locale() });
const fullClock = (at: string) => fullClockText(at, { locale: locale() });
const iconBtn = (action: string, icon: string, label: string, attrs = '') => iconButton(action, icon, label, { attrs });
const radios = (label: string, action: string, id: string, cur: string | null, opts: Seg[], cls = '') =>
  segHtml({ label, action, cur, opts, attrs: ` data-id="${esc(id)}"`, cls: `seg-s${cls && ` ${cls}`}` });
/** A read that failed: its error and a retry, in place of what it would show (T-0323). */
const failedHtml = (error: string, id: string, what: 'runs' | 'script' | 'out' | 'ver' | 'clis' | 'mem') =>
  errLine(esc(error), 'bd-err', iconBtn('bot-retry', 's-refresh', t('retry'), ` data-id="${esc(id)}" data-v="${what}"`));
const kv = (k: string, v: string, tip = '') => `<span class="bt-kv"${tip ? ` data-tip="${esc(tip)}"` : ''}><span>${esc(k)}</span><b>${esc(v)}</b></span>`;

/**
 * Bot Home below its header: the tabs and the picked one's panel. `next`: when its triggers run next (a trigger bot's
 * Runs shows it). `draw` draws the view again when something fetched arrives.
 */
export function tabsHtml(bot: Bot, overview: string, draw: () => void, next: string | null = null): string {
  redraw = draw;
  const tabs = botTabs(bot);
  if (!tabs.length) return overview;
  const cur = shownTab(bot, ui.botTab);
  const runs = bot.watch ? runsFor(bot) : undefined;
  const names: Record<BotTab, string> = { overview: t('bot.tab.overview'), runs: t('bot.tab.runs'), script: t('bot.tab.script'), tools: t('bot.tab.tools'), memory: t('bot.memory') };
  const chars = S?.botMemory?.[bot.id];
  const small: Record<BotTab, string> = {
    overview: '', runs: bot.watch ? (runs ? String(runs.length) : '') : String(bot.runs?.length ?? 0), script: bot.watch ? `v${bot.watch.version}` : '', tools: '',
    memory: chars === undefined ? '' : usedPct(chars, memoryBudget(botMemoryFile(bot.name))) ?? '',
  };
  const bar = `<div class="seg seg-lg bt-tabs" id="bh-tabs" role="tablist" aria-label="${esc(bot.name)}">${tabs.map((v) =>
    `<button type="button" role="tab" id="bh-tabb-${v}" data-action="bot-tab" data-v="${v}" aria-selected="${v === cur}" aria-controls="bh-tab-${v}" tabindex="${v === cur ? 0 : -1}">${names[v]}${small[v] ? `<small>${esc(small[v])}</small>` : ''}</button>`).join('')}</div>`;
  const body = cur === 'runs' ? (bot.watch ? runsHtml(bot, runs) : turnsHtml(bot, next)) : cur === 'script' ? scriptHtml(bot) : cur === 'tools' ? toolsHtml(bot) : cur === 'memory' ? memoryHtml(bot) : overview;
  return `${bar}<div class="bt-panel" role="tabpanel" id="bh-tab-${cur}" aria-labelledby="bh-tabb-${cur}">${body}</div>`;
}

/* ---------- Runs ---------- */

const KIND_DOT = { changed: 'run', same: 'idle', fail: 'err' } as const;

/** A run's result in words: "Exit 1", "CLI missing · sentry-cli" (T-0340), "Changed". */
export function resultWord(k: RunResult, r: { exit?: number | null; cli?: readonly string[] }): string {
  if (k === 'exit') return t('bot.runs.r.exit', { code: r.exit ?? '–' });
  if (k === 'cli') return t('bot.runs.r.cli', { names: (r.cli ?? []).join(', ') || '–' });
  return t(`bot.runs.r.${k}` as Key);
}

const resultText = (r: WatchRun) => resultWord(runResult(r), r);

function analysisCell(r: WatchRun): string {
  const a = runAnalysis(r);
  if (!a) return '<span class="bt-dim">—</span>';
  if (a === 'dispatcher') return esc(t('bot.runs.dispatcher'));
  if ('held' in a) return `<span class="bt-warn">${esc(t(`bot.runs.h.${a.held}` as Key))}</span>`;
  return taskLink(a.task);
}

function runsHtml(bot: Bot, runs: WatchRun[] | undefined): string {
  const failed = runsOf.get(bot.id)?.error;
  if (failed) return failedHtml(failed, bot.id, 'runs');
  if (!runs) return `<div class="bh-none" aria-busy="true">${skel(2, 'mini')}</div>`;
  const s = of(bot.id);
  const w = bot.watch!;
  const n = runCounts(runs);
  const f0 = (RUN_FILTERS as readonly string[]).includes(s.filter) ? s.filter as RunFilter : 'all';
  const filter = radios(t('bot.runs.filter'), 'bot-runs-f', bot.id, f0, RUN_FILTERS.map((f) => ({ v: f, html: `${esc(t(`bot.runs.f.${f}` as Key))}<small>${n[f]}</small>` })));
  const sv = scriptFor(bot);
  const max = sv && !('error' in sv) ? String(sv.manifest.maxAnalysesPerDay) : '–';
  const next = bot.paused ? t('bot.st.paused') : w.blocked || !w.nextRunAt ? '—' : clock(w.nextRunAt);
  const bar = `<div class="bt-bar">${filter}<span class="gap"></span>${kv(t('bot.runs.today'), `${analysesToday(w, new Date())} / ${max}`)}${kv(t('bot.runs.next'), next, w.nextRunAt && !bot.paused ? fullClock(w.nextRunAt) : '')}</div>`;
  if (!runs.length) return `${bar}<div class="bh-none">${esc(t('bot.runs.none'))}</div>`;
  const shown = filterRuns(runs, f0);
  const head = ['at', 'result', 'ms', 'bytes', 'diff', 'analysis'].map((c) => `<span role="columnheader">${esc(t(`bot.runs.${c}` as Key))}</span>`).join('');
  const rows = shown.map((r) => {
    const sel = r.at === s.run;
    const kind = runKind(r);
    const diff = r.diff ? `<small class="add">+${r.diff.add}</small><small class="del">−${r.diff.del}</small>` : '<span class="bt-dim">—</span>';
    const cut = r.truncated ? `<span class="bt-warn" role="img" aria-label="${esc(t('bot.runs.truncated'))}" data-tip="${esc(t('bot.runs.truncated'))}">${sym('s-alert')}</span>` : '';
    return `<div role="row" tabindex="0" class="bt-row${sel ? ' sel' : ''}" aria-selected="${sel}" data-action="bot-run-pick" data-id="${esc(bot.id)}" data-v="${esc(r.at)}">
      <span role="cell" data-tip="${esc(fullClock(r.at))}">${esc(clock(r.at))}</span><span role="cell" class="bt-res"><span class="bdot k-${KIND_DOT[kind]}" aria-hidden="true"></span>${esc(resultText(r))}</span>
      <span role="cell" class="bt-num">${r.error && r.exit === null && !r.timedOut ? '—' : runSecs(r.ms)}</span><span role="cell" class="bt-num">${r.bytes || !r.error ? byteSize(r.bytes) : '—'}${cut}</span>
      <span role="cell" class="bt-num">${diff}</span><span role="cell">${analysisCell(r)}</span></div>`;
  }).join('');
  const table = `<div class="bt-tbl" role="table" aria-label="${esc(t('bot.tab.runs'))}"><div role="row" class="bt-th">${head}</div>${rows || `<div class="bh-none">${esc(t('none'))}</div>`}</div>`;
  const picked = runs.find((r) => r.at === s.run);
  return `${bar}${table}${picked ? runDetail(bot, picked, s) : ''}`;
}

/** A task a run made, as a link to its Worker (or to the queue while it waits). */
function taskLink(id: string): string {
  const task = S!.tasks.find((x) => x.id === id);
  if (!task) return esc(id);
  const open = task.workerId ? `data-action="open-worker" data-id="${esc(task.workerId)}"` : `data-action="open-queued" data-id="${esc(task.id)}"`;
  return `<a tabindex="0" role="link" class="bt-link" ${open} data-tip="${esc(task.title)}">${esc(task.id)}</a>`;
}

/** A trigger run's result: done, failed, or skipped by its precheck (T-0345) with its exit and last lines as the tip. */
function resultCell(r: BotRun): string {
  const res = triggerResult(r);
  // A question the user asked (T-0347) that ended well was answered.
  const said = r.ask && res === 'done' ? t('bot.last.answered') : t(`bot.last.${res}`);
  if (res !== 'skipped') return `<span role="cell" class="bt-res"><span class="bdot k-${res === 'done' ? 'done' : 'err'}" aria-hidden="true"></span>${esc(said)}</span>`;
  const exit = r.skipped?.exit;
  const word = `${t('bot.last.skipped')}${exit !== null && exit !== undefined ? ` · ${t('bot.runs.exit', { n: exit })}` : ''}`;
  return `<span role="cell" class="bt-res"${r.skipped?.tail ? ` data-tip="${esc(r.skipped.tail)}"` : ''}><span class="bdot off" aria-hidden="true"></span>${esc(word)}</span>`;
}

/**
 * A trigger bot's Runs (T-0343): its triggers' turns, newest first, with the trigger, how it ended, how long it took, the
 * tasks it made and a Rerun of that trigger; a filter, and when its triggers run next.
 */
function turnsHtml(bot: Bot, next: string | null): string {
  const s = of(bot.id);
  const runs: BotRun[] = bot.runs ?? [];
  const f0 = (TRIGGER_FILTERS as readonly string[]).includes(s.filter) ? s.filter as TriggerFilter : 'all';
  const n = triggerCounts(runs);
  const filter = radios(t('bot.runs.filter'), 'bot-runs-f', bot.id, f0, TRIGGER_FILTERS.map((f) => ({ v: f, html: `${esc(t(`bot.runs.f.${f}` as Key))}<small>${n[f]}</small>` })));
  const nextV = bot.paused ? t('bot.st.paused') : next ? clock(next) : '—';
  const bar = `<div class="bt-bar">${filter}<span class="gap"></span>${kv(t('bot.runs.next'), nextV, next && !bot.paused ? fullClock(next) : '')}</div>`;
  if (!runs.length) return `${bar}<div class="bh-none">${esc(t('bot.runs.none'))}</div>`;
  const autos = botAutos(bot, S!.automations);
  const head = ['at', 'trigger', 'result', 'ms', 'task'].map((c) => `<span role="columnheader">${esc(t(`bot.runs.${c}` as Key))}</span>`).join('') + '<span role="columnheader"></span>';
  const rows = filterTriggerRuns(runs, f0).map((r) => {
    const a = r.ask ? undefined : autos.find((x) => x.id === r.auto);
    // The user's question from the home (T-0347): no trigger to run again.
    const trig = r.ask ? `${sym('e-bubble')}<span>${esc(t('bot.runs.ask'))}</span>`
      : a ? `${sym(TRIG_ICON[a.trigger.kind === 'daily' && a.trigger.weekdays ? 'weekdays' : a.trigger.kind as TriggerChoice])}<span>${esc(triggerLabel(a))}</span>` : '<span class="bt-dim">—</span>';
    const tasks = turnTasks(r, bot.id, S!.tasks);
    const task = tasks.length ? `${taskLink(tasks[0].id)}${tasks.length > 1 ? `<small class="bt-dim"> +${tasks.length - 1}</small>` : ''}` : '<span class="bt-dim">—</span>';
    const again = a ? iconBtn('bot-rerun', 's-refresh', t('bot.runs.rerun'), ` data-id="${esc(bot.id)}" data-v="${esc(a.id)}"`) : '';
    return `<div role="row" class="bt-row">
      <span role="cell">${r.chat ? `<a tabindex="0" role="link" class="bt-link" data-action="open-chat" data-id="${esc(r.chat)}" data-tip="${esc(fullClock(r.at))}">${esc(clock(r.at))}</a>` : `<span data-tip="${esc(fullClock(r.at))}">${esc(clock(r.at))}</span>`}</span><span role="cell" class="bt-res">${trig}</span>
      ${resultCell(r)}
      <span role="cell" class="bt-num">${turnTime(turnMs(r))}</span><span role="cell">${task}</span><span role="cell">${again}</span></div>`;
  }).join('');
  return `${bar}<div class="bt-tbl bt-turns" role="table" aria-label="${esc(t('bot.tab.runs'))}"><div role="row" class="bt-th">${head}</div>${rows || `<div class="bh-none">${esc(t('none'))}</div>`}</div>`;
}

function runDetail(bot: Bot, r: WatchRun, s: TabState): string {
  const key = `${bot.id}|${r.at}`;
  let o = outputs.get(key);
  if (!o) {
    outputs.set(key, o = 'loading');
    // A call that failed shows its error with a retry (T-0323).
    void tryCall<RunOutput>('bot:runOutput', bot.id, r.at).then((x) => { outputs.set(key, !x.ok ? { failed: x.error } : x.v ?? { out: null, before: null, after: null }); redraw(); });
  }
  const views = (['diff', 'out', 'stderr'] as const).map((v) => ({ v, label: t(`bot.runs.v.${v}` as Key) }));
  const head = `<div class="bt-dh"><b data-tip="${esc(fullClock(r.at))}">${esc(clock(r.at))}</b>${radios(t('bot.runs.detail'), 'bot-run-view', bot.id, s.view, views)}<span class="gap"></span>${r.exit !== null ? kv(t('bot.runs.exitK'), String(r.exit)) : ''}
    ${iconBtn('bot-folder', 's-folder', t('bot.runs.openOut'), ` data-id="${esc(bot.id)}" data-v="out"`)}${iconBtn('bot-run-close', 's-x', t('close'), ` data-id="${esc(bot.id)}"`)}</div>`;
  let body: string;
  if (s.view === 'stderr') body = r.stderr ? `<pre class="bc-out">${esc(r.stderr)}</pre>` : `<div class="bh-none">${esc(t('none'))}</div>`;
  else if (o === 'loading') body = `<div class="bh-none" aria-busy="true">${skel(2, 'mini')}</div>`;
  else if ('failed' in o) body = failedHtml(o.failed, bot.id, 'out');
  // A failed run kept no output; only a run's output older than the ones kept is gone.
  else if (o.out === null) body = `<div class="bh-none">${esc(t(r.error ? 'none' : 'bot.runs.gone'))}</div>`;
  else if (s.view === 'out') body = `<pre class="bc-out">${esc(o.out)}</pre>`;
  else body = `<pre class="bc-diff">${diffHtml(o.before, o.after ?? '')}</pre>`;
  return `<section class="bt-detail" aria-label="${esc(fullClock(r.at))}">${head}${body}</section>`;
}

/** The error band's Output (T-0342): the Runs tab with that failed run open on its error output, shown by the filter. */
export function showFailedRun(id: string, at: string | undefined) {
  if (!at) return;
  const s = of(id);
  s.run = at;
  s.view = 'stderr';
  if (s.filter === 'changed') s.filter = 'all';
  pickTab('runs');
}

/** A row picked opens its detail on the part that tells most: the diff of a change, the error of a failure, else the output. */
export function pickRun(id: string, at: string | undefined) {
  if (!at) return;
  const s = of(id);
  if (s.run === at) { s.run = null; redraw(); return; }
  s.run = at;
  const r = runsOf.get(id)?.v?.find((x) => x.at === at);
  s.view = r?.error ? 'stderr' : r?.changed ? 'diff' : 'out';
  redraw();
}

/* ---------- Script ---------- */

function scriptHtml(bot: Bot): string {
  const v = scriptFor(bot);
  const s = of(bot.id);
  const fix = `<button type="button" class="btn btn-sm" data-action="bot-fix" data-id="${esc(bot.id)}">${sym('s-sparkle')}<span>${esc(t('bot.fix'))}</span></button>`;
  if (v === undefined || v === null || scriptOf.get(bot.id)?.error) return scriptWait(bot, v)!;
  if ('error' in v) {
    // The files in use cannot be read: the kept versions stay, to roll back to one (T-0321).
    const err = `<div class="bt-bar">${errLine(esc(v.error), 'bd-err')}<span class="gap"></span>${fix}</div>`;
    return v.versions.length ? `${err}<div class="bt-grid"><div class="bt-col">${panel('vers', t('bot.versions'), String(v.versions.length), `<div class="bt-list">${versHtml(bot, v, s, false)}</div>`)}</div></div>` : err;
  }
  const w = bot.watch!;
  const listed = v.versions.map((x) => x.v).join(',');
  if (s.sure !== null && s.sureOn !== listed) s.sure = null;
  const pill = w.blocked
    ? `<span class="pill" data-tone="warning">${sym('s-lock')}v${v.version} · ${esc(t('bot.st.approval'))}</span>`
    // When it was approved is the chip's tooltip, not a second "Approved" beside it (T-0352).
    : `<span class="pill" data-tone="success"${v.at ? ` tabindex="0" data-tip="${esc(`${t('bot.approvedAt')} ${fullClock(v.at)}`)}"` : ''}>${sym('s-check')}v${v.version} · ${esc(t('bot.approved'))}</span>`;
  const trial = `<button type="button" class="btn btn-sm" data-action="bot-trial" data-id="${esc(bot.id)}"${s.trial === 'running' || w.blocked ? ' disabled' : ''}>${sym('s-term')}<span>${esc(t('bot.trial'))}</span></button>`;
  // The watch's source (T-0344): a new version changes it, so the other one is not a choice here.
  const from = v.manifest.mcp ? 'mcp' : 'script';
  const source = segHtml({ label: t('bot.src'), cur: from, cls: 'seg-s', opts: (['script', 'mcp'] as const).map((k) => ({ v: k, label: t(`bot.src.${k}`), disabled: k !== from })) });
  const bar = `<div class="bt-bar">${source}${pill}<span class="gap"></span>${trial}${fix}</div>`;

  const vers = versHtml(bot, v, s, true);
  const left = `<div class="bt-col">${panel('vers', t('bot.versions'), String(v.versions.length), `<div class="bt-list">${vers}</div>`)}</div>`;
  // Run and Analysis (T-0343); a value bot.json left out is dimmed.
  const row = (k: string, dim: boolean, value: string) => `<span>${esc(settingLabel(t, k))}</span><span${dim ? ' class="bt-dim"' : ''}>${esc(shownValue(t, k, value))}</span>`;
  // An MCP watch's Run box names its server, tool and arguments in place of the script and runtime (T-0344).
  const run = panel('set-run', t('bot.set.run'), '', `<div class="kv bt-kvs">${runRows(v.manifest).map((k) => row(k, isDefaultSetting(v.manifest, k), runValue(v.manifest, k))).join('')}</div>`);
  const analysis = panel('set-analysis', t('bot.set.analysis'), '', `<div class="kv bt-kvs">${SETTING_BOXES.analysis.map((k: ProposalKey) => row(k, isDefaultSetting(v.manifest, k), manifestValue(v.manifest, k))).join('')}</div>`);
  const settings = `<div class="bt-col">${run}${analysis}</div>`;
  return `${bar}${s.trial && (s.trial === 'running' || s.trialV === v.version) ? trialHtml(s.trial) : ''}<div class="bt-grid">${left}${settings}</div>${filesHtml(bot, v, s)}`;
}

/** A read of the script that failed or has not come yet, in place of a tab's body; null once it can be drawn. */
function scriptWait(bot: Bot, v: ScriptView | ScriptError | null | undefined): string | null {
  const failed = scriptOf.get(bot.id)?.error;
  if (failed) return failedHtml(failed, bot.id, 'script');
  if (v === undefined) return `<div class="bh-none" aria-busy="true">${skel(2, 'mini')}</div>`;
  if (v === null) return `<div class="bh-none">${esc(t('none'))}</div>`;
  if ('error' in v) return `${errLine(esc(v.error), 'bd-err')}`;
  return null;
}

/** Tools (T-0343): the programs the version in use requires, found on the PATH or not, its env values and its secrets. */
function toolsHtml(bot: Bot): string {
  const v = scriptFor(bot);
  const wait = scriptWait(bot, v);
  if (wait !== null || !v || 'error' in v) return wait ?? '';
  const s = of(bot.id);
  const m = v.manifest;
  const none = `<div class="bh-none">${esc(t('none'))}</div>`;
  const req = m.requires ?? [];
  const e = req.length ? clisLoaded(bot) : null;
  const found = new Map((e?.v ?? []).map((x) => [x.name, x.found]));
  const check = (name: string) => iconBtn('bot-cli-check', 's-refresh', t('bot.tools.check'), ` data-id="${esc(bot.id)}" data-v="${esc(name)}"${e?.busy ? ' disabled' : ''}`);
  const cliRows = e?.error ? failedHtml(e.error, bot.id, 'clis') : req.map((name) => {
    const f = found.get(name);
    const pill = f === undefined ? '<span class="bt-dim" aria-busy="true">…</span>'
      : f ? `<span class="pill" data-tone="success">${esc(t('bot.tools.found'))}</span>` : `<span class="pill" data-tone="warning">${esc(t('bot.tools.notFound'))}</span>`;
    return `<div class="bt-li"><code>${esc(name)}</code><span class="gap"></span>${pill}${f !== true && !e?.busy ? check(name) : ''}</div>`;
  }).join('');
  const nFound = req.filter((x) => found.get(x)).length;
  const cli = panel('cli', t('bot.tools.cli'), req.length ? `${e?.v ? nFound : '–'} / ${req.length}` : '', req.length ? `<div class="bt-list">${cliRows}</div>` : none);
  const envs = Object.entries(m.env ?? {});
  const env = panel('env', t('bot.k.env'), envs.length ? String(envs.length) : '', envs.length
    ? `<div class="bt-list">${envs.map(([k, x]) => `<div class="bt-li"><code>${esc(k)}</code><span class="bt-val" data-tip="${esc(x)}">${esc(x)}</span></div>`).join('')}</div>` : none);
  const setN = v.secrets.filter((x) => x.set).length;
  const secs = v.secrets.map((x) => {
    if (s.secret === x.name) {
      return `<div class="bt-li bt-edit"><code>${esc(x.name)}</code><input class="inp" id="bs-val" type="password" autocomplete="off" spellcheck="false" aria-label="${esc(x.name)}" data-id="${esc(bot.id)}" data-v="${esc(x.name)}">
        ${iconBtn('bot-secret-save', 's-tick', t('save'), ` data-id="${esc(bot.id)}" data-v="${esc(x.name)}"`)}${iconBtn('bot-secret-cancel', 's-x', t('cancel'), ` data-id="${esc(bot.id)}"`)}</div>`;
    }
    const value = x.set ? '<span class="bt-dots" aria-hidden="true">••••</span>' : `<span class="bt-warn">${esc(t('bot.noValue'))}</span>`;
    const edit = iconBtn('bot-secret-edit', x.set ? 's-pencil' : 's-plus', t(x.set ? 'bot.secret.change' : 'bot.secret.set', { name: x.name }), ` data-id="${esc(bot.id)}" data-v="${esc(x.name)}"`);
    const clear = x.set ? iconBtn('bot-secret-clear', 's-trash', t('bot.secret.clear', { name: x.name }), ` data-id="${esc(bot.id)}" data-v="${esc(x.name)}"`) : '';
    return `<div class="bt-li"><code>${esc(x.name)}</code>${value}<span class="gap"></span>${edit}${clear}</div>`;
  }).join('');
  const sec = panel('secs', t('bot.k.secrets'), v.secrets.length ? `${setN} / ${v.secrets.length}` : '', v.secrets.length ? `<div class="bt-list">${secs}</div>` : none);
  const servers = Object.entries(m.mcpServers ?? {});
  if (!servers.length) return `<div class="bt-grid"><div class="bt-col">${cli}${env}</div><div class="bt-col">${sec}</div></div>`;
  return `<div class="bt-grid"><div class="bt-col">${cli}${env}${sec}</div><div class="bt-col">${mcpHtml(bot, servers, new Set(v.secrets.filter((x) => x.set).map((x) => x.name)))}</div></div>`;
}

/**
 * The bot's MCP servers (T-0344): each one's status, and a box per listed server with a switch for each of its tools.
 * A version whose servers were never listed is listed once by itself.
 */
function mcpHtml(bot: Bot, servers: [string, McpServerDef][], set: ReadonlySet<string>): string {
  const w = bot.watch!;
  const id = esc(bot.id);
  const busy = mcpBusy.has(bot.id);
  const key = `${bot.id}|${w.version}`;
  if (!busy && !mcpAsked.has(key) && servers.some(([n]) => !w.mcp?.[n])) {
    mcpAsked.add(key);
    queueMicrotask(() => { void refreshMcp(bot.id); });
  }
  const rows = servers.map(([name, def]) => {
    const seen = w.mcp?.[name];
    const secrets = serverSecrets(def);
    const missing = secrets.filter((n) => !set.has(n));
    const status: McpStatus | undefined = missing.length ? 'signin' : seen?.status;
    const sub = status === 'connected' ? t('bot.mcp.tools', { n: seen!.tools.length }) : t(`bot.mcp.${serverKind(def)}`);
    const tip = !missing.length && seen?.error ? ` data-tip="${esc(seen.error)}"` : '';
    const pill = busy || !status ? '<span class="bt-dim" aria-busy="true">…</span>' : `<span class="pill" data-tone="${MCP_TONE[status]}"${tip}>${esc(t(`bot.mcp.${status}`))}</span>`;
    const act = busy || !status || status === 'connected' ? ''
      : status === 'signin' && secrets.length ? iconBtn('bot-secret-go', 's-key', t('bot.mcp.signIn'), ` data-id="${id}" data-v="${esc(missing[0] ?? secrets[0])}"`)
        : iconBtn('bot-mcp-refresh', 's-refresh', t('bot.mcp.refresh'), ` data-id="${id}" data-v="${esc(name)}"`);
    return `<div class="bt-li">${sym('s-cpu')}<b>${esc(name)}</b><small>${esc(sub)}</small><span class="gap"></span>${pill}${act}</div>`;
  }).join('');
  const head = `${iconBtn('bot-mcp-refresh', 's-refresh', t('bot.mcp.refresh'), ` data-id="${id}"${busy ? ' disabled' : ''}`)}${iconBtn('bot-fix', 's-plus', t('bot.mcp.add'), ` data-id="${id}"`)}`;
  const boxes = servers.map(([name, def]) => {
    const tools = serverTools(def, w.mcp?.[name]?.tools, w.mcpTools?.[name]);
    if (!tools.length) return '';
    const list = tools.map((x) => `<div class="bt-li"><code>${esc(x.name)}</code><span class="pill"${x.read ? '' : ' data-tone="warning"'}>${esc(t(x.read ? 'bot.mcp.read' : 'bot.mcp.write'))}</span><span class="gap"></span>`
      + `${switchHtml(x.on, ` data-change="bot-mcp-tool" data-id="${id}" data-v="${esc(name)}" data-tool="${esc(x.name)}" aria-label="${esc(`${name} · ${x.name}`)}"`)}</div>`).join('');
    return panel(`mcp-${name}`, t('bot.tools.of', { name }), `${tools.filter((x) => x.on).length} / ${tools.length}`, `<div class="bt-list">${list}</div>`);
  }).join('');
  return `${panel('mcp', t('bot.tools.mcp'), String(servers.length), `<div class="bt-list">${rows}</div>`, head)}${boxes}`;
}

function panel(id: string, title: string, count: string, body: string, tools = ''): string {
  return `<section class="bt-box" aria-labelledby="bt-${id}"><h3 id="bt-${id}"><span>${esc(title)}</span>${count ? `<small>${esc(count)}</small>` : ''}${tools ? `<span class="gap"></span>${tools}` : ''}</h3>${body}</section>`;
}

/** The kept versions: the one in use, and a rollback (and, with the files in use readable, a compare) for each other. */
function versHtml(bot: Bot, v: Pick<ScriptView, 'version' | 'versions'>, s: TabState, compare: boolean): string {
  return v.versions.map((x) => {
    const cur = x.v === v.version;
    const when = x.at ? `<small data-tip="${esc(fullClock(x.at))}">${esc(clock(x.at))}</small>` : '';
    const tools = cur
      ? `<span class="pill" data-tone="accent">${esc(t('bot.inUse'))}</span>`
      : `${compare ? iconBtn('bot-compare', 's-code', t('bot.compare', { v: x.v }), ` data-id="${esc(bot.id)}" data-v="${x.v}" aria-pressed="${s.compare === x.v}"`) : ''}${s.sure === x.v
        ? `<button type="button" class="btn btn-sm btn-danger ${sureCls(true)}" data-action="bot-rollback" data-id="${esc(bot.id)}" data-v="${x.v}">${esc(t('bot.rollbackSure'))}</button>`
        : x.approved ? iconBtn('bot-rollback', 's-undo', t('bot.rollback', { v: x.v }), ` data-id="${esc(bot.id)}" data-v="${x.v}"`) : ''}`;
    return `<div class="bt-li${cur ? ' cur' : ''}"><b>v${x.v}</b>${when}<span class="gap"></span>${tools}</div>`;
  }).join('');
}

function filesHtml(bot: Bot, v: ScriptView, s: TabState): string {
  const cur = v.files.find((f) => f.name === s.file) ?? v.files.find((f) => f.name === v.manifest.script) ?? v.files[0];
  if (!cur) return '';
  let old: { name: string; text: string }[] | null | Failed | 'loading' | undefined;
  if (s.compare !== null) {
    const key = `${bot.id}|${s.compare}`;
    old = versions.get(key);
    if (old === undefined) {
      versions.set(key, old = 'loading');
      void tryCall<{ name: string; text: string }[] | null>('bot:version', bot.id, s.compare).then((x) => { versions.set(key, x.ok ? x.v ?? null : { failed: x.error }); redraw(); });
    }
  }
  const seg = radios(t('bot.files'), 'bot-file', bot.id, cur?.name ?? null, v.files.map((f) => ({ v: f.name, label: f.name })), 'bt-files');
  const vs = s.compare !== null
    ? `<span class="pill" data-tone="accent">v${s.compare} → v${v.version}</span>${iconBtn('bot-compare', 's-x', t('close'), ` data-id="${esc(bot.id)}" data-v="${s.compare}"`)}`
    : '';
  const head = `<div class="bt-dh">${seg}<code class="bt-sha" data-tip="sha256 ${esc(v.sha256)}">sha256 ${esc(v.sha256.slice(0, 12))}</code>${vs}<span class="gap"></span>${iconBtn('bot-folder', 's-folder', t('bot.openFiles'), ` data-id="${esc(bot.id)}" data-v="files"`)}</div>`;
  let code: string;
  if (old === 'loading') code = `<div class="bh-none" aria-busy="true">${skel(2, 'mini')}</div>`;
  else if (old && 'failed' in old) code = failedHtml(old.failed, bot.id, 'ver');
  else if (old !== undefined) code = `<pre class="bc-diff">${diffHtml(old?.find((f) => f.name === cur.name)?.text ?? null, cur.text)}</pre>`;
  else code = `<pre class="bc-diff bt-code">${numbered(cur.text).map((l) => `<span><i>${l.n}</i>${esc(l.t) || ' '}</span>`).join('')}</pre>`;
  return `<section class="bt-box bt-filebox" aria-label="${esc(t('bot.files'))}">${head}${code}</section>`;
}

/* ---------- Memory ---------- */

/** The Memory tab (T-0346): Used and Tidied, the nightly switch and Tidy; the file, and beside it a tidy's diff to reject or apply. */
function memoryHtml(bot: Bot): string {
  const id = esc(bot.id);
  const file = botMemoryFile(bot.name);
  const chars = S?.botMemory?.[bot.id] ?? 0;
  const budget = memoryBudget(file);
  const at = bot.memory?.tidiedAt;
  const x = tidies.get(bot.id) ?? {};
  const used = `<span class="bt-kv"><span>${esc(t('bot.mem.used'))}</span><b${overBudget(chars, budget) ? ' class="bt-warn"' : ''}>${esc(budgetLabel(chars, budget) ?? String(chars))}</b></span>`;
  const tidied = `<span class="bt-kv"${at ? ` data-tip="${esc(fullClock(at))}"` : ''}><span>${esc(t('bot.mem.tidied'))}</span><b>${esc(at ? clock(at) : '—')}</b></span>`;
  const nightly = `<label class="bt-kv bt-sw"><span>${esc(t('bot.mem.nightly'))}</span>${switchHtml(!!bot.memory?.nightly, ` data-change="bot-mem-nightly" data-id="${id}" aria-label="${esc(t('bot.mem.nightly'))}"`)}</label>`;
  const tidy = `<button type="button" class="btn btn-sm" data-action="bot-mem-tidy" data-id="${id}"${x.busy ? ' aria-busy="true" disabled' : !chars ? ' disabled' : ''}>${sym('s-sparkle')}<span>${esc(t('bot.mem.tidy'))}</span></button>`;
  const bar = `<div class="bt-bar">${used}${tidied}<span class="gap"></span>${nightly}${tidy}</div>`;
  const err = x.error ? `${errLine(esc(x.error), 'bd-err')}` : '';
  const e = load(memOf, bot.id, `${chars}|${at ?? ''}`, () => tryCall<string>('bot:memory', bot.id));
  const code = e.error ? failedHtml(e.error, bot.id, 'mem')
    : e.v === undefined ? `<div class="bh-none" aria-busy="true">${skel(2, 'mini')}</div>`
      : e.v.trim() ? `<pre class="bc-diff bt-code">${numbered(e.v.replace(/\r\n/g, '\n').replace(/\n$/, '')).map((l) => `<span><i>${l.n}</i>${esc(l.t) || ' '}</span>`).join('')}</pre>`
        : `<div class="bh-none">${esc(t('none'))}</div>`;
  const box = `<section class="bt-box bt-filebox" aria-label="${esc(file)}"><div class="bt-dh"><b>${esc(file)}</b><span class="gap"></span>${iconBtn('bot-memory', 's-arrow', t('bot.openMemory'), ` data-id="${esc(file)}"`)}</div>${code}</section>`;
  if (x.text === undefined || x.before === undefined) return `${bar}${err}${box}`;
  const n = (s: string) => s.replace(/\r\n/g, '\n').length.toLocaleString('en-US');
  const prop = `<section class="bt-box bt-filebox" aria-label="${esc(t('bot.mem.tidy'))}"><div class="bt-dh"><b>${esc(t('bot.mem.tidy'))}</b><small class="bt-dim">${n(x.before)} → ${n(x.text)}</small><span class="gap"></span>
    <button type="button" class="btn btn-sm" data-action="bot-mem-reject" data-id="${id}">${esc(t('bot.reject'))}</button><button type="button" class="btn btn-sm btn-primary" data-action="bot-mem-apply" data-id="${id}">${esc(t('bot.mem.apply'))}</button></div>
    <pre class="bc-diff">${diffHtml(x.before, x.text)}</pre></section>`;
  return `${bar}${err}<div class="bt-grid">${box}${prop}</div>`;
}

/** Tidy: the model's shorter file, shown as a diff beside the file. */
export async function tidyMemory(id: string) {
  if (tidies.get(id)?.busy) return;
  tidies.set(id, { busy: true });
  redraw();
  const r = await tryCall<{ before: string; text: string }>('bot:memTidy', id);
  tidies.set(id, r.ok ? { before: r.v.before, text: r.v.text } : { error: r.error });
  redraw();
}

export function rejectTidy(id: string) {
  tidies.delete(id);
  redraw();
}

/** Apply: the proposal goes into the file, when the file still says what it was made from. */
export async function applyTidy(id: string) {
  const x = tidies.get(id);
  if (x?.before === undefined || x.text === undefined) return;
  const r = await tryCall('bot:memApply', id, x.before, x.text);
  tidies.set(id, r.ok ? {} : { error: r.error });
  redraw();
}

export async function setNightly(id: string, on: boolean) {
  const r = await tryCall('bot:memNightly', id, on);
  if (!r.ok) { toast(r.error, true); redraw(); }
}

/* ---------- actions (actions/bots.ts) ---------- */

/** Reads again what failed: the runs, the script, the run open below the table or the version compared. */
export function retryRead(id: string, what: string | undefined) {
  const s = of(id);
  if (what === 'runs') runsOf.delete(id);
  else if (what === 'script') scriptOf.delete(id);
  else if (what === 'clis') clisOf.delete(id);
  else if (what === 'mem') memOf.delete(id);
  else if (what === 'out' && s.run) outputs.delete(`${id}|${s.run}`);
  else if (what === 'ver' && s.compare !== null) versions.delete(`${id}|${s.compare}`);
  else return;
  redraw();
  if (what === 'runs') sideRedraw();
}

export function pickTab(v: string | undefined) {
  if (!v) return;
  if (v !== ui.botTab) forgetSure();
  // A secret's field waits for the Tools tab only while it is the one on screen.
  if (v !== 'tools') secretFocus = false;
  ui.botTab = v;
  redraw();
}

/** A rollback asked once is forgotten on another tab or bot (T-0321). */
export function forgetSure() {
  for (const s of state.values()) s.sure = null;
  settleSure('rollback');
}

export function setRunFilter(id: string, f: string | undefined) {
  if (![...RUN_FILTERS, ...TRIGGER_FILTERS].includes(f as RunFilter)) return;
  of(id).filter = f as RunFilter | TriggerFilter;
  redraw();
}

/** Check again (T-0343): the programs looked up on the PATH once more, after one was installed. */
export function checkClis(id: string) {
  clisOf.delete(id);
  clisRev++;
  redraw();
}

/** Refresh (T-0344): the bot's MCP servers listed again, one or all; their statuses come back with the state. */
export async function refreshMcp(id: string, server?: string) {
  if (mcpBusy.has(id)) return;
  mcpBusy.add(id);
  redraw();
  const r = await tryCall('bot:mcp', id, server ?? null);
  mcpBusy.delete(id);
  if (!r.ok) toast(r.error, true);
  redraw();
}

/** A tool's switch in the Tools tab (T-0344). */
export async function setMcpTool(id: string, server: string | undefined, tool: string | undefined, on: boolean) {
  if (!server || !tool) return;
  const r = await tryCall('bot:mcpTool', id, server, tool, on);
  if (!r.ok) { toast(r.error, true); redraw(); }
}

/** A trigger's run once more, from a trigger bot's Runs (T-0343). */
export async function rerunTrigger(id: string, auto: string | undefined) {
  if (!auto) return;
  const r = await tryCall('bot:rerun', id, auto);
  if (!r.ok) { toast(r.error, true); return; }
  const b = S!.bots.find((x) => x.id === id);
  if (b) toast(t('bot.ran', { name: b.name }));
}

export function setRunView(id: string, v: string | undefined) {
  if (v !== 'diff' && v !== 'out' && v !== 'stderr') return;
  of(id).view = v;
  redraw();
}

export function closeRun(id: string) {
  of(id).run = null;
  redraw();
}

export function pickFile(id: string, name: string | undefined) {
  of(id).file = name ?? null;
  redraw();
}

/** Compare turns on for a version, or off when it was on. */
export function toggleCompare(id: string, v: string | undefined) {
  const s = of(id);
  const n = Number(v);
  s.compare = s.compare === n || !Number.isInteger(n) ? null : n;
  redraw();
}

export async function openFolder(id: string, which: string | undefined) {
  const dir = await tryCall<string | null>('bot:folder', id, which === 'out' ? 'out' : 'files');
  if (dir.ok && dir.v) await tryCall('open:path', dir.v);
  else if (!dir.ok) toast(dir.error, true);
}

export async function trialBot(id: string) {
  const s = of(id);
  if (s.trial === 'running') return;
  s.trial = 'running';
  s.trialV = S!.bots.find((x) => x.id === id)?.watch?.version;
  redraw();
  const r = await tryCall<Trial>('bot:trial', id);
  s.trial = r.ok && r.v ? r.v : { error: r.ok ? '' : r.error };
  redraw();
}

/** Rollback asks once more on its own button; the second press makes that version the next one. */
export async function rollback(id: string, v: string | undefined) {
  const s = of(id);
  const n = Number(v);
  if (!Number.isInteger(n)) return;
  if (s.sure !== n) {
    s.sure = n;
    s.sureOn = scriptOf.get(id)?.v?.versions.map((x) => x.v).join(',');
    // The shared two-step ask (ui/sure.ts): it lapses, and Escape or a press elsewhere takes it back.
    armSure('rollback', () => s.sure === n, () => { s.sure = null; redraw(); });
    redraw();
    $('#bots-main').querySelector<HTMLElement>(`[data-action="bot-rollback"][data-v="${n}"]`)?.focus();
    return;
  }
  s.sure = null;
  settleSure('rollback');
  s.compare = null;
  const b = S!.bots.find((x) => x.id === id);
  const r = await tryCall('bot:rollback', id, n);
  if (!r.ok) { toast(r.error, true); redraw(); return; }
  if (b) toast(t('bot.rolledBack', { name: b.name, v: n }));
}

export function editSecret(id: string, name: string | undefined) {
  of(id).secret = name ?? null;
  redraw();
  $('#bots-main').querySelector<HTMLInputElement>('#bs-val')?.focus();
}

/** Its field opened from Bot Home's Needs your decision (T-0339): focused once the Tools tab has drawn it (T-0343). */
let secretFocus = false;

function focusSecret() {
  const inp = secretFocus ? $('#bots-main').querySelector<HTMLInputElement>('#bs-val') : null;
  if (!inp) return;
  secretFocus = false;
  inp.focus();
}

/** A secret without a value, set from Bot Home (T-0339): the Tools tab with its field open (T-0343). */
export function setSecretFrom(id: string, name: string | undefined) {
  if (!name) return;
  of(id).secret = name;
  secretFocus = true;
  pickTab('tools');
  focusSecret();
}

export function cancelSecret(id: string) {
  const s = of(id);
  const name = s.secret;
  s.secret = null;
  redraw();
  if (name) $('#bots-main').querySelector<HTMLElement>(`[data-action="bot-secret-edit"][data-v="${CSS.escape(name)}"]`)?.focus();
}

/** Saves what is typed (nothing typed keeps the value as it was), or clears the secret with `clear`. */
export async function saveSecret(id: string, name: string | undefined, clear = false) {
  if (!name) return;
  const inp = $('#bots-main').querySelector<HTMLInputElement>('#bs-val');
  const value = clear ? null : inp?.value ?? '';
  if (!clear && !value) { cancelSecret(id); return; }
  const r = await tryCall('bot:secret', id, name, value);
  if (!r.ok) { toast(r.error, true); return; }
  if (inp) inp.value = '';
  of(id).secret = null;
  secretsRev++;
  redraw();
  // On to the next one without a value, else the button of the one just saved; not out of a field used meanwhile.
  if (!focusLost()) return;
  const btn = '#bots-main [data-action="bot-secret-edit"]', own = `[data-v="${CSS.escape(name)}"]`;
  focusFirst(...(clear ? [] : [`${btn}:not(${own}):has(use[href="#s-plus"])`]), btn + own);
}

/** Send in Ask <bot> is off while nothing is typed, as in the chat (T-0647). */
export function askReady(box: HTMLTextAreaElement) {
  box.parentElement!.querySelector<HTMLButtonElement>('.send')!.disabled = !box.value.trim();
}

/**
 * What is typed in Ask <bot> (T-0347), kept for each bot (T-0644): put back after a redraw, with the caret and the focus
 * when it is still the same bot's box.
 */
function keepAsk(root: HTMLElement): () => void {
  const box = root.querySelector<HTMLTextAreaElement>('#bh-ask');
  const focused = !!box && document.activeElement === box;
  const was = box && { id: box.dataset.id, value: box.value, height: box.style.height, from: box.selectionStart, to: box.selectionEnd };
  stashFields(root);
  return () => {
    const again = root.querySelector<HTMLTextAreaElement>('#bh-ask');
    restoreFields(root);
    if (!again) return;
    askReady(again);
    if (!was || was.id !== again.dataset.id) {
      if (again.value || again.style.height) autosize(again);
      return;
    }
    again.style.height = was.height;
    if (focused) again.focus({ preventScroll: true });
    if (again.value === was.value) again.setSelectionRange(was.from, was.to);
  };
}

/**
 * Before the view is drawn again: what is typed in a secret's field, and whether it had the focus; after, put back.
 * A state push while the user types must not lose the value.
 */
export function keepTyping(root: HTMLElement): () => void {
  const ask = keepAsk(root);
  const inp = root.querySelector<HTMLInputElement>('#bs-val');
  if (!inp) return ask;
  const value = inp.value;
  const focused = document.activeElement === inp;
  const { id, v } = inp.dataset;
  return () => {
    const again = root.querySelector<HTMLInputElement>('#bs-val');
    ask();
    // Only into the same bot's same secret (T-0321).
    if (!again || again.dataset.id !== id || again.dataset.v !== v) return;
    again.value = value;
    if (focused) again.focus();
  };
}

/** Keys in a secret's field: Enter saves, Escape cancels. */
export function secretKey(e: KeyboardEvent): boolean {
  const el = e.target as HTMLInputElement;
  if (el.id !== 'bs-val' || imeKey(e)) return false;
  if (e.key === 'Enter') { e.preventDefault(); void saveSecret(el.dataset.id!, el.dataset.v); return true; }
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelSecret(el.dataset.id!); return true; }
  return false;
}
