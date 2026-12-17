// The Worker view: the list, a conversation with its Changes and Summary tabs, the inspector, and cancelling queued tasks.
import type { AccountView, DiffView, LogPage, Task, Worker, WorkerLogItem } from '../../shared/types';
import { type Key } from '../../shared/i18n';
import { hasSpend, spendVars } from '../../shared/spend';
import { cancelSet, followersOf, holdsWorktree, isHeld, isQueued, statusAfterCancel, type CancelReport } from '../../shared/queue';
import { overlapLine } from '../../shared/overlap';
import { uiOverlapLine } from '../../shared/uiOverlap';
import { queueLine, queueWhy, type QueueCtx } from '../../shared/queueWhy';
import { leftKey, phaseKey, queueRows, type QueueRow } from '../../shared/mergeQueue';
import { policyChip } from '../../shared/mergePolicy';
import { patchLines } from '../../shared/diffComment';
import { seenCount } from '../../shared/diffView';
import { fileCardHtml, fileListHtml, isOpen, layoutNow, seenSet } from './diffView';
import { lastLines } from '../../shared/runOutput';
import { shellTook } from '../../shared/shell';
import { workerPort } from '../../shared/runEnv';
import type { Checkpoint } from '../../shared/checkpoints';
import { taskMinutes, workerTotals } from '../../shared/workerSummary';
import { groupTasks, pickedTask, taskGlyph, type TaskGroup } from '../../shared/taskList';
import { taskPrs } from '../../shared/taskPrs';
import { scopeHtml, taskPermsHtml, taskTimeHtml, weekHtml, workerRetroStats } from './retro';
import { openSplitHtml } from './openWith';
import { composerAnswers, workerDecisions } from '../../shared/inbox';
import { canStop } from '../../shared/canStop';
import { WORKER_COMPACT_AT } from '../../shared/context';
import { stepView, type StepView } from '../../shared/steps';
import { askLine, plainStatus, stateCounts, workerLine, workerState, type WorkerState } from '../../shared/workerState';
import { PAGE, threadStart } from '../../shared/paging';
import { type WorkerFilter } from '../../shared/history';
import { decisionHint, decisionHtml, trayHeadHtml, reportLinkHtml, resultParts, tickDecisions, updateSendButton } from './chat';
import { linkUrl, linkify, reportLinks, shortUrls } from '../../shared/linkify';
import { openPop } from './controls';
import { layerClose, layerOpen } from './layer';
import { sentFiles, shotsOf } from './shotview';
import { $, spinner, acctLabel, agoHtml, patchInto, revealView, scrollQuietly, base, call, errText, esc, finishedToday, hhmm, holdTop, ic, ide, inline, k, keepInputs, keepScroll, lang, markLoading, md, modelLabel, NEW_FROM, olderBtn, oneLine, paged, pillTone, markReplyTarget, prNum, queuedLabel, renderReply, replyable, ring, S, sentMentions, setThread, threadView, sym, t, task, taskLabel, toast, ui, unmarkLoading, userText, watchTop, worker, workerTask } from './core';
import { closeTab } from './xterm';
import { go } from './history';
import { dlgHead, tile } from './popup';
import { jumpAfterDraw, jumpHasFocus } from './jump';
import { grantsHtml } from './repos';
import { workerIcon } from './sidebar';
import { refreshFind } from './find';
import { markBtnHtml } from './marks';
import { lineHash, userBookmarkText } from '../../shared/bookmarks';
import { panesShown, renderPair } from './split';
import { setTray } from './tray';
import { following } from '../../shared/trayRoom';
import { taskTone, workerTone } from '../../shared/taskTone';


/**
 * The pill of a Worker: its state in a word, with how long beside it, outside the pill (shared/workerState.ts). The
 * list and the inspector header share it, so a queued Worker reads "Queued" in both and a failed one is never "Idle".
 */
export function statusPill(w: Worker) {
  const x = workerTask(w);
  const pill = (tn: string, label: string, age = '') => `<span class="pstat"><span class="pill"${pillTone(tn)}>${esc(label)}</span>${age ? `<span class="age">${age}</span>` : ''}</span>`;
  const st = workerState(w, x);
  const tn = workerTone(st);
  switch (st) {
    case 'run': return pill(tn, t(w.status === 'starting' ? 'st.starting' : 'st.running'), x ? agoHtml(x.updatedAt) : '');
    case 'ask': return pill(tn, t('st.waitingMe'), x ? agoHtml(x.waitingSince ?? x.updatedAt) : '');
    case 'stalled': return pill(tn, t('st.stalled'), agoHtml(w.lastActiveAt));
    case 'failed': return pill(tn, t('st.failed'), agoHtml(x?.updatedAt ?? w.lastActiveAt, 'text'));
    case 'asked': return pill(tn, t('st.awaitDispatcher'), w.request ? agoHtml(w.request.at) : '');
    case 'queued': return pill(tn, t(x?.status === 'blocked' ? 'st.afterMerge' : 'st.queued'));
    case 'pr': return pill(tn, t('st.prOpen'), x?.finishedAt ? agoHtml(x.finishedAt, 'text') : '');
    case 'done': return pill(tn, t('task.done'), agoHtml(x?.finishedAt ?? w.lastActiveAt, 'text'));
    case 'stopped': return pill(tn, t('task.stopped'), agoHtml(x?.updatedAt ?? w.lastActiveAt, 'text'));
    case 'archived': return pill(tn, t('st.archived'));
    default: return pill(tn, t('st.idle'), agoHtml(w.lastActiveAt, 'text'));
  }
}

/**
 * A plan as pips before a row's sentence: done, current, to do. The current one pulses only while the Worker runs, and
 * is red where it stopped. The words beside it say the same, so it is hidden from screen readers.
 */
export function pipsHtml(v: StepView, look: '' | 'err' | 'still' = '') {
  const pip = (i: number) => (i < v.at ? ' class="d"' : i === v.at ? ' class="c"' : '');
  return `<span class="pips${look ? ` ${look}` : ''}" aria-hidden="true">${Array.from({ length: v.total }, (_, i) => `<i${pip(i)}></i>`).join('')}</span>`;
}

/** The Workers a list filter keeps: ones with a task finished today, or archived ones. */
export function filterWorkers(ws: Worker[], f: WorkerFilter | null) {
  if (f === 'archived') return ws.filter((w) => w.status === 'archived');
  if (f === 'today') {
    const ids = new Set(S!.tasks.filter(finishedToday).map((x) => x.workerId));
    return ws.filter((w) => ids.has(w.id));
  }
  return ws;
}

/**
 * The merge queue above the Workers (decision 210): each PR's place and what it waits for, the ones that left with
 * the reason, and a button on each to take it out. Nothing is shown while the queue is empty and no CI waiver is on.
 */
function mergeQueueHtml() {
  const rows = queueRows(S!.mergeQueue, S!.tasks);
  // The merge policy's CI waivers in force (T-0424), on the queue's heading line, each with a button to end it.
  const chips = (S!.mergePolicy ?? []).map((p) => {
    const c = policyChip(p, S!.tasks);
    const text = `${t('mq.policy')} · ${c.scope === 'today' ? t('mq.policyToday', { time: c.label }) : c.label}`;
    return `<span class="pill mq-pol" data-tone="warning">${esc(text)}<button class="btn btn-icon btn-sm clear-x always" data-action="mq-unwaive" data-v="${c.scope}" data-id="${esc(c.taskId)}" data-tip="${esc(t('mq.policyClear'))}" aria-label="${esc(`${t('mq.policyClear')}: ${text}`)}"><svg><use href="#s-x"/></svg></button></span>`;
  }).join('');
  if (!rows.length && !chips) return '';
  const row = (r: QueueRow) => {
    const left = r.state === 'left';
    const state = r.state === 'left' ? t('mq.left', { why: r.why ? t(leftKey(r.why)) : '' }) : t(phaseKey(r.state));
    const name = `#${r.num} ${r.title}`;
    const line = [r.repo ?? t('general'), state, r.group ?? ''].filter(Boolean).join(' · ');
    const mark = left ? ic('err') : `<span class="q-pos" aria-hidden="true">${r.pos}</span>`;
    const act = (action: string, label: string, glyph: string) =>
      `<button class="btn btn-icon btn-sm clear-x always" data-action="${action}" data-id="${esc(r.taskId)}" data-tip="${esc(label)}" aria-label="${esc(`${label}: ${name}`)}"><svg><use href="#${glyph}"/></svg></button>`;
    return `<div class="row split q-row mq-row${r.pos === 1 ? ' next' : ''}${left ? ' left' : ''}"${r.detail ? ` data-tip="${esc(r.detail)}"` : ''}><button type="button" class="row-main" data-action="open-worker" data-id="${esc(r.workerId ?? '')}">${mark}<span class="t"><b>${esc(name)}</b><small${left ? ' class="warn"' : ''}>${esc(line)}</small></span></button>${r.again ? act('mq-again', t('mq.again'), 's-refresh') : ''}${act('mq-remove', t(left ? 'mq.clear' : 'mq.remove'), 's-x')}</div>`;
  };
  return `<div class="mq" role="group" aria-label="${esc(t('mq.title'))}"><div class="lst-h">${t('mq.title')}${chips}</div>${rows.length ? `<div class="q-line">${rows.map(row).join('')}</div>` : ''}</div>`;
}

export function renderWorkerList() {
  const s = S!;
  const root = $('#wk-list');
  const f = ui.wFilter;
  const shown = filterWorkers(s.workers, f);
  const active = shown.filter((w) => w.status !== 'archived');
  const arch = shown.filter((w) => w.status === 'archived');
  const stateOf = (w: Worker) => workerState(w, workerTask(w));
  // Who needs the user comes first, then what stopped, then what runs.
  const rank: Record<WorkerState, number> = { ask: 0, stalled: 1, failed: 1, run: 2, asked: 3, queued: 3, pr: 4, done: 4, stopped: 4, idle: 4, archived: 5 };
  const order = (w: Worker) => rank[stateOf(w)];
  const qctx = queueCtx();
  // Queued Workers are in the order they will start; ones held by something else come after them.
  const place = (w: Worker) => { const x = workerTask(w); return (stateOf(w) === 'queued' && x ? queueLine(t, x, qctx)?.pos : null) ?? Infinity; };
  const byPlace = (a: Worker, b: Worker) => { const pa = place(a), pb = place(b); return pa === pb ? 0 : pa < pb ? -1 : 1; };
  active.sort((a, b) => order(a) - order(b) || byPlace(a, b) || b.lastActiveAt.localeCompare(a.lastActiveAt));
  arch.sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
  const li = (w: Worker) => {
    const x = workerTask(w);
    const st = stateOf(w);
    const dec = st === 'ask' ? workerDecisions(s.decisions, w.id)[0] : null;
    const about = [w.repo ?? t('general'), modelLabel(w.model), w.accountId && s.accounts.some((a) => a.id === w.accountId) ? acctLabel(w.accountId) : ''].filter(Boolean).join(', ');
    // The second line is the most useful sentence for the state: what it asks, the step it is on, why it stopped, what
    // starts it, or what it reported. A state with no news shows the repository and model.
    const line = workerLine(t, w, x, { ask: dec ? oneLine(askLine(dec), 140) : null, queue: st === 'queued' && x ? queueLine(t, x, qctx)?.text : null, about });
    // "W-id · repository · state", as the sidebar and the chat write it.
    // A finished result names the links its report gave, by their short names: the row is a button and holds no links.
    const extra = (st === 'pr' || st === 'done') ? (x?.links ?? []).filter((l) => !line.text.includes(linkUrl(l))) : [];
    const said = extra.length ? `${line.text} · ${extra.join(' ')}` : line.text;
    const text = said === about ? `${w.id} · ${about}` : [w.id, w.repo ?? t('general'), said].filter(Boolean).join(' · ');
    // The context is shown once it matters: from half the Worker window, and in orange as it nears a compaction mid-task.
    const ctx = st !== 'archived' && w.contextTokens >= WORKER_COMPACT_AT / 2
      ? `<span class="ctxm${w.contextTokens >= WORKER_COMPACT_AT * 0.8 ? ' warn' : ''}" data-tip="${esc(`${t('kv.context')} ${k(w.contextTokens)} / ${k(WORKER_COMPACT_AT)}`)}">${ring(w.contextTokens / WORKER_COMPACT_AT)}${k(w.contextTokens)}</span>` : '';
    // The row's own button and Continue are side by side, not one inside the other (L14).
    const more = st === 'failed' ? `<button type="button" class="btn" data-action="worker-continue" data-id="${esc(w.id)}" aria-label="${esc(t('wk.continueWho', { id: w.id }))}">${t('wk.continue')}</button>` : '';
    return `<div class="li wrow${ui.wSel === w.id ? ' sel' : ''}${st === 'archived' ? ' dim' : ''}" data-key="${esc(w.id)}"><div tabindex="0" role="button" class="li-main" data-action="select-worker" data-id="${w.id}">${workerIcon(w)}
      <span class="m"><b>${esc(w.id)} ${esc(x?.title ?? w.title)}</b><span class="l2${st === 'failed' ? ' err' : ''}">${line.steps ? pipsHtml(line.steps, st === 'failed' ? 'err' : st === 'run' ? '' : 'still') : ''}<span class="tx">${esc(oneLine(shortUrls(text, t('link.artifact')), 200))}</span></span></span>
      <span class="r">${ctx}${statusPill(w)}</span></div>${more}</div>`;
  };
  // The heading counts states, not Workers: how many need the user comes first.
  const countsText = () => {
    const c = stateCounts(active.map(stateOf));
    const parts = [c.ask ? t('wk.nAsk', { n: c.ask }) : '', c.run ? t('wk.nRun', { n: c.run }) : '', c.asked ? t('wk.nAsked', { n: c.asked }) : '', c.failed ? t('wk.nFailed', { n: c.failed }) : '', c.stalled ? t('wk.nStalled', { n: c.stalled }) : '', c.queued ? t('wk.nQueued', { n: c.queued }) : '', c.done ? t('wk.nDone', { n: c.done }) : ''].filter(Boolean);
    return parts.length ? parts.join(' · ') : t('wk.counts', { a: active.length, b: arch.length });
  };
  if (!s.workers.length) {
    root.innerHTML = `<div class="vhead"><b role="heading" aria-level="1">Worker</b></div><div class="empty-view">${sym('s-cpu')}<b>${t('wk.emptyTitle')}</b></div>`;
    return;
  }
  // Archived Workers come a page at a time, in every list that has them.
  const archPage = paged('archived', arch, PAGE.archived);
  const archLis = archPage.items.map(li).join('') + archPage.more;
  // Each filter keys its own list, so switching filters starts the new list at the top.
  const lst = `<div class="lst" data-scroll="wk-list-${f ?? 'all'}">`;
  keepScroll(root, () => {
    if (f) {
      // The filter as a chip, with "All" to go back to every Worker.
      const label = t(f === 'today' ? 'side.doneToday' : 'side.archived');
      const head = `<div class="vhead"><b role="heading" aria-level="1">Worker</b><span class="wf"><span class="wf-chip">${ic(f === 'today' ? 'done' : 'arch')}${label}<small>${shown.length}</small></span><button type="button" class="linkbtn wf-all" data-action="worker-filter" data-v="">${t('wk.filterAll')}</button></span></div>`;
      root.innerHTML = shown.length
        ? `${head}${lst}${active.map(li).join('')}${arch.length && active.length ? `<div class="lst-h">${t('st.archived')}</div>` : ''}${archLis}</div>`
        : `${head}<div class="empty-view">${sym(f === 'today' ? 's-check' : 's-arch')}<b>${t(f === 'today' ? 'wk.noneToday' : 'wk.noneArchived')}</b></div>`;
      return;
    }
    root.innerHTML = `<div class="vhead"><b role="heading" aria-level="1">Worker</b><small>${esc(countsText())}</small></div>
    ${lst}${mergeQueueHtml()}${active.map(li).join('')}${arch.length ? `<div class="lst-h">${t('st.archived')}</div>${archLis}` : ''}</div>`;
  });
}

/** A Worker's final report starts with RESULT:/PR:/FILE: lines; show them as a result header instead of raw protocol. */
export function workerReport(text: string, key: string) {
  const lines = text.split('\n');
  const head: string[] = [];
  let i = 0;
  while (i < lines.length && (/^(RESULT|PR|FILE|LINK):/i.test(lines[i].trim()) || (head.length && !lines[i].trim()))) { if (lines[i].trim()) head.push(lines[i].trim()); i++; }
  if (!head.some((l) => /^RESULT:/i.test(l))) return md(text);
  const val = (l: string) => l.slice(l.indexOf(':') + 1).trim().replace(/^`|`$/g, '');
  const summary = val(head.find((l) => /^RESULT:/i.test(l))!);
  const pr = head.filter((l) => /^PR:/i.test(l)).map(val).map((v) => v.match(/https?:\/\/\S+\/pull\/\d+/)?.[0]).find(Boolean);
  // Image files show as before/after thumbnails under the header; the rest stay file links.
  const shots = shotsOf(head.filter((l) => /^FILE:/i.test(l)).map(val).filter((v) => v && !/^https?:\/\//i.test(v)), key);
  const files = shots.rest;
  // LINK: lines, and a URL a FILE: line gave instead of a path, open in the browser.
  const urls = reportLinks(head.filter((l) => /^(LINK|FILE):/i.test(l)).join('\n'), [pr]);
  const links = [
    pr ? `<a tabindex="0" role="link" data-action="open-url" data-href="${esc(pr)}">${sym('s-pr')}PR #${prNum(pr)}</a>` : '',
    ...urls.map(reportLinkHtml),
    ...files.map((f) => `<a tabindex="0" role="link" data-action="open-file" data-path="${esc(f)}" data-tip="${esc(f)}">${sym('s-doc')}${esc(base(f))}</a>`),
  ].filter(Boolean).join('');
  const rest = lines.slice(i).join('\n').trim();
  const title = inline(summary);
  return `<div class="rep-h"><b>${title}</b>${links ? `<span class="rep-l">${links}</span>` : ''}${shots.html}</div>${rest ? md(rest) : ''}`;
}

/** The bookmark badge of a line in a Worker's conversation, found again by its time and text (decision 322). */
const logMark = (it: WorkerLogItem, wid: string) => markBtnHtml({ box: 'worker', workerId: wid, line: { ts: it.ts, hash: lineHash(it.text) }, who: it.from === 'dispatcher' ? 'dispatcher' : it.from === 'user' ? 'user' : 'worker', ts: it.ts, text: it.from === 'user' ? userBookmarkText(it.text) : it.text }, 'corner');

/**
 * A "!" run's result the Dispatcher passed on (T-0314): the run's header (command, where, exit code, time) and its
 * last lines, apart from the Dispatcher's own messages.
 */
function relayItemHtml(it: WorkerLogItem, wid: string, prev: WorkerLogItem | null, id: string) {
  const r = it.shell!;
  const tone = r.code === 0 ? 'success' : 'danger';
  const via = esc(t('wk.shellRelayed'));
  const head = `<header><span class="sh-bang" aria-hidden="true">!</span>${r.script ? `<b class="sh-name">${esc(r.script)}</b>` : ''}<code>${esc(r.cmd.split('\n')[0])}</code><span class="sh-in">${t('shell.in', { where: esc(r.worktree ? `${r.worktree} · ${r.repo}` : r.repo || t('shell.home')) })}</span><span class="pill" data-tone="${tone}">${t('shell.exit', { n: r.code ?? '?' })}</span><time>${shellTook(r.ms)}</time><span class="bub-via" role="img" aria-label="${via}" data-tip="${via}">${sym('s-fwd')}</span></header>`;
  const out = r.out ? `<pre class="sh-out">${esc(r.out)}</pre>` : '';
  return `${prev?.from === 'dispatcher' ? '' : '<span class="who">Dispatcher</span>'}<div class="sh-run ws-relay"${id} role="group" aria-label="${esc(t('shell.blockAria', { cmd: r.cmd }))}">${head}${out}${logMark(it, wid)}</div>`;
}

/** `n`: the item's line number in the log, which a search hit names (main/logFile.ts searchLog); -1 when not known. */
export function logItemHtml(it: WorkerLogItem, wid: string, prev: WorkerLogItem | null, n = -1) {
  const id = n >= 0 ? ` data-msg="log:${n}"` : '';
  if (it.shell) return relayItemHtml(it, wid, prev, id);
  switch (it.from) {
    case 'dispatcher': return `${prev?.from === 'dispatcher' ? '' : '<span class="who">Dispatcher</span>'}${replyable(`<div class="bub ai"${id}>${md(it.text)}${logMark(it, wid)}</div>`, 'ws', 'Dispatcher', it.text, undefined, `log:${it.ts}`)}`;
    case 'worker': return `${prev?.from === 'worker' ? '' : `<span class="who">${esc(wid)}</span>`}${replyable(`<div class="bub wk"${id}>${workerReport(it.text, `rep:${wid}:${it.ts}`)}${logMark(it, wid)}</div>`, 'ws', wid, it.text, undefined, `log:${it.ts}`)}`;
    case 'user': return `${sentMentions(it.text)}<div class="bub me"${id} data-src="${esc(`log:${it.ts}`)}">${userText(it.text, (f) => sentFiles(f, `me:${wid}:${it.ts}`))}${it.fwd ? `<span class="bub-via" role="img" aria-label="${esc(t('wk.forwarded'))}" data-tip="${esc(t('wk.forwarded'))}">${sym('s-fwd')}</span>` : ''}${logMark(it, wid)}</div>`;
    case 'auto': return `<span class="event self"${id}>${sym('s-check', 'c-done')}<span>${esc(it.text)}</span></span>`;
    default: return `<span class="event"${id}>${sym('s-cpu', 'c-run')}<span>${linkify(esc(it.text))}</span></span>`;
  }
}

/**
 * A Worker's conversation as loaded: a time stamp after a pause, "new from here" at `seen`, and what it is doing now
 * while it runs. The pane beside the selected one draws its Worker's with it too (ui/panes.ts). One piece per message,
 * so a draw patches only what changed (core.ts setThread, F4 of T-0384): a new tool call changes only the status line,
 * and the messages above keep their elements.
 */
export function logPieces(w: Worker, log: WorkerLogItem[], seen = -1, start = -1): string[] {
  if (!log.length) return [`<div class="empty-view"><span>${t('ws.empty')}</span></div>`, typingHtml(w)];
  const out: string[] = [];
  let last = 0;
  let prev: WorkerLogItem | null = null;
  log.forEach((it, i) => {
    if (seen > 0 && i === seen) out.push(NEW_FROM);
    // A line that did not parse (main/logFile.ts readLogPage) only keeps the numbering.
    if (!it.ts && !it.text) return;
    const ts = Date.parse(it.ts);
    const gap = ts - last > 30 * 60_000;
    if (gap) out.push(`<span class="stamp">${hhmm(it.ts)}</span>`);
    last = ts;
    out.push(logItemHtml(it, w.id, gap ? null : prev, start >= 0 ? start + i : -1));
    prev = it;
  });
  out.push(typingHtml(w));
  return out;
}

/** What a running Worker is doing: one element by key, so a new status changes its text and its dots keep their beat. */
const typingHtml = (w: Worker) => (w.status === 'running' || w.status === 'starting' ? `<div class="typing" data-key="typing"><span class="dots"><i></i><i></i><i></i></span>${esc(oneLine(w.statusText, 90))}</div>` : '');

/** The Worker's tabs: Chat, Changes (with a repository) and Summary. Two panes side by side say "Changes" short (15A). */
export function wTabsOf(w: Worker) {
  return w.repo ? (['chat', 'changes', 'summary'] as const) : (['chat', 'summary'] as const);
}
export function wTabLabel(v: 'chat' | 'changes' | 'summary', short: boolean) {
  return t(v === 'chat' ? 'ws.tabChat' : v === 'changes' ? (short ? 'ws.tabChangesShort' : 'ws.tabChanges') : 'ws.tabSummary');
}

/** Where the Worker list was scrolled when a session covered it: a hidden element forgets its offsets. */
let listAt: { top: number; inner: Map<string, number> } | null = null;
/** Hides the list under an open session and shows it again where it was (F15 of T-0384). */
function showList(on: boolean) {
  const el = $('#wk-list');
  if (el.hidden === !on) return;
  const inner = () => el.querySelectorAll<HTMLElement>('[data-scroll]');
  if (!on) listAt = { top: el.scrollTop, inner: new Map([...inner()].map((x) => [x.dataset.scroll!, x.scrollTop])) };
  el.hidden = !on;
  if (!on || !listAt) return;
  scrollQuietly(el, listAt.top);
  for (const x of inner()) { const v = listAt.inner.get(x.dataset.scroll!); if (v !== undefined) scrollQuietly(x, v); }
  listAt = null;
}

/** `older`: a page of the conversation went in above, so the reader's place is kept from the end. */
export function renderSession(force = false, older = false) {
  const w = worker(ui.wSel);
  renderReply('ws');
  showList(!(ui.wOpen && w));
  revealView($('#wk-session'), !!(ui.wOpen && w));
  if (!ui.wOpen || !w) return;
  const x = workerTask(w);
  $('#ws-title').textContent = `${w.id} ${x?.title ?? w.title}`;
  $('#ws-sub').textContent = [w.repo ?? t('general'), x?.branch, modelLabel(w.model)].filter(Boolean).join(' · ');
  const split = openSplitHtml(w);
  if ($('#ws-open').innerHTML !== split) $('#ws-open').innerHTML = split;
  $('#ws-more').dataset.id = w.id;
  const tabs = wTabsOf(w);
  if (!w.repo && ui.wTab === 'changes') ui.wTab = 'chat';
  const two = panesShown();
  $('#ws-tabs').hidden = false;
  patchInto($('#ws-tabs'), tabs.map((v) => `<button type="button" role="tab" id="ws-tab-${v}" aria-controls="${v === 'chat' ? 'ws-thread' : v === 'changes' ? 'ws-diff' : 'ws-sum'}" aria-selected="${ui.wTab === v}" tabindex="${ui.wTab === v ? 0 : -1}" data-action="ws-tab" data-v="${v}">${wTabLabel(v, two)}</button>`).join(''));
  // The composer says whose it is, as the Dispatcher's and a bot's do (T-0352).
  const ph = t('pane.to', { id: w.id });
  const input = $<HTMLTextAreaElement>('#ws-input');
  if (input.placeholder !== ph) input.placeholder = ph;
  $('#ws-thread').hidden = ui.wTab !== 'chat';
  $('#ws-diff').hidden = ui.wTab !== 'changes';
  $('#ws-sum').hidden = ui.wTab !== 'summary';
  if (ui.wTab === 'changes') { if (force || !ui.diffs.has(w.id)) renderDiff(w); return; }
  if (ui.wTab === 'summary') { renderSummary(w); return; }
  const log = ui.logs.get(w.id) ?? [];
  const th = $('#ws-thread');
  const nearBottom = following(threadView(th));
  // Following the end, a conversation grown past two pages goes back to its last page; scrolling up loads the rest again.
  const cut = threadStart(log.length, 0, PAGE.log, (nearBottom || force) && !older);
  if (cut) { log.splice(0, cut); ui.logFrom.set(w.id, (ui.logFrom.get(w.id) ?? 0) + cut); }
  const start = ui.logFrom.get(w.id) ?? 0;
  const loading = ui.loadingOlder.has(w.id);
  const key = `${lang()}:${w.id}:${start}:${log.length}:${loading}:${w.status}:${w.statusText}`;
  if (!force && !older && key === ui.lastLogKey) return;
  ui.lastLogKey = key;
  const seen = !older && ui.logSeen?.wid === w.id ? ui.logSeen.n - start : -1;
  const html = [start > 0 && log.length ? olderBtn('log', loading) : '', ...logPieces(w, log, seen, start)];
  ui.logSeen = { wid: w.id, n: start + log.length };
  const jf = jumpHasFocus(th);
  setThread(th, html, nearBottom || force, older);
  jumpAfterDraw(th, w.id, seen >= 0 ? log.length - seen : 0, nearBottom || force, jf);
  refreshFind('ws-thread');
  markReplyTarget('ws');
  watchTop(th, () => { if (ui.wSel) void olderLog(ui.wSel); });
}

/** "12m", "1h 5m": how long something took. */
export function tookText(mins: number) {
  if (mins < 60) return t('time.min', { n: Math.max(1, mins) });
  const h = Math.floor(mins / 60), m = mins % 60;
  return m ? `${t('time.hour', { n: h })} ${t('time.min', { n: m })}` : t('time.hour', { n: h });
}

/**
 * The Summary tab: what the Worker has done without reading its conversation. Totals first (tasks, PRs, files,
 * spend, time, permissions), then each task, newest first: where its time went, what was asked, where it stands, its
 * report in full, its PR and files, its permission decisions. A switch above turns it to the last seven days (ui/retro.ts).
 */
export function renderSummary(w: Worker, root = $('#ws-sum')) {
  const scope = scopeHtml(w.id);
  if (ui.sumScope === 'week') { keepScroll(root, () => { root.innerHTML = `${scope}${weekHtml()}`; }); return; }
  const tasks = w.taskIds.map((id) => task(id)).filter((x): x is Task => !!x);
  if (!tasks.length) { root.innerHTML = `${scope}<div class="empty-view"><b>${t('sum.none')}</b></div>`; return; }
  const tot = workerTotals(tasks);
  // The totals on one line, a label and its value each (T-0287); the cost alone, what it is an estimate of on hover.
  const fact = (label: string, parts: string[], tip = '') => `<div class="sum-fact"${tip ? ` data-tip="${esc(tip)}"` : ''}><small>${label}</small><b>${parts.filter(Boolean).join(' · ') || '–'}</b></div>`;
  const facts = [
    fact(t('sum.tasks'), [tot.done ? t('sum.done', { n: tot.done }) : '', tot.open ? t('sum.open', { n: tot.open }) : '', tot.failed ? t('sum.failed', { n: tot.failed }) : '']),
    fact(t('sum.prs'), [tot.prsOpen ? t('sum.prOpen', { n: tot.prsOpen }) : '', tot.prsMerged ? t('sum.prMerged', { n: tot.prsMerged }) : '']),
    fact(t('sum.files'), [tot.files ? String(tot.files) : '']),
    fact(t('sum.spend'), [hasSpend(tot.spend) ? spendVars(tot.spend).cost : ''], hasSpend(tot.spend) ? t('spend.cost', spendVars(tot.spend)) : ''),
  ].join('') + workerRetroStats(tasks, (label, value) => fact(label, [esc(value)]));
  // The tasks under their groups on one side, the picked one's detail on the other.
  const x = pickedTask(tasks, ui.sumTask.get(w.id))!;
  const list = groupTasks(tasks).map((g) => `<div class="lst-h"><span>${t(TASK_GROUP_KEY[g.group])}</span><span>${g.tasks.length}</span></div>${g.tasks.map((y) => {
    const at = y.finishedAt ?? y.startedAt ?? y.createdAt;
    return `<button type="button" class="tli${y.id === x.id ? ' sel' : ''}" data-action="sum-task" data-wid="${esc(w.id)}" data-id="${esc(y.id)}"${y.id === x.id ? ' aria-current="true"' : ''}>${taskIcon(y)}<b>${esc(y.title)}</b><small>${esc(`${y.id} · ${hhmm(at)}`)}</small></button>`;
  }).join('')}`).join('');
  const mins = taskMinutes(x);
  const sv = stepView(x);
  const meta = [x.finishedAt ? hhmm(x.finishedAt) : x.startedAt ? hhmm(x.startedAt) : '', mins !== null ? t('sum.took', { t: tookText(mins) }) : '', sv ? t('sum.steps', { done: sv.done, total: sv.total }) : ''].filter(Boolean).join(' · ');
  const parts = resultParts(x, null, `sum:${x.id}`);
  const sp = hasSpend(x.spend) ? spendVars(x.spend) : null;
  const spend = sp ? `<span class="spend" data-tip="${esc([t('spend.cost', sp), t('spend.tokens', sp), t('spend.tip', sp)].join('\n'))}">${esc(sp.cost)}</span>` : '';
  const tn = taskTone(x);
  const none = '<small>–</small>';
  const row = (label: string, value: string, cls = '') => `<dt>${label}</dt><dd${cls ? ` class="${cls}"` : ''}>${value}</dd>`;
  const time = `${taskTimeHtml(x)}${meta ? `<small class="sum-meta">${esc(meta)}</small>` : ''}`;
  const perms = taskPermsHtml(x);
  // A label and its value a row, as the inspector's table reads: what came of it first, what was asked last.
  const detail = `<article class="sum-task" data-task="${esc(x.id)}">
    <header>${taskIcon(x)}<b>${esc(x.title)}</b><small>${esc(x.id)}</small><span class="pill"${pillTone(tn)}>${taskLabel(x)}</span></header>
    <dl class="sum-kv">
      ${row(t('sum.result'), x.summary ? md(x.summary) : none, 'sum-report')}
      ${row(t('sum.prs'), parts.prs || none, 'rsec-prs')}
      ${row(t('sum.files'), parts.files || none, 'rsec-files')}
      ${parts.links ? row(t('sum.links'), parts.links, 'rsec-links') : ''}
      ${row(t('sum.time'), time || none)}
      ${row(t('sum.spend'), spend || none)}
      ${row(t('sum.asked'), `<details class="sum-ask"><summary><svg aria-hidden="true"><use href="#s-chev"/></svg><span>${esc(oneLine(x.prompt, 120))}</span></summary><div class="sum-prompt">${esc(x.prompt.trim())}</div></details>`)}
      ${perms ? row(t('sum.perms'), perms) : ''}
    </dl></article>`;
  // Folds stay open over a re-render: each by its task and its place on the card.
  const foldKey = (d: HTMLDetailsElement) => { const a = d.closest('article'); return `${a?.dataset.task}:${a ? [...a.querySelectorAll('details')].indexOf(d) : -1}`; };
  keepScroll(root, () => {
    const open = new Set([...root.querySelectorAll<HTMLDetailsElement>('details[open]')].map(foldKey));
    const at = document.activeElement as HTMLElement | null;
    const focus = at && root.contains(at) && at.matches('.tli') ? at.dataset.id : undefined;
    // Patched, so a report's selection, its screenshots and an open tooltip stay over a draw (F8 of T-0384).
    patchInto(root, `${scope}<div class="sum-facts">${facts}</div><div class="sum-md"><div class="group sum-list">${list}</div>${detail}</div>`);
    root.querySelectorAll<HTMLDetailsElement>('details').forEach((d) => { if (open.has(foldKey(d))) d.open = true; });
    // A row picked with the keyboard keeps the focus over the redraw.
    if (focus) root.querySelector<HTMLElement>(`.tli[data-id="${CSS.escape(focus)}"]`)?.focus();
  });
}

const TASK_GROUP_KEY: Record<TaskGroup, Key> = { open: 'sum.gOpen', stopped: 'sum.gStopped', done: 'sum.gDone' };

/** A task's state as the icon in front of its title, named for a screen reader and on hover. */
const taskIcon = (x: Task) => `<span class="tst" role="img" aria-label="${esc(taskLabel(x))}" data-tip="${esc(taskLabel(x))}">${ic(taskGlyph(x))}</span>`;

/** "Put the files back to 14:02?" under the Changes tab's header, once a checkpoint is picked. */
export function ckptAskHtml(w: Worker) {
  const a = ui.ckptAsk;
  if (!a || a.wid !== w.id) return '';
  return `<div class="ckpt-ask" role="alertdialog" aria-label="${t('ckpt.title')}"><header class="pp-hd"><span class="pp-ico dan">${sym('s-undo')}</span><b>${esc(t('ckpt.ask', { t: hhmm(a.at) }))}</b><small>${esc(a.label)}</small></header><footer class="pp-ft"><button class="btn" data-action="ckpt-cancel">${t('cancel')}</button><button class="btn btn-danger-fill" data-action="ckpt-restore">${t('ckpt.restore')}</button></footer></div>`;
}

/** The Worker's checkpoints as a list under the button: picking one asks before anything changes. */
export async function openCheckpoints(owner: HTMLElement, wid: string) {
  const list = (await call<Checkpoint[]>('worker:checkpoints', wid)) ?? [];
  if (!list.length) { toast(t('ckpt.none')); return; }
  openPop(owner, list.map((c) => ({ value: c.ref, label: c.label || t('ckpt.title'), sub: hhmm(c.at) })), '', (ref) => {
    const c = list.find((x) => x.ref === ref);
    const w = worker(wid);
    if (!c || !w) return;
    ui.ckptAsk = { wid, ref, at: c.at, label: c.label };
    renderDiff(w);
  }, 300);
}

/** Keep the comment being written as one of the Worker's review comments. */
export function addDiffNote() {
  const d = ui.diffDraft;
  const text = $<HTMLTextAreaElement>('#dnote-in')?.value.trim();
  const w = worker(ui.wSel);
  if (!d || !w) return;
  const v = ui.diffs.get(d.wid);
  const line = v && v !== 'loading' ? patchLines(v.files.find((f) => f.path === d.path)?.patch ?? '')[d.at] : undefined;
  ui.diffDraft = null;
  if (text && line) ui.diffNotes.set(d.wid, [...(ui.diffNotes.get(d.wid) ?? []), { path: d.path, at: d.at, no: line.no, code: line.text, text }]);
  renderDiff(w);
}

/**
 * The Changes tab (item 10A): the branch, how many files were seen, one column or side by side, fold all, then the
 * list of files and a card per file (ui/diffView.ts). Side by side needs a pane 900 wide; below that the switch is off.
 */
export function renderDiff(w: Worker, root = $('#ws-diff')) {
  const v = ui.diffs.get(w.id);
  if (v === undefined) { void loadDiff(w.id); }
  if (v === undefined || v === 'loading') { root.innerHTML = `<div class="diff-state" role="status">${spinner()}<span>${t('diff.loading')}</span></div>`; return; }
  if (v === null) { root.innerHTML = `<div class="empty-view"><span>${t('diff.noRepo')}</span></div>`; return; }
  if (v.error === 'missing') { root.innerHTML = `<div class="empty-view"><span>${t('diff.missing')}</span></div>`; return; }
  // Any other failure says so, with a way to ask again (L17); what went wrong is on the line's tooltip.
  if (v.error) { root.innerHTML = `<div class="diff-err" role="alert" data-tip="${esc(v.error)}" data-tip-kind="warn">${sym('s-alert')}<span>${t('diff.readFailed')}</span><button type="button" class="btn btn-icon" data-action="diff-refresh" data-id="${w.id}" aria-label="${esc(t('retry'))}" data-tip="${esc(t('retry'))}">${sym('s-refresh')}</button></div>`; return; }
  const nNotes = ui.diffNotes.get(w.id)?.length ?? 0;
  const { layout, canSplit } = layoutNow(root);
  const anyOpen = v.files.some((f) => isOpen(w.id, f));
  const seg = (val: 'unified' | 'split', label: string) => `<button type="button" data-action="diff-layout" data-v="${val}" role="radio" aria-checked="${layout === val}" tabindex="${layout === val ? 0 : -1}"${val === 'split' && !canSplit ? ' disabled' : ''}>${label}</button>`;
  const files = v.files.length;
  const head = `<div class="diff-h"><span class="br">${esc(v.branch || 'HEAD')} <small>→ ${esc(v.base)}</small></span>${nNotes ? `<button class="btn btn-primary" data-action="diff-notes-send">${t('diff.noteSend', { n: nNotes })}</button>` : ''}${files ? `<span class="seen-n">${esc(t('diff.seenOf', { n: seenCount(v.files, seenSet(w.id)), m: files }))}</span><span class="seg" role="radiogroup" aria-label="${t('diff.layout')}">${seg('unified', t('diff.unified'))}${seg('split', t('diff.split'))}</span><button type="button" class="btn btn-icon" data-action="diff-fold-all" aria-label="${t(anyOpen ? 'diff.foldAll' : 'diff.unfoldAll')}" data-tip="${t(anyOpen ? 'diff.foldAll' : 'diff.unfoldAll')}">${sym('s-updown')}</button>` : ''}<button type="button" class="btn btn-icon" data-action="ckpt-menu" data-id="${w.id}" aria-haspopup="listbox" aria-label="${t('ckpt.title')}" data-tip="${t('ckpt.title')}">${sym('s-undo')}</button><button type="button" class="btn btn-icon" data-action="diff-refresh" data-id="${w.id}" aria-label="${t('diff.refresh')}" data-tip="${t('diff.refresh')}">${sym('s-refresh')}</button></div>`;
  if (!files) { root.innerHTML = `${head}${ckptAskHtml(w)}<div class="empty-view"><span>${t('diff.none')}</span></div>`; return; }
  const cards = v.files.map((f) => fileCardHtml(w, f, layout === 'split')).join('');
  keepInputs(root, () => { root.innerHTML = `${head}${ckptAskHtml(w)}${v.truncated ? `<div class="diff-note">${t('diff.truncated')}</div>` : ''}${fileListHtml(w, v.files)}<div class="dfs">${cards}</div>`; });
}

export async function loadDiff(id: string) {
  if (ui.diffs.get(id) === 'loading') return;
  ui.diffs.set(id, 'loading');
  try {
    ui.diffs.set(id, (await ide.call<DiffView | null>('worker:diff', id)) ?? null);
  } catch (e) {
    // Kept as an error, not as "no repository" (L17).
    ui.diffs.set(id, { base: '', branch: '', files: [], truncated: false, error: errText(e) || 'error' });
  }
  const w = worker(id);
  if (w && ui.wSel === id && ui.wTab === 'changes') renderDiff(w);
  if (ui.pair?.id === id && ui.pair.tab === 'changes') renderPair(true);
}

/** A Worker's conversation opens on its last page. */
export function loadLog(id: string): Promise<void> {
  const p = (async () => {
    const r = await call<LogPage>('worker:log', id, { limit: PAGE.log });
    if (r) { ui.logs.set(id, r.items); ui.logFrom.set(id, r.start); }
    renderSession(true);
  })().finally(() => { if (loading.get(id) === p) loading.delete(id); });
  loading.set(id, p);
  return p;
}

/** The latest page of each conversation being loaded, so a page loaded before it is not thrown away by it. */
const loading = new Map<string, Promise<void>>();

/** Once a Worker's conversation is loaded: the load under way, or a new one when none is held. */
export function logLoaded(id: string): Promise<void> {
  return loading.get(id) ?? (ui.logs.has(id) ? Promise.resolve() : loadLog(id));
}

/** Load the page of a Worker's conversation before the first one loaded. */
export async function olderLog(id: string) {
  const from = ui.logFrom.get(id) ?? 0;
  if (!from || !ui.logs.has(id) || ui.loadingOlder.has(id)) return;
  ui.loadingOlder.add(id);
  markLoading($('#ws-thread'));
  const r = await call<LogPage>('worker:log', id, { before: from, limit: PAGE.log });
  ui.loadingOlder.delete(id);
  // No answer: as in olderChat, the button stays for the next try.
  if (!r) { unmarkLoading($('#ws-thread')); return; }
  const log = ui.logs.get(id);
  // Reloaded or cut meanwhile, the page no longer joins what is loaded; scrolling up asks again.
  if (log && ui.logFrom.get(id) === from) {
    ui.logs.set(id, [...r.items, ...log]);
    ui.logFrom.set(id, r.start);
  }
  if (ui.view === 'worker' && ui.wOpen && ui.wSel === id && ui.wTab === 'chat') renderSession(false, true);
}

/** Each jump to a message (a search hit, a bookmark; chat or Worker) takes the next number: a later one overtakes it. */
let jumps = 0;
export const newJump = () => ++jumps;
export const jumpLive = (n: number) => n === jumps;

/**
 * Opens a Worker's conversation with line `at` of its log drawn: the pages before the one loaded come in until the
 * line's own is in (at most 80). Older pages above it wait until the user scrolls up. The line's element, or null;
 * 'left' when another jump started or the user went elsewhere while the pages came (T-0323).
 */
export async function showLogLine(id: string, at: number, n = newJump()): Promise<HTMLElement | null | 'left'> {
  holdTop($('#ws-thread'));
  go({ view: 'worker', wSel: id, wOpen: true, wTab: 'chat' });
  const here = () => jumpLive(n) && ui.view === 'worker' && ui.wSel === id && ui.wTab === 'chat';
  await logLoaded(id);
  if (!here()) return 'left';
  // A page already being loaded (the user scrolled up) is waited for, not taken for the start of the log.
  for (let i = 0; i < 80 && (ui.logFrom.get(id) ?? 0) > at; i++) {
    if (ui.loadingOlder.has(id)) await new Promise((r) => setTimeout(r, 50));
    else {
      const from = ui.logFrom.get(id);
      await olderLog(id);
      if (!here()) return 'left';
      if (ui.logFrom.get(id) === from && !ui.loadingOlder.has(id)) break;
    }
    if (!here()) return 'left';
  }
  return $('#ws-thread').querySelector<HTMLElement>(`[data-msg="log:${at}"]`);
}

/** What the "why it waits" rules (shared/queueWhy.ts) read from the state. */
export function queueCtx(): QueueCtx {
  return { tasks: S!.tasks, accounts: S!.accounts, maxWorkers: S!.settings.maxWorkers, time: (ms) => hhmm(new Date(ms).toISOString()) };
}

/** One card per queued or blocked task of the Worker: why it waits, what starts it, its request and the tasks waiting on it. */
export function waitingCardsHtml(w: Worker) {
  const ctx = queueCtx();
  return w.taskIds.map((id) => task(id)).filter((x): x is Task => !!x && isQueued(x)).map((x) => waitingCardHtml(x, w.id, ctx)).join('');
}

/** A waiting task's card, on its Worker (`owner`) or on its own while it has no Worker yet (T-0146). */
export function waitingCardHtml(x: Task, owner: string | null, ctx = queueCtx()) {
    const q = queueWhy(t, x, ctx);
    if (!q) return '';
    // When it entered the queue; later updates of the task do not move it (L13).
    const since = x.queuedSince ?? x.updatedAt;
    const dep = x.status === 'blocked' ? task(x.afterTaskId) : null;
    const followers = followersOf(ctx.tasks, x.id);
    // A request that only repeats the title says nothing new.
    const prompt = x.prompt.trim() === x.title.trim() ? '' : x.prompt.trim();
    const long = prompt.length > 240 || prompt.split('\n').length > 4;
    const open = ui.qOpen.has(x.id);
    const links = [
      long ? `<button data-action="queue-prompt" data-id="${esc(x.id)}" aria-expanded="${open}">${t(open ? 'plan.hide' : 'plan.details')}<svg class="sym chev-v${open ? ' up' : ''}" aria-hidden="true"><use href="#s-chev"/></svg></button>` : '',
      dep?.workerId && dep.workerId !== owner ? `<button data-action="open-worker" data-id="${esc(dep.workerId)}">${t('q.openDep', { id: dep.id })}${sym('s-arrow')}</button>` : '',
      isHeld(x) ? `<button data-action="queue-start" data-id="${esc(x.id)}">${sym('s-play')}${t('side.qStart')}</button>` : '',
      `<button class="danger" data-action="task-cancel" data-id="${esc(x.id)}">${t('cancel.task')}</button>`,
    ].join('');
    const follow = followers.map((f) => `<button type="button" class="linkbtn" ${f.workerId ? `data-action="open-worker" data-id="${esc(f.workerId)}"` : `data-action="open-queued" data-id="${esc(f.id)}"`}>${esc(f.id)} ${esc(oneLine(f.title, 60))}</button>`).join('<br>');
    return `<div class="ins-h"><b role="heading" aria-level="2">${t('q.title')}</b><span class="pill" data-tone="warning">${x.status === 'blocked' && !x.held ? t('st.afterMerge') : queuedLabel(x)}</span></div>
    <div class="group qcard">
      <div class="mini"><b>${esc(x.id)} ${esc(x.title)}</b><span>${esc([x.repo ?? t('general'), x.planFirst && !x.planApproved ? t('plan.badge') : '', x.readOnly ? t('report.badge') : ''].filter(Boolean).join(' · '))} · ${agoHtml(since, 'since', 'time', ` datetime="${esc(since)}" data-tip="${esc(hhmm(since))}"`)}</span></div>
      <dl class="plan-sum q-sum"><dt>${t('q.why')}</dt><dd>${esc(q.why)}</dd><dt>${t('q.starts')}</dt><dd${q.cancelled ? ' class="warn"' : ''}>${esc(q.starts)}</dd>${q.again ? `<dt></dt><dd>${esc(q.again)}</dd>` : ''}</dl>
      ${prompt ? `<div class="q-prompt${long && !open ? ' clip' : ''}" data-scroll="qp-${esc(x.id)}"><small>${t('q.prompt')}</small>${esc(prompt)}</div>` : ''}
      ${follow ? `<div class="q-follow"><small>${t('q.followers')}</small>${follow}</div>` : ''}
      <div class="plan-links q-links">${links}</div>
    </div>`;
}

/** Tasks in progress that change the same stylesheet groups or screens as this one (T-0427). */
function uiOverlapRow(task: Task) {
  const o = uiOverlapLine(task, S!.tasks);
  return o.line ? `<span>${t('kv.uiOverlap')}</span><span class="warn" data-tip="${esc(o.tip)}">${esc(o.line)}</span>` : '';
}

/** The port this Worker's run gets (or got, when its own was taken), with a button to open it while the run is up (13A). */
function portRow(w: Worker) {
  const repo = w.repo ? S!.repos.find((r) => r.name === w.repo) : null;
  if (!repo?.run?.trim() || w.status === 'archived') return '';
  const r = S!.runs.find((x) => x.workerId === w.id);
  const port = r?.port ?? workerPort(repo, w.id);
  if (!port) return '';
  const open = r?.running && r.port ? `<button class="btn btn-icon btn-sm" data-action="open-url" data-href="http://localhost:${port}/" aria-label="${t('run.openPort')}" data-tip="${t('run.openPort')}">${sym('s-external')}</button>` : '';
  return `<span>${t('kv.port')}</span><span class="kv-port"><b class="mono">${port}</b>${open}</span>`;
}

/** The repository's run command in this Worker's worktree: start and stop it, the address it printed, and the end of its output. */
export function runHtml(w: Worker) {
  const repo = w.repo ? S!.repos.find((r) => r.name === w.repo) : null;
  if (!repo?.run?.trim() || w.status === 'archived') return '';
  const r = S!.runs.find((x) => x.workerId === w.id);
  const state = !r ? '' : r.running ? `<span class="pill" data-tone="accent">${t('run.running')}</span>` : r.stopped ? `<span class="pill">${t('run.stopped')}</span>` : `<span class="pill"${pillTone(r.code ? 'danger' : '')}>${t('run.exited', { code: r.code ?? '' })}</span>`;
  const btns = r?.running
    ? `<button class="btn btn-icon" data-action="run-stop" data-id="${w.id}" aria-label="${esc(t('run.stop'))}" data-tip="${esc(t('run.stop'))}">${sym('s-stop16')}</button>`
    : `${r ? `<button class="btn btn-icon" data-action="run-clear" data-id="${w.id}" aria-label="${esc(t('run.clear'))}" data-tip="${esc(t('run.clear'))}">${sym('s-trash')}</button>` : ''}<button class="btn" data-action="run-start" data-id="${w.id}">${t(r ? 'run.again' : 'run.start')}</button>`;
  const url = r?.url && r.running ? `<a class="run-url" tabindex="0" role="link" data-action="open-url" data-href="${esc(r.url)}">${esc(r.url)}</a>` : '';
  const out = r?.tail.trim() ? `<pre class="run-out" data-scroll="run-${w.id}">${esc(lastLines(r.tail, 14))}</pre>` : '';
  const port = r?.port ? `<span class="pill run-port" aria-label="${t('kv.port')} ${r.port}">${sym('s-box')}${r.port}</span>` : '';
  const busy = r?.busyPort && r.port && r.running ? `<div class="run-warn" role="status">${sym('s-alert')}<span>${t('run.portBusy', { busy: r.busyPort, port: r.port })}</span></div>` : '';
  return `<div class="ins-h"><b role="heading" aria-level="2">${t('run.title')}</b><span class="run-pills">${state}${port}</span></div>
    <div class="group run"><code class="run-cmd" data-tip="${esc(repo.run)}" data-tip-kind="code">${esc(oneLine(repo.run, 80))}</code>${busy}${url}${out}<div class="ins-act">${btns}</div></div>`;
}

/** What the Worker's tray last drew, so a state change that leaves its cards alone keeps them (and their focus). */
let wsTrayDrawn = '';
/** The next draw of the Worker's tray is a real one, even with the same html (an answer that failed, T-0323). */
export const forgetWsTray = () => { wsTrayDrawn = ''; };

/**
 * The tray over the Worker composer (T-0254, option C): the Worker's open decisions, whole, grown up from the
 * composer. The text typed answers the oldest question or plan (M7); the head's link sends it as a normal message
 * instead, or back. A permission is answered on its card only.
 */
export function renderComposerDecision() {
  const el = $('#ws-tray');
  const inp = $<HTMLTextAreaElement>('#ws-input');
  const w = worker(ui.wSel);
  const pending = new Set(S!.decisions.filter((d) => d.status === 'pending').map((d) => d.id));
  for (const id of [...ui.decSeen]) if (!pending.has(id)) { ui.decSeen.delete(id); ui.decAsMessage.delete(id); }
  const open = w ? workerDecisions(S!.decisions, w.id) : [];
  // One that comes while something is being typed does not take that text over: it starts as a normal message.
  for (const d of open) {
    if (ui.decSeen.has(d.id)) continue;
    ui.decSeen.add(d.id);
    if (inp.value.trim()) ui.decAsMessage.add(d.id);
  }
  const target = composerAnswers(open, ui.decAsMessage);
  // Enter answers the one named here, not whichever comes first by then.
  ui.decShown = w && target ? { wid: w.id, id: target.id } : null;
  const skipped = target ? null : open.find((d) => d.source !== 'permission') ?? null;
  const link = (action: string, id: string, key: Key) => `<button type="button" class="linkbtn" data-action="${action}" data-id="${esc(id)}">${t(key)}</button>`;
  const end = target ? link('dec-as-message', target.id, 'dec.asMessage') : skipped ? link('dec-answer-it', skipped.id, 'dec.answerIt') : '';
  setTray(el, open.length > 0, (box) => {
    const cards = open.map((d) => decisionHtml(d, true)).join('');
    const html = `${trayHeadHtml(open.length, end)}<div class="dtray-box" data-scroll="wtray"><div class="group">${cards}</div></div>`;
    if (html === wsTrayDrawn && box.firstElementChild) return;
    wsTrayDrawn = html;
    keepInputs(box, () => { box.innerHTML = html; });
  });
  if (!open.length) wsTrayDrawn = '';
  tickDecisions(el);
  // The hint says how the text answers; with a normal message there is none.
  const ph = target ? decisionHint(target) : '';
  if (inp.placeholder !== ph) inp.placeholder = ph;
  updateSendButton();
}

/**
 * The plan its Worker declared for the task, every step with its label: done ones ticked, the current one marked,
 * and a cross on the step it stopped at. The sidebar shows a window on the same plan (sidebar.ts, stepperHtml).
 */
export function planCardHtml(x: Task | null | undefined, failed = false) {
  const v = stepView(x);
  if (!x || !v) return '';
  const mark = { done: t('plan.stepDone'), cur: t('plan.stepNow'), err: t('plan.stepStopped'), todo: '' };
  const glyph = { done: '<svg aria-hidden="true"><use href="#s-tick-xs"/></svg>', err: '<svg aria-hidden="true"><use href="#s-x-xs"/></svg>', cur: '', todo: '' };
  const rows = (x.steps ?? []).map((s, i) => {
    const st = s.doneAt ? 'done' : i !== v.at ? 'todo' : failed ? 'err' : 'cur';
    return `<li class="${st}"><i aria-hidden="true">${glyph[st]}</i><span>${esc(s.title)}</span>${mark[st] ? `<span class="sr-only">${mark[st]}</span>` : ''}</li>`;
  }).join('');
  return `<div class="ins-h"><b role="heading" aria-level="2">${t('plan.steps')}</b><small>${t('sum.steps', { done: v.done, total: v.total })}</small></div>
    <ol class="group plan-steps">${rows}</ol>`;
}

/**
 * The inspector's Tasks list (T-0287): the Worker's tasks under the Summary's groups, a row each with its state icon,
 * title and one line (id, age, its PRs and links). A row opens the task in the Summary; its ring shows while that is up.
 */
function insTasksHtml(w: Worker, tasks: Task[]) {
  if (!tasks.length) return `<div class="mini"><span>${t('none')}</span></div>`;
  const acc = S?.accounts.find((a) => a.id === w.accountId);
  const picked = ui.wOpen && ui.wTab === 'summary' && ui.sumScope === 'worker' ? pickedTask(tasks, ui.sumTask.get(w.id))?.id : null;
  return groupTasks(tasks).map((g) => `<div class="lst-h"><span>${t(TASK_GROUP_KEY[g.group])}</span><span>${g.tasks.length}</span></div>${g.tasks.map((x) => {
    const bits = [
      esc(x.id),
      agoHtml(x.finishedAt ?? x.startedAt ?? x.createdAt),
      x.planFirst && !x.planApproved ? t('plan.badge') : '',
      x.readOnly ? t('report.badge') : '',
      permitBadge(x, acc),
      ...taskPrs(x, S?.tasks ?? []).map((p) => `<a tabindex="0" role="link" data-action="open-url" data-href="${esc(p.url)}" data-tip="${esc(p.url)}">#${p.num}</a>`),
      ...reportLinks((x.links ?? []).join('\n'), [x.prUrl]).filter((l) => l.kind !== 'pr').map(reportLinkHtml),
    ].filter(Boolean).join(' · ');
    const cancel = isQueued(x) ? `<button type="button" class="btn btn-icon btn-sm" data-action="task-cancel" data-id="${esc(x.id)}" aria-label="${esc(t('cancel.task'))}" data-tip="${esc(t('cancel.task'))}">${sym('e-cancel')}</button>` : '';
    return `<div class="tli${x.id === picked ? ' sel' : ''}" role="button" tabindex="0" data-action="ins-task" data-id="${esc(x.id)}"${x.id === picked ? ' aria-current="true"' : ''}>${taskIcon(x)}<b>${esc(x.title)}</b>${cancel}<small>${bits}</small></div>${grantsHtml(x) ? `<div class="mini">${grantsHtml(x)}</div>` : ''}`;
  }).join('')}`).join('');
}

/**
 * On an Ollama account, what the task runs without a permission card when it is not the default (T-0403): its own
 * choice, else, while it is open, its account's.
 */
function permitBadge(x: Task, acc: AccountView | undefined): string {
  if (acc?.provider !== 'ollama') return '';
  const p = x.ollamaPermit ?? (x.finishedAt ? null : acc.ollamaPermit);
  return p && p !== 'ask' ? esc(t(`acc.permit.${p}`)) : '';
}

export function renderWorkerInspector() {
  const root = $('#wk-ins');
  const w = worker(ui.wSel);
  if (!w) {
    // A waiting task with no Worker yet, picked in the queue (T-0146).
    const q = ui.wSel ? null : task(ui.qSel);
    if (q && isQueued(q) && !q.workerId) { keepScroll(root, () => { root.innerHTML = waitingCardHtml(q, null); }); return; }
    root.innerHTML = `<div class="allclear"><svg class="big" aria-hidden="true"><use href="#s-cpu"/></svg><b>${t('wk.pickTitle')}</b></div>`;
    return;
  }
  const tasks = w.taskIds.map((id) => task(id)).filter(Boolean) as Task[];
  const cur = workerTask(w) ?? undefined;
  renderComposerDecision();
  const failed = workerState(w, cur) === 'failed';
  // What stopped it, in words: the sidebar row has it only as a tooltip.
  const failText = failed ? plainStatus(w.status === 'error' ? w.statusText || cur?.summary : cur?.summary).split('\n')[0].trim() : '';
  keepScroll(root, () => { root.innerHTML = `
    <div class="ins-h"><b role="heading" aria-level="2">${esc(w.id)}</b>${statusPill(w)}</div>
    ${waitingCardsHtml(w)}
    ${planCardHtml(cur, failed)}
    <div class="group kv">
      <span>${t('kv.task')}</span><span>${esc(cur?.title ?? w.title)}</span>
      <span>${t('kv.repo')}</span><span>${esc(w.repo ?? t('general'))}</span>
      ${cur?.branch ? `<span>${t('kv.branch')}</span><span>${esc(cur.branch)}</span>` : ''}
      ${cur?.status === 'blocked' ? `<span>${t('kv.startsAfter')}</span><span>${esc(cur.afterTaskId ?? '')} ${t('pr.merged')}</span>` : ''}
      ${cur && overlapLine(cur) ? `<span>${t('kv.overlap')}</span><span class="warn" data-tip="${esc(cur.overlaps!.map((o) => `${o.taskId}: ${o.files.join(', ')}`).join('\n'))}">${esc(overlapLine(cur))}</span>` : ''}
      ${cur ? uiOverlapRow(cur) : ''}
      <span>${t('kv.folder')}</span><span><a tabindex="0" role="link" data-action="reveal" data-path="${esc(w.cwd)}" data-tip="${esc(w.cwd)}">${esc(base(w.cwd))}</a></span>
      ${portRow(w)}
      <span>${t('kv.model')}</span><span>${modelLabel(w.model)} · ${t(`effort.${(S!.settings.effortPerTask && cur?.effort) || S!.settings.workerEffort}` as Key)}</span>
      <span>${t('kv.account')}</span><span>${esc(acctLabel(w.accountId))}</span>
      <span>${t('kv.context')}</span><span>${k(w.contextTokens)} / ${k(WORKER_COMPACT_AT)}</span>
      ${failText ? `<span>${t('kv.error')}</span><span class="err">${esc(oneLine(failText, 200))}</span>` : ''}
      ${!failText && w.statusText && (w.status === 'running' || w.status === 'waiting' || w.status === 'error') ? `<span>${t('kv.now')}</span><span>${esc(oneLine(plainStatus(w.statusText), 140))}</span>` : ''}
      ${w.request && w.status !== 'archived' ? `<span>${t('kv.request')}</span><span data-tip="${esc(w.request.text)}">${esc(oneLine(w.request.text, 140))}</span>` : ''}
    </div>
    ${runHtml(w)}
    <div class="ins-h"><b role="heading" aria-level="2">${t('wk.tasks')}</b><small>${tasks.length}</small></div>
    <div class="group ins-tasks">${insTasksHtml(w, tasks)}</div>
    <div class="ins-act">
      ${canStop(w, cur) ? `<button class="btn btn-icon" data-action="worker-stop" data-id="${w.id}" aria-label="${esc(t('wk.stop'))}" data-tip="${esc(t('wk.stop'))}">${sym('s-stop16')}</button>` : ''}
      ${failed ? `<button class="btn" data-action="worker-continue" data-id="${w.id}">${t('wk.continue')}</button>` : ''}
      ${w.status === 'archived' ? `<button class="btn" data-action="worker-unarchive" data-id="${w.id}">${t('wk.restore')}</button>` : workerBusy(w, tasks) ? '' : `<button class="btn" data-action="worker-archive" data-id="${w.id}">${t('wk.archive')}</button>`}
      <button class="btn btn-primary" data-action="worker-msg" data-id="${w.id}">${t('wk.message')}</button>
    </div>`; });
  tickDecisions(root);
}

/** The Worker is at work (a turn, or a task running or waiting): it cannot be archived until it stops. */
export function workerBusy(w: Worker, tasks: Task[]) {
  return w.status === 'running' || w.status === 'waiting' || w.status === 'starting' || tasks.some((x) => x.status === 'running' || x.status === 'waiting');
}

/* ---------- asking before archiving a Worker or removing a repository ---------- */

/** Archive a Worker; first ask when its folder would be removed (a repository Worker no open task needs). */
export async function archiveWorker(id: string, asked = false) {
  const w = S!.workers.find((x) => x.id === id);
  if (!w) return;
  const tasks = w.taskIds.map((x) => task(x)).filter(Boolean) as Task[];
  if (!asked && w.repo && !tasks.some(holdsWorktree)) {
    ui.confirmAsk = { title: t('arch.title', { id: w.id }), body: `<p>${esc(t('arch.body', { folder: base(w.cwd) }))}</p>`, ok: t('wk.archive'), action: 'archive', id };
    renderConfirmDialog();
    return;
  }
  const r = await call<{ kept: 'task' | 'dirty' | null }>('worker:archive', id);
  if (r?.kept === 'dirty') toast(t('arch.keptDirty'));
}

/** Remove a repository: what is affected is listed first, and it is refused while its tasks are open. */
export function askRepoRemove(name: string) {
  const tasks = S!.tasks.filter((x) => x.repo === name);
  const open = tasks.filter((x) => x.status === 'running' || x.status === 'waiting' || isQueued(x));
  const prs = tasks.filter((x) => x.status === 'pr_open');
  const ws = S!.workers.filter((w) => w.repo === name && w.status !== 'archived');
  const list = (xs: string[]) => `<ul class="dlg-list">${xs.slice(0, 5).map((x) => `<li>${esc(x)}</li>`).join('')}${xs.length > 5 ? `<li class="more">${t('cancel.more', { n: xs.length - 5 })}</li>` : ''}</ul>`;
  ui.confirmAsk = open.length
    ? { title: t('repoRm.busyTitle', { name }), body: `<p>${esc(t('repoRm.busy'))}</p>${list(open.map((x) => `${x.id} ${x.title}`))}`, ok: null, action: 'repo-remove', id: name }
    : {
      title: t('repoRm.title', { name }),
      body: `<p>${esc(t('repoRm.body'))}</p>${ws.length ? `<p>${esc(t('repoRm.workers'))}</p>${list(ws.map((w) => w.id))}` : ''}${prs.length ? `<p>${esc(t('repoRm.prs'))}</p>${list(prs.map((x) => `${x.id} ${x.title}`))}` : ''}`,
      ok: t('remove'), action: 'repo-remove', id: name,
    };
  renderConfirmDialog();
}

/** The confirm dialog for archiving, removing and starting a new conversation (ui.confirmAsk); without an OK label it only explains. */
export function renderConfirmDialog() {
  const root = $('#dlg');
  const ask = ui.confirmAsk;
  if (!ask) {
    root.hidden = true;
    root.innerHTML = '';
    root.dataset.key = '';
    layerClose('confirm');
    return;
  }
  const key = JSON.stringify(ask);
  if (!root.hidden && root.dataset.key === key) return;
  const opening = root.hidden === true;
  if (opening) layerOpen('confirm');
  root.dataset.key = key;
  root.innerHTML = `<div class="dlg-back" data-action="confirm-dismiss"></div>
  <div class="dlg" role="alertdialog" aria-modal="true" aria-labelledby="xdlg-t">
    ${dlgHead({ id: 'xdlg-t', title: ask.title, lead: tile('s-alert', ask.ok ? 'dan' : '') })}<div class="pp-bd">${ask.body}</div>
    <footer class="pp-ft dlg-btns"><button class="btn${ask.ok ? '' : ' btn-primary'}" data-action="confirm-dismiss">${t(ask.ok ? 'cancel' : 'close')}</button>${ask.ok ? `<button class="btn btn-danger-fill" data-action="confirm-ok">${esc(ask.ok)}</button>` : ''}</footer>
  </div>`;
  root.classList.toggle('opening', opening);
  root.hidden = false;
  if (opening) root.querySelector<HTMLButtonElement>('.dlg-btns .btn')?.focus();
}

export async function confirmOk() {
  const ask = ui.confirmAsk;
  ui.confirmAsk = null;
  renderConfirmDialog();
  if (!ask?.ok) return;
  if (ask.action === 'archive') return archiveWorker(ask.id, true);
  if (ask.action === 'ctx-clear') { await call('dispatcher:clear'); return; }
  // Ctrl/Cmd+W on a terminal tab that still runs (T-0313): its shell is stopped with it.
  if (ask.action === 'pty-close') { await closeTab(ask.id, true); return; }
  const kept = await call<string[]>('repo:remove', ask.id);
  if (kept === undefined) return;
  if (ui.repoSel === ask.id) ui.repoSel = null;
  toast(kept?.length ? t('repoRm.kept', { ids: kept.join(', ') }) : t('repoRm.done', { name: ask.id }));
}

/* ---------- cancelling queued tasks ---------- */

/** Ask before cancelling: what goes, what only loses its queued work, and which waiting tasks go with it. */
export function renderCancelDialog() {
  const root = $('#dlg');
  const ask = ui.cancelAsk;
  // The whole queue as it is now, so a task queued while the dialog is open is listed too.
  const set = ask && S ? cancelSet(S.tasks, ask.all ? S.tasks.filter(isQueued).map((x) => x.id) : ask.ids) : null;
  if (!ask || !set?.picked.length) {
    // Nothing left to ask about (closed, or the task started or was cancelled meanwhile).
    ui.cancelAsk = null;
    root.hidden = true;
    root.innerHTML = '';
    root.dataset.key = '';
    layerClose('cancel');
    return;
  }
  const list = (xs: Task[]) => {
    const shown = xs.slice(0, 5);
    return `<ul class="dlg-list">${shown.map((x) => `<li>${esc(x.title)}</li>`).join('')}${xs.length > shown.length ? `<li class="more">${t('cancel.more', { n: xs.length - shown.length })}</li>` : ''}</ul>`;
  };
  let title: string, body: string, ok: string;
  if (ask.all) {
    title = t('cancel.allTitle');
    body = `<p>${t('cancel.allBody', { n: set.picked.length })}</p>${list(set.picked)}`;
    ok = t('cancel.allOk');
  } else {
    const x = set.picked[0];
    const st = statusAfterCancel(x);
    title = t('cancel.title', { title: x.title });
    body = `<p>${t(st === 'pr_open' ? 'cancel.bodyPr' : st === 'done' ? 'cancel.bodyFollowup' : 'cancel.body')}</p>${set.followers.length ? `<p>${t('cancel.followers')}</p>${list(set.followers)}` : ''}`;
    ok = t('cancel.ok');
  }
  // State updates arrive often; re-render only when the content changes, so focus stays put.
  const key = JSON.stringify([title, body, ok]);
  if (!root.hidden && root.dataset.key === key) return;
  const opening = root.hidden;
  if (opening) layerOpen('cancel');
  root.dataset.key = key;
  root.innerHTML = `<div class="dlg-back" data-action="cancel-dismiss"></div>
  <div class="dlg" role="alertdialog" aria-modal="true" aria-labelledby="cdlg-t">
    ${dlgHead({ id: 'cdlg-t', title, lead: tile('e-cancel', 'dan'), meta: ask.all ? String(set.picked.length) : '' })}<div class="pp-bd">${body}</div>
    <footer class="pp-ft dlg-btns"><button class="btn" data-action="cancel-dismiss">${t('cancel.keep')}</button><button class="btn btn-danger-fill" data-action="cancel-ok">${esc(ok)}</button></footer>
  </div>`;
  root.classList.toggle('opening', root.hidden === true);
  root.hidden = false;
  if (opening) root.querySelector<HTMLButtonElement>('.dlg-btns .btn')?.focus();
}

export async function confirmCancel() {
  const ask = ui.cancelAsk;
  ui.cancelAsk = null;
  renderCancelDialog();
  if (!ask) return;
  const rs = ask.all ? await call<CancelReport[]>('queue:clear') : await call<CancelReport[]>('task:cancel', ask.ids[0]);
  if (rs?.length) toast(rs.some((r) => r.kept) ? t('toast.cancelKept') : t('toast.cancelled', { n: rs.length }));
}
