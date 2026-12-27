// The sidebar's Loops section (T-0687): a card a loop with its rounds, the tasks of the round under way, what it cost and
// its buttons. The tasks a card draws are left out of the sections below it (shared/loopCard.ts cardTasks).
import { endedWhy, loopActs, loopBar, loopCount, loopMoney, loopPhase, loopPicks, loopTone, roundTasks, shownLoops, stopChoices, type LoopAct } from '../../shared/loopCard';
import { isQueued } from '../../shared/queue';
import { taskGlyph } from '../../shared/taskList';
import { isMerged } from '../../shared/taskStatus';
import type { LoopView, Task, Worker } from '../../shared/types';
import { clockText } from '../../shared/clockText';
import { esc, ic, iconButton, locale, prNum, S, sym, t, task, taskLabel, workerTask } from './core';
import { mrow } from './popup';

/** The rows the sidebar draws the same way elsewhere: a Worker on its open task, and a PR in review. */
export interface LoopRows { worker: (w: Worker) => string; pr: (x: Task) => string; prs: ReadonlySet<string>; sel: (wid: string | null) => string }

/** The earlier rounds that are folded open, as `loop:round`. */
const open = new Set<string>();
export const foldRound = (id: string, n: string) => { const k = `${id}:${n}`; if (!open.delete(k)) open.add(k); };

function taskRow(x: Task, rows: LoopRows): string {
  if (rows.prs.has(x.id)) return rows.pr(x);
  const w = x.workerId ? S!.workers.find((v) => v.id === x.workerId) : null;
  const own = !!w && workerTask(w)?.id === x.id;
  // Its second failure is what stopped the loop, so the row says that instead of the Worker's state.
  const twice = x.status === 'failed' && !!x.rerunOf && !x.stopped;
  if (own && !twice && !isQueued(x) && !isMerged(x) && x.status !== 'done') return rows.worker(w);
  const pr = x.prUrl ? `PR #${prNum(x.prUrl)}` : '';
  const state = isMerged(x) ? t('task.merged') : twice ? t('loop.twice') : taskLabel(x);
  const small = [pr || x.workerId, state].filter(Boolean).join(' · ');
  const act = x.workerId ? `data-action="open-worker" data-id="${esc(x.workerId)}"` : `data-action="open-queued" data-id="${esc(x.id)}"`;
  const glyph = isMerged(x) ? `<span class="ic">${sym('s-merge', 'c-pr-merged')}</span>` : ic(taskGlyph(x));
  return `<div tabindex="0" role="button" class="row${own ? rows.sel(x.workerId) : ''}" ${act}>${glyph}<span class="t"><b>${esc(x.title)}</b><small>${esc(small)}</small></span></div>`;
}

const tasksText = (n: number) => t(n === 1 ? 'loop.task1' : 'loop.tasks', { n });

/** A round that is over: one line that opens to its tasks. */
function oldRound(l: LoopView, r: LoopView['rounds'][number], rows: LoopRows): string {
  const own = roundTasks(r.tasks, task);
  const on = open.has(`${l.id}:${r.n}`);
  const bad = own.length > 0 && own.every((x) => x.status === 'failed' && !isMerged(x));
  return `<button type="button" class="row lp-old" data-action="loop-round" data-id="${esc(l.id)}" data-v="${r.n}" aria-expanded="${on}">${ic(bad ? 'err' : 'done')}<span class="t"><b>${t('loop.round', { n: r.n })}</b><small>${esc(`${tasksText(own.length)} · ${loopMoney(r.usd)}`)}</small></span>${sym('s-chev', 'lp-chev')}</button>`
    + (on ? `<div class="lp-in">${own.map((x) => taskRow(x, rows)).join('')}</div>` : '');
}

const ACTS: Record<LoopAct, { action: string; icon: string }> = {
  pause: { action: 'loop-pause', icon: 'e-pause' }, resume: { action: 'loop-resume', icon: 's-play' }, stop: { action: 'loop-stop', icon: 's-stop' },
  again: { action: 'loop-again', icon: 's-loop' }, hide: { action: 'loop-hide', icon: 's-x' },
};

function card(l: LoopView, rows: LoopRows, many: boolean): string {
  const over = l.state === 'ended';
  const now = l.rounds[l.rounds.length - 1]!;
  const phase = loopPhase(l);
  const words = 'key' in phase ? t(phase.key) : phase.text;
  const count = loopCount(l);
  // What waits for the user stands beside the round that goes on without it; the button goes to the oldest card.
  const picks = loopPicks(l);
  const ask = t('loop.picks', { n: picks.length });
  const chip = picks.length ? `<button type="button" class="lp-pick" data-action="goto-decision" data-id="${esc(picks[0]!)}" data-tip="${esc(ask)}" aria-label="${esc(ask)}">${sym('g-ask')}${picks.length}</button>` : '';
  const head = `<div class="rg-h">${loopMark(loopTone(l))}<b data-tip="${esc(l.title)}" data-tip-clip>${esc(l.title)}</b>${many ? `<small>${esc(l.repo)}</small>` : ''}${count ? `<span class="n">${count}</span>` : ''}</div>`;
  const old = l.rounds.slice(0, over ? undefined : -1).map((r) => oldRound(l, r, rows)).join('');
  const why = endedWhy(l);
  const cur = !over ? `<div class="lp-cur"><b>${t('loop.round', { n: now.n })}</b>${chip}<span class="lp-ph" data-tip="${esc(words)}" data-tip-clip>${esc(words)}</span></div>${roundTasks(now.tasks, task).map((x) => taskRow(x, rows)).join('')}`
    : why || chip ? `<div class="lp-cur">${why ? `<span class="lp-ph">${t(why)}</span>` : ''}${chip}</div>` : '';
  const bar = over ? null : loopBar(l);
  const all = l.rounds.reduce((n, r) => n + roundTasks(r.tasks, task).length, 0);
  const cost = `${loopMoney(l.usd)}${!over && l.limits.usd != null ? ` / ${loopMoney(l.limits.usd)}` : ''}`;
  const sum = over ? `${tasksText(all)} · ${cost}` : [cost, l.limits.until ? t('loop.limit.until', { t: clockText(l.limits.until, { locale: locale() }) }) : ''].filter(Boolean).join(' · ');
  const btns = loopActs(l).map((a) => iconButton(ACTS[a].action, ACTS[a].icon, t(`loop.act.${a}`), { place: 'row', attrs: ` data-id="${esc(l.id)}"${a === 'stop' ? ' aria-haspopup="menu" aria-expanded="false"' : ''}` })).join('');
  return `<div class="rg lp" role="group" aria-label="${esc(l.title)}" data-loop="${esc(l.id)}">${head}${old}${cur}<div class="lp-ft">${bar === null ? '' : `<span class="lp-mt" aria-hidden="true"><i style="width:${bar}%"></i></span>`}<span class="lp-sum" data-tip="${esc(sum)}" data-tip-clip>${esc(sum)}</span>${btns}</div></div>`;
}

/** The loop's own mark in its state's colour: the card's head and the rail. It does not turn as a running task's does. */
export const loopMark = (tone: string) => `<span class="ic lp-ic k-${tone}" aria-hidden="true">${sym('s-loop')}</span>`;

export function loopsSideHtml(rows: LoopRows): string {
  const shown = shownLoops(S!.loops ?? []);
  return shown.map((l) => card(l, rows, shown.length > 1)).join('');
}

/** Stop's menu: once this round is over, or now. */
export function stopMenuHtml(id: string): string {
  const l = S!.loops?.find((x) => x.id === id);
  if (!l) return '';
  return stopChoices(l).map((v) => mrow({ label: t(`loop.stop.${v}`), icon: v === 'now' ? 's-stop' : 'e-clock', action: 'loop-stop-at', attrs: ` data-id="${esc(id)}" data-v="${v}"`, danger: v === 'now', close: true })).join('');
}
