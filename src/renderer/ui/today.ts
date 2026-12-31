// The Today view (T-0444; option A of T-0508 since T-0514): a day's work in the main area. A day picker in the head;
// the counts by repository (each a filter) and the grouping (topic or area) at the top; then cards that fill the
// width, one a topic (or an area), each with its summary cut to two lines and a row a task: its state, what it
// changes, where (area, files), its task chip and PR or commit. A loop's work has a card of its own above them
// (ui/todayLoops.ts). The tasks in progress sit in a column on the right
// when the view is wide, above the cards otherwise. What a topic is and when its summary is stale is in
// shared/today.ts; main/today.ts writes the summaries and each task's change.
import { emptyView, viewHead } from './viewParts';
import { segHtml } from '../../shared/segments';
import { failed, type CheckFailed } from '../../shared/checkResult';
import { COUNTED, areaTag, countRows, dayDate, dayGroups, dayKey, dayLook, dayRepos, dayTurned, digestDays, askingTasks, keepUnfolded, mainFiles, noteFor, noteParts, rowAnswer, rowCards, rowState, rowsOf, saysCard, staleTopics, stepDay, topicSig, whatOf, worthNote, type Counts, type DayNotes, type Digest, type Group, type RowState, type Topic } from '../../shared/today';
import { dayLoops, dayWork, ownWork } from '../../shared/todayLoops';
import { stepView } from '../../shared/steps';
import { stepText } from '../../shared/workerState';
import { phaseGlyph, taskPhase } from '../../shared/taskPhase';
import type { Decision, Task } from '../../shared/types';
import type { Key } from '../../shared/i18n';
import { refChip, refsHtml } from './taskRef';
import { ddTrigger, esc, holdWhilePressed, ic, iconButton, locale, patchInto, S, spinner, sym, t, taskStatus, tryCall, ui, when } from './core';
import { openPop } from './controls';
import { loopsHtml, pickedHtml, roundChip, toggleLoop } from './todayLoops';
import { decisionHtml, tickDecisions } from './chat';

/** The day shown; null follows today, past midnight too. */
let shownDay: string | null = null;
/** The summaries read from main, by day. */
const notes = new Map<string, DayNotes>();
/** The Dispatcher's last edit of a summary that the notes read include. */
let edited: string | null = null;
/** Days whose summaries could not be read or written, with why (T-0572): said at the foot until a try works. */
const unread = new Map<string, CheckFailed>();
/** The summary pass whose call failed, by day: Try again sends it again. */
const redo = new Map<string, { key: string; force: boolean }>();
/** Days whose summaries are being read. */
const reading = new Set<string>();
/** The day a summary pass runs for. */
let busy: string | null = null;
/** The topics last sent for each day, so a pass that wrote nothing is not sent again until they change. */
const sent = new Map<string, string>();
/** A pass starts once the tasks have been still this long, so a burst of changes is one pass. */
const SETTLE_MS = 1500;
let settle = 0;
/** The day and topics the waiting pass is for. */
let pending = '';
/** The repository the cards are filtered to (a tile pressed); null: all. */
let shownRepo: string | null = null;
/** The cards: one a topic, or one an area of a repository. */
let groupBy: 'topic' | 'area' = 'topic';
/** The rows (by task id) whose cards are unfolded under them (T-0581); a row with no card left folds (shared/today.ts keepUnfolded). */
let unfolded = new Set<string>();
/** The day being drawn, for the rows' answer chips. */
let drawing = '';

const dayLabel = (day: string) => dayDate(day).toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' });

export function renderToday() {
  const el = document.getElementById('today-main');
  if (!el || !S || ui.view !== 'today' || holdWhilePressed(el, renderToday)) return;
  // The Dispatcher edited a summary (T-0512): the days are read again.
  if ((S.todayEdited ?? null) !== edited) {
    edited = S.todayEdited ?? null;
    notes.clear();
    unread.clear();
  }
  const now = new Date();
  const day = shownDay ?? dayKey(now);
  const days = digestDays(S.tasks, now);
  const d = dayWork(S.tasks, day, now, S.loops ?? []);
  const loops = dayLoops(d, S.loops ?? [], S.tasks, now);
  const kept = notes.get(day);
  const repos = dayRepos(d);
  // A filter on a repository with nothing that day (another day shown) is let go.
  if (shownRepo && !repos.includes(shownRepo)) shownRepo = null;
  const groups = dayGroups(ownWork(d), groupBy, shownRepo);
  drawing = day;
  unfolded = keepUnfolded(unfolded, askingTasks(S.decisions));
  const cards = `<div class="tdy-cards">${groups.map((g) => cardHtml(g, kept, repos.length > 1 && !shownRepo)).join('')}</div>`;
  const inRepo = (x: Task) => !shownRepo || x.repo === shownRepo;
  const above = loopsHtml(loops.filter((x) => x.loop.repo === shownRepo || !shownRepo || x.tasks.some(inRepo)), day, {
    row: (x, name, topic) => !inRepo(x) ? '' : rowHtml(x, { key: '', name, topic, area: null, repo: null, rows: [], running: false }, false, false),
    counts: (list) => countHtml(countRows(list.filter(inRepo), asks)),
    note: (x) => noteHtml(x, kept),
  });
  const body = d.topics.length || loops.length
    ? `${topHtml(d, repos)}<div class="tdy-body">${above ? `<div class="tdy-main">${above}${cards}</div>` : cards}<aside class="tdy-side">${runningHtml(d)}</aside></div>${footHtml(d, kept)}`
    : emptyView('s-tick', t('today.none'));
  midnight(now);
  // The focus inside a card that this draw takes away (answered, withdrawn) goes to its row, not to the page.
  const at = document.activeElement;
  const from = at && el.contains(at) ? at.closest<HTMLElement>('.tdy-card-in')?.dataset.task ?? null : null;
  patchInto(el, `${headHtml(day, days)}<div class="tdy-scroll scroll"><article class="tdy-doc" data-day="${day}">${body}</article></div>`);
  tickDecisions(el);
  // So does one in the text field of a question just answered, which the draw hides.
  const held = document.activeElement;
  if (from && !(el.contains(held) && held!.checkVisibility())) {
    // A card that is still open keeps the keyboard (the last pick of several questions enables its send button).
    const card = el.querySelector<HTMLElement>(`#tdy-in-${CSS.escape(from)}`);
    (card?.querySelector<HTMLElement>('[data-action="dec-send"]:not(:disabled)') ?? [...card?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? []].find((b) => b.checkVisibility()) ?? rowStop(el, from))?.focus({ preventScroll: true });
  }
  want(day, d);
}

/** Where the keyboard stands on a task's row: its answer button, else its task chip or its Running row. */
function rowStop(el: HTMLElement, id: string) {
  const k = CSS.escape(id);
  return el.querySelector<HTMLElement>(`[data-action="today-unfold"][data-id="${k}"]`) ?? el.querySelector<HTMLElement>(`.tdy-task[data-id="${k}"] .tref, .tdy-run[data-task="${k}"]`);
}

/** A row's answer button: it unfolds the task's cards under the row. Only a row with a card has it. */
const unfoldBtn = (id: string, open: boolean) => iconButton('today-unfold', 's-chev', t('today.answer'), { place: 'row', ghost: true, cls: 'tog tdy-unf', attrs: ` data-id="${esc(id)}" aria-expanded="${open}"${open ? ` aria-controls="tdy-in-${esc(id)}"` : ''}` });

/** The inbox's own cards (ui/chat.ts decisionHtml) under the row, so every kind is answered here as it is there. */
const cardsHtml = (id: string, cards: Decision[]) => `<div class="tdy-card-in" id="tdy-in-${esc(id)}" data-task="${esc(id)}">${cards.map((c) => decisionHtml(c, 'today')).join('')}</div>`;

/** The answer a row keeps as a chip (shared/today.ts rowAnswer): a button's name, or the answer's words with the whole of it as the tooltip. */
function answerHtml(x: Task) {
  const a = S ? rowAnswer(x, S.decisions, drawing) : null;
  if (!a) return '';
  const text = a.key ? t(a.key as Key) : a.text;
  const whole = a.key ? text : a.full;
  return `<span class="pill tdy-ans" role="img" aria-label="${esc(`${t('today.answered')}: ${whole}`)}"${whole === text ? '' : ` data-tip="${esc(whole)}"`}>${sym('s-tick-xs')}<span>${esc(text)}</span></span>`;
}

/**
 * Following today, the view turns to the new day at midnight, with or without a change of state (0206, T-0512). It
 * looks at the date again at midnight and at least every DAY_LOOK_MS, and when the window gets the focus, so a
 * computer that slept through midnight shows the new day once it is awake (shared/today.ts dayLook).
 */
let turn = 0;
let drawnOn = '';
function midnight(now: Date) {
  clearTimeout(turn);
  drawnOn = shownDay ? '' : dayKey(now);
  if (shownDay) return;
  const look = () => {
    if (dayTurned(drawnOn, new Date())) renderToday();
    else turn = window.setTimeout(look, dayLook(new Date()));
  };
  turn = window.setTimeout(look, dayLook(now));
}
window.addEventListener('focus', () => { if (drawnOn && dayTurned(drawnOn, new Date())) renderToday(); });

function headHtml(day: string, days: string[]) {
  const prev = iconButton('today-day', 's-chev', t('today.prev'), { place: 'head', cls: 'tdy-prev', attrs: ` data-v="prev"${stepDay(days, day, -1) ? '' : ' disabled'}` });
  const next = iconButton('today-day', 's-chev', t('today.next'), { place: 'head', attrs: ` data-v="next"${stepDay(days, day, 1) ? '' : ' disabled'}` });
  const pick = ddTrigger(`<span>${esc(dayLabel(day))}</span>`, t('today.day'), { attrs: ' data-action="today-pick"', place: 'head', cls: 'tdy-dd' });
  // Another day is named by its date (T-0649).
  return viewHead(day === dayKey(new Date()) ? t('today.title') : dayLabel(day), `<span class="vhead-r"><span class="tdy-day">${prev}${pick}${next}</span></span>`, 'tdy-head');
}

/** The tasks in progress, as the sidebar's running rows are: each opens its Worker. */
function runningHtml(d: Digest) {
  const list = d.running.filter((x) => !shownRepo || x.repo === shownRepo);
  if (!list.length) return '';
  // Its icon and state as the sidebar's rows have them (shared/taskPhase.ts): one waiting for a decision is not running.
  const row = (x: Task) => {
    const cards = rowCards(x, S!.decisions);
    const p = taskPhase(x, cards.length > 0);
    const v = stepView(x);
    const state = p === 'ask' ? t('st.waitingMe') : p === 'asked' ? t('st.awaitDispatcher') : p === 'paused' ? taskStatus('paused') : v ? stepText(t, v) : '';
    const small = [x.id, x.workerId, state].filter(Boolean).join(' · ');
    const line = `<div tabindex="0" role="button" class="row tdy-run" data-action="open-worker" data-id="${esc(x.workerId ?? '')}" data-task="${esc(x.id)}">${ic(phaseGlyph(p))}<span class="t"><b>${esc(x.title)}</b><small>${refsHtml(esc(small), { inert: true })}</small>${answerHtml(x)}${roundChip(x, S!.loops ?? [])}</span></div>`;
    if (!cards.length) return line;
    // A row with a card: its answer button stands beside it (the row itself opens the Worker), the cards under both.
    const open = unfolded.has(x.id);
    return `<div class="tdy-runw" data-key="ask-${esc(x.id)}"><div class="tdy-runh">${line}${unfoldBtn(x.id, open)}</div>${open ? cardsHtml(x.id, cards) : ''}</div>`;
  };
  return `<section class="rg tdy-runs"><div class="rg-h">${ic('run')}<b>${esc(t('side.running'))}</b><span class="n">${list.length}</span></div>${list.map(row).join('')}</section>`;
}

const STATE_ICON: Record<RowState, string> = { merged: 'e-merged', review: 'g-pr', running: 'g-run', ask: 'g-ask', paused: 'e-pause', queued: 'e-queued', doc: 's-doc', done: 'g-done', failed: 'e-failed' };
/** A card of the task waits for the user: its row and the counts show it as a decision, as the sidebar does. */
const asks = (x: Task) => !!S && rowCards(x, S.decisions).length > 0;
const stateLabel = (s: RowState) => t(`today.st.${s}`);

/** A count with its state's icon; the label is the tooltip. */
const countHtml = (c: Counts) => COUNTED.filter((s) => c[s]).map((s) => `<span class="tdy-c" data-st="${s}" role="img" aria-label="${esc(`${stateLabel(s)} ${c[s]}`)}" data-tip="${esc(stateLabel(s))}"><svg aria-hidden="true"><use href="#${STATE_ICON[s]}"/></svg>${c[s]}</span>`).join('');

/** The counts of the day and of each repository, each tile a filter; then the grouping. */
function topHtml(d: Digest, repos: string[]) {
  const rows = d.topics.flatMap(rowsOf);
  const tile = (repo: string | null, name: string) => `<button type="button" class="tdy-tile" data-action="today-repo" data-v="${esc(repo ?? '')}" aria-pressed="${shownRepo === repo}"><b>${esc(name)}</b><span class="tdy-cs">${countHtml(countRows(repo ? rows.filter((x) => x.repo === repo) : rows, asks))}</span></button>`;
  const tiles = `${tile(null, t('today.all'))}${repos.length > 1 ? repos.map((r) => tile(r, r)).join('') : ''}`;
  const seg = segHtml({ label: t('today.group'), action: 'today-group', cur: groupBy, cls: 'seg-s', opts: (['topic', 'area'] as const).map((v) => ({ v, label: t(`today.by.${v}`) })) });
  return `<div class="tdy-top"><div class="tdy-tiles" role="group" aria-label="${esc(t('today.repos'))}">${tiles}</div>${seg}</div>`;
}

/** A task's state as an icon, named in its tooltip. */
function stateHtml(s: RowState) {
  const kind = s === 'running' ? ' k-run' : '';
  return `<span class="ic tdy-st${kind}" data-st="${s}" role="img" aria-label="${esc(stateLabel(s))}" data-tip="${esc(stateLabel(s))}"><svg><use href="#${STATE_ICON[s]}"/></svg></span>`;
}

const prLink = (url: string) => `<a class="tdy-ref" role="link" tabindex="0" data-action="open-url" data-href="${esc(url)}" data-tip="${esc(url)}">PR #${esc(/\/pull\/(\d+)/.exec(url)?.[1] ?? '')}</a>`;

/** One task: its state, what it changes, where (area, repository when the card mixes them, main files), its chip and PR or commit. `bare`: the card's head says what already. */
function rowHtml(x: Task, g: Group, mixed: boolean, bare: boolean) {
  const area = g.topic ? areaTag(x, g.name) : null;
  const fl = mainFiles(x.changedFiles);
  const files = fl.files.length ? `<span class="tdy-files" data-tip="${esc((x.changedFiles ?? []).join('\n'))}">${esc(fl.files.join(' · '))}${fl.more ? ` · +${fl.more}` : ''}</span>` : '';
  const where = `${area ? `<span class="pill tdy-area">${esc(area)}</span>` : ''}${mixed && x.repo ? `<span class="tdy-repo">${esc(x.repo)}</span>` : ''}${files}${answerHtml(x)}${pickedHtml(x)}`;
  const repo = x.repo ? S?.repos.find((r) => r.name === x.repo) : null;
  const commit = !x.prUrl && x.mergeCommit ? `<span class="tdy-ref tdy-sha" data-tip="${esc(`${x.repo ?? ''} ${repo?.defaultBranch ?? ''} ${x.mergeCommit}`.trim())}">${esc(x.mergeCommit.slice(0, 7))}</span>` : '';
  const cards = rowCards(x, S!.decisions);
  const s = rowState(x, cards.length > 0);
  const open = cards.length > 0 && unfolded.has(x.id);
  return `<div class="tdy-task" data-st="${s}" data-id="${esc(x.id)}">${stateHtml(s)}<span class="tdy-what">${bare ? '' : `<b>${esc(whatOf(x))}</b>`}${where ? `<small>${where}</small>` : ''}</span><span class="tdy-links">${refChip(x.id) ?? esc(x.id)}${x.prUrl ? prLink(x.prUrl) : commit}${cards.length ? unfoldBtn(x.id, open) : ''}</span>${open ? cardsHtml(x.id, cards) : ''}</div>`;
}

/** A card: a topic with its summary (two lines), or an area; its counts, then a row a task. */
function cardHtml(g: Group, kept: DayNotes | undefined, many: boolean) {
  const repos = g.topic ? [...new Set(g.rows.map((x) => x.repo).filter(Boolean))] : [g.repo];
  const mixed = repos.length > 1;
  const name = g.topic ? g.name : g.area ?? t('today.noArea');
  const meta = `<small><span class="tdy-cs">${countHtml(countRows(g.rows, asks))}</span>${many && !mixed && repos[0] ? `<span class="tdy-repo">${esc(repos[0])}</span>` : ''}</small>`;
  const note = g.topic ? noteHtml(g.topic, kept) : '';
  const run = g.running ? ic('run') : '';
  return `<section class="tdy-card" data-topic="${esc(g.key)}"><h3><span class="tdy-name">${esc(name)}</span>${meta}${run}</h3>${note}<div class="tdy-rows">${g.rows.map((x) => rowHtml(x, g, mixed, saysCard(x, name, g.rows.length))).join('')}</div></section>`;
}

/** A topic's summary, its task ids as chips and PR numbers as links; none until one is written (the rows stand in). */
function noteHtml(x: Topic, kept: DayNotes | undefined) {
  const note = noteFor(x, kept);
  if (!note) return '';
  const text = noteParts(note.text, x).map((p) => {
    if ('task' in p) return refChip(p.task) ?? esc(p.text);
    if ('pr' in p) return prLink(p.pr);
    return esc(p.text);
  }).join('');
  const mark = note.edits?.length ? `<span class="tdy-ed" role="img" data-tip="${esc(t('today.edited'))}" aria-label="${esc(t('today.edited'))}">${sym('s-edit')}</span>` : '';
  return `<p class="tdy-note">${mark}${text}</p>`;
}

/** When the day's summaries were written, and Summarize again while one can be. */
function footHtml(d: Digest, kept: DayNotes | undefined) {
  const at = d.topics.map((x) => noteFor(x, kept)?.at ?? '').sort().pop();
  const can = d.topics.some(worthNote);
  // While another day's pass runs, the button waits for it.
  // The summaries could not be read or written: said here with why on its tooltip, and the button tries again.
  const bad = busy === d.day || reading.has(d.day) ? undefined : unread.get(d.day);
  const err = bad ? `<span class="tdy-err" role="alert" data-tip="${esc(bad.reason)}" data-tip-kind="warn">${sym('s-alert')}<span>${esc(t('today.readFailed'))}</span></span>` : '';
  const btn = busy === d.day
    ? `<span class="tdy-busy" role="status" aria-label="${esc(t('today.summarizing'))}" data-tip="${esc(t('today.summarizing'))}">${spinner()}</span>`
    : bad ? iconButton('today-retry', 's-refresh', t('retry'), { place: 'row', ghost: true, attrs: busy ? ' disabled' : '' })
    : can ? iconButton('today-refresh', 's-refresh', t('today.refresh'), { place: 'row', ghost: true, attrs: busy ? ' disabled' : '' }) : '';
  return `<div class="tdy-foot">${err}<span class="gap"></span>${at ? `<time class="tdy-at">${esc(when(at))}</time>` : ''}${btn}</div>`;
}

/** Reads the day's summaries once, then has the topics that changed written again once the tasks are still. */
function want(day: string, d: Digest) {
  if (!notes.has(day)) {
    // A read that failed is not asked again by itself: the foot says so and its button tries again.
    if (reading.has(day) || unread.has(day)) return;
    reading.add(day);
    // A failure leaves the results standing in, with no toast, and is never kept as "no summaries" (T-0572).
    // A read that began before the Dispatcher's edit is dropped: the next draw reads again.
    const was = edited;
    void tryCall<DayNotes>('today:notes', day).then((r) => {
      if (was !== edited) return;
      if (r.ok) notes.set(day, r.v ?? {}); else unread.set(day, failed(r.error));
    }).finally(() => { reading.delete(day); renderToday(); });
    return;
  }
  if (busy) return;
  const stale = staleTopics(d, notes.get(day));
  const key = stale.map(topicSig).join(',');
  if (!stale.length || sent.get(day) === key) { clearTimeout(settle); pending = ''; return; }
  // The same topics already wait: a redraw for something else (a step of a task in progress) does not put the pass off.
  if (pending === `${day}|${key}`) return;
  clearTimeout(settle);
  pending = `${day}|${key}`;
  settle = window.setTimeout(() => { pending = ''; summarize(day, key, false); }, SETTLE_MS);
}

function summarize(day: string, key: string, force: boolean) {
  if (busy || ui.view !== 'today') return;
  busy = day;
  sent.set(day, key);
  renderToday();
  void tryCall<DayNotes>('today:summarize', day, force).then((r) => {
    if (!r.ok) { unread.set(day, failed(r.error)); redo.set(day, { key, force }); }
    else if (r.v) { notes.set(day, r.v); unread.delete(day); redo.delete(day); }
  }).finally(() => { busy = null; renderToday(); });
}

/** Try again: the day's summaries are read (or written) once more. */
export function todayRetry() {
  const day = shownDay ?? dayKey(new Date());
  unread.delete(day);
  sent.delete(day);
  // The pass whose call failed is sent again as it was; a failed read is read again by the draw.
  const again = redo.get(day);
  redo.delete(day);
  if (again && notes.has(day) && !busy) summarize(day, again.key, again.force);
  else renderToday();
}

/** ‹ and ›: the day with work before or after the one shown. */
export function todayStep(by: number) {
  if (!S) return;
  const now = new Date();
  const next = stepDay(digestDays(S.tasks, now), shownDay ?? dayKey(now), by > 0 ? 1 : -1);
  if (!next) return;
  shownDay = next === dayKey(now) ? null : next;
  renderToday();
}

/** A loop's card: its rounds open, or fold away. */
export function todayLoop(id: string) {
  toggleLoop(id);
  renderToday();
}

/** A loop's round of another day: that day, with the keyboard on the same loop. */
export function todayLoopDay(id: string, day: string) {
  shownDay = day === dayKey(new Date()) ? null : day;
  renderToday();
  const head = document.querySelector<HTMLElement>(`.tdl-card[data-loop="${CSS.escape(id)}"] > .tdl-h`);
  head?.focus({ preventScroll: true });
  head?.scrollIntoView({ block: 'nearest' });
}

/** The day picker: today and each earlier day with work. */
export function todayPick(owner: HTMLElement) {
  if (!S) return;
  const now = new Date();
  const today = dayKey(now);
  const days = digestDays(S.tasks, now);
  openPop(owner, days.map((d) => ({ value: d, label: d === today ? `${t('today.title')} · ${dayLabel(d)}` : dayLabel(d) })), shownDay ?? today, (v) => {
    shownDay = v === today ? null : v;
    renderToday();
  });
}

/** Summarize again: every topic of the day shown with a result, now. */
export function todayRefresh() {
  if (!S) return;
  const day = shownDay ?? dayKey(new Date());
  clearTimeout(settle);
  pending = '';
  summarize(day, staleTopics(dayWork(S.tasks, day, new Date(), S.loops ?? []), notes.get(day), true).map(topicSig).join(','), true);
}

/** A tile: the cards of that repository only; the one pressed again (or All) shows every repository. */
export function todayRepo(repo: string) {
  shownRepo = !repo || shownRepo === repo ? null : repo;
  renderToday();
}

/** The grouping: by topic or by area. */
export function todayGroup(by: string) {
  groupBy = by === 'area' ? 'area' : 'topic';
  renderToday();
}

/** A row's answer button: its cards unfold under it, or fold away. The focus stays on the button. */
export function todayUnfold(id: string) {
  if (!unfolded.delete(id)) unfolded.add(id);
  renderToday();
  document.getElementById(`tdy-in-${id}`)?.scrollIntoView({ block: 'nearest' });
}
