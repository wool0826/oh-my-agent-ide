// Bots (T-0317): the Bots view (the bot list and the selected bot's Bot Home), the sidebar's Bots section and the
// dialog that makes a bot from a template or changes one. What goes in each section is shared/bots.ts botHome.

import { BOT_TEMPLATES, TEMPLATE_IDS, botAutos, botCounts, botHome, botMemoryFile, botState, freeBotName, templateTriggers, withRepo, defaultTrigger, type BotHome, type BotState, type BotTrigger } from '../../shared/bots';
import { EVENT_CHOICES, SCHEDULE_CHOICES, isEventKind, type TriggerChoice } from '../../shared/automations';
import { askLine } from '../../shared/workerState';
import type { Bot, BotPermission, BotTemplateId, Task } from '../../shared/types';
import type { Key } from '../../shared/i18n';
import { $, esc, ic, modelLabel, prNum, S, sym, t, taskLabel, toast, tryCall, ui } from './core';
import { autoChip, runWords, triggerLabel, TRIG_ICON } from './chat';
import { closePop, openPop, pop, type Opt } from './controls';
import { dlgHead, tile } from './popup';
import { layerClose, layerOpen } from './layer';
import { segc, syncSegs } from './settings';
import { go } from './history';
import { keepTyping, tabsHtml } from './botTabs';
import { stateMark } from '../../shared/botRuns';

const STATE_KIND: Record<BotState, string> = { paused: 'idle', approval: 'ask', error: 'err', needs: 'ask', working: 'run', waiting: 'wait', idle: 'idle' };

/** Each bot with what its home holds now. */
function homes(): { bot: Bot; home: BotHome; state: BotState }[] {
  const s = S!;
  const now = new Date();
  return (s.bots ?? []).map((bot) => {
    const home = botHome(bot, s.tasks, s.decisions, s.automations, now);
    return { bot, home, state: botState(bot, home) };
  });
}

const dot = (st: BotState) => `<span class="bdot k-${STATE_KIND[st]}${st === 'paused' ? ' off' : ''}" aria-hidden="true"></span>`;
const needsBadge = (n: number) => (n ? `<span class="badge ask" aria-label="${esc(t('bot.needsN', { n }))}">${n}</span>` : '');

/** A lock while the bot's script changed since approval, an alert while it fails (T-0315). */
function stateIcon(st: BotState) {
  const m = stateMark(st);
  if (!m) return '';
  const label = esc(t(`bot.st.${st}` as Key));
  return `<span class="bmark ${m === 'lock' ? 'warn' : 'bad'}" role="img" aria-label="${label}" data-tip="${label}">${sym(m === 'lock' ? 's-lock' : 's-alert')}</span>`;
}

/** A bot's row, in the sidebar and in the view's list: its dot, name, repository and state, a mark when its script is in trouble, and how many wait for the user. */
function botRow(x: { bot: Bot; home: BotHome; state: BotState }, sel: boolean) {
  const small = `${x.bot.repo} · ${t(`bot.st.${x.state}` as Key)}`;
  return `<div tabindex="0" role="button" class="row bot-row${sel ? ' sel' : ''}"${sel ? ' aria-current="true"' : ''} data-action="bot-open" data-id="${esc(x.bot.id)}">${dot(x.state)}<span class="t"><b>${esc(x.bot.name)}</b><small>${esc(small)}</small></span>${stateIcon(x.state)}${needsBadge(x.home.needs.length)}</div>`;
}

/** The sidebar's Bots section; none until a bot is made. */
export function botsSideHtml() {
  const all = homes();
  if (!all.length) return '';
  const on = ui.view === 'bots';
  return `<section class="side-sec" id="side-sec-bots"><h4 aria-level="3">${t('nav.bots')}</h4>${all.map((x) => botRow(x, on && x.bot.id === ui.botSel)).join('')}</section>`;
}

/** Shows a bot's home: from the sidebar, a toast, or the list. */
export function openBot(id: string) {
  ui.botSel = id;
  if (ui.view !== 'bots') go({ view: 'bots' });
  else renderBots();
}

const iconBtn = (action: string, icon: string, label: string, attrs = '') =>
  `<button type="button" class="btn btn-icon" data-action="${action}" aria-label="${esc(label)}" data-tip="${esc(label)}"${attrs}>${sym(icon)}</button>`;

/** A task's row in a section of Bot Home: opens its Worker, or its waiting card when it has none yet. */
function taskRow(x: Task, kind: string, small: string) {
  const open = x.workerId ? `data-action="open-worker" data-id="${esc(x.workerId)}"` : `data-action="open-queued" data-id="${esc(x.id)}"`;
  return `<div tabindex="0" role="button" class="row" ${open}>${ic(kind)}<span class="t"><b>${esc(x.title)}</b><small>${esc(small)}</small></span></div>`;
}

/** Why a task of the bot waits: a slot, a merge, or its open PR's checks and review. */
function waitWhy(x: Task) {
  if (x.status === 'queued') return t('bot.wait.slot');
  if (x.status === 'blocked') return t('bot.wait.merge');
  const ci = x.prChecks?.ci;
  const what = t(ci === 'failing' ? 'bot.wait.ciFail' : ci === 'pending' ? 'bot.wait.ciRun' : 'bot.wait.review');
  return x.prUrl ? `PR #${prNum(x.prUrl)} · ${what}` : what;
}

function section(id: string, title: string, kind: string, rows: string[]) {
  return `<section class="bh-sec" data-sec="${id}" aria-labelledby="bh-sec-${id}"><h3 id="bh-sec-${id}">${ic(kind)}<span>${esc(title)}</span><small>${rows.length}</small></h3>${rows.length ? `<div class="bh-rows">${rows.join('')}</div>` : `<div class="bh-none">${t('none')}</div>`}</section>`;
}

function homeHtml(x: { bot: Bot; home: BotHome; state: BotState }) {
  const s = S!;
  const { bot, home } = x;
  const autos = botAutos(bot, s.automations);
  const sub = [bot.repo, modelLabel(s.settings.dispatcherModel), t(`bot.perm.${bot.permission}` as Key)].join(' · ');
  const pause = bot.paused ? iconBtn('bot-pause', 's-play', t('bot.resume'), ` data-id="${esc(bot.id)}" data-v="0"`) : iconBtn('bot-pause', 'e-pause', t('bot.pause'), ` data-id="${esc(bot.id)}" data-v="1"`);
  const head = `<header class="bh-head"><span class="bh-ico">${sym('s-bot')}</span><span class="bh-t"><b id="bh-name" role="heading" aria-level="2">${esc(bot.name)}</b><small>${esc(sub)}</small></span>
    <span class="pill bh-st" data-st="${x.state}">${dot(x.state)}${t(`bot.st.${x.state}` as Key)}</span><span class="gap"></span>
    ${iconBtn('bot-run', 's-bolt', t('bot.runNow'), ` data-id="${esc(bot.id)}"${autos.length || bot.watch ? '' : ' disabled'}`)}${pause}${iconBtn('bot-edit', 's-gear', t('bot.settings'), ` data-id="${esc(bot.id)}"`)}</header>`;
  const trigs = autos.length
    ? autos.map((a) => `<button type="button" class="bh-trig${a.enabled ? '' : ' off'}" data-action="bot-auto" data-id="${esc(a.id)}" data-tip="${esc(a.prompt)}">${autoChip(a)}</button>`).join('')
    : `<span class="bh-none">${t('bot.noTriggers')}</span>`;
  const needs = home.needs.map((r) => r.decision
    ? `<div tabindex="0" role="button" class="row" data-action="goto-decision" data-id="${esc(r.decision.id)}">${ic('ask')}<span class="t"><b>${esc(askLine(r.decision))}</b><small>${esc([r.task.title, r.task.workerId].filter(Boolean).join(' · '))}</small></span></div>`
    : taskRow(r.task, 'ask', `${r.task.workerId ?? ''} · ${taskLabel(r.task)}`));
  const waiting = home.waiting.map((x2) => taskRow(x2, x2.status === 'pr_open' ? 'pr' : 'wait', waitWhy(x2)));
  const progress = home.progress.map((x2) => taskRow(x2, 'run', [x2.workerId, taskLabel(x2)].filter(Boolean).join(' · ')));
  const planned = home.planned.map((r) => `<div tabindex="0" role="button" class="row" data-action="bot-auto" data-id="${esc(r.auto.id)}">${sym(TRIG_ICON[r.auto.trigger.kind === 'daily' && r.auto.trigger.weekdays ? 'weekdays' : r.auto.trigger.kind as TriggerChoice], 'bh-clock')}<span class="t"><b>${esc(runWords(r.at))}</b><small>${esc(triggerLabel(r.auto))}</small></span></div>`);
  const c = botCounts(bot, s.tasks);
  const file = botMemoryFile(bot.name);
  const foot = `<footer class="bh-foot"><a tabindex="0" role="link" class="bh-mem" data-action="bot-memory" data-id="${esc(file)}" data-tip="${esc(t('bot.openMemory'))}">${sym('e-memory')}<span>${esc(file)}</span></a><span class="gap"></span>
    <span class="bh-n">${esc([t('bot.done', { n: c.done }), t('bot.failed', { n: c.failed }), t('bot.tasks', { n: c.total })].join(' · '))}</span></footer>`;
  const overview = `<div class="bh-trigs">${trigs}</div>
    <div class="bh-secs">${section('needs', t('ins.decisions'), 'ask', needs)}${section('waiting', t('bot.sec.waiting'), 'wait', waiting)}${section('progress', t('bot.sec.progress'), 'run', progress)}${section('planned', t('bot.sec.planned'), 'idle', planned)}</div>${foot}`;
  return `<section class="bot-home" aria-labelledby="bh-name">${head}${tabsHtml(bot, overview, renderBots)}</section>`;
}

/** The Bots view: the list beside the selected bot's home; with none, the empty view and New bot. */
export function renderBots() {
  const main = $('#bots-main');
  const all = homes();
  const add = (cls: string) => `<button type="button" class="btn ${cls}" data-action="bot-new">${t('bot.new')}</button>`;
  if (!all.length) {
    main.innerHTML = `<div class="vhead"><b role="heading" aria-level="1">${t('nav.bots')}</b></div><div class="empty-view">${sym('s-bot')}<b>${t('bot.empty')}</b>${add('btn-primary')}</div>`;
    return;
  }
  if (!all.some((x) => x.bot.id === ui.botSel)) ui.botSel = all[0].bot.id;
  const sel = all.find((x) => x.bot.id === ui.botSel)!;
  const plus = `<button type="button" class="btn btn-icon btn-sm btn-ghost" data-action="bot-new" aria-label="${esc(t('bot.new'))}" data-tip="${esc(t('bot.new'))}">${sym('s-plus')}</button>`;
  // Bot Home keeps where it was scrolled to, and what is typed in a secret's field.
  const top = main.querySelector('.bot-home')?.scrollTop ?? 0;
  const typed = keepTyping(main);
  main.innerHTML = `<div class="bots"><nav class="bot-list" aria-labelledby="bl-h"><div class="bl-h"><b id="bl-h" role="heading" aria-level="1">${t('nav.bots')}</b><small>${all.length}</small><span class="gap"></span>${plus}</div>
    <div class="bl-rows">${all.map((x) => botRow(x, x.bot.id === sel.bot.id)).join('')}</div></nav>${homeHtml(sel)}</div>`;
  const home = main.querySelector('.bot-home');
  if (home && top) home.scrollTop = top;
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
  telegram: boolean;
  triggers: (BotTrigger & { id?: string })[];
  sure: boolean;
  err: string;
  busy: boolean;
}
let dlg: Dlg | null = null;

/** Read from the layer itself, as the other dialogs on #dlg are. */
export function botDlgOpen() {
  const root = $('#dlg');
  return !root.hidden && root.dataset.key === 'bot';
}

const repoNames = () => S!.repos.map((r) => r.name);

/** Opens the dialog: a new bot (the first template, the selected repository or the first) or the bot `id` to change. */
export function openBotDialog(id: string | null) {
  const root = $('#dlg');
  if (!root.hidden) return;
  const b = id ? S!.bots.find((x) => x.id === id) : null;
  if (b) {
    dlg = {
      id: b.id, template: b.template, builder: false, request: '', fix: null, name: b.name, repo: b.repo, job: b.job, permission: b.permission, telegram: b.telegram, sure: false, err: '', busy: false,
      triggers: botAutos(b, S!.automations).map((a) => ({ id: a.id, trigger: a.trigger, prompt: a.prompt, maxPerDay: a.maxPerDay ?? null })),
    };
  } else {
    const repo = (ui.repoSel && repoNames().includes(ui.repoSel) ? ui.repoSel : repoNames()[0]) ?? '';
    const tpl = BOT_TEMPLATES.ciWatch;
    dlg = { id: null, template: 'ciWatch', builder: false, request: '', fix: null, name: freeBotName(tpl.name, S!.bots), repo, job: tpl.job, permission: tpl.permission, telegram: true, triggers: templateTriggers('ciWatch', repo), sure: false, err: '', busy: false };
  }
  showDialog(b ? '#bd-job' : '#bd-name');
}

/** Fix with builder (T-0315): the builder dialog for the bot `id`, its repository fixed; the task gets the bot's version and failures. */
export function openBuilderFor(id: string) {
  if (!$('#dlg').hidden) return;
  const b = S!.bots.find((x) => x.id === id);
  if (!b) return;
  dlg = { id: null, template: b.template, builder: true, request: '', fix: b.id, name: b.name, repo: b.repo, job: b.job, permission: b.permission, telegram: b.telegram, triggers: [], sure: false, err: '', busy: false };
  showDialog('#bd-req');
}

function showDialog(focus: string) {
  const root = $('#dlg');
  layerClose('bot', false);
  layerOpen('bot');
  root.dataset.key = 'bot';
  root.classList.add('opening');
  root.hidden = false;
  renderBotDialog();
  root.querySelector<HTMLElement>(focus)?.focus();
}

export function closeBotDialog() {
  if (!botDlgOpen()) return;
  closePop();
  dlg = null;
  const root = $('#dlg');
  root.hidden = true;
  root.innerHTML = '';
  root.dataset.key = '';
  layerClose('bot');
}

/** What is typed in the dialog goes into its state before it is drawn again. */
function readFields() {
  if (!dlg) return;
  const v = (id: string) => (document.getElementById(id) as HTMLInputElement | null);
  if (v('bd-name')) dlg.name = v('bd-name')!.value;
  if (v('bd-job')) dlg.job = v('bd-job')!.value;
  if (v('bd-req')) dlg.request = v('bd-req')!.value;
  if (v('bd-perm')) dlg.permission = v('bd-perm')!.value === 'plan' ? 'plan' : 'auto';
  if (v('bd-tg')) dlg.telegram = v('bd-tg')!.checked;
}

function trigChip(x: BotTrigger, i: number) {
  const label = triggerLabel(x);
  return `<span class="achip bd-trig${isEventKind(x.trigger.kind) ? ' ev' : ''}">${sym(TRIG_ICON[x.trigger.kind === 'daily' && x.trigger.weekdays ? 'weekdays' : x.trigger.kind as TriggerChoice])}<span>${esc(label)}</span><button type="button" class="achip-x" data-action="bot-trig-x" data-v="${i}" aria-label="${esc(`${t('bot.removeTrigger')}: ${label}`)}" data-tip="${esc(t('bot.removeTrigger'))}">${sym('s-x')}</button></span>`;
}

export function renderBotDialog() {
  const root = $('#dlg');
  const d = dlg;
  if (!d || !botDlgOpen()) return;
  const isNew = !d.id;
  const tpls = isNew && !d.fix ? `<span class="bd-l" id="bd-tpl-l">${t('bot.template')}</span><div class="bd-tpls" role="radiogroup" aria-labelledby="bd-tpl-l">${TEMPLATE_IDS.map((id) =>
    `<button type="button" role="radio" class="bd-tpl" data-action="bot-tpl" data-v="${id}" aria-checked="${!d.builder && d.template === id}">${sym(id === 'custom' ? 's-plus' : TPL_ICON[id])}<span>${t(`bot.tpl.${id}` as Key)}</span></button>`).join('')}<button type="button" role="radio" class="bd-tpl" data-action="bot-tpl" data-v="builder" aria-checked="${d.builder}">${sym('s-sparkle')}<span>${t('bot.tpl.builder')}</span></button></div>` : '';
  const name = isNew ? `<label class="bd-l" for="bd-name">${t('bot.name')}</label><input class="inp" id="bd-name" value="${esc(d.name)}" spellcheck="false" autocomplete="off" maxlength="40">` : '';
  const repo = d.fix ? `<span class="bd-l">${t('bot.repo')}</span><span class="bd-v">${esc(d.repo)}</span>` : `<span class="bd-l">${t('bot.repo')}</span><span class="bd-v"><button type="button" class="dd-btn" data-action="bot-repo" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(t('bot.repo'))}">${sym('e-repo')}<span>${esc(d.repo || '–')}</span>${sym('s-updown')}</button></span>`;
  const job = `<label class="bd-l" for="bd-job">${t('bot.job')}</label><textarea class="inp" id="bd-job" rows="4">${esc(d.job)}</textarea>`;
  const request = `<label class="bd-l" for="bd-req">${t('bot.request')}</label><textarea class="inp" id="bd-req" rows="6">${esc(d.request)}</textarea>`;
  const add = `<button type="button" class="btn btn-icon btn-sm" data-action="bot-trig-add" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(t('bot.addTrigger'))}" data-tip="${esc(t('bot.addTrigger'))}">${sym('s-plus')}</button>`;
  const trigs = `<span class="bd-l">${t('bot.triggers')}</span><div class="bd-trigs">${d.triggers.map(trigChip).join('')}${add}</div>`;
  const perm = `<span class="bd-l">${t('bot.permission')}</span><span class="bd-v">${segc('bd-perm', d.permission, [{ value: 'auto', label: t('bot.perm.auto') }, { value: 'plan', label: t('bot.perm.plan') }], t('bot.permission'))}</span>`;
  const tg = `<label class="bd-l" for="bd-tg">${t('bot.telegram')}</label><span class="bd-v"><input class="switch" id="bd-tg" type="checkbox"${d.telegram ? ' checked' : ''}></span>`;
  const err = d.err ? `<div class="bd-err" role="alert">${sym('s-alert')}<span>${esc(d.err)}</span></div>` : '';
  const remove = isNew ? '' : `<button type="button" class="btn btn-danger${d.sure ? ' sure' : ''}" data-action="bot-remove">${t(d.sure ? 'bot.removeSure' : 'bot.remove')}</button>`;
  // Drawn again in place (a template, a trigger, an error): no opening again, the form where it was scrolled to.
  const drawn = root.querySelector('.bot-dlg .pp-bd');
  const top = drawn?.scrollTop ?? 0;
  if (drawn) root.classList.remove('opening');
  root.innerHTML = `<div class="dlg-back" data-action="bot-dlg-close"></div>
  <div class="dlg bot-dlg" role="dialog" aria-modal="true" aria-labelledby="bdlg-t">
    ${dlgHead({ id: 'bdlg-t', title: d.fix ? `${d.name} · ${t('bot.fix')}` : isNew ? t('bot.new') : d.name, lead: tile(d.fix ? 's-sparkle' : 's-bot', 'acc'), close: 'bot-dlg-close' })}
    <div class="pp-bd"><div class="bd-form">${tpls}${d.builder ? `${repo}${request}` : `${name}${repo}${job}${trigs}${perm}${tg}`}</div>${err}</div>
    <footer class="pp-ft dlg-btns">${remove}<span class="gap"></span><button type="button" class="btn" data-action="bot-dlg-close">${t('cancel')}</button><button type="button" class="btn btn-primary" data-action="bot-save"${d.busy ? ' disabled' : ''}>${t(d.fix ? 'send' : isNew ? 'bot.create' : 'save')}</button></footer>
  </div>`;
  syncSegs(root);
  if (top) root.querySelector('.bot-dlg .pp-bd')!.scrollTop = top;
}

const TPL_ICON: Record<Exclude<BotTemplateId, 'custom'>, string> = { ciWatch: 'e-ci', prReview: 's-pr', release: 's-merge', issueTriage: 's-box' };

/** Draws the dialog again with what was typed, the focus back on the control that had it. */
function redraw(focus?: string) {
  readFields();
  renderBotDialog();
  if (focus) $('#dlg').querySelector<HTMLElement>(focus)?.focus();
}

/** A template fills in the job, the name, the triggers and the permission; what the user typed over them stays. */
export function pickBotTemplate(id: string | undefined) {
  if (!dlg || !id) return;
  readFields();
  if (id === 'builder' || dlg.builder) {
    dlg.builder = id === 'builder';
    dlg.err = '';
    if (dlg.builder) {
      renderBotDialog();
      $('#dlg').querySelector<HTMLElement>('#bd-req')?.focus();
      return;
    }
  }
  if (!(TEMPLATE_IDS as readonly string[]).includes(id)) return;
  const prev = dlg.template === 'custom' ? null : BOT_TEMPLATES[dlg.template];
  const next = id === 'custom' ? null : BOT_TEMPLATES[id as Exclude<BotTemplateId, 'custom'>];
  const others = S!.bots;
  if (!dlg.job.trim() || dlg.job === prev?.job) dlg.job = next?.job ?? '';
  if (!dlg.name.trim() || (prev && dlg.name === freeBotName(prev.name, others))) dlg.name = next ? freeBotName(next.name, others) : '';
  dlg.permission = next?.permission ?? 'auto';
  dlg.triggers = templateTriggers(id as BotTemplateId, dlg.repo);
  dlg.template = id as BotTemplateId;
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
  const input = { name: d.name, repo: d.repo, job: d.job, permission: d.permission, telegram: d.telegram, template: d.template, triggers: d.triggers };
  const r = d.id ? await tryCall<Bot>('bot:update', d.id, input) : await tryCall<Bot>('bot:add', input);
  if (dlg !== d) return;
  d.busy = false;
  if (!r.ok || !r.v) {
    d.err = r.ok ? '' : r.error;
    renderBotDialog();
    $('#dlg').querySelector<HTMLElement>(d.id ? '#bd-job' : '#bd-name')?.focus();
    return;
  }
  const made = r.v;
  closeBotDialog();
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
  if (dlg !== d) return;
  d.busy = false;
  if (!r.ok || !r.v) {
    d.err = r.ok ? '' : r.error;
    renderBotDialog();
    return;
  }
  const w = r.v.worker;
  closeBotDialog();
  if (w) go({ view: 'worker', wSel: w, wOpen: true });
  else go({ view: 'chat' });
}

/** Remove asks once more on the same button; the second press removes the bot and its triggers. */
export async function removeBot() {
  const d = dlg;
  if (!d?.id) return;
  if (!d.sure) { readFields(); d.sure = true; renderBotDialog(); $('#dlg').querySelector<HTMLElement>('[data-action="bot-remove"]')?.focus(); return; }
  const r = await tryCall('bot:remove', d.id);
  if (!r.ok) { d.err = r.error; d.sure = false; renderBotDialog(); return; }
  closeBotDialog();
}

export async function runBot(id: string) {
  const b = S!.bots.find((x) => x.id === id);
  const r = await tryCall('bot:run', id);
  if (r.ok) { if (b) toast(t('bot.ran', { name: b.name })); } else toast(r.error, true);
}
