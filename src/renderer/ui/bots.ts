// Bots (T-0317): the Bots view (the bot list and the selected bot's Bot Home), the sidebar's Bots section and the
// dialog that makes a bot from a template or changes one. What goes in each section is shared/bots.ts botHome.

import { emptyView, viewHead } from './viewParts';
import { imeKey } from '../../shared/ime';
import { sureCls } from '../../shared/controlSize';
import { BOT_PERMISSIONS, BOT_TEMPLATES, PRECHECK_MAX, cleanBotName, TEMPLATE_IDS, TEMPLATE_TILES, trigNext, type NewBotWay, botAutos, botCounts, botHome, botRecent, foldSections, botState, freeBotName, templateTriggers, withRepo, defaultTrigger, type BotHome, type BotState, type BotTrigger, type RecentRow } from '../../shared/bots';
import { EVENT_CHOICES, SCHEDULE_CHOICES, isEventKind, type TriggerChoice } from '../../shared/automations';
import { askLine } from '../../shared/workerState';
import type { Bot, BotPermission, BotTemplateId, ModelList, Task } from '../../shared/types';
import { gateCi } from '../../shared/prMerge';
import type { Key } from '../../shared/i18n';
import { $, agoHtml, call, patchInto, esc, holdWhileComposing, ic, keepFocus, locale, modelLabel, prNum, S, sym, t, taskLabel, toast, tryCall, ui, switchHtml, errLine, iconButton, ddTrigger } from './core';
import { armSure, settleSure } from './sure';
import { autoChip, runWords, triggerLabel, TRIG_ICON } from './chat';
import { closePop, openPop, placePop, pop, type Opt } from './controls';
import { MENU_SEP, closeDlg, dlgHead, dlgOpen, drawDlg, menuHead, openDlg, tile } from './popup';
import { segc, syncSegs } from './segments';
import { modelOpts } from './settings';
import { go, revealBotsSide } from './history';
import { RUNS_SHOWN, askReady, forgetSure, keepTyping, knownMax, resultWord, sideRuns, tabsHtml } from './botTabs';
import { lastRun, shownTab, stateMark } from '../../shared/botRuns';
import { botsBadge, dotStage, draftRows, failLine, failReason, landingTab, limitWait, minutesUntil, nextRun, planRows, runsToday, sideCap, sideOrder, sideRows, timeLeft, worstState, type DraftRow } from '../../shared/botSide';
import { builderAt } from '../../shared/botBuild';
import { analysesToday, type WatchRun } from '../../shared/botWatch';
import { clockText, fullClockText } from '../../shared/clockText';
import { dayWord } from '../../shared/insPanes';
import { addTipCards, retip } from './tip';
import { copyBtnHtml, copyText } from './copy';
import { autosize } from './composer';
import { dropDraft } from './fieldDrafts';
import { botRunCommand } from '../../shared/botCli';
import { Kept } from '../../shared/drafts';
import { renderSidebar } from './sidebar';

const STATE_KIND: Record<BotState, string> = { paused: 'idle', approval: 'ask', setup: 'wait', error: 'err', needs: 'ask', limit: 'wait', working: 'run', waiting: 'wait', idle: 'idle' };

/** Each bot with what its home holds now. */
function homes(): { bot: Bot; home: BotHome; state: BotState }[] {
  const s = S!;
  const now = new Date();
  return (s.bots ?? []).map((bot) => {
    const home = botHome(bot, s.tasks, s.decisions, s.automations, now);
    return { bot, home, state: botState(bot, home, !!limitWait(bot.id, s.botWait)) };
  });
}

const dot = (st: BotState) => `<span class="bdot k-${STATE_KIND[st]}${st === 'paused' ? ' off' : ''}" aria-hidden="true"></span>`;
const needsBadge = (n: number) => (n ? `<span class="badge ask" aria-label="${esc(t('bot.needsN', { n }))}">${n}</span>` : '');

/** A lock while the bot's script changed since approval, a key while a secret has no value (T-0339), an alert while it fails (T-0315). */
function stateIcon(st: BotState) {
  const m = stateMark(st);
  if (!m) return '';
  const label = esc(t(`bot.st.${st}` as Key));
  return `<span class="bmark ${m === 'alert' ? 'bad' : 'warn'}" role="img" aria-label="${label}" data-tip="${label}">${sym(m === 'lock' ? 's-lock' : m === 'key' ? 's-key' : 's-alert')}</span>`;
}

/** A time as these screens show it: 24-hour, whatever the language. */
const clock = (at: string) => clockText(at, { locale: locale(), h24: true });

/** The state in words: "Usage limit · 09:00" while its run waits for a limit or an account (T-0339). */
function stateText(bot: Bot, st: BotState) {
  const w = st === 'limit' ? limitWait(bot.id, S!.botWait) : null;
  if (!w) return t(`bot.st.${st}` as Key);
  const word = t(w.off ? 'bot.st.off' : 'bot.st.limit');
  return w.until ? `${word} · ${clock(w.until)}` : word;
}

/** A bot's row in the Bots view's list (the sidebar's is sideRow): its dot, name, repository and state, a mark when its script is in trouble, and how many wait for the user. */
function botRow(x: { bot: Bot; home: BotHome; state: BotState }, sel: boolean) {
  const small = `${x.bot.repo} · ${stateText(x.bot, x.state)}`;
  return `<div tabindex="0" role="button" class="row bot-row${sel ? ' sel' : ''}"${sel ? ' aria-current="true"' : ''} data-action="bot-open" data-id="${esc(x.bot.id)}">${dot(x.state)}<span class="t"><b>${esc(x.bot.name)}</b><small>${esc(small)}</small></span>${stateIcon(x.state)}${needsBadge(x.home.needs.length)}</div>`;
}

/* ---------- the sidebar's Bots section, on top of the sidebar (T-0317, option A of the T-0316 mock-up) ---------- */

type Home = { bot: Bot; home: BotHome; state: BotState };

/** The dots of Needs you and Working share a colour: a working bot shows the turning glyph of running rows instead. */
const sideDot = (st: BotState) => (st === 'working' ? ic('run') : dot(st));
const sideBtn = (action: string, icon: string, label: string, attrs = '') => iconButton(action, icon, label, { cls: 'row-act', attrs });

/** "Timed out ×3": the newest run's error and the runs failed in a row. */
function failText(bot: Bot, runs: WatchRun[] | undefined) {
  const f = failReason(runs, bot.watch?.fails);
  if (!f) return '';
  const word = resultWord(f.result, runs?.[0] ?? {});
  return `${word} ×${f.times}`;
}

/** "in 7m" within the hour, else the clock time. */
function whenText(at: string) {
  const m = minutesUntil(at, Date.now());
  return m === null ? clock(at) : m === 0 ? t('bot.side.now') : t('bot.side.after', { n: m });
}

/** The time left in words: "Now", "7m", "3h 5m", "1d 2h". */
function leftText(at: string) {
  const l = timeLeft(at, Date.now());
  if (!l) return '';
  return l.k === 'now' ? t('bot.side.now') : l.k === 'm' ? t('bot.side.inMin', { n: l.m }) : l.k === 'h' ? t('bot.side.inHm', { h: l.h, m: l.m }) : t('bot.side.inDh', { d: l.d, h: l.h });
}

/**
 * A bot's dot in the folded section's heading (T-0408): it opens the bot like its row. Its colour is its stage
 * (shared/botSide.ts dotStage), and its tip its name with the time left, or with its state while that is what counts.
 */
function foldDot(x: Home) {
  const { bot, state } = x;
  const next = state === 'limit' ? null : nextRun(bot, x.home.planned);
  const stage = dotStage(state, next, Date.now());
  const time = stage === 'now' || stage === 'soon' || stage === 'far' ? (next ? leftText(next) : '') : stateText(bot, state);
  const tip = esc(time ? `${bot.name} · ${time}` : bot.name);
  return `<button type="button" class="bot-fdot" data-stage="${stage}" data-action="bot-open" data-id="${esc(bot.id)}" data-v="${landingTab(state, bot)}" aria-label="${tip}" data-tip="${tip}"><span class="bdot${stage === 'off' || stage === 'held' ? ' off' : ''}"></span></button>`;
}

/** How often the folded dots follow the clock. */
const DOT_TICK_MS = 15_000;

// The folded dots follow the clock by themselves (T-0408): their stage and tip are patched in place, nothing else is drawn.
window.setInterval(() => {
  const box = document.querySelector<HTMLElement>('#side-sec-bots .bot-fdots');
  if (!box || !S || document.hidden) return;
  patchInto(box, sideOrder(homes()).map(foldDot).join(''));
  for (const b of box.querySelectorAll<HTMLElement>('.bot-fdot')) retip(b);
}, DOT_TICK_MS);

/** Where the sidebar redraws itself when a script's runs arrive. */
let sideDraw: () => void = () => {};

/**
 * A bot's row in the sidebar: its dot, name, then its state (why its script fails, in red), when it runs next and,
 * with several bots, the repository (T-0647: what is cut off first says least); the mark of a script in trouble and how
 * many wait for the user. Pointed at, Run now and Pause.
 * It opens the tab that tells most (shared/botSide.ts landingTab); its card says the rest.
 */
function sideRow(x: Home, sel: boolean) {
  const { bot, state } = x;
  const id = esc(bot.id);
  const runs = sideRuns(bot, sideDraw);
  // A failing script says why instead of its state: the red line and the alert say it fails already.
  const why = state === 'error' ? failText(bot, runs) : '';
  // Waiting for a limit, its row says until when instead of its next run.
  const next = state === 'limit' ? null : nextRun(bot, x.home.planned);
  const small = [why || stateText(bot, state), next ? whenText(next) : '', S!.bots.length > 1 ? bot.repo : ''].filter(Boolean).join(' · ');
  const tone = state === 'error' ? ' class="err"' : state === 'approval' || state === 'setup' ? ' class="warn"' : '';
  const run = iconButton('bot-run', 's-play', t('bot.runNow'), { cls: 'row-act', attrs: ` data-id="${id}"`, off: cannotRun(bot) });
  const pause = sideBtn('bot-pause', 'e-pause', t('bot.pause'), pauseAttrs(bot));
  return `<div class="row split bot-row${sel ? ' sel' : ''}" data-id="${id}" data-tip-card="bot:${id}"><button type="button" class="row-main" data-action="bot-open" data-id="${id}" data-v="${landingTab(state, bot)}"${sel ? ' aria-current="true"' : ''}>${sideDot(state)}<span class="t"><b>${esc(bot.name)}</b><small${tone}>${esc(small)}</small></span>${stateIcon(state)}${needsBadge(x.home.needs.length)}</button><span class="row-acts">${run}${pause}</span></div>`;
}

/** Why Run now has nothing to run: the bot has neither a trigger nor a script (T-0647); '' when it has. */
const cannotRun = (bot: Bot) => (botAutos(bot, S!.automations).length || bot.watch ? '' : t('bot.noTriggers'));

/**
 * Pause is one toggle with one icon (T-0352): pressed while the bot is paused. Run now alone has the play icon.
 */
const pauseAttrs = (bot: Bot) => ` data-id="${esc(bot.id)}" data-v="${bot.paused ? 0 : 1}" aria-pressed="${bot.paused}"`;

/** A new bot a builder proposed (T-0341): its row opens the approval card. `side`: the sidebar's, else the Bots view list's. */
function draftRow(x: DraftRow, side: boolean) {
  const id = esc(x.id);
  const t1 = `<span class="t"><b>${esc(x.name)}</b><small>${esc(`${x.repo} · ${t('bot.side.toApprove', { v: x.version })}`)}</small></span>`;
  const label = esc(t('bot.side.draft'));
  const mark = `<span class="bmark warn" role="img" aria-label="${label}" data-tip="${label}">${sym('s-pencil')}</span>`;
  return side
    ? `<div class="row split bot-row bot-draft" data-id="${id}"><button type="button" class="row-main" data-action="goto-decision" data-id="${id}"><span class="bdot k-ask off" aria-hidden="true"></span>${t1}${mark}</button></div>`
    : `<div tabindex="0" role="button" class="row bot-row bot-draft" data-action="goto-decision" data-id="${id}"><span class="bdot k-ask off" aria-hidden="true"></span>${t1}${mark}</div>`;
}

/**
 * The sidebar's Bots section, the first one: a row a bot, trouble first, at most SIDE_ROWS and then one row that
 * opens the Bots view. Folded, its heading keeps a dot a bot; with no bot, New bot.
 */
export function botsSideHtml(draw: () => void) {
  sideDraw = draw;
  const all = sideOrder(homes());
  // New bot is always in the heading; with no bot the section is that one line (T-0352), with no count (T-0388).
  const plus = sideBtn('bot-new', 's-plus', t('bot.new'));
  const draftList = draftRows(S!.decisions);
  const count = draftList.length ? `${all.length} · ${t(draftList.length === 1 ? 'bot.side.draft1' : 'bot.side.drafts', { n: draftList.length })}` : String(all.length);
  const fold = all.length && ui.botsFold;
  const disc = all.length ? `<button type="button" class="btn btn-icon btn-ghost disc" data-action="bots-fold" aria-expanded="${!fold}" aria-label="${t(fold ? 'bot.side.unfold' : 'bot.side.fold')}" data-tip="${t(fold ? 'bot.side.unfold' : 'bot.side.fold')}"><svg aria-hidden="true"><use href="#s-chev"/></svg></button>` : '';
  const dots = fold ? `<span class="bot-fdots">${all.map(foldDot).join('')}</span>` : '';
  const head = `<h4 aria-level="3">${t('nav.bots')}${all.length || draftList.length ? `<span class="sec-n">${count}</span>` : ''}${dots}<span class="bot-hacts">${plus}${disc}</span></h4>`;
  // Drafts of new bots (T-0341) under the bots, kept while the section is folded away with them.
  const drafts = fold ? '' : draftList.map((x) => draftRow(x, true)).join('');
  let body = '';
  if (!all.length) body = drafts;
  else if (!fold) {
    const on = ui.view === 'bots';
    // In the Bots view every bot is here: the view's own list goes while the sidebar is open (T-0342).
    const { shown, more } = sideRows(all, sideCap(on));
    body = shown.map((x) => sideRow(x, on && x.bot.id === ui.botSel)).join('') + drafts
      + (more ? `<div tabindex="0" role="button" class="row bot-more" data-action="bots-view"><span class="t"><small>${t('bot.side.more', { n: more })}</small></span></div>` : '');
  }
  return `<section class="side-sec" id="side-sec-bots" data-sec="bots">${head}${body}</section>`;
}

/** The rail's Bots button: how many bots, the worst state's colour, and the count that waits for the user. */
export function botsRail(): { n: number; kind: string; badge: ReturnType<typeof botsBadge> } {
  const all = homes();
  const states = all.map((x) => x.state);
  const worst = worstState(states);
  return { n: states.length, kind: worst ? STATE_KIND[worst] : 'idle', badge: botsBadge(states, all.filter((x) => x.state === 'paused' && x.home.needs.length).length) };
}

/** A bot's card in the sidebar: its runs, its next run, its analyses, its error, what it does now and its tasks. */
function botCard(id: string) {
  const x = homes().find((h) => h.bot.id === id);
  if (!x) return '';
  const { bot, home, state } = x;
  const w = bot.watch;
  const runs = sideRuns(bot, sideDraw);
  // The last run's age is markup (agoHtml), kept current by tickAges; the rest is text.
  const rows: [string, string, string?, boolean?][] = [];
  if (w) rows.push([t('bot.side.last'), w.lastRunAt ? agoHtml(w.lastRunAt, 'text') : '—', '', true]);
  const next = nextRun(bot, home.planned);
  rows.push([t('bot.side.next'), next ? clock(next) : '—']);
  if (w && runs) {
    const d = runsToday(runs, Date.now(), RUNS_SHOWN);
    rows.push([t('bot.side.today'), t('bot.side.todayV', { runs: `${d.runs}${d.more ? '+' : ''}`, changes: d.changes })]);
  }
  if (w) {
    const max = knownMax(bot);
    rows.push([t('bot.side.analyses'), `${analysesToday(w, new Date())}${max ? ` / ${max}` : ''}`]);
  }
  const why = state === 'error' ? failText(bot, runs) : '';
  if (why) rows.push([t('bot.side.error'), why, 'err']);
  const now = home.progress[0];
  if (now) rows.push([t('bot.side.now'), [now.title, now.workerId].filter(Boolean).join(' · ')]);
  const c = botCounts(bot, S!.tasks);
  if (c.total) rows.push([t('bot.side.tasks'), [t('bot.done', { n: c.done }), t('bot.failed', { n: c.failed })].join(' · ')]);
  return `<div class="bsc-h">${sideDot(state)}<b>${esc(bot.name)}</b><span class="pill">${esc(stateText(bot, state))}</span></div>`
    + `<dl class="bsc-dl">${rows.map(([k, v, cls, html]) => `<dt>${esc(k)}</dt><dd${cls ? ` class="${cls}"` : ''}>${html ? v : esc(v)}</dd>`).join('')}</dl>`;
}

/** The rail button's card: every bot, trouble first, with its state, or when it runs next while it is quiet. */
function railCard() {
  const all = sideOrder(homes());
  if (!all.length) return '';
  const quiet = new Set<BotState>(['idle', 'waiting']);
  const line = (x: Home) => {
    const next = quiet.has(x.state) ? nextRun(x.bot, x.home.planned) : null;
    return `<li>${sideDot(x.state)}<b>${esc(x.bot.name)}</b><span>${esc(next ? whenText(next) : stateText(x.bot, x.state))}</span></li>`;
  };
  return `<div class="bsc-h"><b>${t('nav.bots')}</b><span class="sec-n">${all.length}</span></div><ul class="bsc-list">${all.map(line).join('')}</ul>`;
}

addTipCards((key) => (key === 'rail:bots' ? railCard() : key.startsWith('bot:') ? botCard(key.slice(4)) : ''));

/** Shows a bot's home: from the sidebar (on the tab its row picks), a toast, or the list. */
export function openBot(id: string, tab?: string) {
  // The bot already on screen keeps the tab the user is on.
  if (tab && (ui.view !== 'bots' || ui.botSel !== id)) ui.botTab = tab;
  if (ui.botSel !== id) forgetSure();
  ui.botSel = id;
  // One just made comes with the next state push: it is picked then, not replaced by the first bot meanwhile.
  wanted = S?.bots.some((b) => b.id === id) ? null : id;
  if (ui.view !== 'bots') go({ view: 'bots' });
  // The sidebar's row rings the bot picked in the list too (T-0321).
  else { renderBots(); renderSidebar(); revealBotsSide(); }
}

const iconBtn = (action: string, icon: string, label: string, attrs = '') => iconButton(action, icon, label, { place: 'head', attrs });

/** A task's row in a section of Bot Home: opens its Worker, or its waiting card when it has none yet. */
function taskRow(x: Task, kind: string, small: string) {
  const open = x.workerId ? `data-action="open-worker" data-id="${esc(x.workerId)}"` : `data-action="open-queued" data-id="${esc(x.id)}"`;
  return `<div tabindex="0" role="button" class="row" ${open}>${ic(kind)}<span class="t"><b>${esc(x.title)}</b><small>${esc(small)}</small></span></div>`;
}

/** Why a task of the bot waits: a slot, a merge, or its open PR's checks and review. */
function waitWhy(x: Task) {
  if (x.status === 'queued') return t('bot.wait.slot');
  if (x.status === 'blocked') return t('bot.wait.merge');
  // As the merge sees it: a failure main has too, or CI waived, does not hold it (T-0424).
  const ci = x.prChecks ? gateCi(x.prChecks) : undefined;
  const what = t(ci === 'failing' ? 'bot.wait.ciFail' : ci === 'pending' ? 'bot.wait.ciRun' : 'bot.wait.review');
  return x.prUrl ? `PR #${prNum(x.prUrl)} · ${what}` : what;
}

/** "Every 15 min", "Every 2h": how often a script runs by itself (T-0647). */
const everyText = (min: number) => (min % 60 ? t('bot.everyMin', { n: min }) : t('auto.everyN', { n: min / 60 }));

/** "Last Fri 15:02 · Done" (T-0339): the bot's last run, a script's or a trigger's; it opens the Runs tab. */
function lastChip(bot: Bot) {
  const r = lastRun(bot, bot.watch ? sideRuns(bot, sideDraw) : undefined);
  if (!r) return '';
  const word = r.result === 'done' || r.result === 'failed' || r.result === 'skipped' ? t(`bot.last.${r.result}`) : resultWord(r.result, r);
  const when = dayWord(new Date(r.at), new Date()) === 'today' ? runWords(r.at, true) : runWords(r.at);
  return `<button type="button" class="bh-trig bh-last" data-action="bot-tab" data-v="runs" data-tip="${esc(fullClockText(r.at, { locale: locale(), h24: true }))}"><span class="achip">${sym(r.ok ? 'e-check' : 'e-failed')}<span>${esc(t('bot.last', { t: when, r: word }))}</span></span></button>`;
}

/** "v2 · W-03" (T-0341): a builder at work on the bot, the version it makes; it opens the builder's Worker, or its task while queued. */
function builderChip(bot: Bot) {
  const b = builderAt(bot, S!.tasks);
  if (!b) return '';
  const x = b.task;
  const act = x.workerId ? `data-action="open-worker" data-id="${esc(x.workerId)}"` : `data-action="open-queued" data-id="${esc(x.id)}"`;
  return `<button type="button" class="bh-trig bh-build" ${act} data-tip="${esc(x.title)}"><span class="achip ev">${sym('s-sparkle')}<span>${esc(`v${b.version} · ${x.workerId ?? x.id}`)}</span></span></button>`;
}

interface Sec { id: string; title: string; kind: string; rows: string[]; n: number }
const sec = (id: string, title: string, kind: string, rows: string[]): Sec => ({ id, title, kind, rows, n: rows.length });

/** A section of Bot Home; an empty one is its heading alone (T-0342). */
function section(x: Sec) {
  return `<section class="bh-sec" data-sec="${x.id}" aria-labelledby="bh-sec-${x.id}"><h3 id="bh-sec-${x.id}">${ic(x.kind)}<span>${esc(x.title)}</span><small>${x.n}</small></h3>${x.n ? `<div class="bh-rows">${x.rows.join('')}</div>` : ''}</section>`;
}

/** The sections: the empty ones in one line of headings, then the others in the grid of two (T-0342). */
function sectionsHtml(secs: Sec[]) {
  const { zero, full } = foldSections(secs);
  return (zero.length ? `<div class="bh-secs bh-zero">${zero.map(section).join('')}</div>` : '')
    + (full.length ? `<div class="bh-secs">${full.map(section).join('')}</div>` : '');
}

const RECENT_ICON: Record<RecentRow['how'], string> = { merged: 'e-merged', done: 'e-check', failed: 'e-failed' };

/** A row of Recent (T-0342): the ended task, when, and its PR or its id; it opens its Worker. */
function recentRow(r: RecentRow) {
  const x = r.task;
  const open = x.workerId ? `data-action="open-worker" data-id="${esc(x.workerId)}"` : `data-action="open-queued" data-id="${esc(x.id)}"`;
  const small = `${runWords(r.at)} · ${x.prUrl ? `PR #${prNum(x.prUrl)}` : x.id}`;
  return `<div tabindex="0" role="button" class="row" ${open}>${sym(RECENT_ICON[r.how], `bh-clock bh-${r.how}`)}<span class="t"><b>${esc(x.title)}</b><small>${esc(small)}</small></span></div>`;
}

const smallBtn = (action: string, icon: string, label: string, attrs = '') => iconButton(action, icon, label, { attrs });

/**
 * The band over a failing script's overview (T-0342): "Exit 1 ×3 · 401 Unauthorized" (why and what it said last), then
 * Run now, its output (the failed run in Runs) and Fix with builder.
 */
function errBand(bot: Bot) {
  const runs = sideRuns(bot, sideDraw);
  const last = runs?.[0]?.error ? runs[0] : null;
  const line = failLine(last?.stderr);
  const text = [failText(bot, runs) || t('bot.st.error'), line].filter(Boolean).join(' · ');
  const id = ` data-id="${esc(bot.id)}"`;
  const out = last ? smallBtn('bot-err-out', 's-doc', t('bot.runs.v.out'), `${id} data-v="${esc(last.at)}"`) : '';
  return `<section class="bt-box bh-err" role="alert">${errLine(esc(text), 'bd-err', '', false)}`
    + `${smallBtn('bot-run', 's-play', t('bot.runNow'), id)}${out}${smallBtn('bot-fix', 's-sparkle', t('bot.fix'), id)}</section>`;
}

function homeHtml(x: { bot: Bot; home: BotHome; state: BotState }) {
  const s = S!;
  const { bot, home } = x;
  const autos = botAutos(bot, s.automations);
  const sub = [bot.repo, modelLabel(bot.model || s.settings.workerModel), t(`bot.perm.${bot.permission}` as Key)].join(' · ');
  const pause = iconBtn('bot-pause', 'e-pause', t('bot.pause'), pauseAttrs(bot));
  const last = lastChip(bot);
  const build = builderChip(bot);
  // On the other tabs the last run is beside the state, so the tabs stay where they are (T-0352); the overview has it among the triggers.
  const beside = shownTab(bot, ui.botTab) !== 'overview' ? `${last}${build}` : '';
  const head = `<header class="bh-head"><span class="bh-ico">${sym('s-bot')}</span><span class="bh-t"><b id="bh-name" role="heading" aria-level="2">${esc(bot.name)}</b><small>${esc(sub)}</small></span>
    <span class="pill bh-st" data-st="${x.state}"${x.state === 'setup' ? ' data-tone="warning"' : ''}>${dot(x.state)}${esc(stateText(bot, x.state))}</span>${beside}<span class="gap"></span>
    ${iconButton('bot-run', 's-play', t('bot.runNow'), { place: 'head', attrs: ` data-id="${esc(bot.id)}"`, off: cannotRun(bot) })}${pause}${iconBtn('bot-edit', 's-gear', t('bot.settings'), ` data-id="${esc(bot.id)}"`)}</header>`;
  // A schedule is in Planned alone (T-0647); here are the events, what is not planned (off, or the bot paused) and the script's interval.
  const listed = new Set(home.planned.map((r) => r.auto.id));
  const every = bot.watch?.every;
  const own = every ? `<span class="achip">${sym('e-clock')}<span>${esc(everyText(every))}</span></span>` : '';
  const trigs = autos.length || own || last || build
    ? own + autos.filter((a) => !listed.has(a.id)).map((a) => `<button type="button" class="bh-trig${a.enabled ? '' : ' off'}" data-action="bot-trig-menu" data-id="${esc(a.id)}" aria-haspopup="listbox" aria-expanded="false" data-tip="${esc(a.prompt)}">${autoChip(a)}</button>`).join('') + last + build
    : `<span class="bh-none">${t('bot.noTriggers')}</span>`;
  // What the script needs to run: a program not installed (T-0647), and a secret without a value (T-0339), set in the Tools tab.
  const clis = (bot.watch?.noCli ?? []).map((n) => `<div tabindex="0" role="button" class="row" data-action="bot-tab" data-v="tools">${sym('s-term', 'bh-clock')}<span class="t"><b>${esc(n)}</b><small>${esc(`${t('bot.tools.cli')} · ${t('bot.tools.notFound')}`)}</small></span></div>`);
  const secrets = (bot.watch?.missing ?? []).map((n) => {
    const label = t('bot.secret.set', { name: n });
    return `<div class="row">${sym('s-key', 'bh-clock')}<span class="t"><b>${esc(n)}</b><small>${esc(t('bot.noValue'))}</small></span><button type="button" class="btn btn-icon btn-sm btn-ghost" data-action="bot-secret-go" data-id="${esc(bot.id)}" data-v="${esc(n)}" aria-label="${esc(label)}" data-tip="${esc(label)}">${sym('s-plus')}</button></div>`;
  });
  const needs = [...clis, ...secrets, ...home.needs.map((r) => r.decision
    ? `<div tabindex="0" role="button" class="row" data-action="goto-decision" data-id="${esc(r.decision.id)}">${ic('ask')}<span class="t"><b>${esc(askLine(r.decision))}</b><small>${esc([r.task.title, r.task.workerId].filter(Boolean).join(' · '))}</small></span></div>`
    : taskRow(r.task, 'ask', `${r.task.workerId ?? ''} · ${taskLabel(r.task)}`))];
  const waiting = home.waiting.map((x2) => taskRow(x2, x2.status === 'pr_open' ? 'pr' : 'wait', waitWhy(x2)));
  const progress = home.progress.map((x2) => taskRow(x2, 'run', [x2.workerId, taskLabel(x2)].filter(Boolean).join(' · ')));
  // A schedule opens its menu (On, Run now), as its chip did; the script its tab.
  const planned = planRows(bot, home.planned).map((r) => {
    const act = r.auto ? `data-action="bot-trig-menu" data-id="${esc(r.auto.id)}" aria-haspopup="listbox" aria-expanded="false" data-tip="${esc(r.auto.prompt)}"` : 'data-action="bot-tab" data-v="script"';
    return `<div tabindex="0" role="button" class="row" ${act}>${sym('e-clock', 'bh-clock')}<span class="t"><b>${esc(runWords(r.at))}</b><small>${esc(r.auto ? triggerLabel(r.auto) : everyText(r.every))}</small></span></div>`;
  });
  const c = botCounts(bot, s.tasks);
  // The foot is the run counts alone (T-0352): the memory file and its size are the Memory tab's.
  const foot = `<footer class="bh-foot"><span class="gap"></span><span class="bh-n">${esc([t('bot.tasks', { n: c.total }), t('bot.done', { n: c.done }), t('bot.failed', { n: c.failed })].join(' · '))}</span></footer>`;
  const recent = botRecent(bot, s.tasks).map(recentRow);
  const band = x.state === 'error' && bot.watch ? errBand(bot) : '';
  const secs = [sec('needs', t('ins.decisions'), 'ask', needs), sec('waiting', t('bot.sec.waiting'), 'wait', waiting), sec('progress', t('bot.sec.progress'), 'run', progress),
    sec('planned', t('bot.sec.planned'), 'idle', planned), sec('recent', t('bot.sec.recent'), 'done', recent)];
  const overview = `${trigs ? `<div class="bh-trigs">${trigs}</div>` : ''}${band}
    ${sectionsHtml(secs)}${foot}`;
  return `<section class="bot-home" aria-labelledby="bh-name">${head}${tabsHtml(bot, overview, redrawBots, nextRun(bot, home.planned))}${askHtml(bot)}</section>`;
}

/** Ask <bot> at the foot of its home (T-0347): the side question's composer; the words go as the bot's own turn. */
function askHtml(bot: Bot) {
  const label = t('bot.ask', { name: bot.name });
  return `<div class="composer sq-c bh-ask" role="group" aria-label="${esc(label)}"><textarea class="field input" id="bh-ask" rows="1" data-draft="ask-${esc(bot.id)}" data-id="${esc(bot.id)}" placeholder="${esc(label)}" aria-label="${esc(label)}" spellcheck="false"></textarea>
    <button type="button" class="send" data-action="bot-ask" data-id="${esc(bot.id)}" aria-label="${esc(t('send'))}" data-tip="${esc(t('send'))}" disabled>${sym('s-up')}</button></div>`;
}

/** Sends what is typed under the bot's home; the answer comes in the Dispatcher's chat, which opens. Kept when it failed. */
/** Bots whose question is on its way: a redraw meanwhile draws a new box, so the guard is not on the box. */
const asking = new Set<string>();

export async function askBot(id: string) {
  const askBox = () => {
    const b = $('#bots-main').querySelector<HTMLTextAreaElement>('#bh-ask');
    return b?.dataset.id === id ? b : null;
  };
  const text = askBox()?.value.trim() ?? '';
  if (!text || asking.has(id)) return;
  asking.add(id);
  const r = await tryCall('bot:ask', id, text);
  asking.delete(id);
  if (!r.ok) { toast(r.error, true); return; }
  // Only what was asked goes: a question typed after it stays, in the box or kept for the bot.
  dropDraft(`ask-${id}`, text);
  const now = askBox();
  if (now) { autosize(now); askReady(now); }
  go({ view: 'chat' });
}

/** Enter in Ask <bot> sends; Shift+Enter is a new line. */
export function askKey(e: KeyboardEvent): boolean {
  const el = e.target as HTMLTextAreaElement;
  if (el.id !== 'bh-ask' || e.key !== 'Enter' || e.shiftKey || imeKey(e)) return false;
  e.preventDefault();
  void askBot(el.dataset.id!);
  return true;
}

/** A bot opened before the state has it (one just made), picked once it comes (T-0321). */
let wanted: string | null = null;

/**
 * The bot the Bots view shows: the one opened, else the first. Set before the sidebar and the view are drawn, so
 * both mark the same one (T-0321).
 */
export function syncBotSel() {
  const all = homes();
  if (wanted && all.some((x) => x.bot.id === wanted)) wanted = null;
  if (!wanted && all.length && !all.some((x) => x.bot.id === ui.botSel)) ui.botSel = all[0].bot.id;
}

/** What scrolls in the Bots view (the whole view in a narrow window, else its parts): kept over a redraw (T-0321). */
const SCROLLERS = ['.bots', '.bl-rows', '.bot-home', '.bt-tbl', '.bt-list', '.bc-out', '.bc-diff'];
/** The parts inside a tab: kept only while the same bot's same tab is drawn again, never handed to another's. */
const INNER = 3;
let lastHtml = '';
let lastOn = '';

/** What a tab read arriving draws: the view, while it is on screen (T-0323). */
const redrawBots = () => { if (ui.view === 'bots') renderBots(); };

/** The Bots view: the list beside the selected bot's home; with none, the empty view and New bot. */
export function renderBots() {
  const main = $('#bots-main');
  const all = homes();
  const add = (cls: string) => `<button type="button" class="btn ${cls}" data-action="bot-new">${t('bot.new')}</button>`;
  if (!all.length) {
    main.innerHTML = lastHtml = viewHead(t('nav.bots')) + emptyView('s-bot', t('bot.empty'), add('btn-primary'));
    return;
  }
  syncBotSel();
  const sel = all.find((x) => x.bot.id === ui.botSel) ?? all[0];
  const plus = `<button type="button" class="btn btn-icon btn-sm btn-ghost" data-action="bot-new" aria-label="${esc(t('bot.new'))}" data-tip="${esc(t('bot.new'))}">${sym('s-plus')}</button>`;
  // The sidebar lists every bot while its Bots section is open: the view's own list goes then, in a wide window, and
  // the hidden heading stands in for the list's (T-0342).
  const html = `<div class="bots${ui.botsFold ? '' : ' bl-side'}"><b class="bl-sr sr-only" role="heading" aria-level="1">${t('nav.bots')}</b><nav class="bot-list" aria-labelledby="bl-h"><div class="bl-h"><b id="bl-h" role="heading" aria-level="1">${t('nav.bots')}</b><small>${all.length}</small><span class="gap"></span>${plus}</div>
    <div class="bl-rows">${all.map((x) => botRow(x, x.bot.id === sel.bot.id)).join('')}${draftRows(S!.decisions).map((x) => draftRow(x, false)).join('')}</div></nav>${homeHtml(sel)}</div>`;
  // Nothing changed: nothing is written, so a selection, a scroll and what is typed stay as they are.
  if (html === lastHtml && main.firstElementChild) return;
  // Putting back what is typed (keepTyping) would cut a syllable being composed short: the draw waits for it (T-0607).
  if (holdWhileComposing(main, redrawBots, 'input, textarea')) return;
  const scrolled = SCROLLERS.map((q) => [...main.querySelectorAll<HTMLElement>(q)].map((el) => [el.scrollTop, el.scrollLeft] as const));
  const typed = keepTyping(main);
  const on = `${sel.bot.id}|${ui.botTab}`;
  const same = on === lastOn;
  lastOn = on;
  // The focused control keeps its focus through the rewrite (T-0323).
  keepFocus(main, () => {
    // Patched: the rows keep their elements, so the view's entrance does not play again and hover, tooltips and menus stay (F10).
    patchInto(main, (lastHtml = html));
    SCROLLERS.forEach((q, i) => main.querySelectorAll<HTMLElement>(q).forEach((el, j) => {
      const at = i < INNER || same ? scrolled[i][j] : undefined;
      if (at) { el.scrollTop = at[0]; el.scrollLeft = at[1]; }
    }));
  });
  typed();
}

/* ---------- the new-bot and settings dialog ---------- */

interface Dlg {
  id: string | null;
  template: BotTemplateId;
  /** The Builder tile (T-0315): a request for the bot builder instead of a template. */
  builder: boolean;
  request: string;
  /** Fix with builder (T-0315): the bot whose script the builder task changes; the dialog asks for the request alone. */
  fix: string | null;
  name: string;
  repo: string;
  job: string;
  permission: BotPermission;
  /** The model its tasks run on (T-0341); '' for the settings' Worker model. */
  model: string;
  /** Its precheck command (T-0345); '' for none. */
  precheck: string;
  telegram: boolean;
  triggers: (BotTrigger & { id?: string })[];
  sure: boolean;
  err: string;
  busy: boolean;
  /** The form as it was opened, or as a template filled it in (formOf): anything else in it is the user's. */
  fresh: string;
}
let dlg: Dlg | null = null;

/** What the user can change in the form. */
const formOf = (d: Omit<Dlg, 'fresh'>) => JSON.stringify([d.template, d.request, d.name, d.repo, d.job, d.permission, d.model, d.precheck, d.telegram, d.triggers]);
const untouched = (d: Dlg) => formOf(d) === d.fresh;

/** Forms closed and not made yet (T-0631): one for each way to a new bot and for each bot's Fix with builder. */
const drafts = new Kept<Dlg>(untouched);
const newKey = (way: NewBotWay) => `new:${way}`;
const keyOf = (d: Dlg) => (d.fix ? `fix:${d.fix}` : newKey(d.builder ? 'builder' : d.template === 'custom' ? 'custom' : 'template'));

/** The form kept for `key`, or a `fresh` one. The same object, so a save still running when it was closed ends in it. */
function formFor(key: string, fresh: Omit<Dlg, 'fresh'>): Dlg {
  const d = drafts.take(key) ?? { ...fresh, fresh: formOf(fresh) };
  // Fix with builder shows its bot as it is now.
  if (d.fix) { d.repo = fresh.repo; d.name = fresh.name; return d; }
  // Its repository was removed meanwhile.
  if (!repoNames().includes(d.repo) && d.repo !== fresh.repo) {
    d.repo = fresh.repo;
    d.triggers = d.triggers.map((x) => ({ ...x, trigger: withRepo(x.trigger, fresh.repo) }));
  }
  return d;
}

/** A save that ended after its form was closed: made, there is nothing left to keep; not made, a toast says why. */
function endedClosed(d: Dlg, error: string | null) {
  const kept = !d.id && drafts.peek(keyOf(d)) === d;
  d.busy = false;
  if (error !== null) { d.err = error; toast(error, true); } else if (kept) drafts.drop(keyOf(d));
}

const repoNames = () => S!.repos.map((r) => r.name);

/**
 * The New bot menu (T-0343) of the sidebar's and the view's + and of the empty Bots: a template, a bot from nothing,
 * or a request to the bot builder, each the dialog in that way.
 */
export function newBotMenu(btn: HTMLElement) {
  if (pop.owner === btn) { closePop(); return; }
  const items: Opt[] = [
    { value: 'template', label: t('bot.template'), icon: 's-box', sub: String(TEMPLATE_TILES.length) },
    { value: 'custom', label: t('bot.tpl.custom'), icon: 's-plus' },
    { value: 'builder', label: t('bot.tpl.builder'), icon: 's-sparkle' },
  ];
  openPop(btn, items, '', (v) => openBotDialog(null, v as NewBotWay), 180);
}

/**
 * A trigger chip's menu (T-0343): when it runs next, On and Run now. Its settings are not changed here (T-0421).
 */
export function trigMenu(btn: HTMLElement) {
  if (pop.owner === btn) { closePop(); return; }
  const a = S!.automations.find((x) => x.id === btn.dataset.id);
  const bot = a && S!.bots.find((b) => b.id === a.botId);
  if (!a || !bot) return;
  const next = trigNext(a, bot);
  const items: Opt[] = [
    { value: 'on', label: t('auto.on'), icon: 's-play' },
    { value: 'run', label: t('bot.runNow'), icon: 's-play' },
  ];
  openPop(btn, items, a.enabled ? 'on' : '', (v) => {
    const now = S!.automations.find((x) => x.id === a.id);
    if (!now) return;
    if (v === 'on') void call('auto:toggle', now.id, !now.enabled);
    else if (v === 'run') void tryCall('bot:rerun', bot.id, now.id).then((r) => toast(r.ok ? t('bot.ran', { name: bot.name }) : r.error, !r.ok));
  }, 180);
  pop.el?.insertAdjacentHTML('afterbegin', `${menuHead(t('bot.runs.next'), esc(next ? runWords(next) : '—'))}${MENU_SEP}`);
  if (pop.el) placePop(pop.el, btn, 180);
}

/** Opens the dialog: a new bot (`way`: the first template, a bot from nothing, or the builder; the selected repository or the first) or the bot `id` to change. */
export function openBotDialog(id: string | null, way: NewBotWay = 'template') {
  if (dlgOpen()) return;
  const b = id ? S!.bots.find((x) => x.id === id) : null;
  if (b) {
    const form = {
      id: b.id, template: b.template, builder: false, request: '', fix: null, name: b.name, repo: b.repo, job: b.job, permission: b.permission, model: b.model ?? '', precheck: b.precheck ?? '', telegram: b.telegram, sure: false, err: '', busy: false,
      triggers: botAutos(b, S!.automations).map((a) => ({ id: a.id, trigger: a.trigger, prompt: a.prompt, maxPerDay: a.maxPerDay ?? null })),
    };
    dlg = { ...form, fresh: formOf(form) };
  } else {
    const repo = (ui.repoSel && repoNames().includes(ui.repoSel) ? ui.repoSel : repoNames()[0]) ?? '';
    const tpl = way === 'template' ? BOT_TEMPLATES.ciWatch : null;
    dlg = formFor(newKey(way), {
      id: null, template: tpl ? 'ciWatch' : 'custom', builder: way === 'builder', request: '', fix: null, name: tpl ? freeBotName(tpl.name, S!.bots) : '', repo, job: tpl?.job ?? '',
      permission: tpl?.permission ?? 'auto', model: '', precheck: '', telegram: S!.telegram?.status === 'connected', triggers: tpl ? templateTriggers('ciWatch', repo) : [], sure: false, err: '', busy: false,
    });
  }
  showDialog(b ? '#bd-job' : way === 'builder' ? '#bd-req' : '#bd-name');
}

/** Fix with builder (T-0315): the builder dialog for the bot `id`, its repository fixed; the task gets the bot's version and failures. */
export function openBuilderFor(id: string) {
  if (dlgOpen()) return;
  const b = S!.bots.find((x) => x.id === id);
  if (!b) return;
  dlg = formFor(`fix:${b.id}`, { id: null, template: b.template, builder: true, request: '', fix: b.id, name: b.name, repo: b.repo, job: b.job, permission: b.permission, model: b.model ?? '', precheck: b.precheck ?? '', telegram: b.telegram, triggers: [], sure: false, err: '', busy: false });
  showDialog('#bd-req');
}

function showDialog(focus: string) {
  if (!dlg || !openDlg({ key: 'bot', html: botDlgHtml(dlg), focus, close: closeBotDialog })) return;
  const root = $('#dlg');
  syncSegs(root);
  // The first time, the command line comes in where it goes, so what is typed and the focus stay as they are.
  if (!launch) void tryCall<NonNullable<typeof launch>>('bot:cli').then((r) => {
    if (!r.ok) return;
    launch = r.v;
    const from = root.querySelector('.bd-from');
    if (from && !from.querySelector('#bd-cli')) from.insertAdjacentHTML('afterbegin', cliHtml(typedName()));
  });
}

/** Closes it. What was typed for a new bot is kept for the next time, but for Cancel and a bot made (`keep` false). */
export function closeBotDialog(keep = true) {
  if (!dlgOpen('bot')) return;
  closePop();
  readFields();
  if (keep && dlg && !dlg.id) drafts.put(keyOf(dlg), dlg);
  dlg = null;
  closeDlg('bot');
}

/** A click outside closes the dialog only while nothing is typed in it: it is easily made by accident. */
export function botDlgOutside() {
  readFields();
  if (!dlg || untouched(dlg)) closeBotDialog();
}

/** What is typed in the dialog goes into its state before it is drawn again. */
function readFields() {
  if (!dlg) return;
  const v = (id: string) => (document.getElementById(id) as HTMLInputElement | null);
  if (v('bd-name')) dlg.name = v('bd-name')!.value;
  if (v('bd-job')) dlg.job = v('bd-job')!.value;
  if (v('bd-req')) dlg.request = v('bd-req')!.value;
  if (v('bd-pre')) dlg.precheck = v('bd-pre')!.value;
  if (v('bd-perm')) dlg.permission = BOT_PERMISSIONS.find((x) => x === v('bd-perm')!.value) ?? 'auto';
  if (v('bd-tg')) dlg.telegram = v('bd-tg')!.checked;
}

function trigChip(x: BotTrigger, i: number) {
  const label = triggerLabel(x);
  return `<span class="achip bd-trig${isEventKind(x.trigger.kind) ? ' ev' : ''}">${sym(TRIG_ICON[x.trigger.kind === 'daily' && x.trigger.weekdays ? 'weekdays' : x.trigger.kind as TriggerChoice])}<span>${esc(label)}</span><button type="button" class="btn btn-icon btn-mark btn-ghost achip-x" data-action="bot-trig-x" data-v="${i}" aria-label="${esc(`${t('bot.removeTrigger')}: ${label}`)}" data-tip="${esc(t('bot.removeTrigger'))}">${sym('s-x')}</button></span>`;
}

const removeCls = (sure: boolean) => `btn btn-danger ${sureCls(sure)}`;

/** Drawn again in place (a template, a trigger, an error): the form stays where it was scrolled to. */
function renderBotDialog() {
  if (!dlg || !dlgOpen('bot')) return;
  const root = $('#dlg');
  const top = root.querySelector('.bot-dlg .pp-bd')?.scrollTop ?? 0;
  drawDlg('bot', botDlgHtml(dlg));
  syncSegs(root);
  if (top) root.querySelector('.bot-dlg .pp-bd')!.scrollTop = top;
}

function botDlgHtml(d: Dlg) {
  const isNew = !d.id;
  // The templates alone (T-0343): Custom and Builder are ways in of their own, from the New bot menu.
  const tpls = isNew && !d.fix && !d.builder && d.template !== 'custom' ? `<span class="bd-l" id="bd-tpl-l">${t('bot.template')}</span><div class="bd-tpls" role="radiogroup" aria-labelledby="bd-tpl-l">${TEMPLATE_TILES.map((id) =>
    `<button type="button" role="radio" class="bd-tpl" data-action="bot-tpl" data-v="${id}" aria-checked="${d.template === id}">${sym(TPL_ICON[id])}<span>${t(`bot.tpl.${id}` as Key)}</span></button>`).join('')}</div>` : '';
  const name = isNew ? `<label class="bd-l" for="bd-name">${t('bot.name')}</label><input class="inp" id="bd-name" value="${esc(d.name)}" spellcheck="false" autocomplete="off" maxlength="40">` : '';
  const repo = d.fix ? `<span class="bd-l">${t('bot.repo')}</span><span class="bd-v">${esc(d.repo)}</span>` : `<span class="bd-l">${t('bot.repo')}</span><span class="bd-v">${ddTrigger(`${sym('e-repo')}<span>${esc(d.repo || '–')}</span>`, t('bot.repo'), { place: 'row', attrs: ' data-action="bot-repo"' })}</span>`;
  const job = `<label class="bd-l" for="bd-job">${t('bot.job')}</label><textarea class="inp" id="bd-job" rows="4">${esc(d.job)}</textarea>`;
  const request = `<label class="bd-l" for="bd-req">${t('bot.request')}</label><textarea class="inp" id="bd-req" rows="6">${esc(d.request)}</textarea>`;
  const add = `<button type="button" class="btn btn-icon btn-sm" data-action="bot-trig-add" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(t('bot.addTrigger'))}" data-tip="${esc(t('bot.addTrigger'))}">${sym('s-plus')}</button>`;
  const trigs = `<span class="bd-l">${t('bot.triggers')}</span><div class="bd-trigs">${d.triggers.map(trigChip).join('')}${add}</div>`;
  // T-0345: a command run before each scheduled or event run; one that fails skips the run.
  const pre = `<label class="bd-l" for="bd-pre">${t('bot.precheck')}</label><input class="inp mono" id="bd-pre" value="${esc(d.precheck)}" spellcheck="false" autocomplete="off" maxlength="${PRECHECK_MAX}">`;
  const perm = `<span class="bd-l">${t('bot.permission')}</span><span class="bd-v">${segc('bd-perm', d.permission, BOT_PERMISSIONS.map((value) => ({ value, label: t(`bot.perm.${value}`) })), t('bot.permission'))}</span>`;
  const model = `<span class="bd-l">${t('bot.model')}</span><span class="bd-v">${ddTrigger(`${sym('s-cpu')}<span>${esc(d.model ? modelLabel(d.model) : t('bot.model.default'))}</span>`, t('bot.model'), { place: 'row', attrs: ' data-action="bot-model"' })}</span>`;
  // Run from (T-0347): the command line that runs it from a terminal, and the phone (`/bot <name>`, its results there too).
  const tg = `<span class="bd-l">${t('bot.runFrom')}</span><span class="bd-v bd-from">${cliHtml(d.name)}<label class="bd-l" for="bd-tg">${t('bot.telegram')}</label>${switchHtml(!!d.telegram, ' id="bd-tg"')}</span>`;
  const err = d.err ? `${errLine(esc(d.err), 'bd-err')}` : '';
  const remove = isNew ? '' : `<button type="button" class="${removeCls(!!d.sure)}" data-action="bot-remove">${t(d.sure ? 'bot.removeSure' : 'bot.remove')}</button>`;
  return `<div class="dlg-back" data-action="bot-dlg-out"></div>
  <div class="dlg bot-dlg" role="dialog" aria-modal="true" aria-labelledby="bdlg-t">
    ${dlgHead({ id: 'bdlg-t', title: d.fix ? `${d.name} · ${t('bot.fix')}` : isNew ? t('bot.new') : d.name, lead: tile(d.fix ? 's-sparkle' : 's-bot', 'acc'), close: 'bot-dlg-close' })}
    <div class="pp-bd"><div class="bd-form">${tpls}${d.builder ? `${repo}${request}` : `${name}${repo}${job}${trigs}${pre}${perm}${model}${tg}`}</div>${err}</div>
    <footer class="pp-ft dlg-btns">${remove}<span class="gap"></span><button type="button" class="btn" data-action="bot-dlg-cancel">${t('cancel')}</button><button type="button" class="btn btn-primary" data-action="bot-save"${d.busy ? ' disabled' : ''}>${t(d.fix ? 'send' : isNew ? 'bot.create' : 'save')}</button></footer>
  </div>`;
}

/** How this app is started from a terminal (main/botCli.ts), read once. */
let launch: { launch: string[]; platform: string } | null = null;

/** The name as it is saved (shared/bots.ts cleanBotName): "My Bot" runs as my-bot. */
const cliLine = (name: string) => (launch ? botRunCommand(launch.launch, cleanBotName(name), launch.platform) : '');

/** The command line in Run from, its start cut off rather than the bot's name at its end; empty until it is read. */
function cliHtml(name: string) {
  const line = cliLine(name);
  if (!line) return '';
  return `<code class="bd-cli" id="bd-cli" data-tip="${esc(line)}"><bdi>${esc(line)}</bdi></code>${copyBtnHtml('bot-cli-copy', '', t('bot.copyCli'), 'btn btn-icon btn-sm btn-ghost')}`;
}

/** The name typed for a new bot goes into its command line at once. */
export function botNameTyped(name: string) {
  const code = $('#dlg').querySelector<HTMLElement>('#bd-cli');
  if (!code) return;
  const line = cliLine(name);
  code.querySelector('bdi')!.textContent = line;
  code.dataset.tip = line;
}

/** The bot's name as the dialog has it now: typed for a new bot, else its own. */
const typedName = () => $('#dlg').querySelector<HTMLInputElement>('#bd-name')?.value ?? dlg?.name ?? '';

/** Copies Run from's command line for the name in the dialog now. */
export function copyBotCli(btn: HTMLElement) {
  void copyText(btn, cliLine(typedName()), $('#dlg').querySelector<HTMLElement>('#bd-cli'));
}

const TPL_ICON: Record<Exclude<BotTemplateId, 'custom'>, string> = {
  ciWatch: 'e-ci', prReview: 's-pr', release: 's-merge', issueTriage: 's-box', deps: 's-refresh', security: 's-lock', docs: 's-doc', stalePrs: 'e-clock', digest: 'e-bubble',
};

/** Draws the dialog again with what was typed, the focus back on the control that had it. */
function redraw(focus?: string) {
  readFields();
  renderBotDialog();
  if (focus) $('#dlg').querySelector<HTMLElement>(focus)?.focus();
}

/** A template fills in the job, the name, the triggers and the permission; what the user typed over them stays. */
export function pickBotTemplate(id: string | undefined) {
  if (!dlg || !id || dlg.builder) return;
  readFields();
  if (!(TEMPLATE_IDS as readonly string[]).includes(id)) return;
  const prev = dlg.template === 'custom' ? null : BOT_TEMPLATES[dlg.template];
  const next = id === 'custom' ? null : BOT_TEMPLATES[id as Exclude<BotTemplateId, 'custom'>];
  const others = S!.bots;
  const clean = untouched(dlg);
  if (!dlg.job.trim() || dlg.job === prev?.job) dlg.job = next?.job ?? '';
  if (!dlg.name.trim() || (prev && dlg.name === freeBotName(prev.name, others))) dlg.name = next ? freeBotName(next.name, others) : '';
  dlg.permission = next?.permission ?? 'auto';
  dlg.triggers = templateTriggers(id as BotTemplateId, dlg.repo);
  dlg.template = id as BotTemplateId;
  if (clean) dlg.fresh = formOf(dlg);
  dlg.err = '';
  renderBotDialog();
  $('#dlg').querySelector<HTMLElement>(`.bd-tpl[data-v="${id}"]`)?.focus();
}

export function pickBotRepo(btn: HTMLElement) {
  if (!dlg) return;
  if (pop.owner === btn) { closePop(); return; }
  readFields();
  openPop(btn, repoNames().map((r) => ({ value: r, label: r })), dlg.repo, (v) => {
    if (!dlg) return;
    dlg.repo = v;
    dlg.triggers = dlg.triggers.map((x) => ({ ...x, trigger: withRepo(x.trigger, v) }));
    redraw('[data-action="bot-repo"]');
  }, 200);
}

/** The Model row (T-0341): Default (the settings' Worker model), then the accounts' models. */
export function pickBotModel(btn: HTMLElement) {
  if (!dlg) return;
  if (pop.owner === btn) { closePop(); return; }
  readFields();
  const open = () => {
    if (!dlg) return;
    const opts: Opt[] = [{ value: '', label: t('bot.model.default'), sub: modelLabel(S!.settings.workerModel) }, ...modelOpts(dlg.model)];
    openPop(btn, opts, dlg.model, (v) => {
      if (!dlg) return;
      dlg.model = v;
      redraw('[data-action="bot-model"]');
    }, 200);
  };
  // The list is read once a session; until then the menu offers the usual models.
  if (!ui.models.models.length) {
    void call<ModelList>('models:list', 'cached').then((r) => {
      if (!r?.models.length || ui.models.models.length) return;
      ui.models = r;
      // A menu still open on the usual models shows the read list instead.
      if (pop.owner === btn) { closePop(); open(); }
    });
  }
  open();
}

export function addBotTrigger(btn: HTMLElement) {
  if (!dlg) return;
  if (pop.owner === btn) { closePop(); return; }
  readFields();
  const opts: Opt[] = [...SCHEDULE_CHOICES, ...EVENT_CHOICES].map((v) => ({ value: v, label: t(`auto.c.${v}`), icon: TRIG_ICON[v], group: isEventKind(v) ? t('auto.event') : t('auto.schedule') }));
  openPop(btn, opts, '', (v) => {
    if (!dlg) return;
    dlg.triggers.push(defaultTrigger(v as TriggerChoice, dlg.repo));
    redraw('[data-action="bot-trig-add"]');
  }, 200);
}

export function dropBotTrigger(i: number) {
  if (!dlg || !(i >= 0 && i < dlg.triggers.length)) return;
  readFields();
  dlg.triggers.splice(i, 1);
  renderBotDialog();
  $('#dlg').querySelector<HTMLElement>('.achip-x, [data-action="bot-trig-add"]')?.focus();
}

export async function saveBot() {
  const d = dlg;
  if (!d || d.busy) return;
  readFields();
  if (d.builder) return buildFromDialog(d);
  d.busy = true;
  const input = { name: d.name, repo: d.repo, job: d.job, permission: d.permission, model: d.model || null, precheck: d.precheck, telegram: d.telegram, template: d.template, triggers: d.triggers };
  const r = d.id ? await tryCall<Bot>('bot:update', d.id, input) : await tryCall<Bot>('bot:add', input);
  if (dlg !== d) { endedClosed(d, r.ok ? null : r.error); return; }
  d.busy = false;
  if (!r.ok || !r.v) {
    // Also what was typed while it was being saved.
    readFields();
    d.err = r.ok ? '' : r.error;
    renderBotDialog();
    $('#dlg').querySelector<HTMLElement>(d.id ? '#bd-job' : '#bd-name')?.focus();
    return;
  }
  const made = r.v;
  closeBotDialog(false);
  openBot(made.id);
}

/** The Builder tile's Create: a builder task with the request, then its Worker. */
async function buildFromDialog(d: Dlg) {
  if (!d.request.trim()) {
    d.err = t('bot.err.request');
    renderBotDialog();
    $('#dlg').querySelector<HTMLElement>('#bd-req')?.focus();
    return;
  }
  d.busy = true;
  renderBotDialog();
  const r = await tryCall<{ id: string; worker: string | null }>('bot:build', d.request, d.repo, d.fix);
  if (dlg !== d) { endedClosed(d, r.ok ? null : r.error); return; }
  d.busy = false;
  if (!r.ok || !r.v) {
    readFields();
    d.err = r.ok ? '' : r.error;
    renderBotDialog();
    return;
  }
  const w = r.v.worker;
  closeBotDialog(false);
  if (w) go({ view: 'worker', wSel: w, wOpen: true });
  else go({ view: 'chat' });
}

/** Remove asks once more on the same button; the second press removes the bot and its triggers. */
export async function removeBot() {
  const d = dlg;
  if (!d?.id) return;
  if (!d.sure) {
    readFields();
    d.sure = true;
    armSure('bot-remove', () => dlg === d && !!d.sure, () => {
      // Only the button: the form may have been typed in since, and a syllable may be half-composed there.
      d.sure = false;
      const btn = $('#dlg').querySelector<HTMLElement>('[data-action="bot-remove"]');
      if (btn) { btn.className = removeCls(false); btn.textContent = t('bot.remove'); }
    });
    renderBotDialog();
    $('#dlg').querySelector<HTMLElement>('[data-action="bot-remove"]')?.focus();
    return;
  }
  settleSure('bot-remove');
  const r = await tryCall('bot:remove', d.id);
  if (dlg !== d) { if (!r.ok) toast(r.error, true); return; }
  if (!r.ok) { readFields(); d.err = r.error; d.sure = false; renderBotDialog(); return; }
  closeBotDialog(false);
}

export async function runBot(id: string) {
  const b = S!.bots.find((x) => x.id === id);
  if (b && cannotRun(b)) return;
  const r = await tryCall('bot:run', id);
  if (r.ok) { if (b) toast(t('bot.ran', { name: b.name })); } else toast(r.error, true);
}
