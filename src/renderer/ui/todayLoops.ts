// The loops of the Today view (T-0770, option A of T-0769): a card a loop above the topic cards. Folded it says what came
// of the day and what it cost; open, its rounds with their tasks. How a loop is split by day and round is in
// shared/todayLoops.ts; a task's row, the counts and a summary are drawn as ui/today.ts draws them everywhere (`draw`).
import { hourMinute } from '../../shared/clockText';
import { endedWhy, loopCount, loopMoney, loopTone } from '../../shared/loopCard';
import { inProgress, taskPhase } from '../../shared/taskPhase';
import { dayDate, dayOfIso, type Topic } from '../../shared/today';
import { loopMarkOf, type DayLoop, type LoopPart } from '../../shared/todayLoops';
import type { LoopCard, LoopView, Task } from '../../shared/types';
import { esc, locale, S, sym, t } from './core';
import { loopMark } from './loops';

export interface LoopDraw { row: (x: Task, title: string, topic: Topic | null) => string; counts: (list: readonly Task[]) => string; note: (x: Topic) => string }

/** The loops whose rounds are open, on every day. */
const open = new Set<string>();
export const toggleLoop = (id: string) => { if (!open.delete(id)) open.add(id); };

const dateText = (day: string) => dayDate(day).toLocaleDateString(locale(), { month: 'short', day: 'numeric' });
const roundText = (n: number | string) => esc(t('loop.round', { n }));

/** From when to when; a time on another day than the one shown says its date. */
function span(from: string, to: string | null, day: string) {
  const at = (iso: string) => { const d = dayOfIso(iso); return `${d && d !== day ? `${dateText(d)} ` : ''}${hourMinute(iso)}`; };
  return `<span class="tdl-at">${esc(`${at(from)} –${to ? ` ${at(to)}` : ''}`)}</span>`;
}

function headHtml(x: DayLoop, day: string, draw: LoopDraw) {
  const l = x.loop;
  const picks = l.waiting.length + (l.ask ? 1 : 0);
  const ask = esc(t('loop.picks', { n: picks }));
  const chip = picks ? `<span class="lp-pick" role="img" data-tip="${ask}" aria-label="${ask}">${sym('g-ask')}${picks}</span>` : '';
  const part = x.total > x.tasks.length ? `<span class="pill tdl-part">${esc(t('today.loop.part', { n: x.tasks.length, m: x.total }))}</span>` : '';
  const why = endedWhy(l);
  const none = (['rejected', 'skipped'] as const).map((k) => (x[k] ? `<span>${esc(t(`today.loop.${k}`))} ${x[k]}</span>` : '')).join('');
  const [here, all] = [x.usd, x.totalUsd].map((n) => (n > 0 ? loopMoney(n) : '–'));
  const usd = x.totalUsd > 0 ? `<span class="tdl-usd">${x.split && here !== all ? `${here} / ${all}` : all}</span>` : '';
  return `<button type="button" class="tdl-h" data-action="today-loop" data-id="${esc(l.id)}" aria-expanded="${open.has(l.id)}">${loopMark(loopTone(l))}<span class="tdl-m">`
    + `<span class="tdl-t"><b>${esc(l.title)}</b><span class="tdl-n">${roundText(loopCount(l) || l.round)}</span>${chip}${part}</span>`
    + `<span class="tdl-sub"><span>${esc(l.repo)}</span>${span(l.createdAt, l.endedAt, day)}${why ? `<span>${esc(t(why))}</span>` : ''}</span></span>`
    + `<span class="tdl-res"><span class="tdy-cs">${draw.counts(x.tasks)}</span>${none}${usd}</span>${sym('s-chev', 'lp-chev')}</button>`;
}

/** A card of the round that waits, unless it stands on the row of a task there (a mock-up's). */
function askHtml(c: LoopCard, p: LoopPart) {
  const on = S?.decisions.find((d) => d.id === c.id)?.mockupTask;
  if (on && p.tasks.some((x) => x.id === on)) return '';
  return `<button type="button" class="tdy-task tdl-ask" data-st="ask" data-action="goto-decision" data-id="${esc(c.id)}"><span class="ic tdy-st" data-st="ask" role="img" aria-label="${esc(t('today.st.ask'))}">${sym('g-ask')}</span><span class="tdy-what"><b>${esc(c.title)}</b></span></button>`;
}

/** A round: its tasks (one in progress is a row of Running only), its cards that wait, what it did not do, and its days besides this one. */
function roundHtml(x: DayLoop, p: LoopPart, day: string, draw: LoopDraw) {
  const { round: r } = p;
  const away = p.away.map((a) => `<button type="button" class="tdl-away" data-action="today-loop-day" data-id="${esc(x.loop.id)}" data-v="${a.day}"><b>${roundText(r.n)}</b><span>${esc([dateText(a.day), a.n ? t(a.n === 1 ? 'loop.task1' : 'loop.tasks', { n: a.n }) : ''].filter(Boolean).join(' · '))}</span>${sym('s-chev', 'lp-chev')}</button>`).join('');
  if (!p.here) return `<section class="tdl-round" data-key="r${r.n}">${away}</section>`;
  const rows = p.tasks.filter((v) => !inProgress(taskPhase(v))).map((v) => draw.row(v, x.loop.title, x.topic)).join('') + p.waiting.map((c) => askHtml(c, p)).join('');
  const no = (['rejected', 'skipped'] as const).flatMap((k) => p[k].map((n) => `<div class="tdl-no"><span class="pill">${esc(t(`today.loop.${k}`))}</span><span class="tdy-what"><span>${esc(n.title)}</span><small>${esc(n.why)}</small></span></div>`)).join('');
  return `<section class="tdl-round" data-key="r${r.n}"><h4><b>${roundText(r.n)}</b>${span(r.startedAt, r.endedAt, day)}<span class="tdy-cs">${draw.counts(p.tasks)}</span>${p.usd > 0 ? `<span class="tdl-usd">${loopMoney(p.usd)}</span>` : ''}</h4>`
    + `${rows ? `<div class="tdy-rows">${rows}</div>` : ''}${no ? `<div class="tdl-nos">${no}</div>` : ''}${away}</section>`;
}

/** The section above the topic cards; nothing on a day without a loop. */
export function loopsHtml(list: readonly DayLoop[], day: string, draw: LoopDraw): string {
  if (!list.length) return '';
  return `<section class="tdl" aria-label="${esc(t('side.loops'))}">${list.map((x) => `<section class="tdy-card tdl-card" data-key="${esc(x.loop.id)}" data-loop="${esc(x.loop.id)}">${headHtml(x, day, draw)}${x.topic ? draw.note(x.topic) : ''}${open.has(x.loop.id) ? `<div class="tdl-rounds">${x.parts.map((p) => roundHtml(x, p, day, draw)).join('')}</div>` : ''}</section>`).join('')}</section>`;
}

/** On a Running row: the loop and round of its task. */
export function roundChip(x: Task, loops: readonly LoopView[]) {
  const m = loopMarkOf(x);
  const l = m && loops.find((v) => v.id === m.id);
  if (!l) return '';
  const say = esc(`${l.title} · ${t('loop.round', { n: m.round })}`);
  return `<span class="pill tdl-chip" role="img" aria-label="${say}" data-tip="${say}">${sym('s-loop')}${roundText(m.round)}</span>`;
}

/** On a task's row: the user picked it from a loop's card. */
export const pickedHtml = (x: Task) => (loopMarkOf(x)?.pick ? `<span class="pill tdl-picked" data-tone="ask">${esc(t('today.loop.picked'))}</span>` : '');
