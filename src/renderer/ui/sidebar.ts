// The left sidebar: what waits for the user, what runs, PRs in review, the merge queue, the queue, then Today and the archive.
import { sureCls } from '../../shared/controlSize';
import { otherTitle, taskName } from '../../shared/taskLine';
import { CURRENT } from '../../shared/taskStatus';
import type { AppState, Task, Worker, AccountView } from '../../shared/types';
import { drawnMismatch } from '../../shared/currentTask';
import { dayDigest, dayKey } from '../../shared/today';
import { isHeld, isQueued } from '../../shared/queue';
import { canStop } from '../../shared/canStop';
import { inProgressRow, isPaused } from '../../shared/pause';
import { doneMask, stepper, stepView } from '../../shared/steps';
import { queueLine, queueWhy, queueWhyText } from '../../shared/queueWhy';
import { slotsUsed } from '../../shared/slots';
import { askLine, lastFailed, plainStatus, stepText, workerState } from '../../shared/workerState';
import { decisionKind } from '../../shared/decisionView';
import { type Key } from '../../shared/i18n';
import { prsInReview } from '../../shared/prs';
import { reasonText } from '../../shared/askWhy';
import { RING, ringArc, untilReset } from '../../shared/usageRing';
import { USAGE_INTERVALS, limitWindow, usageFoot, usedUp, type UsageFoot } from '../../shared/usage';
import { activeOf, allPaused } from '../../shared/accountPause';
import { accountWarning, chipWarning, forecastLines, winName, type EarlyState } from '../../shared/usageForecast';
import { isUsageHeld } from '../../shared/usageHold';
import { clockText, fullClockText } from '../../shared/clockText';
import { prMark, readyToQueue, type PrMark } from '../../shared/mergeQueue';
import { prsOutsideQueue } from '../../shared/mergeSide';
import { groupByRepo } from '../../shared/sidebar';
import { type WorkerFilter } from '../../shared/history';
import { applyWidths } from './resize';
import { narrowLayout } from '../../shared/panelWidth';
import { ringFold, STRIP_STEPS, stripLevel } from '../../shared/stripFit';
import { ageHtml, tickDecisions } from './chat';
import { quietUntil } from '../../shared/notifyRules';
import { titleTip } from './taskLine';
import { refLine, refRow } from './taskRef';
import { ddTrigger, $, agoHtml, awaitsDispatcher, patchInto, esc, hhmm, ic, isMac, keepFocus, locale, lv, meterLevel, oneLine, pct, prNum, S, store, stored, sym, t, task, tryCall, ui, when, workerTask, errLine, iconButton, pauseButton, taskStatus } from './core';
import { addTipCards, setTip } from './tip';
import { drawUpdateChip } from './updateChip';
import { tipLeave } from '../../shared/tip';
import { runCard } from '../../shared/runCard';
import { runCardHtml } from './runCard';
import { syncBell } from './rail';
import { closePop, openPop, pop, whenPopClosed } from './controls';
import { anchoredPop, dropUnder } from './popup';
import { ms, scrollMotion, slideFrom, still } from './motion';
import { queueCtx } from './workers';
import { shownStalled } from '../../shared/stall';
import { badgeText } from '../../shared/waiting';
import { afterQueueDrawn, startHeldButton, startNowButton } from './queue';
import { skillTags } from './skills';
import { botsRail, botsSideHtml } from './bots';
import { cardTasks, loopsRail, shownLoops } from '../../shared/loopCard';
import { loopMark, loopsSideHtml } from './loops';
import { mergeRailView, mergeSideHtml, mergeTitle } from './mergeSide';
import { SIDE_GLYPH, SIDE_RAIL, railBadge, railOpensView, secShown, type SideSec } from '../../shared/sideRail';
import { previewTitle } from '../../shared/tryBranch';

const APP_NAME = 'Oh My Agent IDE';

export function workerIcon(w: Worker) {
  const x = workerTask(w);
  // A Worker whose last task failed is drawn as failed, not idle (shared/workerState.ts).
  const glyph = { run: 'run', ask: 'ask', stalled: 'ask', failed: 'err', archived: 'arch', asked: 'wait', queued: 'wait', paused: 'pause', pr: 'pr', done: 'done', stopped: 'idle', idle: 'idle' } as const;
  return ic(glyph[workerState(w, x)]);
}

/**
 * A moon in the sidebar's foot while the do-not-disturb hours are on, so the missing sound has a reason on screen.
 * Its tooltip says until when, as the time is written in Settings; it opens Settings on the alerts.
 */
export function renderDnd() {
  const mark = document.getElementById('dnd-mark');
  if (!mark || !S) return;
  const until = quietUntil(S.settings.quietFrom, S.settings.quietTo, new Date());
  mark.hidden = !until;
  if (!until) return;
  const label = t('dnd.until', { t: until });
  if (mark.dataset.tip !== label) { mark.dataset.tip = label; mark.setAttribute('aria-label', label); }
}

/** The colour of a PR row's icon by its state: held up in red or orange, else the green of an open PR. */
const PR_GLYPH: Record<PrMark['tone'], string> = { bad: 'err', warn: 'wait', open: 'pr' };

/** Workers already logged as drawn with another task than main's, so each disagreement is logged once. */
const warned = new Set<string>();

/** A Worker drawn with an open task other than main's: the window's copy of the state disagrees with main's. */
function warnDrawn(s: AppState) {
  if (!s.openTasks) return;
  for (const w of s.workers) {
    const d = drawnMismatch(w, task, s.openTasks[w.id] ?? null);
    const key = d && `${w.id} ${d.drawn} ${d.main}`;
    if (!d || !key || warned.has(key)) continue;
    warned.add(key);
    void tryCall('app:warn', `${w.id} is drawn with open task ${d.drawn ?? 'none'}, main has ${d.main ?? 'none'}`);
  }
}

/** The cards over the running rows (and the rail's Running button), by their data-tip-card key, as last drawn. */
const cards = new Map<string, string>();
addTipCards((key) => cards.get(key) ?? '');

export function renderSidebar() {
  const s = S!;
  cards.clear();
  renderDnd();
  warnDrawn(s);
  const pending = s.decisions.filter((d) => d.status === 'pending');
  // A Worker that waits for the Dispatcher's answer is listed too: its task is open and holds a slot. A paused task
  // stays here until it is resumed (T-0494).
  // What a loop's card lists itself is not listed again below it (T-0687).
  const inCard = cardTasks(s.loops ?? []);
  const ownRow = (w: Worker) => !inCard.has(workerTask(w)?.id ?? '');
  const running = s.workers.filter((w) => inProgressRow(w, workerTask(w)) && ownRow(w));
  // A Worker stopped by an error is not running; it waits for someone to tell it to continue. A failed turn leaves
  // its Worker idle with a failed task, which counts the same.
  const failed = s.workers.filter((w) => lastFailed(w, workerTask(w)) && ownRow(w));
  // One row per PR, even when a follow-up task recorded the same PR.
  const allPrs = prsInReview(s.tasks);
  // One in the merge queue is in that section only (T-0839).
  const prs = prsOutsideQueue(allPrs, s.mergeQueue).filter((x) => !inCard.has(x.id));
  const queued = s.tasks.filter(isQueued);
  // The Today row counts as the view's foot does.
  const doneToday = dayDigest(s.tasks, dayKey(new Date()), new Date()).done;
  const archived = s.workers.filter((w) => w.status === 'archived').length;
  const selW = ui.view === 'worker' && ui.wOpen ? ui.wSel : null;
  let selUsed = false;
  const selCls = (wid: string | null) => {
    if (!selUsed && selW && wid === selW) { selUsed = true; return ' sel'; }
    return '';
  };

  // A section with nothing in it is not drawn, heading and all (T-0388); its rail button stays, dimmed.
  const sec = (id: SideSec, title: string, rows: string, cls = '', ctl = false) => secShown(id, rows ? 1 : 0, ctl)
    ? `<section class="side-sec ${cls}" id="side-sec-${id}" data-sec="${id}"><h4 aria-level="3">${title}</h4>${rows}</section>` : '';
  const decRows = pending.map((d) => {
    // The title is the command or the question itself (two lines at most); the second line says who and what
    // kind, beside the age. Why it is asked is on the card and in the tooltip: here it was cut after a few letters.
    const kind = t(`dec.kind.${decisionKind(d)}` as Key);
    const small = [d.workerId ?? 'Dispatcher', kind].join(' · ');
    // Ringed only where its card is on screen: in the chat (T-0646).
    const sel = ui.view === 'chat' && ui.decSel === d.id;
    return `<div tabindex="0" role="button" class="row drow${sel ? ' sel' : ''}"${sel ? ' aria-current="true"' : ''} data-action="goto-decision" data-id="${d.id}"${d.reason ? ` data-tip="${esc(reasonText(d.reason))}"` : ''}>${ic('ask')}<span class="t"><b>${esc(oneLine(askLine(d), 160))}</b><small>${esc(small)}</small></span>${ageHtml(d)}</div>`;
  }).join('');
  // `brief`: in a loop's card, without the plan's steps under it.
  const workerRow = (w: Worker, grouped = false, brief = false) => {
    const x = workerTask(w);
    const what = x ? taskName(x) : w.title;
    const stalled = shownStalled(w);
    // The steps its Worker planned for the open task, when it gave some: how far it is, under the title. A Worker
    // stopped by an error keeps them, so the row says at which step.
    const failed = lastFailed(w, x);
    const v = x && (CURRENT.has(x.status) || failed) ? stepView(x) : null;
    // "W-id · repository · state" as on every screen; under a repository's heading the repository is left out.
    const where = grouped ? w.id : `${w.id} · ${w.repo ?? t('general')}`;
    const state = isPaused(x) ? esc(taskStatus('paused')) : w.status === 'waiting' ? esc(t('st.waitingMe')) : awaitsDispatcher(x) ? esc(t('st.awaitDispatcher')) : stalled ? esc(t('st.stalled'))
      : v ? esc(stepText(t, v, failed)) : agoHtml(x?.updatedAt ?? w.lastActiveAt);
    const small = `${esc(where)} · ${state}`;
    const why = failed ? plainStatus(w.status === 'error' ? w.statusText || x?.summary : x?.summary) : '';
    const tip = [x && otherTitle(x), why, v ? stepsTip(x!) : ''].filter(Boolean).join('\n\n');
    // A running row's tooltip is a card (shared/runCard.ts): the whole title, every step, what it does now, branch and PR.
    const card = grouped && x ? `run:${w.id}` : '';
    if (card) cards.set(card, runCardHtml(runCard(x!, w, why)));
    const hint = card ? ` data-tip-card="${esc(card)}"` : tip ? ` data-tip="${esc(tip)}"` : '';
    // The row's own button and its Stop/Open are side by side, not one inside the other (L14).
    return `<div class="row split${selCls(w.id)}" data-ctx="worker" data-id="${w.id}"${hint}><button type="button" class="row-main" data-action="open-worker" data-id="${w.id}">${workerIcon(w)}<span class="t"><b>${esc(what)}</b><small>${small}</small>${skillTags(x)}${v && !brief ? stepperHtml(x!, stepState(w, x)!) : ''}</span></button>${workerActs(w)}</div>`;
  };
  // Its icon's colour and its word say what holds the PR up, by the rules of the result card (prMark).
  const prRow = (x: Task, brief = false) => {
    const m = prMark(x, s.mergeQueue, ui.mergeSent.get(x.id), Date.now());
    return `<div tabindex="0" role="button" class="row${selCls(x.workerId)}" data-action="open-worker" data-id="${x.workerId ?? ''}"${titleTip(x)}>${ic(PR_GLYPH[m.tone], 'pr')}<span class="t"><b>${esc(taskName(x))}</b><small>${esc(`${brief ? '' : `${x.repo ?? ''} `}PR #${prNum(x.prUrl)} · ${t(m.key)}`)}</small></span></div>`;
  };
  // The loops first: a Worker's row is marked selected once, in its loop's card when it is there.
  const loopRows = loopsSideHtml({ worker: (w) => workerRow(w, true, true), pr: (x) => prRow(x, true), prs: new Set(allPrs.map((x) => x.id)), sel: selCls });
  const runRows = groupByRepo(running, (w) => w.repo).map((g) =>
    `<div class="rg"><div class="rg-h">${ic('repo', 'box')}<b>${esc(g.repo ?? t('general'))}</b><span class="n">${g.items.length}</span></div>${g.items.map((w) => workerRow(w, true)).join('')}</div>`).join('');
  const errRows = failed.map((w) => workerRow(w)).join('');
  const prRows = prs.map((x) => prRow(x)).join('');
  const mergeRows = mergeSideHtml(selCls);
  // The queue as a line: the tasks waiting for a slot in the order they start, each with its place; then the ones
  // something else holds (a merge, a usage limit). The second line says what starts each (shared/queueWhy.ts).
  const qctx = queueCtx();
  const qRow = (x: Task) => {
    const line = queueLine(t, x, qctx)!;
    const why = queueWhy(t, x, qctx);
    // A pinned task carries the pin instead of its place (11B); a row the pointer or the focus is on shows its grip.
    const pinned = !!x.queuePinned;
    const mark = pinned ? sym('s-pin', 'q-pin') : line.pos === null ? ic('wait') : `<span class="q-pos" aria-hidden="true">${line.pos}</span>`;
    const grip = `<span class="q-grip" aria-hidden="true">${sym('s-grip')}</span>`;
    const cls = line.pos === null ? ' held' : line.pos === 1 ? ' next' : '';
    // Held near the usage limit (T-0579): the time alone, as on the chip, so that it fits the row.
    const near = isUsageHeld(x) ? t('ql.near', { time: clock(Date.parse(x.usageHold!)) }) : null;
    const lead = [x.repo ?? t('general'), pinned ? t('side.qPinned') : ''].filter(Boolean).join(' · ');
    // What a blocked task waits for stays readable; the repository gives way (T-0664).
    const small = x.status === 'blocked' ? refRow(lead, line.text) : refLine(`${lead} · ${near ?? line.text}`, { inert: true });
    // A held task (T-0400) carries its start button beside the menu.
    // So does one held near the usage limit (T-0579): "start now".
    const go = isHeld(x) ? startHeldButton(x, 'btn btn-icon btn-ghost row-act') : isUsageHeld(x) ? startNowButton(x, 'btn btn-icon btn-ghost row-act') : '';
    const more = `<span class="row-acts">${go}<button type="button" class="btn btn-icon btn-ghost row-act" data-action="queue-menu" data-id="${esc(x.id)}" data-tip="${t('side.qMenu')}" aria-label="${esc(`${t('side.qMenu')}: ${taskName(x)}`)}" aria-haspopup="menu">${sym('s-more')}</button></span>`;
    const tip = [otherTitle(x), [x.workerId, why ? queueWhyText(why) : ''].filter(Boolean).join(' · ')].filter(Boolean).join('\n\n');
    // A task with no Worker yet (T-0146) opens its own waiting card.
    const open = x.workerId ? `data-action="open-worker" data-id="${esc(x.workerId)}"` : `data-action="open-queued" data-id="${esc(x.id)}"`;
    const sel = x.workerId ? selCls(x.workerId) : ui.view === 'worker' && !ui.wSel && ui.qSel === x.id ? ' sel' : '';
    return { pos: line.pos, html: `<div class="row split q-row${cls}${pinned ? ' pinned' : ''}${sel}" data-ctx="queue" data-id="${esc(x.id)}" data-tip="${esc(tip)}"><button type="button" class="row-main" ${open}>${grip}${mark}<span class="t"><b>${esc(taskName(x))}</b><small${line.cancelled ? ' class="warn"' : ''}>${small}</small></span></button>${more}</div>` };
  };
  const qAll = queued.map(qRow);
  const inLine = qAll.filter((r) => r.pos !== null).sort((a, b) => a.pos! - b.pos!).map((r) => r.html).join('');
  const held = qAll.filter((r) => r.pos === null).map((r) => r.html).join('');
  const qRows = `${inLine ? `<div class="q-line">${inLine}</div>` : ''}${held && inLine ? `<div class="q-held">${t('side.queueHeld')}</div>` : ''}${held}`;
  // Two or more PRs ready at once: one button puts them in the merge queue, asked once.
  const ready = readyToQueue(s.tasks, s.mergeQueue);
  const allSure = ui.mergeAsk === '*';
  const prAct = ready.length > 1
    ? `<button type="button" class="btn btn-sm btn-ghost h-act go ${sureCls(allSure, 'go')}" data-action="pr-merge-all">${t(allSure ? 'pr.mergeAllSure' : 'pr.mergeAll', { n: ready.length })}</button>` : '';
  const prTitle = `${t('side.prs')}${prAct}`;
  // How many slots are taken, once in the heading: a dot per slot and the count.
  const used = Math.min(slotsUsed(s.tasks), s.settings.maxWorkers);
  const slotsText = esc(t('side.slots', { n: used, max: s.settings.maxWorkers }));
  // A dot per slot while they fit beside the heading; the words say the same, so the dots are decoration.
  const dots = s.settings.maxWorkers <= 6 ? `<span class="q-slots" aria-hidden="true">${'<i class="on"></i>'.repeat(used)}${'<i></i>'.repeat(s.settings.maxWorkers - used)}</span>` : '';
  const slots = `${dots}<span class="q-slots-t">${slotsText}</span>`;
  // Two or more held tasks: one button starts them all.
  const nHeld = queued.filter(isHeld).length;
  const startAll = nHeld > 1 ? `<button type="button" class="btn btn-icon btn-ghost h-act h-icon" data-action="queue-start" data-id="*" data-tip="${esc(t('side.qStartAll'))}" aria-label="${esc(`${t('side.qStartAll')} (${nHeld})`)}">${sym('s-play')}</button>` : '';
  const qTitle = `${t('side.queue')}${slots}${startAll}${queued.length ? `<button type="button" class="btn btn-sm btn-ghost h-act" data-action="queue-clear" data-tip="${t('side.clearQueueTip')}">${t('side.clearQueue')}</button>` : ''}`;
  // A filter's row is selected while the Worker list it filters is on screen; Today's while its view is (T-0444).
  const filterCls = (f: WorkerFilter) => ui.view === 'worker' && !ui.wOpen && ui.wFilter === f ? ' sel' : '';
  const onToday = ui.view === 'today';
  // Today (T-0444, in place of History) opens the day's digest in the main area, always there; its count is the tasks done today.
  const todayRow = `<div tabindex="0" role="button" class="row${onToday ? ' sel' : ''}" id="side-sec-done" data-sec="done" data-action="open-today"${onToday ? ' aria-current="page"' : ''}>${ic('done')}<span class="t"><b>${t('today.title')}</b></span>${doneToday ? `<span class="badge">${doneToday}</span>` : ''}</div>`;
  const archRow = archived ? `<div tabindex="0" role="button" class="row${filterCls('archived')}" id="side-sec-arch" data-sec="arch" data-action="worker-filter" data-v="archived">${ic('arch')}<span class="t"><b>${t('side.archived')}</b></span><span class="badge">${archived}</span></div>` : '';
  const misc = `<section class="side-sec" id="side-sec-today">${todayRow}${archRow}</section>`;
  // The rail: a button a section, always all of them, one with nothing to jump to dimmed; Running carries the card of its first task, as its rows do.
  const first = running.find((w) => workerTask(w));
  const firstTask = first ? workerTask(first) : null;
  if (first && firstTask) cards.set('rail:run', runCardHtml(runCard(firstTask, first, lastFailed(first, firstTask) ? plainStatus(first.statusText || firstTask.summary) : '')));
  const counts: Record<SideSec, number> = { bots: (s.bots ?? []).length, dec: pending.length, loop: shownLoops(s.loops ?? []).length, run: running.length, pr: prs.length, merge: mergeRailView().n, queue: queued.length, err: failed.length, done: doneToday, arch: archived };
  Object.assign(sideCounts, counts);
  // Forget the plans of tasks that are gone.
  for (const id of seen.keys()) if (!s.tasks.some((x) => x.id === id)) seen.delete(id);
  const blink = Date.now() < blinkUntil ? ' blink' : '';
  // The bots on top (T-0317): what they do runs on its own, so it is looked at first. Drawn on its own too (a bot's
  // runs arriving, the minute's tick), so the focused row keeps the focus (T-0323).
  const side = $('#side');
  keepFocus(side, () => { side.innerHTML = botsSideHtml(renderSidebar) + sec('dec', t('side.decisions'), decRows, `sec-dec${blink}`) + sec('loop', t('side.loops'), loopRows) + sec('run', t('side.running'), runRows) + sec('pr', prTitle, prRows, '', !!prAct) + sec('merge', mergeTitle(), mergeRows) + sec('queue', qTitle, qRows) + sec('err', t('side.errors'), errRows) + misc; });
  tickDecisions($('#side'));
  afterQueueDrawn();
  renderRail(counts, firstTask ? 'rail:run' : '');
}

const SEC_LABEL: Record<SideSec, Key> = { bots: 'nav.bots', dec: 'side.decisions', loop: 'side.loops', run: 'side.running', pr: 'side.prs', merge: 'mq.title', queue: 'side.queue', err: 'side.errors', done: 'today.title', arch: 'side.archived' };

/** The section a rail button last scrolled the panel to, until the user scrolls it: pressed again, it puts the panel away. */
let jumped: SideSec | null = null;
/** Until then, the panel's scrolling is a jump on its way, not the user's own. */
let jumpLock = 0;
/** Until then, a new decision rings its button and blinks its heading, through every redraw. */
let blinkUntil = 0;

/** The rail (T-0248): one button a section in its state colour, its count on the corner, the running glyph turning. Drawn after the panel, whose sections it goes to. */
function renderRail(counts: Record<SideSec, number>, runCardKey: string) {
  const box = $('#side-tabs');
  // The ring is for the screen that is open (T-0646): only the button that opens one can carry it.
  const onToday = ui.view === 'today';
  const blink = Date.now() < blinkUntil;
  // The Bots button (T-0317): the bot in its worst bot's colour, counting the bots that wait for the user.
  const bots = botsRail();
  // The loops' button (T-0687): their mark in the state's colour, with the round of the one under way.
  const loops = loopsRail(S!.loops ?? []);
  // The merge queue's (T-0839): blue while something is merged, and what left it before its count in line.
  const merge = mergeRailView();
  const item = (sec: SideSec) => {
    const n = counts[sec];
    const shown = sec === 'bots' ? bots.badge?.n ?? 0 : sec === 'loop' ? loops.n : n;
    const badge = sec === 'bots' ? bots.badge?.tone ?? null : sec === 'merge' ? merge.badge : railBadge(sec, shown);
    // The Bots badge counts the bots that need the user, not the button's own number: it is read out too (T-0321).
    const label = sec === 'merge' ? merge.label : `${t(SEC_LABEL[sec])} ${n}${sec === 'bots' && shown ? `, ${t('bot.st.needs')} ${shown}` : ''}`;
    const cls = `${n ? '' : ' zero'}${sec === 'dec' && blink && n ? ' blink' : ''}`;
    // A section the panel does not show (T-0388) has nowhere to go: the button stays in its place, named, and inert.
    const off = $('#side').querySelector(`[data-sec="${sec}"]`) ? '' : ' aria-disabled="true"';
    const tip = sec === 'run' && n && runCardKey ? `data-tip-card="${runCardKey}"` : sec === 'bots' && n ? 'data-tip-card="rail:bots"' : `data-tip="${esc(label)}"`;
    const count = badge ? `<span class="n${badge === 'plain' ? '' : ` ${badge}`}" aria-hidden="true">${shown}</span>` : '';
    const glyph = sec === 'bots' ? `<span class="ic k-${bots.kind}" aria-hidden="true">${sym('s-bot')}</span>` : sec === 'loop' ? loopMark(loops.tone) : sec === 'merge' ? merge.glyph : ic(SIDE_GLYPH[sec]);
    // Today's button opens its view (T-0444); the others scroll to their section.
    return `<button type="button" class="rail-btn${cls}" data-action="${railOpensView(sec) ? 'open-today' : 'side-jump'}" data-v="${sec}" ${tip} aria-label="${esc(label)}" aria-controls="side"${off}${railOpensView(sec) && onToday ? ' aria-current="page"' : ''}>${glyph}${count}</button>`;
  };
  const was = document.activeElement instanceof HTMLElement && box.contains(document.activeElement) ? document.activeElement.dataset.v : null;
  box.innerHTML = SIDE_RAIL.map((g) => g.map(item).join('')).join('<span class="rail-sep" aria-hidden="true"></span>');
  if (was) box.querySelector<HTMLElement>(`[data-v="${was}"]`)?.focus({ preventScroll: true });
}

/** The rail's counts as last drawn (the mascot's status bubble shows the same numbers). */
export const sideCounts: Partial<Record<SideSec, number>> = {};

/**
 * A rail button: opens the panel when it is put away, and scrolls it to the button's section. Pressed again with the
 * panel still there, it puts the panel away (T-0256). Nothing is marked: a section is no screen (T-0646).
 */
export function jumpTo(sec: SideSec, fold = true) {
  const box = $('#side');
  // A section not shown, so a dimmed button (T-0388): nothing to open or scroll to.
  const el = box.querySelector<HTMLElement>(`[data-sec="${sec}"]`);
  if (!el) return;
  // The mascot (`fold` false) only scrolls to it.
  if (fold && !ui.sideMin && sec === jumped) { jumped = null; togglePanel('side'); return; }
  if (ui.sideMin) togglePanel('side');
  jumped = sec;
  // Until the smooth scroll ends ('scrollend' below lets go sooner).
  jumpLock = Date.now() + (still() ? 100 : 3 * ms('--dur-slow'));
  box.scrollTo({ top: el.offsetTop, behavior: scrollMotion() });
}

/** The user's own scrolling takes the panel off the section a rail button went to. */
export function bindSideRail() {
  const box = $('#side');
  box.addEventListener('scroll', () => { if (Date.now() >= jumpLock) jumped = null; }, { passive: true });
  // The jump has arrived: from here on the scrolling is the user's.
  box.addEventListener('scrollend', () => { jumpLock = 0; });
}

/** A new decision: its heading blinks and its rail button rings, three times. */
export function pingDecisions() {
  // Three pulses of the attention token, then the marks go.
  // With motion reduced the marks hold still for a moment instead.
  const d = Math.max(3 * ms('--dur-attention') + ms('--dur-base'), ms('--dur-hold'));
  blinkUntil = Date.now() + d;
  document.querySelector('#side .sec-dec')?.classList.add('blink');
  document.querySelector('#side-tabs [data-v="dec"]:not(.zero)')?.classList.add('blink');
  setTimeout(() => {
    if (Date.now() < blinkUntil) return;
    document.querySelector('#side .sec-dec')?.classList.remove('blink');
    document.querySelector('#side-tabs [data-v="dec"]')?.classList.remove('blink');
  }, d);
}

/** The steps the sidebar drew last time, by task, so a step done since then plays once (shared/steps.ts, stepper). */
const seen = new Map<string, string>();

/** The Stepper's colour: running, waiting (for the user or the Dispatcher), all done, stopped by an error, or paused. */
export type StepState = 'run' | 'wait' | 'all' | 'err' | 'paused';

/** The Stepper's colour for a Worker's task, or null when it has no steps to show: a sidebar row and a board card (T-0381). */
export function stepState(w: Worker, x: Task | null | undefined): StepState | null {
  const failed = lastFailed(w, x);
  const v = x && (CURRENT.has(x.status) || failed) ? stepView(x) : null;
  if (!v) return null;
  const waits = w.status === 'waiting' || awaitsDispatcher(x) || shownStalled(w);
  return failed ? 'err' : waits ? 'wait' : v.allDone ? 'all' : x!.status === 'paused' ? 'paused' : 'run';
}

const TICK = '<svg aria-hidden="true"><use href="#s-tick-xs"/></svg>';
const CROSS = '<svg aria-hidden="true"><use href="#s-x-xs"/></svg>';

/**
 * The Stepper under a Worker's row: the whole plan when it is short, else a window on the current step with the hidden
 * steps counted above and below, rolling up a line when a step is done. Colour is the state (StepState).
 * The row's small line and tooltip carry the same in words, so it is hidden from screen readers. `drawn` is the record
 * of the steps last drawn there: the board keeps its own, so each list plays a step done once.
 */
export function stepperHtml(x: Task, state: StepState, drawn: Map<string, string> = seen) {
  const steps = x.steps ?? [];
  const v = stepper(steps, drawn.get(x.id) ?? null);
  drawn.set(x.id, doneMask(steps));
  const lines = v.lines.map((l) => {
    const glyph = l.seg === 'done' ? TICK : l.seg === 'cur' && state === 'err' ? CROSS : '';
    return `<span class="s ${l.seg}${l.just ? ' just' : ''}"><i>${glyph}</i><em>${esc(l.title)}</em></span>`;
  }).join('');
  // The small line gives the count only; the current step's name is read from here.
  const cur = stepView(x)!;
  const said = cur.allDone ? '' : `<span class="sr-only">${esc(t('side.stepAria', { n: cur.at + 1, total: cur.total, title: cur.current }))}</span>`;
  // Steps the window hides are counted above and below it, so a long plan does not look like three steps. Both lines
  // are kept (empty when nothing is hidden there) so the row keeps its height as the window moves.
  const long = v.size < steps.length;
  const more = (text: string) => (long ? `<span class="stp-more" aria-hidden="true">${esc(text)}</span>` : '');
  const above = more(v.before ? t('side.stepsAbove', { n: v.before }) : '');
  const below = more(v.after ? t(v.afterDone ? 'side.stepsBelowDone' : 'side.stepsBelow', { n: v.after, done: v.afterDone }) : '');
  return `${above}<span class="stp ${state}" style="--n:${v.size}" aria-hidden="true"><span class="stp-in${v.rolled ? ' adv' : ''}">${lines}</span></span>${below}${said}`;
}

/** The row's tooltip: every step, done ones ticked, the current one marked. */
export function stepsTip(x: Task) {
  const v = stepView(x)!;
  const head = v.allDone ? t('side.stepsDone', { total: v.total }) : t('side.stepAria', { n: v.at + 1, total: v.total, title: v.current });
  return `${head}\n${(x.steps ?? []).map((s, i) => `${s.doneAt ? '✓' : i === v.at ? '▸' : '·'} ${i + 1}. ${s.title}`).join('\n')}`;
}

/** Pause or Resume, Stop and Open on a sidebar Worker row, shown on hover, focus and on the selected row (its context menu has them too). */
export function workerActs(w: Worker) {
  const btn = (action: string, icon: string, label: string, cls: string, extra = '') =>
    iconButton(action, icon, label, { cls: `row-act ${cls}`, attrs: ` data-id="${esc(w.id)}"${extra}` });
  const x = workerTask(w);
  // While its Stop is on its way, the button waits instead of sending it twice.
  const busy = ui.stopping.has(w.id);
  const stop = canStop(w, x) ? btn('worker-stop', 's-stop16', t('wk.stopWho', { id: w.id }), 'stop', busy ? ' disabled aria-busy="true"' : '') : '';
  const pause = pauseButton(w, { cls: 'row-act pause' });
  return `<span class="row-acts${busy ? ' on' : ''}">${pause}${stop}${btn('open-worker', 's-arrow', t('wk.openWho', { id: w.id }), 'open')}</span>`;
}

/** "5h", "7d", "30d": how long a usage window is. */
export function winLabel(mins: number | null | undefined, fallback: string) {
  if (!mins) return fallback;
  return mins < 1440 ? `${Math.round(mins / 60)}h` : `${Math.round(mins / 1440)}d`;
}

/** The account's usage windows with their labels: two for a Claude account, one or two for a ChatGPT plan. */
export function usageWindows(a: AccountView): { label: string; v: number | null }[] {
  // An Ollama server has no usage windows (T-0365).
  if (a.provider === 'ollama') return [];
  if (a.provider !== 'chatgpt') return [{ label: '5h', v: a.fiveHour.utilization }, { label: '7d', v: a.sevenDay.utilization }];
  const [short, long] = a.windowMins ?? [null, null];
  return [...(short ? [{ label: winLabel(short, '5h'), v: a.fiveHour.utilization }] : []), { label: winLabel(long, '7d'), v: a.sevenDay.utilization }];
}

export { ms } from './motion';

/** An account's two rings on the 24×24 grid: 5h outside, 7d inside, so the popover's rows (5h, then 7d) read from the outside in. */
export function ringsSvg(a: AccountView) {
  const arc = (v: number | null, r: number) => {
    const d = ringArc(v, r);
    return `<circle class="trk" cx="12" cy="12" r="${r}"/>${d ? `<circle class="${lv(v)}" cx="12" cy="12" r="${r}" stroke-dasharray="${d}"/>` : ''}`;
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${arc(a.fiveHour.utilization, RING.fiveHour)}${arc(a.sevenDay.utilization, RING.sevenDay)}</svg>`;
}

/** "Claude Team", "ChatGPT Free": whose account it is and its plan. */
export function planName(a: AccountView) {
  if (a.provider === 'ollama') return 'Ollama';
  const plan = a.provider === 'chatgpt' ? a.planLabel ?? '' : a.plan;
  return `${a.provider === 'chatgpt' ? 'ChatGPT' : 'Claude'}${plan ? ` ${plan[0].toUpperCase()}${plan.slice(1)}` : ''}`;
}

/** The same facts as the popover in one string, for screen readers. */
export function usageTip(a: AccountView) {
  const parts = [`${a.label}, ${planName(a)}`, usageWindows(a).map((w) => `${w.label} ${pct(w.v)}`).join(' · ')];
  if (a.paused) parts.push(offText(a));
  if (a.limitedUntil) parts.push(t('usage.limitedUntil', { t: hhmm(a.limitedUntil) }));
  if (a.lastError) parts.push(a.lastError);
  else if (!a.usageUpdatedAt) parts.push(t('usage.unknown'));
  return parts.join('. ');
}

/** An account switched off: "Off", or "Off until 15:00" for an hour's pause. */
export function offText(a: Pick<AccountView, 'pausedUntil'>) {
  return a.pausedUntil ? t('acc.offUntil', { t: untilText(a.pausedUntil) }) : t('acc.offPill');
}

/** "7d limit · until Tue 14:30": which window holds a limited account and until when ("Limited until …" when unknown). */
export function limitText(a: AccountView) {
  const win = a.provider === 'chatgpt' ? null : limitWindow(a);
  if (!a.limitedUntil) return t('usage.limited');
  const until = untilText(a.limitedUntil);
  return win ? t('usage.limitWinUntil', { w: win, t: until }) : t('usage.limitedShort', { t: until });
}

/** A time to come in local time: "14:30" today, "Tue 14:30" within the week, a date after that (shared/clockText.ts). */
export function untilText(iso: string) {
  return clockText(iso, { locale: locale() });
}

/** The whole moment with its zone, "Wed, Dec 2, 2026, 17:00 GMT+9": the tooltip of a shown time. */
export const fullClock = (at: string | number) => fullClockText(at, { locale: locale() });

/** The time left until `iso`, "2h 10m"; undefined when unknown or past. */
export const leftText = (iso: string | null) => untilReset(iso)?.map((p) => t(p.unit === 'd' ? 'time.day' : p.unit === 'h' ? 'time.hour' : 'time.min', { n: p.n })).join(' ');

/** A clock time, "14:14", with the weekday or date when not today. */
export const clock = (at: string | number) => clockText(at, { locale: locale() });

/** One account in the usage popover: its rings and name, a bar per window with the time to its reset, and how fresh the numbers are. */
export function usageCard(a: AccountView) {
  const wins = a.provider === 'ollama' ? [] : [
    ...(a.provider !== 'chatgpt' || a.windowMins?.[0] ? [{ i: 0, label: a.provider === 'chatgpt' ? winLabel(a.windowMins?.[0], '5h') : '5h', w: a.fiveHour }] : []),
    { i: 1, label: a.provider === 'chatgpt' ? winLabel(a.windowMins?.[1], '7d') : '7d', w: a.sevenDay },
  ];
  // Past the warning threshold (T-0180, spec 8B): the block is marked and its window's note is orange. Under each
  // window, when it runs out and from which pace, or a tick when it lasts to its reset (T-0207).
  const warn = accountWarning(a, S!.settings.usageWarnAt);
  const hot = warn?.kind === 'warn' ? (warn.win ? a.sevenDay : a.fiveHour) : null;
  const fcs = S!.settings.usageForecast ? forecastLines(a) : [];
  const rows = wins.map(({ i, label, w }) => {
    const left = leftText(w.resetsAt);
    // A window without a figure looks unknown (a hatched track), never like 0%.
    const none = w.utilization === null;
    const note = none ? (a.usageUpdatedAt ? t('usage.noFigure') : '') : left ? t('usage.resetsIn', { t: left }) : '';
    // The exact reset time is a tooltip the keyboard reaches too (T-0352).
    const resetTip = left && w.resetsAt ? ` tabindex="0" data-tip="${esc(fullClock(w.resetsAt))}"` : '';
    // The bar is a meter with its value; the window past the threshold has the mark on its figure, not a fill under the block.
    const value = none ? ` aria-valuetext="${esc(t('usage.noFigure'))}"` : ` aria-valuenow="${Math.round(Math.min(100, w.utilization ?? 0))}"`;
    const fig = w === hot ? `<b class="hot">${sym('s-alert')}${pct(w.utilization)}</b>` : `<b>${pct(w.utilization)}</b>`;
    return `<div class="uw"><span class="wl">${label}</span><span class="meter${none ? ' none' : ''}" role="meter" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100"${value}${meterLevel(w.utilization)}><i style="width:${Math.min(100, w.utilization ?? 0)}%"></i></span>${fig}<small${w === hot ? ' class="warn"' : ''}${resetTip}>${esc(note)}</small>${forecastHtml(fcs.find((f) => f.win === i), w === hot)}</div>`;
  }).join('');
  // A failed account keeps its last figures, dimmed, with the time they are from.
  const old = !!a.lastError && !!a.usageUpdatedAt;
  const fresh = a.usageUpdatedAt
    ? a.kind === 'login' && a.provider === 'claude' ? t('usage.fromSessions', { t: when(a.usageUpdatedAt) }) : t('usage.asOf', { t: when(a.usageUpdatedAt) })
    : '';
  // A limited account says so as the toolbar's chip does ("Limit · Mon 21:20"), the window in its tooltip. Only old
  // figures show their time, with a mark; when fresh ones were read is the name's tooltip and the foot's line (T-0352).
  const state = a.limited
    ? `<span class="pill" data-tone="danger" tabindex="0" data-tip="${esc(limitText(a))}">${esc(a.limitedUntil ? t('usage.limitAt', { t: untilText(a.limitedUntil) }) : t('usage.limited'))}</span>`
    : old ? `<time class="old">${sym('s-alert')}${esc(t('usage.asOf', { t: clock(a.usageUpdatedAt!) }))}</time>`
    : !a.usageUpdatedAt && !a.lastError ? `<time>${t('usage.unknown')}</time>` : '';
  const note = a.lastError ? errLine(esc(a.lastError)) : '';
  const how = a.provider === 'claude' ? ` · ${t(a.kind === 'token' ? 'usage.token' : 'usage.login')}` : '';
  // An account with no figures yet is its name and that, in one row.
  const bare = !a.usageUpdatedAt && !a.lastError;
  const cls = `ua${a.id === usagePop.hover ? ' on' : ''}${a.limited ? ' limited' : ''}${old ? ' old' : ''}${hot ? ' warn' : ''}${bare ? ' bare' : ''}`;
  return `<section class="${cls}" data-id="${esc(a.id)}"><header>${ringsSvg(a)}<span class="who"${fresh ? ` data-tip="${esc(fresh)}"` : ''}><b>${esc(a.label)}</b><small>${esc(planName(a) + how)}</small></span>${state}</header>${bare ? '' : `<div class="uws">${rows}</div>`}${note}</section>`;
}

/** A window's forecast under its bar: the basis icon and "Runs out Wed 21:48", or a tick when it lasts to its reset. */
function forecastHtml(f: ReturnType<typeof forecastLines>[number] | undefined, hot: boolean) {
  if (!f) return '';
  const basis = t(f.basis === 'recent' ? 'usage.basis.recent' : 'usage.basis.window');
  if (f.at === null) {
    const tip = `${t('usage.safe')} · ${basis}`;
    return `<span class="ufc ok" tabindex="0" data-tip="${esc(tip)}">${sym('s-check')}<span>${esc(t('usage.safe'))}</span></span>`;
  }
  return `<span class="ufc${hot ? ' warn' : ''}" tabindex="0" data-basis="${f.basis}" data-tip="${esc(`${basis} · ${fullClock(f.at)}`)}">${sym(f.basis === 'recent' ? 's-pace' : 'e-clock')}<span>${esc(t('usage.runsOut', { t: clock(f.at) }))}</span></span>`;
}

/** The foot's line: when the figures were read and when they are read next, or why not. */
export function footText(f: UsageFoot) {
  switch (f.kind) {
    case 'sessions': return t('usage.foot.sessions');
    case 'running': return f.was ? t('usage.foot.running', { t: clock(f.was) }) : t('usage.foot.runningFirst');
    case 'paused': return t('usage.foot.paused', { t: clock(f.until) });
    case 'failed': return f.last ? t('usage.foot.failed', { t: clock(f.last) }) : t('usage.foot.failedNever');
    case 'ok': {
      const parts = [f.at ? t('usage.foot.at', { t: clock(f.at) }) : t('usage.foot.never')];
      if (f.failed) parts.push(t('usage.foot.someFailed', { n: f.failed, total: f.total }));
      else if (f.next) parts.push(t('usage.foot.next', { t: clock(f.next) }));
      return parts.join(' · ');
    }
  }
}

/** The popover's foot: the state of the rounds, a refresh button, and how often they run. */
function usageFootHtml() {
  const f = usageFoot(S!.usageClock, S!.accounts);
  const every = String(S!.settings.usageRefreshMins);
  const opts = USAGE_INTERVALS.map((n) => ({ value: String(n), label: n ? t('usage.mins', { n }) : t('usage.byHand') }));
  // Off while the server asked to wait, and while a round runs (its arrow turns).
  const off = f.kind === 'paused' || f.kind === 'running';
  const btn = `<button type="button" class="btn btn-icon btn-ghost ubtn${f.kind === 'running' ? ' spin' : ''}" data-action="usage-refresh" data-focus="usage-refresh" data-tip="${esc(t('usage.refresh'))}" aria-label="${esc(t('usage.refresh'))}"${off ? ' disabled' : ''}><svg aria-hidden="true"><use href="#${f.kind === 'running' ? 's-spin' : 's-refresh'}"/></svg></button>`;
  const bad = f.kind === 'failed' || (f.kind === 'ok' && !!f.failed);
  // Accounts that failed come first with their mark, then when the round was (T-0352): the line is never cut before them.
  const text = f.kind === 'ok' && f.failed
    ? `<span>${esc(t('usage.foot.someFailed', { n: f.failed, total: f.total }))}</span>${f.at ? `<i aria-hidden="true">·</i><span class="at">${esc(clock(f.at))}</span>` : ''}`
    : `<span>${esc(footText(f))}</span>`;
  const line = `<span class="uft${bad ? ' bad' : ''}" role="status">${bad ? sym('s-alert') : ''}${text}</span>`;
  if (f.kind === 'sessions') return `<footer class="ufoot">${line}</footer>`;
  // How often is one chip with the interval; pressed, it drops the list of choices (pickUsageEvery).
  const now = opts.find((o) => o.value === every)?.label ?? every;
  const chip = ddTrigger(`<span>${esc(now)}</span>`, `${t('usage.every')}: ${now}`, { place: 'pop', cls: 'uevery', attrs: ` data-action="usage-every" data-focus="usage-every" data-tip="${esc(t('usage.every'))}"` });
  return `<footer class="ufoot">${line}${chip}${btn}</footer>`;
}

/** The popover: a block per account that is on, one line naming those switched off, and the foot. */
function usagePopHtml() {
  const off = S!.accounts.filter((a) => a.paused);
  const offRow = off.length
    ? `<section class="ua off"><header><span class="who"><b>${esc(t('usage.offRow', { n: off.length }))}</b><small>${esc(off.map((a) => a.label).join(', '))}</small></span></header></section>`
    : '';
  return activeOf(S!.accounts).map(usageCard).join('') + offRow + usageFootHtml();
}

/**
 * The usage popover: every account's numbers while the pointer or the focus is on the rings or on the popover.
 * `keys`: the focus in it came with the keyboard, so it holds the popover open; a click's focus does not.
 */
export const usagePop = { get shown() { return usageDrop.isOpen(); }, hover: null as string | null, timer: 0, hideTimer: 0, html: '', later: false, keys: false, pinned: false };

/** It follows the rings when the window is resized. Opened with the warning chip, it gives the focus back to the chip. */
const usageDrop = anchoredPop({
  name: 'usage', kind: 'float', stays: true, follows: true, refocus: 'inside',
  owns: (n) => $('#usage-warn').contains(n) || (usageListOpen() && !!pop.el?.contains(n)),
  back: () => (usagePop.pinned && !$('#usage-warn').hidden ? $('#usage-warn') : $('#usage')),
  closed: () => {
    if (usageListOpen()) closePop();
    clearTimeout(usagePop.hideTimer);
    clearTimeout(usagePop.timer);
    usagePop.hover = null;
    usagePop.keys = false;
    usagePop.pinned = false;
    $('#usage-warn').setAttribute('aria-expanded', 'false');
    $('#usage-pop').classList.remove('opening');
  },
});

/** A list longer than the window scrolls under the foot, which then has its shadow. */
const markOver = (el: HTMLElement) => el.classList.toggle('over', el.scrollHeight > el.clientHeight + 1);

/** The interval's list is open: it is drawn outside the popover, which stays open and is not drawn again under it. */
export const usageListOpen = () => !!pop.owner && $('#usage-pop').contains(pop.owner);

/**
 * The foot's interval chip drops the list of intervals (T-0359), the one in use ticked; the chip again closes it.
 * A choice is saved by `save` and the focus is back on the chip. Once the list is gone the popover closes as it
 * would have, unless the pointer or the keyboard's focus is in it.
 */
export function pickUsageEvery(chip: HTMLElement, save: (mins: number) => void) {
  if (pop.owner === chip) { closePop(true); return; }
  if (!usagePop.shown) return;
  const opts = USAGE_INTERVALS.map((n) => ({ value: String(n), label: n ? t('usage.mins', { n }) : t('usage.byHand') }));
  const now = String(S!.settings.usageRefreshMins);
  openPop(chip, opts, now, (v) => { if (v !== now) save(Number(v)); }, 0, true, (v) => {
    if (v !== null || pop.el) return;
    // The list hangs outside the popover, so the pointer is likely off it: the focus back on the chip holds it open.
    if ($('#usage-pop').contains(document.activeElement)) usagePop.keys = true; else hideUsageSoon();
  });
  pop.el?.setAttribute('aria-label', t('usage.every'));
}

/** Opens the popover. Once it is open, moving between the rings only moves the mark (hoverUsage): nothing is drawn again. */
export function showUsagePop() {
  clearTimeout(usagePop.hideTimer);
  if (usagePop.shown || !S?.accounts.length) return;
  const el = $('#usage-pop');
  usagePop.html = usagePopHtml();
  el.innerHTML = usagePop.html;
  usageDrop.open(el, () => $('#usage'), (e, rings) => {
    // The interval's list closes on a resize. Closed here first, it gives the focus back to its chip, which holds the popover open.
    if (usageListOpen()) closePop(true);
    dropUnder(e, rings);
    markOver(e);
  });
  // The bars fill once, as it opens; a refresh of its numbers afterwards redraws them in place.
  el.classList.add('opening');
  usagePop.timer = window.setTimeout(() => el.classList.remove('opening'), ms('--dur-slow'));
}

export function hideUsagePop() {
  usageDrop.close();
}

/** The pointer left the rings: close unless it reaches the popover in a moment (its buttons are in there). */
export function hideUsageSoon() {
  clearTimeout(usagePop.hideTimer);
  usagePop.hideTimer = window.setTimeout(() => {
    if (usagePop.pinned || usageListOpen() || $('#usage-pop').matches(':hover') || (usagePop.keys && $('#usage-pop').contains(document.activeElement))) return;
    hideUsagePop();
  }, tipLeave(true));
}

/**
 * The warning chip or Ctrl/Cmd+Shift+U (T-0180): the popover opens and stays until a press outside, Escape or the
 * same again; the keyboard goes into it. Closed again when it was open this way.
 */
export function toggleUsagePin(keys: boolean) {
  if (usagePop.shown && usagePop.pinned) { hideUsagePop(); return; }
  if (!S?.accounts.length || allPaused(S.accounts)) return;
  showUsagePop();
  usagePop.pinned = true;
  usagePop.keys = keys;
  $('#usage-warn').setAttribute('aria-expanded', 'true');
  if (keys) $('#usage-pop').querySelector<HTMLElement>('.ubtn:not(:disabled), .uevery')?.focus();
}

/** New numbers while the popover is open: written in place, with no opening motion, and only if something changed. */
function refreshUsagePop() {
  if (!usagePop.shown || !S?.accounts.length) return;
  // The interval's list hangs from the chip: new numbers wait until it is closed.
  if (usageListOpen()) { if (!usagePop.later) { usagePop.later = true; whenPopClosed(() => { usagePop.later = false; refreshUsagePop(); }); } return; }
  const html = usagePopHtml();
  if (html === usagePop.html) return;
  usagePop.html = html;
  const el = $('#usage-pop');
  el.classList.remove('opening');
  // A button that had the focus keeps it.
  const active = document.activeElement as HTMLElement | null;
  const key = active && el.contains(active) ? (active.dataset.focus ?? null) : null;
  // A focused time or forecast (a Tab stop for its tooltip) is found again by its place.
  const stops = '.ua [tabindex="0"]';
  const at = !key && active && el.contains(active) ? [...el.querySelectorAll(stops)].indexOf(active) : -1;
  // Patched: the rows keep their elements, so a time's or a forecast's tooltip and the hover stay (F23 of T-0384).
  patchInto(el, html);
  markOver(el);
  if (at >= 0) (el.querySelectorAll<HTMLElement>(stops)[at] ?? el.querySelector<HTMLElement>('.uevery'))?.focus({ preventScroll: true });
  if (key) {
    const next = el.querySelector<HTMLElement>(`[data-focus="${CSS.escape(key)}"]`);
    // A disabled refresh button can't hold the focus: the chips take it.
    (next && !(next as HTMLButtonElement).disabled ? next : el.querySelector<HTMLElement>('.uevery'))?.focus({ preventScroll: true });
  }
}

/** Marks the account whose ring the pointer is on. */
export function hoverUsage(id: string | null) {
  if (usagePop.hover === id) return;
  usagePop.hover = id;
  // The mark is part of what was drawn; keep the record of it in step, so a refresh compares like with like.
  if (usagePop.shown && S?.accounts.length) usagePop.html = usagePopHtml();
  document.querySelectorAll<HTMLElement>('#usage-pop .ua').forEach((s) => s.classList.toggle('on', s.dataset.id === id));
}

/** Every account switched off: a warning above the chat's composer with how many tasks wait, and the way to Accounts. */
export function renderAccountsOff() {
  const el = document.getElementById('chat-off');
  if (!el || !S) return;
  const html = allPaused(S.accounts)
    ? `${sym('s-alert')}<span>${esc(t('acc.noneOnWait', { n: S.tasks.filter((x) => x.status === 'queued').length }))}</span><button type="button" class="btn btn-sm btn-ghost cbtn" data-action="open-settings" data-v="accounts">${sym('s-person')}<span>${esc(t('acc.accountsBtn'))}</span></button>`
    : '';
  if (el.innerHTML === html && el.hidden === !html) return;
  el.innerHTML = html;
  el.hidden = !html;
}

export function renderUsage() {
  const accs = S!.accounts;
  const el = $('#usage');
  renderUsageWarn();
  if (!accs.length) {
    el.className = 'usage-empty nodrag';
    el.removeAttribute('tabindex');
    el.removeAttribute('role');
    el.innerHTML = `<a tabindex="0" role="link" data-action="open-settings">${t('usage.addAccount')}</a>`;
    hideUsagePop();
    return;
  }
  // Every account switched off: nothing can start, and the toolbar says so in place of the rings.
  if (allPaused(accs)) {
    el.className = 'usage-off nodrag';
    el.removeAttribute('tabindex');
    el.removeAttribute('role');
    el.removeAttribute('aria-label');
    el.innerHTML = `<a class="uwarn" tabindex="0" role="link" data-action="open-settings" data-v="accounts">${sym('s-alert')}<span>${esc(t('acc.noneOn'))}</span></a>`;
    hideUsagePop();
    return;
  }
  // One ring per account that is on, in the order of Settings; those switched off are a count after them. The names
  // and the numbers are in the popover (#usage-pop).
  const on = activeOf(accs);
  // Off: every account without a ring, a timed pause too, so the rings and the count always add up.
  const off = accs.length - on.length;
  el.className = 'usage nodrag';
  el.tabIndex = 0;
  // A picture of the numbers; the popover it describes has them as text (L14).
  // It opens the popover (a dialog) on hover, focus and its key, so it is a button, not a picture (T-0352).
  el.setAttribute('role', 'button');
  el.setAttribute('aria-label', accs.map(usageTip).join('\n'));
  // A short strip folds the rings after the first two into the count (T-0470, styles.css .fold-rings): both counts are
  // drawn, the strip's step shows one, so folding is a class and not a redraw.
  const folded = ringFold(on.length, off, true);
  el.innerHTML = on.map(toolbarAccount).join('') + (off ? `<span class="ucount">+${off}</span>` : '')
    + (folded.count ? `<span class="ucount ufold">+${folded.count}</span>` : '');
  refreshUsagePop();
}

/**
 * The warning chip before the rings (T-0180, spec 8B), past the threshold, and before it once an account runs out
 * before its reset (T-0579, usageForecast.ts chipWarning): "5h 91% · 13:05" (the window, its use
 * and when it runs out at the pace so far) in orange, or "Limit · 14:20" (when it comes back) in red. A narrow
 * window keeps its icon alone. A click opens the usage popover.
 */
let warnKey = '';
/** The chip shown ahead of the threshold, kept between draws so that it does not come and go. */
let early: EarlyState | null = null;
function renderUsageWarn() {
  const el = $('#usage-warn');
  const accs = S!.accounts;
  const st = S!.settings;
  const chip = accs.length && !allPaused(accs) ? chipWarning(accs, st.usageWarnAt, st.usageForecast, early) : { warn: null, state: null };
  early = chip.state;
  const w = chip.warn;
  const a = w && accs.find((x) => x.id === w.id);
  if (!w || !a) {
    if (!el.hidden) { el.hidden = true; warnKey = ''; if (usagePop.pinned) hideUsagePop(); }
    return;
  }
  const fc = w.kind === 'warn' && st.usageForecast && w.exhaust !== null ? w.exhaust : null;
  const text = w.kind === 'limit'
    ? w.at ? t('usage.limitAt', { t: untilText(w.at) }) : t('usage.limited')
    : `${winName(w.win, a.windowMins)} ${w.pct}%${fc !== null ? ` · ${clock(fc)}` : ''}`;
  // The tooltip names the whole moment and its zone, and the forecast's pace.
  const full = w.kind === 'limit'
    ? w.at ? t('usage.limitAt', { t: fullClock(w.at) }) : t('usage.limited')
    : `${winName(w.win, a.windowMins)} ${w.pct}%${fc !== null ? ` · ${t('usage.runsOut', { t: fullClock(fc) })} · ${t(w.basis === 'recent' ? 'usage.basis.recent' : 'usage.basis.window')}` : ''}`;
  const label = `${t(w.kind === 'warn' && w.early ? 'usage.early' : 'usage.warn')} · ${a.label} · ${full}`;
  el.hidden = false;
  if (label === warnKey) return;
  warnKey = label;
  el.dataset.tone = w.kind === 'limit' ? 'danger' : 'warning';
  el.toggleAttribute('data-early', w.kind === 'warn' && !!w.early);
  el.innerHTML = `${sym(w.kind === 'limit' ? 'e-pause' : 's-alert')}<span class="ut">${esc(text)}</span>`;
  el.setAttribute('aria-label', label);
  setTip(el, label, isMac ? '⇧⌘U' : 'Ctrl+Shift+U');
}

/**
 * One account in the toolbar: its rings, red for a used-up account (the warning chip says when it comes back). A
 * failed read fades the rings and adds a dot.
 */
function toolbarAccount(a: AccountView) {
  const failed = !!a.lastError;
  const out = usedUp(a);
  return `<span class="uacct${out ? ' limited' : ''}${failed ? ' failed' : ''}" data-id="${esc(a.id)}"><span class="ur">${ringsSvg(a)}</span></span>`;
}

/**
 * Put the sidebars away or back, and say so on their buttons. The waiting decisions are counted on the strip's Next
 * button only (and on the taskbar); the right sidebar's button is its icon alone (T-0180).
 */
let viewsAt = '';
let viewOf = '';

export function applyPanels() {
  const win = $('#win');
  // The view tabs follow the left sidebar's edge: they move there in one step and slide on the compositor (A11).
  const views = document.getElementById('views');
  const at = `${ui.sideMin}|${ui.view === 'board' && !ui.rail && !stored('oma.sideMin')}`;
  const moved = !!views && !!viewsAt && at !== viewsAt && !win.classList.contains('rz-still');
  const from = moved ? views.getBoundingClientRect().left : 0;
  viewsAt = at;
  // A view change sets its columns at once (T-0404); only a sidebar's own toggle moves them with the panel (T-0402).
  const swap = !!viewOf && viewOf !== ui.view;
  viewOf = ui.view;
  if (swap) win.classList.add('view-swap');
  win.classList.toggle('side-min', ui.sideMin);
  win.classList.toggle('ins-min', ui.insMin);
  win.classList.toggle('ins-over', ui.drawer);
  // The board has no right sidebar of its own (14A): its column closes and its button is off.
  win.classList.toggle('board-on', ui.view === 'board');
  // The board makes the sidebar a rail by itself; the view tabs stay where the open sidebar had them (T-0352).
  win.classList.toggle('tabs-keep', ui.view === 'board' && !ui.rail && !stored('oma.sideMin'));
  // Nor have the bots (T-0317); the left sidebar stays, with their section.
  win.classList.toggle('bots-on', ui.view === 'bots');
  // Nor has the Monitor (T-0390).
  win.classList.toggle('mon-on', ui.view === 'monitor');
  // Nor has Today (T-0444).
  win.classList.toggle('today-on', ui.view === 'today');
  // The chat's right sidebar has its icon rail, open or not (T-0229); its panel's button sits at the rail's foot.
  win.classList.toggle('rail-on', ui.view === 'chat');
  applyWidths();
  if (swap) {
    // Read the new columns while transitions are off, so none starts when the class goes.
    void getComputedStyle(win).gridTemplateColumns;
    win.classList.remove('view-swap');
  }
  if (moved) {
    const dx = from - views.getBoundingClientRect().left;
    slideFrom(views, dx);
    holdStrip(views, dx);
  }
  const left = $('#side-toggle');
  const leftTip = t(ui.sideMin ? 'side.expand' : 'side.collapse');
  setTip(left, leftTip, isMac ? '⌘B' : 'Ctrl+B');
  left.setAttribute('aria-label', leftTip);
  left.setAttribute('aria-expanded', String(!ui.sideMin));
  const n = S?.decisions.filter((d) => d.status === 'pending').length ?? 0;
  // A preview of a task's branch (T-0497) says so on its badge and title; its fake agents go without saying.
  const preview = S?.preview ?? null;
  $('#fake-badge').hidden = !S?.fake || !!preview;
  const badge = $('#preview-badge');
  badge.hidden = !preview;
  const mark = preview ? t('try.badge', { id: preview }) : '';
  if (badge.textContent !== mark) badge.textContent = mark;
  const title = preview ? previewTitle(preview, APP_NAME) : APP_NAME;
  const head = document.querySelector('head > title');
  if (head && head.textContent !== title) head.textContent = title;
  // The gear's dot is for a failed check only; an update has its chip in the strip (T-0550).
  document.querySelector('.side-foot [data-action="open-settings"]')?.classList.toggle('has-issue', !!S?.preflightFailed || !!S?.setupNeeded);
  drawUpdateChip();
  const find = $('#cmdk-btn');
  setTip(find, t('cmdk.tip'), isMac ? '⌘K' : 'Ctrl+K');
  find.setAttribute('aria-label', t('cmdk.tip'));
  const key = isMac ? '⌥⌘B' : 'Ctrl+Alt+B';
  const rightTip = t(ui.insMin ? 'ins.expand' : 'ins.collapse');
  for (const right of [$('#ins-toggle'), $('#rail-toggle')]) {
    setTip(right, rightTip, key);
    right.setAttribute('aria-label', rightTip);
    right.setAttribute('aria-expanded', String(!ui.insMin));
  }
  ($('#ins-toggle') as HTMLButtonElement).disabled = ui.view === 'board' || ui.view === 'bots' || ui.view === 'monitor' || ui.view === 'today';
  viewTips();
  const next = $('#next-btn');
  next.hidden = !n;
  $('#next-count').textContent = n ? String(n) : '';
  setTip(next, t('next.tip'), isMac ? '⌘I' : 'Ctrl+I');
  next.setAttribute('aria-label', `${t('next.tip')} ${n}`);
  syncBadge(n);
  syncBell();
}

let fitQueued = false;
let fitWatched = false;
let stripHold: number | undefined;
/**
 * While the view tabs slide left to their new place (the sidebar folding), the rest of the strip keeps its place until
 * they are there (T-0470, audit M2): room the tabs leave is held after them, so no chip, ring or step unfolds into the
 * tabs on their way. Sliding right, the strip has already made its room. Checked again when they arrive.
 */
function holdStrip(views: HTMLElement, dx: number) {
  const d = ms('--dur-slow');
  clearTimeout(stripHold);
  if (dx < 1 || !d || document.hidden) { views.style.marginRight = ''; return; }
  views.style.marginRight = `${dx}px`;
  stripHold = window.setTimeout(() => { views.style.marginRight = ''; viewTips(); }, d);
}

/** The resource chip takes what room the steps leave, in the same frame (resources.ts fitChip). */
let stripFitted = () => {};
export function onStripFit(fn: () => void) { stripFitted = fn; }

let stripStep = 0;
/**
 * The top strip folds in steps when its row is short (T-0470, shared/stripFit): the chips' words, the rings after the
 * first two, the view tabs' names (`#views.icons`; then each tab says its name and key on hover), and last the tabs'
 * place after the sidebar. Each step is
 * measured with nothing shrunk and the resource chip left out (it gives way first, resources.ts), in one frame, so a
 * step never paints clipped. Checked again whenever the strip, anything on it or the left sidebar changes size, every
 * frame of the sidebar's fold too, and when the room held after the tabs is given back (holdStrip), which changes no size.
 * The chip is fitted by this check and has none of its own (T-0900): a check that left it out kept it cut with room there.
 */
export function viewTips() {
  const views = document.getElementById('views');
  const bar = views?.parentElement;
  if (!views || !bar) return;
  if (!fitWatched && typeof ResizeObserver !== 'undefined') {
    fitWatched = true;
    const ro = new ResizeObserver(() => viewTips());
    ro.observe(bar);
    for (const el of bar.children) ro.observe(el);
    // The tabs start after the left sidebar's column: folding or resizing it moves them with no size on the strip
    // changing.
    const side = document.querySelector('#win > .sidebar');
    if (side) ro.observe(side);
    views.addEventListener('transitionend', (e) => { if (e.target === views) viewTips(); });
  }
  if (fitQueued) return;
  fitQueued = true;
  requestAnimationFrame(() => {
    fitQueued = false;
    stripStep = stripLevel(stripStep, stripOver(bar, views));
    showStep(bar, views, stripStep);
    stripFitted();
    const icons = views.classList.contains('icons') || window.matchMedia('(max-width: 900px)').matches;
    [...views.querySelectorAll<HTMLElement>(':scope > button')].forEach((b, i) => {
      if (icons) setTip(b, b.getAttribute('aria-label') ?? '', isMac ? `⌘${i + 1}` : `Ctrl+${i + 1}`);
      else setTip(b, '');
    });
  });
}

function showStep(bar: HTMLElement, views: HTMLElement, step: number) {
  bar.classList.toggle('fold-chips', step >= STRIP_STEPS.indexOf('chips') + 1);
  bar.classList.toggle('fold-rings', step >= STRIP_STEPS.indexOf('rings') + 1);
  views.classList.toggle('icons', step >= STRIP_STEPS.indexOf('tabs') + 1);
  bar.classList.toggle('fold-start', step >= STRIP_STEPS.indexOf('start') + 1);
}

/** How far the strip's row runs past its end at each step (negative: room left), laid out with nothing shrunk. */
function stripOver(bar: HTMLElement, views: HTMLElement): number[] {
  bar.classList.add('fit-measure');
  const over: number[] = [];
  for (let step = 0; step <= STRIP_STEPS.length; step++) {
    showStep(bar, views, step);
    const box = bar.getBoundingClientRect();
    const end = box.right - parseFloat(getComputedStyle(bar).paddingRight);
    let right = box.left;
    for (const el of bar.children) {
      const r = el.getBoundingClientRect();
      if (r.width > 0) right = Math.max(right, r.right);
    }
    over.push(right - end);
  }
  bar.classList.remove('fit-measure');
  return over;
}

let badgeKey = '';
/**
 * The taskbar (Windows) or Dock (macOS) badge: the count of waiting decisions. Windows takes an overlay image, drawn
 * here with the theme's ask colours; 9+ past nine.
 */
function syncBadge(n: number) {
  const text = badgeText(n);
  const css = getComputedStyle(document.documentElement);
  const fill = css.getPropertyValue('--state-ask').trim();
  const ink = css.getPropertyValue('--text-on-ask').trim();
  const key = `${n}|${fill}|${ink}`;
  if (key === badgeKey) return;
  badgeKey = key;
  let url = '';
  if (text && !isMac) {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d');
    if (g) {
      g.fillStyle = fill;
      g.beginPath(); g.arc(16, 16, 16, 0, Math.PI * 2); g.fill();
      g.fillStyle = ink;
      g.font = `700 ${text.length > 1 ? 17 : 21}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, 16, 17);
      url = c.toDataURL('image/png');
    }
  }
  void tryCall('app:badge', n, url).then((r) => { if (!r.ok) badgeKey = ''; });
}

export let sideAnim: number | undefined;

/** The left sidebar as a view wants it: a rail on the board (14A), else as the window's width and the user put it. */
export function boardRail() {
  ui.sideMin = ui.view === 'board' || ui.rail || stored('oma.sideMin');
}

/** `keep`: the choice is remembered for the next start; a drawer closing by itself is not. */
export function togglePanel(which: 'side' | 'ins', keep = true) {
  const win = $('#win');
  if (which === 'side') {
    ui.sideMin = !ui.sideMin;
    // On the board the rail is its own: the choice kept is the one made elsewhere.
    if (!ui.rail && ui.view !== 'board') store('oma.sideMin', ui.sideMin);
    // The sidebar's new content fades in only for this change: every later state update rebuilds it and must not fade.
    win.classList.add('side-anim');
    clearTimeout(sideAnim);
    sideAnim = window.setTimeout(() => win.classList.remove('side-anim'), ms('--dur-slow') + ms('--dur-fast'));
  } else {
    ui.insMin = !ui.insMin;
    if (keep && !ui.drawer) store('oma.insMin', ui.insMin);
  }
  // The panel and its column move together, so the main column follows frame by frame (T-0402).
  applyPanels();
  if (S) renderSidebar();
}

/**
 * Follows the window's width (I1): narrower than 1100 the right sidebar becomes a drawer over the chat, closed until
 * its toolbar button opens it; narrower than 960 the left sidebar folds to its rail. Each panel goes back to the
 * user's stored choice when the window is wide again. Returns whether anything changed.
 */
export function applyNarrow(): boolean {
  const n = narrowLayout($('#win').clientWidth || window.innerWidth);
  let changed = false;
  if (n.drawer !== ui.drawer) {
    ui.drawer = n.drawer;
    const min = n.drawer || stored('oma.insMin');
    ui.insMin = min;
    changed = true;
  }
  if (n.rail !== ui.rail) {
    ui.rail = n.rail;
    ui.sideMin = n.rail || ui.view === 'board' || stored('oma.sideMin');
    changed = true;
  }
  if (changed) { applyPanels(); if (S) renderSidebar(); }
  return changed;
}

/** The right sidebar's button: at the foot of the chat's rail, else on the strip. */
export const insToggle = () => $(ui.view === 'chat' ? '#rail-toggle' : '#ins-toggle');

/**
 * Closes the right sidebar's drawer; from the keyboard the focus goes back to its button when it was inside. A reply
 * thread in it stays, with its draft, for when the drawer opens again.
 */
export function closeDrawer(refocus = true): boolean {
  if (!ui.drawer || ui.insMin) return false;
  const inside = !!document.activeElement?.closest('.inspector');
  togglePanel('ins', false);
  if (inside && refocus) insToggle().focus();
  return true;
}
