// The work pane beside a Worker's conversation (chat option C, T-0254; it leads the view since option A of item 1 in
// T-0261): Overview (the inspector as it was, with the Summary a press away), Activity (its tool calls by turn),
// Changes (per file: the row opens its diff in the centre, the quote goes to the composer) and Files (sent and made).
// The thread's turn chips and the log view are here too. The rules are in shared/toolActivity.ts and shared/workerTabs.ts.
import type { DiffFile, Task, Worker, WorkerLogItem } from '../../shared/types';
import { toolKind, toolNames, toolTurns, turnPlaces, turnTook, workerLogLines, type ToolCall, type ToolKind, type ToolTurn } from '../../shared/toolActivity';
import { $, base, call, esc, pillTone, sym, t, task, ui, worker } from './core';
import { clock } from './chat';
import type { Key } from '../../shared/i18n';
import { wpTabOf, wpTabsFor, type WpTab } from '../../shared/workerTabs';
import { loadDiff, renderWorkerInspector } from './workers';

const KIND_ICON: Record<ToolKind, string> = { read: 's-doc', edit: 's-pencil', run: 's-term', search: 's-search', web: 's-open', agent: 's-person', other: 's-bolt' };
const CHEV = '<svg class="chev" aria-hidden="true"><use href="#s-chev"/></svg>';

export const toolsOf = (id: string): ToolCall[] => ui.tools.get(id) ?? [];

/** A Worker's tool calls, once, when its conversation opens; later ones are pushed (workerTools). */
export async function loadTools(id: string) {
  if (ui.tools.has(id)) return;
  ui.tools.set(id, []);
  const list = await call<ToolCall[]>('worker:tools', id);
  if (list) ui.tools.set(id, list);
}

const stale = new Map<string, ReturnType<typeof setTimeout>>();
/**
 * The Worker edited a file: its loaded diff is dropped a moment later, so the pane's Changes count loads again. Not
 * while the Changes tab shows it: that tab has its own refresh.
 */
export function staleDiff(id: string) {
  clearTimeout(stale.get(id));
  stale.set(id, setTimeout(() => {
    stale.delete(id);
    const v = ui.diffs.get(id);
    const shown = (ui.wSel === id && ui.wTab === 'changes') || (ui.pair?.id === id && ui.pair.tab === 'changes');
    if (!v || v === 'loading' || shown) return;
    ui.diffs.delete(id);
    if (ui.view === 'worker' && ui.wSel === id) renderWorkerInspector();
  }, 1500));
}

/** The pane's tabs: Changes only for a Worker on a repository. */
export const wpTabsOf = (w: Worker): WpTab[] => wpTabsFor(!!w.repo);

/** The files each Worker's Changes listed last: the pane keeps them while the diff loads again, so a clicked row stays. */
const lastFiles = new Map<string, DiffFile[]>();

function changedFiles(w: Worker): DiffFile[] | null {
  const v = ui.diffs.get(w.id);
  if (v === 'loading') return lastFiles.get(w.id) ?? null;
  const files = v && !v.error ? v.files : null;
  if (files) lastFiles.set(w.id, files); else lastFiles.delete(w.id);
  return files;
}

/** The files the user sent the Worker ("[Attached files]") and the ones its tasks reported (FILE lines). */
function filesOf(w: Worker) {
  const sent: string[] = [];
  for (const it of ui.logs.get(w.id) ?? []) {
    if (it.from !== 'user') continue;
    const i = it.text.indexOf('\n\n[Attached files]\n');
    if (i >= 0) for (const l of it.text.slice(i).split('\n')) if (l.startsWith('- ') && !sent.includes(l.slice(2))) sent.push(l.slice(2));
  }
  const made = [...new Set(w.taskIds.map((id) => task(id)).filter((x): x is Task => !!x).flatMap((x) => x.files))];
  return { sent, made };
}

export function wpTabsHtml(w: Worker) {
  if (w.repo && !ui.diffs.has(w.id)) void loadDiff(w.id);
  const files = changedFiles(w);
  const f = filesOf(w);
  const count = (v: WpTab) => (v === 'changes' ? (files?.length ?? 0) : v === 'files' ? f.sent.length + f.made.length : 0);
  const label = (v: WpTab) => {
    const n = count(v) ? String(count(v)) : '';
    return `${t(`wp.${v}` as Key)}${n ? ` <small class="wp-n">${n}</small>` : ''}`;
  };
  return `<div class="seg seg-fill wp-tabs" role="tablist" aria-label="${esc(t('wp.tabs'))}">${wpTabsOf(w).map((v) => `<button type="button" role="tab" id="wp-tab-${v}" aria-selected="${ui.wpTab === v}" tabindex="${ui.wpTab === v ? 0 : -1}" data-action="wp-tab" data-v="${v}">${label(v)}</button>`).join('')}</div>`;
}

const emptyHtml = (icon: string, text: string) => `<div class="allclear"><svg class="big" aria-hidden="true"><use href="#${icon}"/></svg><b>${esc(text)}</b></div>`;

function callHtml(c: ToolCall) {
  const st = c.err ? `<span class="pill"${pillTone('danger')} data-tip="${esc(c.err)}">${sym('s-alert')}${esc(c.err.length > 24 ? `${c.err.slice(0, 23)}…` : c.err)}</span>` : !c.end ? `<span class="sq-spin" role="img" aria-label="${esc(t('wp.running'))}"></span>` : '';
  return `<div class="wp-call${c.err ? ' err' : ''}">${sym(KIND_ICON[toolKind(c.name)])}<b>${esc(c.name)}</b><span class="wp-arg" data-tip="${esc(c.summary)}">${esc(c.summary === c.name ? '' : c.summary)}</span>${st}</div>`;
}

function turnMeta(tr: ToolTurn) {
  return [clock(tr.at), tr.failed ? t('wp.failed', { n: tr.failed }) : '', turnTook(tr)].filter(Boolean).join(' · ');
}

/** Activity: the turns newest first, each with its calls in the order they ran. */
function activityHtml(w: Worker) {
  const turns = toolTurns(toolsOf(w.id)).reverse();
  if (!turns.length) return emptyHtml('s-term', t('wp.noTools'));
  const hit = ui.wpHit?.wid === w.id ? ui.wpHit.turn : null;
  return turns.map((tr) => `<section class="group wp-turn${hit === tr.turn ? ' pane-hit' : ''}" data-turn="${tr.turn}">
    <div class="wp-th"><b>${esc(t('wp.turn', { n: tr.turn }))}</b><small${tr.failed ? ' class="warn"' : ''}>${esc(turnMeta(tr))}</small></div>
    ${tr.calls.map(callHtml).join('')}</section>`).join('');
}

/** Changes: each file with its counts; the row opens it in the Changes tab, the quote puts it in the composer. */
function changesHtml(w: Worker) {
  const v = ui.diffs.get(w.id);
  if (v === undefined || (v === 'loading' && !lastFiles.has(w.id))) return `<div class="diff-state" role="status"><span class="sq-spin" aria-hidden="true"></span><span>${t('diff.loading')}</span></div>`;
  const files = changedFiles(w);
  if (!files?.length) return emptyHtml('s-branch', t('diff.none'));
  // The file the centre shows is ringed.
  const shown = ui.wTab === 'changes' && ui.diffFocus?.wid === w.id ? ui.diffFocus.path : null;
  return `<div class="group">${files.map((f) => `<div class="wp-file${shown === f.path ? ' pane-hit' : ''}"><button type="button" class="wp-fp" data-action="wp-diff" data-path="${esc(f.path)}" data-tip="${esc(f.path)}"><span class="st st-${f.status === '?' ? 'A' : f.status}">${f.status === '?' ? 'A' : f.status}</span><span class="nm">${esc(base(f.path))}</span><small>${esc(f.path.slice(0, -base(f.path).length).replace(/\/$/, ''))}</small></button><span class="n"><b class="plus">+${f.added}</b> <b class="minus">−${f.removed}</b></span><button type="button" class="btn btn-icon btn-sm btn-ghost" data-action="wp-cite" data-path="${esc(f.path)}" aria-label="${esc(`${t('wp.cite')} ${f.path}`)}" data-tip="${esc(t('wp.cite'))}">${sym('s-reply')}</button></div>`).join('')}</div>`;
}

/** Files: what the user sent and what the Worker's tasks made, each with the file chip's menu. */
function filesHtml(w: Worker) {
  const { sent, made } = filesOf(w);
  if (!sent.length && !made.length) return emptyHtml('s-doc', t('wp.noFiles'));
  const row = (f: string, action: string) => `<a class="wp-fl" tabindex="0" role="link" data-action="${action}" data-ctx="att" data-path="${esc(f)}" data-tip="${esc(f)}">${sym(/\.(png|jpe?g|gif|webp)$/i.test(f) ? 's-image' : 's-doc')}<span class="nm">${esc(base(f))}</span></a>`;
  const part = (key: 'wp.sent' | 'wp.outputs', list: string[], action: string) => (list.length ? `<div class="ins-h"><b role="heading" aria-level="2">${t(key)}</b><small>${list.length}</small></div><div class="group">${list.map((f) => row(f, action)).join('')}</div>` : '');
  return part('wp.outputs', made, 'open-file') + part('wp.sent', sent, 'att-reveal');
}

/** The pane's content for its tab; Overview is the inspector as it was (`overview`). */
export function wpBodyHtml(w: Worker, overview: string) {
  ui.wpTab = wpTabOf(ui.wpTab, !!w.repo);
  return ui.wpTab === 'activity' ? activityHtml(w) : ui.wpTab === 'changes' ? changesHtml(w) : ui.wpTab === 'files' ? filesHtml(w) : overview;
}

/** A burst of tool calls on the thread's rail: how many, how many failed, how long; it opens the turn in Activity. */
export function burstHtml(wid: string, tr: ToolTurn) {
  const icon = tr.end ? sym('s-term', tr.failed ? 'c-red' : '') : `<span class="sq-spin" role="img" aria-label="${esc(t('wp.running'))}"></span>`;
  const part = (s: string, cls = '') => (s ? `<span${cls ? ` class="${cls}"` : ''}>${esc(s)}</span>` : '');
  const sum = part(toolNames(tr.calls), 'names') + part(tr.failed ? t('wp.failed', { n: tr.failed }) : '', 'err') + part(turnTook(tr));
  return `<button type="button" class="c-act h-burst" data-action="wp-turn" data-id="${esc(wid)}" data-v="${tr.turn}">${icon}<b>${esc(t('wp.chip', { n: tr.calls.length }))}</b><span class="c-sum">${sum}</span>${CHEV}</button>`;
}

/** Where each turn of tool calls stands in a conversation of `log` (the loaded page), by index of the line it precedes. */
export function turnBursts(w: Worker, log: WorkerLogItem[]): Map<number, ToolTurn[]> {
  const calls = toolsOf(w.id);
  return calls.length ? turnPlaces(log.map((l) => l.ts), toolTurns(calls), (ui.logFrom.get(w.id) ?? 0) === 0) : new Map();
}

/** A key that changes when the chips would: the calls, and the last one's end. */
export function toolsKey(id: string) {
  const l = toolsOf(id), c = l[l.length - 1];
  return c ? `${l.length}:${c.id}:${c.end ?? ''}:${l.filter((x) => x.err).length}` : '';
}

/** The open Worker's conversation as plain lines with its tool calls (its composer's Log button). */
export function renderWsLog(toEnd = false) {
  const w = worker(ui.wSel);
  const th = $('#ws-thread'), log = $('#ws-log'), btn = $('#ws-logbtn');
  const on = ui.wsLog && ui.wTab === 'chat' && !!w;
  if (ui.wTab === 'chat') th.hidden = on;
  log.hidden = !on;
  btn.setAttribute('aria-pressed', String(ui.wsLog));
  btn.classList.toggle('on', ui.wsLog);
  if (!on || !w) return;
  const end = toEnd || log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  const text = workerLogLines(ui.logs.get(w.id) ?? [], toolsOf(w.id), clock).join('\n');
  if (log.textContent !== text) log.textContent = text;
  if (end) log.scrollTop = log.scrollHeight;
}

/** The text a quote of a changed file puts in the composer: "src/a.ts +3 −1". */
export function citeText(w: Worker, path: string) {
  const f = changedFiles(w)?.find((x) => x.path === path);
  return f ? `${f.path} +${f.added} −${f.removed}` : path;
}
