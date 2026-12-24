// The task board (14A): the fifth view. Five columns (shared/board.ts) from what waits on the user to what ended
// today; a card opens what it shows. The waiting column is the queue in its one order, with the queue row's menu and
// drag (11B, ui/queue.ts); a done card runs its task again (4B, ui/rerun.ts). A narrow window shows one column.
import { BOARD_COLS, boardDone, boardShown, boardStep, boardWaiting, boardWorking, endedAt, inLine, type BoardCol } from '../../shared/board';
import { inProgressRow, isPaused } from '../../shared/pause';
import { decisionKind, type DecisionKind } from '../../shared/decisionView';
import { type Key } from '../../shared/i18n';
import { prsInReview } from '../../shared/prs';
import { queueLine } from '../../shared/queueWhy';
import { waitsForLimit } from '../../shared/slots';
import { stepView } from '../../shared/steps';
import { shownStalled } from '../../shared/stall';
import { askLine, workerState } from '../../shared/workerState';
import type { Decision, Task, Worker } from '../../shared/types';
import { ciPill } from './chat';
import { refLine } from './taskRef';
import { $, agoHtml, esc, ic, oneLine, pauseButton, prNum, S, sym, t, taskStatus, workerTask } from './core';
import { noteDrawn, patchElement, placeNodes } from './patch';
import { afterQueueDrawn, startHeldButton, startNowButton } from './queue';
import { isUsageHeld } from '../../shared/usageHold';
import { isHeld } from '../../shared/queue';
import { rerunActs } from './rerun';
import { tryActs } from './tryBranch';
import { revertActs, revertLinks } from './revert';
import { mockupLinks } from './mockupLink';
import { stepperHtml, stepState, stepsTip } from './sidebar';
import { queueCtx } from './workers';

const HEAD: Record<BoardCol, [string, Key, Key]> = {
  ask: ['ask', 'board.ask', 'board.askShort'],
  wait: ['wait', 'board.wait', 'board.waitShort'],
  run: ['run', 'board.run', 'board.runShort'],
  pr: ['pr', 'board.pr', 'board.pr'],
  done: ['done', 'board.done', 'board.doneShort'],
};
const KIND_ICON: Record<DecisionKind, string> = { command: 's-term', permission: 's-lock', plan: 's-doc', question: 'e-question', bot: 's-bot' };

interface Card { id: string; html: string }

const DOT = '<i aria-hidden="true">·</i>';

/** The card the arrow keys start from and the ring is on, by its key ("col:id"); kept while the board is redrawn. */
let current: string | null = null;
/** The steps the board drew last, by task: its own record, so the sidebar's draw does not take its "just done" (sidebar.ts). */
const seenSteps = new Map<string, string>();
/** The columns' frame (tabs, headings) as last drawn: drawn again only when it changes, as with the language. */
let frameHtml = '';
/** The column a narrow window shows, as picked on its tabs. */
let picked: BoardCol | null = null;

/** One card: its main button opens it; its own buttons (a menu, run again) sit beside it, not inside it. The ring and
 * the Tab stop are set after the draw (ring()), so choosing a card does not draw it again. */
function card(col: BoardCol, id: string, open: string, title: string, meta: string, o: { acts?: string; ctx?: string; cls?: string; tip?: string; more?: string } = {}): Card {
  const key = `${col}:${id}`;
  return {
    id: key,
    html: `<div class="bcard${o.cls ?? ''}" data-key="${esc(key)}"${o.ctx ?? ''}><button type="button" class="bmain" ${open} tabindex="-1"${o.tip ? ` data-tip="${esc(o.tip)}"` : ''}><b>${esc(title)}</b><span class="bm">${meta}</span>${o.more ?? ''}</button>${o.acts ? `<span class="bacts">${o.acts}</span>` : ''}</div>`,
  };
}

/** A task's card opens its Worker, or the task itself when it has none. */
function openTask(x: Task): string {
  return x.workerId ? `data-action="open-worker" data-id="${esc(x.workerId)}"` : `data-action="open-queued" data-id="${esc(x.id)}"`;
}

function askCard(d: Decision): Card {
  const kind = decisionKind(d);
  const label = t(`dec.kind.${kind}` as Key);
  const meta = `<span>${esc(d.workerId ?? 'Dispatcher')}</span>${DOT}<span class="bk" role="img" aria-label="${esc(label)}" data-tip="${esc(label)}">${sym(KIND_ICON[kind])}</span>`;
  return card('ask', d.id, `data-action="goto-decision" data-id="${esc(d.id)}"`, oneLine(askLine(d), 160), meta);
}

function waitCard(x: Task): Card {
  const line = queueLine(t, x, queueCtx());
  const pinned = !!x.queuePinned;
  const warn = line?.cancelled || waitsForLimit(x);
  const text = `<span${warn ? ` class="${line?.cancelled ? 'bad' : 'warn'}"` : ''}>${refLine(line?.text ?? '', { inert: true })}</span>`;
  const meta = pinned ? `<span class="bpin">${sym('s-pin')}${esc(t('side.qPinned'))}</span>${DOT}${text}` : text;
  const menu = `<button type="button" class="btn btn-icon btn-sm btn-ghost" data-action="queue-menu" data-id="${esc(x.id)}" data-tip="${t('side.qMenu')}" aria-label="${esc(`${t('side.qMenu')}: ${x.title}`)}" aria-haspopup="menu">${sym('s-more')}</button>`;
  const moves = S ? inLine(S.tasks, x.id) : false;
  // A held task (T-0400) carries its start button beside the menu.
  const go = isHeld(x) ? startHeldButton(x, 'btn btn-icon btn-sm btn-ghost') : isUsageHeld(x) ? startNowButton(x, 'btn btn-icon btn-sm btn-ghost') : '';
  return card('wait', x.id, openTask(x), x.title, meta, { acts: go + menu, ctx: ` data-ctx="queue" data-id="${esc(x.id)}"`, cls: `${moves ? ' q-card' : ''}${pinned ? ' pinned' : ''}`, tip: x.workerId ?? '' });
}

function runCard(w: Worker): Card {
  const x = workerTask(w);
  const v = stepView(x);
  const r = S!.runs.find((y) => y.workerId === w.id && y.running && y.port);
  const parts = [`<span>${esc(w.id)}</span>`];
  // What holds it, in words: a decision is blue as everywhere (its card is in Waiting on me), the Dispatcher's answer orange (T-0352).
  // A paused task (T-0494) says so first: nothing else moves it until it is resumed.
  if (isPaused(x)) parts.push(`<span class="warn">${esc(taskStatus('paused'))}</span>`);
  else if (w.status === 'waiting') parts.push(`<span class="ask">${esc(t('st.waitingMe'))}</span>`);
  else if (workerState(w, x) === 'asked') parts.push(`<span class="warn">${esc(t('st.awaitDispatcher'))}</span>`);
  else if (shownStalled(w)) parts.push(`<span class="warn">${esc(t('st.stalled'))}</span>`);
  if (v) parts.push(`<span>${v.allDone ? v.total : v.at + 1}/${v.total}</span>`);
  if (r) parts.push(`<span class="bport" aria-label="${esc(`${t('kv.port')} ${r.port}`)}">${sym('s-box')}${r.port}</span>`);
  // The steps as the sidebar's row draws them (T-0381): a window on the plan, coloured by the state.
  const state = x ? stepState(w, x) : null;
  const more = state ? `<span class="bsteps">${stepperHtml(x!, state, seenSteps)}</span>` : '';
  return card('run', w.id, `data-action="open-worker" data-id="${esc(w.id)}"`, x?.title ?? w.title, parts.join(DOT), { tip: state ? stepsTip(x!) : '', more, acts: pauseButton(w, { cls: 'btn btn-icon btn-sm btn-ghost', own: true }) });
}

function prCard(x: Task): Card {
  const ci = x.prChecks ? ciPill(x.prChecks) : null;
  const meta = `<span>#${esc(prNum(x.prUrl))}</span>${ci ? `${DOT}<span class="${ci[0]}">${esc(t(ci[1]))}</span>` : ''}`;
  return card('pr', x.id, openTask(x), x.title, meta, { tip: x.repo ?? '', acts: tryActs(x) });
}

function doneCard(x: Task): Card {
  const failed = x.status === 'failed';
  const end = endedAt(x);
  const time = end ? agoHtml(end, 'when') : '';
  const meta = failed ? `<span class="bad">${esc(t('task.failed'))}</span>${time ? `${DOT}${time}` : ''}` : time;
  // A revert and the task it reverts point at each other (T-0493), as do a mock-up and the task built from it (T-0520).
  const links = [revertLinks(x, true), mockupLinks(x, true)].filter(Boolean).join(' ');
  return card('done', x.id, openTask(x), x.title, links ? `${meta}${meta ? DOT : ''}${links}` : meta, { acts: tryActs(x) + revertActs(x) + rerunActs(x), ctx: ` data-ctx="result" data-task="${esc(x.id)}"` });
}

/** Every column's cards, in BOARD_COLS order. */
function columns(): Card[][] {
  const s = S!;
  const prs = prsInReview(s.tasks);
  const inPr = new Set(prs.map((x) => x.id));
  return [
    s.decisions.filter((d) => d.status === 'pending').map(askCard),
    boardWaiting(s.tasks).map(waitCard),
    boardWorking(s.workers.filter((w) => inProgressRow(w, workerTask(w))), s.decisions).map(runCard),
    prs.map(prCard),
    boardDone(s.tasks, inPr).map(doneCard),
  ];
}

/**
 * Draws the board from the state. The frame (tabs, columns) stays and every column is drawn again by key (T-0381):
 * a card whose markup did not change keeps its element, so its hover, open menu, focus, scroll and running motions go
 * on. Drawing it all from scratch on every state update was what made the board flicker.
 */
export function renderBoard() {
  const el = document.getElementById('board-main');
  if (!el || !S) return;
  const cols = columns();
  const counts = cols.map((c) => c.length);
  const keys = cols.flat().map((c) => c.id);
  if (current && !keys.includes(current)) current = null;
  const focused = document.activeElement instanceof HTMLElement && el.contains(document.activeElement) ? document.activeElement : null;
  const focusedKey = focused?.closest<HTMLElement>('.bcard')?.dataset.key ?? null;
  const shown = boardShown(counts, picked);
  const frame = frameMarkup();
  if (frame !== frameHtml || !el.querySelector('#board')) { el.innerHTML = frame; frameHtml = frame; }
  BOARD_COLS.forEach((c, i) => {
    const tab = el.querySelector<HTMLElement>(`.board-tabs [data-v="${c}"]`)!;
    setText(tab, `${t(HEAD[c][2])} ${counts[i]}`);
    tab.setAttribute('aria-selected', String(c === shown));
    tab.tabIndex = c === shown ? 0 : -1;
    const col = el.querySelector<HTMLElement>(`.bcol[data-col="${c}"]`)!;
    col.classList.toggle('on', c === shown);
    setText(col.querySelector<HTMLElement>('.bcol-h small')!, String(counts[i]));
    const empty = !counts[i] && c === 'done' ? `<div class="bempty">${esc(t('board.noneDone'))}</div>` : '';
    patchCards(col.querySelector<HTMLElement>('.bcards')!, cols[i], empty);
  });
  ring(el);
  // A focused card moved in its column lost the focus: it gets it back. One drawn anew gives it to the card that took its place.
  if (focused && document.activeElement !== focused) {
    if (focused.isConnected) focused.focus({ preventScroll: true });
    else if (focusedKey) el.querySelector<HTMLElement>(`.bcard[data-key="${CSS.escape(focusedKey)}"] .bmain`)?.focus({ preventScroll: true });
  }
  // A card dragged while the board is drawn again keeps its look.
  afterQueueDrawn();
}

/** The tabs and the empty columns, without the counts and the cards: those are set into it. */
function frameMarkup() {
  const tabs = BOARD_COLS.map((c) => `<button type="button" role="tab" aria-selected="false" data-action="board-col" data-v="${c}" tabindex="-1"></button>`).join('');
  const body = BOARD_COLS.map((c) => {
    const [glyph, title] = HEAD[c];
    return `<section class="bcol" data-col="${c}" aria-label="${esc(t(title))}"><div class="bcol-h">${ic(glyph)}<b role="heading" aria-level="2">${esc(t(title))}</b><small></small></div><div class="bcards${c === 'wait' ? ' q-board' : ''} scroll"></div></section>`;
  }).join('');
  return `<span class="seg seg-fill board-tabs" role="tablist" aria-label="${esc(t('nav.board'))}">${tabs}</span><div class="board" id="board">${body}</div>`;
}

function setText(el: HTMLElement, text: string) {
  if (el.textContent !== text) el.textContent = text;
}

function fromHtml(html: string): HTMLElement {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  return tpl.content.firstElementChild as HTMLElement;
}

/**
 * A column's cards by key (ui/patch.ts): a card keeps its element, and only what changed in it is patched (its steps,
 * its queue line), so its hover, tooltip and halo go on (F27 of T-0384). Moves are as few as can be: a moved card's
 * motions start over (F28).
 */
function patchCards(box: HTMLElement, items: Card[], empty: string) {
  const old = new Map<string, HTMLElement>();
  for (const c of box.querySelectorAll<HTMLElement>(':scope > .bcard')) old.set(c.dataset.key ?? '', c);
  const want: Element[] = items.map((x) => {
    const was = old.get(x.id);
    if (was && patchElement(was, x.html)) return was;
    const n = fromHtml(x.html);
    noteDrawn([n]);
    return n;
  });
  if (empty) {
    const e = box.querySelector<HTMLElement>(':scope > .bempty');
    want.push(e && e.outerHTML === empty ? e : fromHtml(empty));
  }
  const wanted = new Set<Element>(want);
  for (const c of [...box.children]) if (!wanted.has(c) && c.matches('.bcard, .bempty')) c.remove();
  placeNodes(box, want, null);
}

/** The ring on the current card, and one Tab stop: the current card, else the first one shown. */
function ring(el: HTMLElement) {
  for (const c of el.querySelectorAll<HTMLElement>('.bcard')) c.classList.toggle('sel', c.dataset.key === current);
  const start = (current && el.querySelector<HTMLElement>(`.bcard[data-key="${CSS.escape(current)}"] .bmain`))
    || el.querySelector<HTMLElement>('.bcol.on .bmain') || el.querySelector<HTMLElement>('.bmain');
  for (const b of el.querySelectorAll<HTMLElement>('.bmain')) b.tabIndex = b === start ? 0 : -1;
}

/** A narrow window's column tab. */
export function pickBoardCol(v: string | undefined) {
  if (!v || !(BOARD_COLS as readonly string[]).includes(v)) return;
  picked = v as BoardCol;
  renderBoard();
  document.querySelector<HTMLElement>(`#board-main .board-tabs [data-v="${v}"]`)?.focus();
}

/** The card the pointer or the keyboard chose carries the ring. */
function choose(key: string | null) {
  current = key;
  for (const c of document.querySelectorAll<HTMLElement>('#board-main .bcard')) {
    const on = c.dataset.key === key;
    c.classList.toggle('sel', on);
    c.querySelector<HTMLElement>('.bmain')!.tabIndex = on ? 0 : -1;
  }
}

/** Arrow keys, Home and End between the cards (shared/board.ts boardStep); a narrow window walks only its column. */
export function boardKeys(e: KeyboardEvent): boolean {
  if (tabKeys(e)) return true;
  const main = (e.target as HTMLElement).closest<HTMLElement>('#board-main .bmain');
  if (!main || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false;
  const cols = [...document.querySelectorAll<HTMLElement>('#board-main .bcol')];
  // The column tabs show only while one column is shown at a time.
  const tabs = document.querySelector<HTMLElement>('#board-main .board-tabs');
  const one = !!tabs && getComputedStyle(tabs).display !== 'none';
  const lists = cols.map((c) => (one && !c.classList.contains('on') ? [] : [...c.querySelectorAll<HTMLElement>('.bcard')]));
  const card = main.closest<HTMLElement>('.bcard')!;
  const col = lists.findIndex((l) => l.includes(card));
  if (col < 0) return false;
  const next = boardStep(lists.map((l) => l.length), { col, row: lists[col].indexOf(card) }, e.key);
  if (!next) return ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) ? (e.preventDefault(), true) : false;
  e.preventDefault();
  const to = lists[next.col][next.row];
  choose(to.dataset.key ?? null);
  const b = to.querySelector<HTMLElement>('.bmain')!;
  b.focus();
  b.scrollIntoView({ block: 'nearest' });
  return true;
}

/** ←→ Home End on a narrow window's column tabs choose the column, as on the view tabs. */
function tabKeys(e: KeyboardEvent): boolean {
  const tab = (e.target as HTMLElement).closest<HTMLElement>('#board-main .board-tabs [role="tab"]');
  if (!tab || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false;
  const i = BOARD_COLS.indexOf(tab.dataset.v as BoardCol);
  const n = BOARD_COLS.length;
  const to = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i + n - 1) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
  if (to < 0) return false;
  e.preventDefault();
  pickBoardCol(BOARD_COLS[to]);
  return true;
}

/** A click on a card (or one of its buttons) moves the ring to it. */
export function bindBoard() {
  $('#board-main').addEventListener('pointerdown', (e) => {
    const c = (e.target as HTMLElement).closest<HTMLElement>('.bcard');
    if (c) choose(c.dataset.key ?? null);
  });
  $('#board-main').addEventListener('focusin', (e) => {
    const c = (e.target as HTMLElement).closest<HTMLElement>('.bcard');
    if (c && c.dataset.key !== current) choose(c.dataset.key ?? null);
  });
}
