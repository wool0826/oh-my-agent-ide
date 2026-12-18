// The Today view (T-0444, option B of T-0443): a day's work as a digest in the main area. A day picker in the head;
// the tasks in progress first, then one section a topic with its summary, whose task ids and PR numbers are links;
// the day's counts and the refresh at the foot. What a topic is and when its summary is stale is in shared/today.ts;
// main/today.ts writes the summaries.
import { dayDate, dayDigest, dayKey, dayStep, digestDays, fallbackNote, noteFor, noteParts, staleTopics, stepDay, topicSig, worthNote, type DayNotes, type Digest, type Topic } from '../../shared/today';
import { stepView } from '../../shared/steps';
import { stepText } from '../../shared/workerState';
import type { Task } from '../../shared/types';
import { ddTrigger, esc, ic, iconButton, locale, patchInto, S, spinner, sym, t, tryCall, ui, when } from './core';
import { openPop } from './controls';

/** The day shown; null follows today, past midnight too. */
let shownDay: string | null = null;
/** The summaries read from main, by day. */
const notes = new Map<string, DayNotes>();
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

const dayLabel = (day: string) => dayDate(day).toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' });

export function renderToday() {
  const el = document.getElementById('today-main');
  if (!el || !S || ui.view !== 'today') return;
  const now = new Date();
  const day = shownDay ?? dayKey(now);
  const days = digestDays(S.tasks, now);
  const d = dayDigest(S.tasks, day, now);
  const kept = notes.get(day);
  const body = d.topics.length
    ? `${runningHtml(d)}${d.topics.map((x) => sectionHtml(x, kept, d)).join('')}${footHtml(d, kept)}`
    : `<div class="empty-view">${sym('s-tick')}<b>${esc(t('today.none'))}</b></div>`;
  midnight(now);
  patchInto(el, `${headHtml(day, days)}<div class="tdy-scroll scroll"><article class="tdy-doc" data-day="${day}">${body}</article></div>`);
  want(day, d);
}

/** Following today, the view turns to the new day at midnight, with or without a change of state. */
let turn = 0;
function midnight(now: Date) {
  clearTimeout(turn);
  if (shownDay) return;
  turn = window.setTimeout(renderToday, dayDate(dayStep(dayKey(now), 1)).getTime() - now.getTime() + 1000);
}

function headHtml(day: string, days: string[]) {
  const prev = iconButton('today-day', 's-chev', t('today.prev'), { place: 'head', cls: 'tdy-prev', attrs: ` data-v="prev"${stepDay(days, day, -1) ? '' : ' disabled'}` });
  const next = iconButton('today-day', 's-chev', t('today.next'), { place: 'head', attrs: ` data-v="next"${stepDay(days, day, 1) ? '' : ' disabled'}` });
  const pick = ddTrigger(`<span>${esc(dayLabel(day))}</span>`, t('today.day'), { attrs: ' data-action="today-pick"', place: 'head', cls: 'tdy-dd' });
  return `<div class="vhead tdy-head"><b role="heading" aria-level="1">${esc(t('today.title'))}</b><span class="vhead-r"><span class="tdy-day">${prev}${pick}${next}</span></span></div>`;
}

/** The tasks in progress, as the sidebar's running rows are: each opens its Worker. */
function runningHtml(d: Digest) {
  if (!d.running.length) return '';
  const row = (x: Task) => {
    const v = stepView(x);
    const small = [x.id, x.workerId, v ? stepText(t, v) : ''].filter(Boolean).join(' · ');
    return `<div tabindex="0" role="button" class="row tdy-run" data-action="open-worker" data-id="${esc(x.workerId ?? '')}">${ic('run')}<span class="t"><b>${esc(x.title)}</b><small>${esc(small)}</small></span></div>`;
  };
  return `<section class="rg tdy-runs"><div class="rg-h">${ic('run')}<b>${esc(t('side.running'))}</b><span class="n">${d.running.length}</span></div>${d.running.map(row).join('')}</section>`;
}

/** A topic: its name and counts, then its summary, or its tasks' results until one is written. */
function sectionHtml(x: Topic, kept: DayNotes | undefined, d: Digest) {
  const note = noteFor(x, kept);
  const many = new Set(d.topics.flatMap((y) => y.repos)).size > 1;
  const meta = [t('today.nTasks', { n: x.tasks.length }), x.prs.length ? t('today.nPrs', { n: x.prs.length }) : '', many ? x.repos.join(', ') : ''].filter(Boolean).join(' · ');
  const byId = new Map(x.tasks.map((y) => [y.id, y]));
  const text = noteParts(note?.text ?? fallbackNote(x), x).map((p) => {
    if ('task' in p) {
      const task = byId.get(p.task)!;
      return task.workerId ? `<a class="tdy-ref" role="link" tabindex="0" data-action="open-worker" data-id="${esc(task.workerId)}" data-tip="${esc(task.title)}">${esc(p.text)}</a>` : esc(p.text);
    }
    if ('pr' in p) return `<a class="tdy-ref" role="link" tabindex="0" data-action="open-url" data-href="${esc(p.pr)}" data-tip="${esc(p.pr)}">${esc(p.text)}</a>`;
    return esc(p.text);
  }).join('');
  return `<section class="tdy-sec" data-topic="${esc(x.key)}"><h3>${esc(x.name)}<small>${esc(meta)}</small>${x.running ? ic('run') : ''}</h3><p${note ? '' : ' class="raw"'}>${text}</p></section>`;
}

/** The day's counts, when its summaries were written, and Summarize again while one can be. */
function footHtml(d: Digest, kept: DayNotes | undefined) {
  const today = d.day === dayKey(new Date());
  const counts = [t('today.done', { n: d.done }), today && d.running.length ? t('today.running', { n: d.running.length }) : '', t('today.merged', { n: d.merged })].filter(Boolean).join(' · ');
  const at = d.topics.map((x) => noteFor(x, kept)?.at ?? '').sort().pop();
  const can = d.topics.some(worthNote);
  // While another day's pass runs, the button waits for it.
  const btn = busy === d.day
    ? `<span class="tdy-busy" role="status" aria-label="${esc(t('today.summarizing'))}" data-tip="${esc(t('today.summarizing'))}">${spinner()}</span>`
    : can ? iconButton('today-refresh', 's-refresh', t('today.refresh'), { place: 'row', ghost: true, attrs: busy ? ' disabled' : '' }) : '';
  return `<div class="tdy-foot"><small>${esc(counts)}</small><span class="gap"></span>${at ? `<time class="tdy-at">${esc(when(at))}</time>` : ''}${btn}</div>`;
}

/** Reads the day's summaries once, then has the topics that changed written again once the tasks are still. */
function want(day: string, d: Digest) {
  if (!notes.has(day)) {
    if (reading.has(day)) return;
    reading.add(day);
    // A failure leaves the results standing in, with no toast: the view works without its summaries.
    void tryCall<DayNotes>('today:notes', day).then((r) => { notes.set(day, r.ok ? r.v ?? {} : {}); }).finally(() => { reading.delete(day); renderToday(); });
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
  void tryCall<DayNotes>('today:summarize', day, force).then((r) => { if (r.ok && r.v) notes.set(day, r.v); }).finally(() => { busy = null; renderToday(); });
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
  summarize(day, staleTopics(dayDigest(S.tasks, day, new Date()), notes.get(day), true).map(topicSig).join(','), true);
}
