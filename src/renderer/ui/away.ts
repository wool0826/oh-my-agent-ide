// Away mode in the window (T-0316): the top strip's toggle, its popover with the policy, and the return digest in the
// inbox. The rules are in shared/awayMode.ts; main/away.ts carries them out.
import { AWAY_HOURS, AWAY_LOCKS, AWAY_RULES, awayChoice, awayReturn, type AwayChoice } from '../../shared/awayMode';
import { answerLabel } from '../../shared/grants';
import type { Key } from '../../shared/i18n';
import type { AwayEntry } from '../../shared/types';
import { awayDigest, awayRows } from '../../shared/away';
import { addLayer } from './close';
import { $, call, esc, hhmm, isMac, prNum, S, sym, t, taskStatus, toast, switchHtml } from './core';
import { setTip } from './tip';
import { watchPop } from './popup';
import { POP_GAP } from '../../shared/menu';
import { tookText } from './workers';

// Read when the button is drawn, not while the modules load: this one can load before core.ts (T-0587).
const awayKey = () => (isMac ? '⇧⌘A' : 'Ctrl+Shift+A');

let unwatch: (() => void) | null = null;

const cap1 = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The strip's toggle: the cup and its word, and while on the indigo pill with the count of what was handled. */
export function renderAway() {
  const v = S?.away;
  const b = $('#away-btn');
  const on = !!v?.on;
  const n = v?.on?.handled.length ?? 0;
  b.classList.toggle('on', on);
  b.classList.toggle('paused', on && !!v?.paused);
  b.querySelector('.al')!.textContent = t(on ? 'awm.on' : 'awm.label');
  const badge = b.querySelector<HTMLElement>('.n')!;
  badge.hidden = !on || !n;
  badge.textContent = n ? String(n) : '';
  const label = on && n ? `${t('awm.mode')} · ${t('awm.count', { n })}` : t('awm.mode');
  b.setAttribute('aria-label', label);
  setTip(b, label, awayKey());
  if (popOpen()) drawPop();
}

export const popOpen = () => !$('#away-pop').hidden;

/** Time left of a run that ends by itself, as "1h 12m". */
function leftText(until: string): string {
  return tookText(Math.max(1, Math.ceil((Date.parse(until) - Date.now()) / 60_000)));
}

/** A segmented control whose chosen segment carries the accent ring (no fill). */
function ringSeg(label: string, action: string, cur: string, opts: { v: string; text: string; tip?: string }[], attrs = '') {
  return `<span class="seg seg-s seg-ring" role="radiogroup" aria-label="${esc(label)}">${opts.map((o) => `<button type="button" role="radio" data-action="${action}" data-v="${esc(o.v)}"${attrs} aria-checked="${o.v === cur}" tabindex="${o.v === cur ? 0 : -1}"${o.tip ? ` aria-label="${esc(o.tip)}" data-tip="${esc(o.tip)}"` : ''}>${esc(o.text)}</button>`).join('')}</span>`;
}

function popHtml(): string {
  const v = S?.away;
  const st = S!.settings;
  const on = !!v?.on;
  const meta = on && v?.on?.until ? `<small>${esc(t('awm.left', { t: leftText(v.on.until) }))}</small>` : '';
  const hours = ringSeg(t('awm.ends'), 'away-hours', String(st.awayHours), AWAY_HOURS.map((h) => ({ v: String(h), text: h ? t('awm.hours', { n: h }) : t('awm.untilOff') })));
  const pol = (key: Key, val: Key, tone: string) => `<div class="ap-r"><span>${t(key)}</span><span class="pill" data-tone="${tone}">${t(val)}</span></div>`;
  const rules = AWAY_RULES.map((r) => `<div class="ap-r"><span>${esc(cap1(t(r)))}</span>${ringSeg(cap1(t(r)), 'away-rule', awayChoice(st.awayRules, r), [
    { v: 'wait', text: t('awm.c.wait') }, { v: 'judge', text: t('awm.c.judge'), tip: t('awm.c.judgeTip') }, { v: 'allow', text: t('awm.c.allow') },
  ], ` data-rule="${r}"`)}</div>`).join('');
  const locks = AWAY_LOCKS.map((l) => `<span class="pill">${sym('s-lock')}${t(`awm.l.${l}` as Key)}</span>`).join('');
  return `<header class="pp-hd"><span class="pp-ico acc">${sym('s-coffee')}</span><h2 id="away-pop-t">${t('awm.mode')}</h2>${meta}<span class="gap"></span>${switchHtml(on, ` id="away-on" data-change="away-on" aria-labelledby="away-pop-t"`)}</header>
  <div class="pp-bd">
    ${on && v?.paused ? `<div class="ap-r"><span class="pill" data-tone="warning">${sym('s-alert')}${t('awm.paused')}</span></div>` : ''}
    <div class="ap-r"><span>${t('awm.ends')}</span>${hours}</div>
    <section><h3>${t('awm.policy')}</h3>
      ${pol('awm.p.perm', 'awm.v.allow', 'success')}${pol('awm.p.plan', 'awm.v.approve', 'success')}${pol('awm.p.question', 'awm.v.answers', 'accent')}${pol('awm.p.dispatcher', 'awm.v.recommended', 'accent')}${pol('awm.p.run', 'awm.v.judges', 'accent')}${pol('awm.p.merge', 'awm.v.ci', 'accent')}${pol('awm.p.other', 'awm.v.wait', '')}
    </section>
    <section><h3>${t('awm.rules')}</h3>${rules}</section>
    <section><h3>${t('awm.locked')}</h3><div class="ap-locks">${locks}</div></section>
  </div>`;
}

function drawPop() {
  const el = $('#away-pop');
  const focus = document.activeElement instanceof HTMLElement && el.contains(document.activeElement)
    ? (document.activeElement.id ? `#${document.activeElement.id}` : `[data-action="${document.activeElement.dataset.action}"][data-v="${document.activeElement.dataset.v}"]${document.activeElement.dataset.rule ? `[data-rule="${document.activeElement.dataset.rule}"]` : ''}`)
    : null;
  el.innerHTML = popHtml();
  if (focus) el.querySelector<HTMLElement>(focus)?.focus();
}

/** Under the toggle, its right edge on the toggle's, inside the window. */
function place() {
  const el = $('#away-pop');
  const r = $('#away-btn').getBoundingClientRect();
  el.style.top = `${r.bottom + POP_GAP}px`;
  el.style.right = `${Math.max(8, innerWidth - r.right)}px`;
}

export function openAwayPop() {
  const el = $('#away-pop');
  drawPop();
  el.hidden = false;
  place();
  $('#away-btn').setAttribute('aria-expanded', 'true');
  unwatch?.();
  unwatch = watchPop(el, () => $('#away-btn'), () => closeAwayPop());
  el.querySelector<HTMLElement>('#away-on')?.focus();
}

export function closeAwayPop(refocus = false) {
  unwatch?.();
  unwatch = null;
  const el = $('#away-pop');
  if (el.hidden) return;
  el.hidden = true;
  el.innerHTML = '';
  $('#away-btn').setAttribute('aria-expanded', 'false');
  if (refocus) $('#away-btn').focus();
}
addLayer({ name: 'away', kind: 'popup', open: popOpen, close: closeAwayPop });

export function toggleAwayPop() {
  if (popOpen()) closeAwayPop(); else openAwayPop();
}

/** The run whose "Away is on" toast was shown: once a run, when the user first writes or answers at the desk (T-0387 F5). */
let hereToasted: string | null | undefined;

/** Called with each new state: the user is at the desk while Away is on, so a toast offers to turn it off. */
export function awayHereToast(turnOff: () => void) {
  const run = S?.away?.on ?? null;
  const first = hereToasted === undefined;
  if (!run?.here || hereToasted === run.since) { if (first) hereToasted = null; return; }
  hereToasted = run.since;
  // At launch the user has not written yet: nothing to offer.
  if (first) return;
  toast(t('awm.stillOn'), false, { label: t('awm.turnOff'), run: turnOff }, 's-coffee');
}

export async function setAwayOn(on: boolean) {
  await call('away:set', on);
}

export async function setAwayHours(h: number) {
  await call('away:hours', h);
}

export async function setAwayRule(rule: string, choice: AwayChoice) {
  await call('away:rule', rule, choice);
}

export async function awaySeen() {
  await call('away:seen');
}

/** One settled decision: who settled it, what, the Worker and time, the Dispatcher's reason, and the open button. */
function rowHtml(e: AwayEntry): string {
  const by = e.by === 'dispatcher' ? `<span class="pill" data-tone="accent">${t('awm.by.dispatcher')}</span>` : `<span class="pill">${t('awm.by.rule')}</span>`;
  const what = e.source === 'permission' ? e.code ?? e.title : e.title;
  const open = e.workerId ? `<button type="button" class="btn btn-icon btn-sm btn-ghost" data-action="open-worker" data-id="${esc(e.workerId)}" aria-label="${esc(t('awm.open'))}" data-tip="${esc(t('awm.open'))}">${sym('s-arrow')}</button>` : '';
  return `<div class="mini awm-row" data-nav="awm:${esc(e.id)}"><span class="awm-t">${by}<b class="clamp">${esc(what)}</b>${open}</span><span class="awm-m"><span>${esc([e.workerId, hhmm(e.at)].filter(Boolean).join(' · '))}</span><span>→ ${esc(e.source === 'permission' ? answerLabel(t, e.answer) : e.source === 'plan' ? t('awm.v.approve') : e.answer)}</span></span>${e.by === 'dispatcher' && e.reason ? `<span class="awm-why">${esc(e.reason)}</span>` : ''}</div>`;
}

/** The tasks that ended or were merged since the run began, Dispatcher choices made without a card among them (T-0387 F1). */
function tasksHtml(since: string): string {
  // However short the run: the digest is there anyway.
  const d = S ? awayDigest(S, since, Date.now(), 0) : null;
  if (!d) return '';
  const rows = awayRows(d, 8);
  const n = new Set([...d.failed, ...d.merged, ...d.finished].map((x) => x.id)).size;
  if (!n) return '';
  const pill = { failed: ['danger', taskStatus('failed')], merged: ['review', t('pr.merged')], finished: ['success', taskStatus('done')] } as const;
  return `<div class="awm-gh">${sym('s-pr')}<b>${t('awm.tasks', { n })}</b></div>${rows.map(({ task: x, kind }) => `<div tabindex="-1" role="button" class="mini away-row" data-action="open-worker" data-id="${esc(x.workerId ?? '')}" data-nav="awmt:${esc(x.id)}"><b>${esc(x.title)}</b><span class="away-m"><span>${esc([x.id, x.workerId].filter(Boolean).join(' · '))}${x.prUrl ? ` · PR #${prNum(x.prUrl)}` : ''}</span><i class="pill" data-tone="${pill[kind][0]}">${pill[kind][1]}</i></span></div>`).join('')}`;
}

/** The return digest: how long, what still waits (opened in the decision tray), what was settled, and what the tasks came to. */
export function awayBackHtml(): string {
  const run = S?.away?.last;
  if (!run || !S) return '';
  const d = awayReturn(run, S.decisions, Date.now());
  const first = d.waiting[0];
  const waiting = `<div class="awm-gh">${sym('s-bell')}<b>${t('awm.waiting', { n: d.waiting.length })}</b><span class="gap"></span>${first ? `<button type="button" class="btn btn-sm" data-action="goto-decision" data-id="${esc(first)}">${t('awm.openTray')}</button>` : ''}</div>`;
  const handled = `<div class="awm-gh">${sym('s-check')}<b>${t('awm.handled', { n: d.handled.length })}</b></div>${d.handled.map(rowHtml).join('')}`;
  return `<div class="sect" id="sec-awm"><div class="ins-h"><b role="heading" aria-level="2">${t('awm.back')}</b><small>· ${esc(tookText(d.minutes))}</small><span class="gap"></span><button type="button" class="btn btn-sm" data-action="away-seen">${t('awm.seen')}</button></div><div class="group">${waiting}${handled}${tasksHtml(run.since)}</div></div>`;
}
