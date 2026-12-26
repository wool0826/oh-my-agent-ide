// The Settings window.
import { MENU_SEP, anchoredPop, caps, dlgHead, mrow, tile } from './popup';
import { WARN_LEVELS, clampWarnAt } from '../../shared/usageForecast';
import { HOLD_LEVELS, clampHoldAt } from '../../shared/usageHold';
import type { ClaudeInfo, ModelList, AccountView, SoundName, Lang, SettingsView } from '../../shared/types';
import { EFFORTS, MAX_ACCOUNTS, type Effort } from '../../shared/types';
import { ASK_RULES } from '../../shared/grants';
import { type Key } from '../../shared/i18n';
import { normalizeQuickKey, quickKeyLabel } from '../../shared/quickKey';
import { cleanSlot, cleanTheme } from '../../shared/theme';
import { applyTheme, openThemePicker, pickThemeMode, themeRows } from './themes';
import { customGroup, te, themeEditor } from './themeEdit';
import { mascotGroups, readMascotForm } from './mascotSettings';
import { syncMascot } from './mascot';
import { typedTime } from '../../shared/notifyRules';
import { focusSelector } from '../../shared/focusKey';
import { midPath } from '../../shared/pathText';
import { NO_BLOCKERS, checkFailed, cleanSource, mayApply, type ApplyBlockers } from '../../shared/update';
import { updateStatus } from './updateChip';
import { closeColorPick } from './colorPick';
import { addLayer } from './close';
import { layerClose, layerFocus, layerOpen } from './layer';
import { DECISION_SOUNDS, DONE_SOUNDS } from '../../shared/sounds';
import { MAX_WORKERS_MAX, MAX_WORKERS_MIN, WAIT_SLOT_MAX, clampMaxWorkers, clampWaitSlot } from '../../shared/slots';
import { BUDGET_MAX, clampBudget } from '../../shared/budget';
import { fitAll } from './fit';
import { stripAll } from './strip';
import { FONT_SIZE_MAX, FONT_SIZE_MIN, clampFontSize, fontStack, normalizeFontFamily } from '../../shared/font';
import { closePop, installedFonts, markFont, menuKeys, openPop, Opt, pop, stepNum, whenPopClosed } from './controls';
import { $, applyStaticText, call, cap1, esc, holdWhileComposing, ide, isMac, meterLevel, markBad, modelLabel, Pane, pct, S, scrollQuietly, setCustomCache, shortPath, swapIn, sym, t, toast, ui, when, switchHtml, ddTrigger, iconButton } from './core';
import { patchElement } from './patch';
import { renderMemSync } from './memory';
import { loadPreflight, preflightRows } from './repos';
import { ms, offText, untilText, usageWindows } from './sidebar';
import { activeOf, allPaused, assignMode, runningOn } from '../../shared/accountPause';
import { telegramAsking, telegramClosed, telegramDialog, telegramGroup } from './telegram';
import { EDITORS, cleanEditor, editorLabel, editorProgram, presetTemplate, terminalsFor, type EditorId } from '../../shared/openWith';
import { badge, editorsFound, loadEditors, terminalName } from './openWith';
import { cleanVoiceBy, cleanVoiceLang, cleanVoiceMode } from '../../shared/voice';
import { RELAY_WHEN, cleanRelayWhen } from '../../shared/shellRelay';
import { loadVoicePane, voicePane } from './voiceSettings';
import { ollamaKind, ollamaMeta, ollamaPane, ollamaPermitRows } from './ollama';
import { PANES, cleanPane, groupsShown, navGroups, searchHit } from '../../shared/settingsPanes';

/** Apply the UI font and text size as CSS variables. Also used for the live preview in Settings. */
export { applyTheme } from './themes';

export function applyFont(family: string, size: number) {
  const font = fontStack(family), px = `${clampFontSize(size)}px`;
  // Every render calls this. Re-place the pills only when the text really changed size; a placement on
  // each render turned every tab switch into a jump.
  if (ui.fontApplied === `${font}|${px}`) return;
  ui.fontApplied = `${font}|${px}`;
  const root = document.documentElement.style;
  root.setProperty('--font', font);
  root.setProperty('--ui-font-size', px);
  glideSoon(false);
}

export function previewFont() {
  applyFont($<HTMLInputElement>('#set-font').value, Number($<HTMLInputElement>('#set-fsize').value));
}

export const PLAN_OPTS: Opt[] = [{ value: 'team', label: 'Team' }, { value: 'enterprise', label: 'Enterprise' }];

export const effortOpts = (): Opt[] => EFFORTS.map((e) => ({ value: e, label: t(`effort.${e}` as Key) }));

export const AVATAR = ['var(--avatar-1)', 'var(--avatar-2)', 'var(--avatar-3)', 'var(--avatar-4)'];

/** Choices until the account's model list has been read once. */
export const FALLBACK_MODELS = ['claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];

/** Every model the accounts can use, newest first; a configured model missing from the list stays selectable. */
/** `claudeOnly`: for an agent that has to run on Claude Code (the Dispatcher). */
export function modelOpts(cur: string, claudeOnly = false): Opt[] {
  const known = ui.models.models.filter((m) => !claudeOnly || (m.provider ?? 'claude') === 'claude');
  const ids = known.length ? known.map((m) => m.id) : FALLBACK_MODELS;
  const list = cur && !ids.includes(cur) ? [cur, ...ids] : ids;
  return list.map((id) => ({ value: id, label: modelLabel(id), sub: id }));
}

/** A button that opens a model list, backed by a hidden input like segc. */
export function modelPicker(id: string, value: string, label: string) {
  return `<span class="dd"><input type="hidden" id="${id}" value="${esc(value)}">${ddTrigger(`<span>${esc(modelLabel(value))}</span>`, label, { attrs: ` data-dd="${id}"` })}</span>`;
}

export function openModelPicker(btn: HTMLElement) {
  if (pop.owner === btn) { closePop(); return; }
  const inp = document.getElementById(btn.dataset.dd!) as HTMLInputElement | null;
  if (!inp) return;
  openPop(btn, modelOpts(inp.value), inp.value, (v) => {
    if (v === inp.value) return;
    inp.value = v;
    btn.querySelector('span')!.textContent = modelLabel(v);
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  }, 260);
}

/** Read the model list; 'now' asks the API even if the saved list is recent. */
export async function loadModels(mode: 'cached' | 'fresh' | 'now') {
  ui.modelsLoading = true;
  syncModelRows();
  const r = await call<ModelList>('models:list', mode);
  ui.modelsLoading = false;
  if (r) ui.models = r;
  syncModelRows();
}

/** The list's state in words; null while it is being read, when a skeleton stands in for them. */
export function modelsStatus(): string | null {
  const m = ui.models;
  if (ui.modelsLoading) return null;
  if (m.error === 'no-account' && !m.models.length) return t('set.modelsNoAccount');
  if (m.error === 'no-token' && !m.models.length) return t('set.modelsNoToken');
  if (m.error && !m.models.length) return t('set.modelsFailed', { msg: m.error });
  if (!m.fetchedAt) return t('set.modelsNever');
  return t(m.error ? 'set.modelsStale' : 'set.modelsCount', { n: m.models.length, time: when(m.fetchedAt) });
}

function modelsStatusHtml() {
  const s = modelsStatus();
  return s === null ? `<span class="skel mlist" role="status" aria-label="${t('pre.checking')}"><i></i></span>` : esc(s);
}

/** Update the list status and the picker labels in place, without re-rendering Settings. */
export function syncModelRows() {
  const st = document.getElementById('set-mlist');
  if (st) { st.innerHTML = modelsStatusHtml(); st.classList.toggle('bad', !!ui.models.error && !ui.modelsLoading); }
  document.querySelectorAll<HTMLElement>('[data-dd]:not([data-pick])').forEach((b) => {
    const v = (document.getElementById(b.dataset.dd!) as HTMLInputElement | null)?.value;
    const s = b.querySelector('span');
    if (v && s) s.textContent = modelLabel(v);
  });
}

/** Segmented control backed by a hidden input, so the form reads it like any field. */
export function segc(id: string, value: string, opts: Opt[], label: string, extra = '', cls = '') {
  const cur = opts.some((o) => o.value === value) ? value : opts[0].value;
  return `<span class="seg${cls && ` ${cls}`}" role="radiogroup" aria-label="${esc(label)}"><input type="hidden" id="${id}" value="${esc(cur)}" ${extra}>${opts.map((o) => `<button type="button" role="radio" data-segc="${id}" data-v="${esc(o.value)}" aria-checked="${o.value === cur}" tabindex="${o.value === cur ? 0 : -1}">${esc(o.label)}</button>`).join('')}</span>`;
}

export function pickSeg(btn: HTMLButtonElement) {
  const inp = document.getElementById(btn.dataset.segc!) as HTMLInputElement | null;
  if (!inp || inp.value === btn.dataset.v) return;
  inp.value = btn.dataset.v!;
  syncSegs(btn.parentElement!);
  inp.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Make each segmented control show its hidden input's value (after restoring kept values). */
export function syncSegs(root: ParentNode = document) {
  root.querySelectorAll<HTMLButtonElement>('[data-segc]').forEach((b) => {
    const on = (document.getElementById(b.dataset.segc!) as HTMLInputElement | null)?.value === b.dataset.v;
    b.setAttribute('aria-checked', String(on));
    // The group is one Tab stop, on its choice; the arrows reach the others.
    b.tabIndex = on ? 0 : -1;
  });
}

/**
 * Liquid Glass segmented controls: one glass pill (the control's ::before) sits under the chosen
 * segment. A changed choice slides and stretches it there; a new, re-shown or resized control places it
 * without motion.
 */

export function glideAll(animate: boolean) {
  fitAll();
  stripAll();
  document.querySelectorAll<HTMLElement>('.seg').forEach((c) => glide(c, animate));
}

/**
 * Run glideAll once in the next frame for every request made before it. Separate frame callbacks ran in
 * the order they were queued, so whichever came first decided whether a switch slid. A placement without
 * motion (new text size) wins over a slide asked for in the same frame.
 */

export let glideNext: boolean | null = null;

export function glideSoon(animate: boolean) {
  if (glideNext !== null) { glideNext &&= animate; return; }
  glideNext = animate;
  requestAnimationFrame(() => {
    const a = glideNext!;
    glideNext = null;
    glideAll(a);
  });
}

/**
 * Where each control's pill last was, by the control's name. A panel drawn again makes its controls anew (the right
 * sidebar's tabs, "Daily / When a PR merges"), and a new control has no pill to slide from: it starts from here.
 */
const lastPill = new Map<string, number[]>();
const pillName = (c: HTMLElement) => c.id || c.querySelector<HTMLElement>(':scope > input[type="hidden"]')?.id
  || `${c.closest('[id]')?.id ?? ''}/${c.getAttribute('aria-label') ?? ''}`;

export function glide(c: HTMLElement, animate: boolean) {
  const on = c.querySelector<HTMLElement>(':scope > button:is([aria-pressed="true"], [aria-checked="true"], [aria-selected="true"])');
  if (!on || !c.offsetParent) {
    // Only a control that still shows a pill: rewriting the class of a hidden one is itself a mutation,
    // which woke the observer every frame and kept a requestAnimationFrame loop running.
    if (c.dataset.glide !== undefined || c.classList.contains('glide-on')) {
      c.classList.remove('glide-on', 'glide-ready', 'glide-move');
      delete c.dataset.glide;
    }
    return;
  }
  const box = [on.offsetLeft, on.offsetTop, on.offsetWidth, on.offsetHeight];
  const key = box.join(',');
  if (c.dataset.glide === key) return;
  const name = pillName(c);
  let from = c.dataset.glide?.split(',').map(Number);
  if (!from && animate) {
    // Drawn anew with another choice than the one before it had: put the pill where that one was, then let it travel.
    const was = lastPill.get(name);
    if (was && was.join(',') !== key) {
      c.classList.remove('glide-ready', 'glide-move');
      c.style.setProperty('--gx', `${was[0]}px`);
      c.style.setProperty('--gy', `${was[1]}px`);
      c.style.setProperty('--gw', `${was[2]}px`);
      c.style.setProperty('--gh', `${was[3]}px`);
      c.classList.add('glide-on');
      void c.offsetWidth;
      c.classList.add('glide-ready');
      from = was;
    }
  }
  lastPill.set(name, box);
  const slide = animate && !!from && c.classList.contains('glide-ready');
  c.dataset.glide = key;
  if (!slide) c.classList.remove('glide-ready', 'glide-move');
  c.style.setProperty('--gx', `${box[0]}px`);
  c.style.setProperty('--gy', `${box[1]}px`);
  c.style.setProperty('--gw', `${box[2]}px`);
  c.style.setProperty('--gh', `${box[3]}px`);
  c.classList.add('glide-on');
  if (!slide) {
    void c.offsetWidth; // place it first, then turn transitions on
    c.classList.add('glide-ready');
  } else if (from && (Math.abs(from[0] - box[0]) > 1 || Math.abs(from[1] - box[1]) > 1)) {
    c.classList.remove('glide-move');
    void c.offsetWidth; // restart the stretch
    c.classList.add('glide-move');
  }
}

/**
 * A number with - and +. `unit` goes beside the number ("min", "days"), and 0 then reads "Never" (G1): the label
 * names the setting only.
 */
export function stepper(id: string, value: number, min: number, max: number, label: string, unit?: Key, zero: Key = 'set.never') {
  const never = !!unit && value === 0;
  const extra = unit ? ` data-never="${esc(t(zero))}" aria-describedby="${id}-u"` : '';
  const u = unit ? `<span class="step-u" id="${id}-u"${never ? ' hidden' : ''}>${t(unit)}</span>` : '';
  return `<span class="step${unit ? ' unit' : ''}" role="group" aria-label="${esc(label)}"><button type="button" data-step="-1" data-for="${id}" aria-label="${t('set.stepDown')}" data-tip="${t('set.stepDown')}">${sym('s-minus')}</button><input id="${id}" class="step-v${never ? ' never' : ''}" inputmode="numeric" value="${never ? esc(t(zero)) : value}" data-min="${min}" data-max="${max}"${extra} aria-label="${esc(label)}">${u}<button type="button" data-step="1" data-for="${id}" aria-label="${t('set.stepUp')}" data-tip="${t('set.stepUp')}">${sym('s-plus')}</button></span>`;
}

export function slider(id: string, value: number, label: string) {
  return `<span class="slider-wrap">${sym('s-speaker', 'slider-ic')}<input id="${id}" class="slider" type="range" min="0" max="100" step="5" value="${value}" style="--val:${value}%" aria-label="${esc(label)}"><output class="slider-out" for="${id}">${value}</output></span>`;
}

export function meter(label: string, v: number | null) {
  const w = v ?? 0;
  return `<span>${label}</span><span class="meter"${meterLevel(v)}><i style="width:${Math.min(100, w)}%"></i></span><span class="mv${w > 80 ? ' hot' : ''}">${pct(v)}</span>`;
}

export function initials(label: string) {
  const words = label.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  if (!/^[A-Za-z0-9]/.test(words[0])) return [...words[0]][0]; // Hangul and other scripts: one character
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
}

export function accountCard(a: AccountView, i: number) {
  const gpt = a.provider === 'chatgpt';
  const oll = a.provider === 'ollama';
  const kind = oll ? ollamaKind(a) : gpt ? t('acc.kindChatgpt') : a.kind === 'login' ? t('acc.kindLogin') : t('acc.kindToken');
  const plan = oll ? 'Ollama' : gpt ? (a.planLabel || 'ChatGPT') : a.plan === 'enterprise' ? 'Enterprise' : 'Team';
  const renaming = ui.accRename === a.id;
  const name = renaming
    ? `<span class="acc-edit"><input class="inp" id="acc-rename" value="${esc(a.label)}" aria-label="${t('acc.name')}" data-id="${a.id}"><button class="btn btn-lg btn-primary" data-action="acc-rename-save" data-id="${a.id}">${t('save')}</button><button class="btn btn-lg" data-action="acc-rename-cancel">${t('cancel')}</button></span>`
    : `<span class="acc-name"><b>${esc(a.label)}</b><span class="plan-badge ${oll ? 'ollama' : gpt ? 'chatgpt' : a.plan}">${esc(plan)}</span></span>`;
  const menu = ui.accMenu === a.id ? `<div class="menu" role="menu" aria-label="${t('acc.options')}">
      ${mrow({ label: t('acc.rename'), icon: 's-pencil', action: 'acc-rename', attrs: ` data-id="${a.id}"` })}
      ${oll ? mrow({ label: t('acc.ollamaTest'), icon: 's-bolt', action: 'acc-ollama-check', attrs: ` data-id="${a.id}"` }) : mrow({ label: t('acc.refresh'), icon: 's-refresh', action: 'acc-refresh' })}
      ${oll ? `${MENU_SEP}${ollamaPermitRows(a)}` : ''}
      ${gpt || oll ? '' : `${MENU_SEP}<span class="menu-h">${t('acc.plan')}</span>
      ${PLAN_OPTS.map((o) => mrow({ label: o.label, badge: '<span class="mi"></span>', role: 'menuitemradio', checked: a.plan === o.value, action: 'acc-plan', attrs: ` data-id="${a.id}" data-v="${o.value}"` })).join('')}`}
      ${MENU_SEP}
      ${mrow({ label: t('acc.removeMenu'), icon: 's-trash', action: 'acc-remove', attrs: ` data-id="${a.id}"`, danger: true })}
    </div>` : '';
  const off = a.paused;
  const lim = !off && a.limited;
  const assign = segc(`acc-assign-${a.id}`, assignMode(a), [
    { value: 'on', label: t('acc.on') }, { value: 'hour', label: t('acc.hour') }, { value: 'off', label: t('acc.off') },
  ], t('acc.assignOf', { name: a.label }), `data-change="acc-assign" data-id="${esc(a.id)}"`, 'seg-s').replace('role="radiogroup"', `role="radiogroup" data-tip="${esc(t('acc.assign'))}"`);
  return `<div class="acc-card${renaming ? ' editing' : ''}${off ? ' off' : ''}${lim ? ' lim' : ''}" data-key="${esc(a.id)}">
    <span class="avatar" style="background:${AVATAR[i % AVATAR.length]}">${esc(initials(a.label))}</span>
    <span class="acc-main">${name}<span class="acc-kind">${kind}</span>${accountState(a)}</span>
    <span class="acc-meters">${oll ? ollamaMeta(a) : usageWindows(a).map((w) => meter(w.label, w.v)).join('')}</span>
    <span class="acc-ctl">${assign}<span class="acc-more"><button class="btn btn-icon btn-lg" data-action="acc-menu" data-id="${a.id}" aria-haspopup="menu" aria-expanded="${ui.accMenu === a.id}" aria-label="${t('acc.options')}" data-tip="${t('acc.options')}">${sym('s-more')}</button>${menu}</span></span>
  </div>`;
}

/**
 * A usage reading on an open sheet: each account's card is patched (its meters, its state), and nothing else in the
 * sheet is drawn again, so what is typed, scrolled or hovered there stays (F12 of T-0384). False when a card is missing.
 */
export function patchAccCards(): boolean {
  const root = $('#sheet');
  return S!.accounts.every((a, i) => {
    const card = root.querySelector<HTMLElement>(`.acc-card[data-key="${CSS.escape(a.id)}"]`);
    return !card || patchElement(card, accountCard(a, i));
  });
}

/** The card's state: off (with what still runs on it), at its limit, or a failed read (its message on hover). */
function accountState(a: AccountView) {
  let pill = '';
  if (a.paused) {
    const n = runningOn(S!.workers, a.id);
    pill = `<span class="pill">${esc(n ? t('acc.offRunning', { n }) : offText(a))}</span>`;
  } else if (a.limited) {
    pill = `<span class="pill" data-tone="danger">${esc(a.limitedUntil ? t('acc.limitUntil', { t: untilText(a.limitedUntil) }) : t('usage.limited'))}</span>`;
  } else if (a.lastError) {
    const code = /\b[45]\d\d\b/.exec(a.lastError)?.[0];
    const what = t(a.provider === 'ollama' ? 'acc.ollamaErr' : 'acc.usageErr');
    pill = `<span class="pill" data-tone="warning" tabindex="0" data-tip="${esc(a.lastError)}" data-tip-kind="warn" aria-label="${esc(`${what}: ${a.lastError}`)}">${esc(code ? `${what} · ${code}` : what)}</span>`;
  }
  return pill ? `<span class="acc-state">${pill}</span>` : '';
}

export function removeDialog() {
  const a = S!.accounts.find((x) => x.id === ui.accRemove);
  if (!a) return '';
  const i = S!.accounts.indexOf(a);
  return `<div class="dlg-back" data-action="acc-remove-cancel"></div>
  <div class="dlg" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t">
    ${dlgHead({ id: 'dlg-t', title: t('acc.removeTitle', { name: a.label }), lead: `<span class="avatar" style="background:${AVATAR[i % AVATAR.length]}">${esc(initials(a.label))}</span>` })}
    <div class="pp-bd"><p>${a.provider === 'ollama' ? t('acc.removeOllama') : a.provider === 'chatgpt' ? t('acc.removeChatgpt') : a.kind === 'login' ? t('acc.removeLogin') : t('acc.removeToken')}</p></div>
    <footer class="pp-ft dlg-btns"><button class="btn" data-action="acc-remove-cancel">${t('cancel')}</button><button class="btn btn-danger-fill" data-action="acc-remove-ok" data-id="${a.id}">${t('remove')}</button></footer>
  </div>`;
}

/** "Get 0.7.0", opening the release page: where the app only links to a newer version, or could not download it. */
function updateLink(cls: string): string {
  const u = S?.update;
  if (!u?.version || !u.url || (u.state !== 'link' && u.state !== 'failed')) return '';
  return `<a class="${cls}" tabindex="0" role="link" data-action="open-url" data-href="${esc(u.url)}">${t('upd.get', { v: u.version })}</a>`;
}

/** What a restart into the update waits for, as "Workers running 2 · Tasks queued 1". */
function waitingText(b: ApplyBlockers): string {
  return [b.workers ? t('upd.waitWorkers', { n: b.workers }) : '', b.queued ? t('upd.waitQueued', { n: b.queued }) : '', b.dispatcher ? t('upd.waitDispatcher') : '', b.commands ? t('upd.waitCommands', { n: b.commands }) : '']
    .filter(Boolean).join(' · ');
}

/** Update from main: build it, then install once nothing is working. */
const buildBtn = () => `<button class="btn btn-lg btn-primary" id="upd-build" data-action="update-build">${t('upd.build')}</button>`;

/** The update's source and status rows (none with the setting off; the source only where this build can build main). */
function updateRows(): string {
  const u = S?.update;
  if (!u) return '';
  const { text, tip } = updateStatus(u);
  let ctl = '';
  const src = u.source ? `<div class="srow"><span class="lbl">${t('upd.source')}</span>${segc('set-usrc', u.source, [{ value: 'release', label: t('upd.srcRelease') }, { value: 'main', label: 'main' }], t('upd.source'))}</div>` : '';
  if (u.state === 'behind') ctl = buildBtn();
  else if (u.state === 'buildFailed') ctl = `${iconButton('update-log', 's-doc', t('upd.log'), { place: 'set' })}${buildBtn()}`;
  else if (u.state === 'failed' && u.source === 'main' && !u.url) ctl = buildBtn();
  else if (u.state === 'link' || (u.state === 'failed' && u.version)) ctl = updateLink('upd-get');
  else if (checkFailed(u)) ctl = iconButton('update-check', 's-refresh', t('upd.recheck'), { place: 'set', attrs: ' id="upd-check"' });
  else if (u.state === 'ready') {
    const b = u.blockers ?? NO_BLOCKERS;
    const wait = waitingText(b);
    ctl = `${wait ? `<span class="sval muted" id="upd-wait">${esc(wait)}</span>` : ''}<button class="btn btn-lg btn-primary" id="upd-apply" data-action="update-apply"${mayApply(u.state, b) ? '' : ' disabled'}>${t('upd.apply')}</button>`;
  }
  return `${src}<div class="srow"><span class="lbl">${t('upd.status')}</span><span class="upd-r"><span class="sval" id="upd-st" role="status"${tip ? ` data-tip="${esc(tip)}"` : ''}>${esc(text)}</span>${ctl}</span></div>`;
}

/** Download progress and what a restart waits for change while Settings is open. */
export function drawUpdate() {
  const rows = document.getElementById('upd-rows');
  if (rows) { const html = updateRows(); if (rows.innerHTML !== html) rows.innerHTML = html; }
  const link = document.getElementById('ver-upd');
  if (link) { const html = updateLink('upd'); if (link.innerHTML !== html) link.innerHTML = html; }
}

export function settingsHtml() {
  const s = S!;
  const st = s.settings;
  const full = s.accounts.length >= MAX_ACCOUNTS;
  const hasLogin = s.accounts.some((a) => a.kind === 'login' && a.provider === 'claude');
  const hasChatgpt = s.accounts.some((a) => a.provider === 'chatgpt');
  // Ways to add an account that are still open: one login of this PC's Claude Code, one of its Codex.
  const methods: Opt[] = [{ value: 'token', label: t('acc.methodToken') }, ...(hasLogin ? [] : [{ value: 'login', label: t('acc.methodLogin') }]), ...(hasChatgpt ? [] : [{ value: 'chatgpt', label: t('acc.methodChatgpt') }])];
  if (!methods.some((m) => m.value === ui.accKind)) ui.accKind = 'token';
  const pane = (id: Pane, body: string) => `<section class="pane" data-pane="${id}"${ui.pane === id ? '' : ' hidden'}><h2>${t(PANES.find((p) => p.id === id)!.key)}</h2>${body}</section>`;
  // A value that is no form control (a path, a status) cannot take a <label>: its label names the row as a group (X5).
  // `id=` as its own attribute, not the end of data-id; the id itself matched literally.
  const idAttr = (forId: string) => `(?<![\\w-])id="${forId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`;
  const labelable = (forId: string, control: string) => new RegExp(`<(?:input|textarea|select|button)\\b[^>]*${idAttr(forId)}`).test(control);
  // A custom control with a role (a radio group, a list box) takes the label as its own name as well.
  const named = (forId: string, control: string) => control.replace(new RegExp(`(<[a-z]+\\b(?=[^>]*${idAttr(forId)})(?=[^>]*(?<![\\w-])role=")(?![^>]*\\baria-label))`), `$1 aria-labelledby="${forId}-l"`);
  const row = (label: string, forId: string, control: string, cls = '') => !labelable(forId, control)
    ? `<div class="srow${cls ? ` ${cls}` : ''}" role="group" aria-labelledby="${forId}-l"><span class="lbl" id="${forId}-l">${label}</span>${named(forId, control)}</div>`
    : `<div class="srow${cls ? ` ${cls}` : ''}"><label class="lbl" for="${forId}">${label}</label>${control}</div>`;
  // A row's own action as an icon (T-0397); its label is the tooltip and the name.
  const iconBtn = (action: string, glyph: string, label: string) => iconButton(action, glyph, label, { place: 'set' });
  const grp = (rows: string, cap = '', attrs = '') => `<div class="sgrp-wrap"${attrs}>${cap ? `<h3 class="scap">${cap}</h3>` : ''}<div class="sgrp">${rows}</div></div>`;
  const sw = (id: string, on: boolean) => switchHtml(on, ` id="${id}"`);

  /* ---------- AI: accounts, Ollama servers, models ---------- */

  // Every account switched off: the one warning on the pane, with the way out.
  const none = allPaused(s.accounts)
    ? `<div class="acc-banner" role="alert">${sym('s-alert')}<span>${esc(t('acc.noneOnWait', { n: s.tasks.filter((x) => x.status === 'queued').length }))}</span><button class="btn btn-sm" data-action="acc-resume-all">${t('acc.allOn')}</button></div>`
    : '';
  // Ollama servers are accounts too (T-0365) and count towards the same limit; they have a pane of their own.
  const signedIn = s.accounts.filter((a) => a.provider !== 'ollama');
  const servers = s.accounts.filter((a) => a.provider === 'ollama');
  // A card keeps its colour and its place in the whole list, as in the sidebar.
  const cards = (list: AccountView[]) => list.map((a) => accountCard(a, s.accounts.indexOf(a))).join('');
  const count = (list: AccountView[]) => (list.length ? t('acc.onCount', { n: activeOf(list).length, total: list.length }) : `${s.accounts.length} / ${MAX_ACCOUNTS}`);
  // The usage warning (T-0180, spec 8B): the chip's threshold, its forecast, its OS notification, and moving work off an account past it.
  const warn = grp(`
      ${row(t('acc.warnAt'), 'set-uwarn', segc('set-uwarn', String(st.usageWarnAt), WARN_LEVELS.map((n) => ({ value: String(n), label: `${n}%` })), t('acc.warnAt')))}
      ${row(t('acc.forecast'), 'set-ufc', sw('set-ufc', st.usageForecast))}
      ${row(t('acc.usageNoti'), 'set-unoti', sw('set-unoti', st.usageNotify))}
      ${row(t('acc.usageSwitch'), 'set-uswitch', sw('set-uswitch', st.usageSwitch))}
      ${row(t('acc.usageHold'), 'set-uhold', sw('set-uhold', st.usageHold))}
      ${row(t('acc.holdAt'), 'set-uholdat', segc('set-uholdat', String(st.usageHoldAt), HOLD_LEVELS.map((n) => ({ value: String(n), label: t(`acc.holdAt.${n}`) })), t('acc.holdAt')))}`, t('acc.usageWarn'));
  const budget = grp(`
      ${row(t('acc.taskBudget'), 'set-tbudget', stepper('set-tbudget', st.taskBudgetUsd, 0, BUDGET_MAX, t('acc.taskBudget'), 'set.unitUsd', 'set.none'))}
      ${row(t('acc.dayBudget'), 'set-dbudget', stepper('set-dbudget', st.dayBudgetUsd, 0, BUDGET_MAX, t('acc.dayBudget'), 'set.unitUsd', 'set.none'))}`, t('acc.budget'));
  const accounts = `${none}${grp(cards(signedIn) || `<div class="srow"><span class="lbl muted">${t('acc.none')}</span></div>`, `${t('acc.registered')} <small>${esc(count(signedIn))}</small>`)}${warn}${budget}
    ${full ? '' : grp(`
      ${methods.length < 2 ? '' : row(t('acc.method'), 'acc-kind', segc('acc-kind', ui.accKind, methods, t('acc.method'), 'data-change="acc-kind"'))}
      ${row(t('acc.name'), 'acc-label', `<input class="inp w" id="acc-label" placeholder="${t('acc.namePh')}">`)}
      ${row(t('acc.plan'), 'acc-plan', segc('acc-plan', 'team', PLAN_OPTS, t('acc.plan')), 'acc-plan-row')}
      ${row(t('acc.token'), 'acc-token', `<input class="inp w" id="acc-token" type="password" placeholder="sk-ant-…" autocomplete="off" spellcheck="false">`, 'acc-token-row')}
      <div class="srow end"><button class="btn btn-lg btn-primary" data-action="acc-add" id="acc-add-btn">${t('acc.addToken')}</button><button class="btn btn-lg btn-primary" data-action="acc-add-login" id="acc-login-btn">${t('acc.addLogin')}</button><button class="btn btn-lg btn-primary" data-action="acc-add-chatgpt" id="acc-chatgpt-btn">${t('acc.addChatgpt')}</button></div>`, t('acc.add'))}`;

  const ollama = ollamaPane(row, grp, { banner: servers.length ? none : '', cards: cards(servers), count: count(servers), servers, full });

  const models = `${grp(`
      ${row(t('set.modelList'), 'set-mlist', `<span class="sval${ui.models.error ? ' bad' : ''}" id="set-mlist">${modelsStatusHtml()}</span>${iconBtn('models-refresh', 's-refresh', t('diff.refresh'))}`)}`)}
    ${grp(`
      ${row(t('set.model'), 'set-dm', modelPicker('set-dm', st.dispatcherModel, 'Dispatcher'))}
      ${row(t('set.effort'), 'set-de', segc('set-de', st.dispatcherEffort, effortOpts(), t('set.effort')), 'wrap')}`, 'Dispatcher')}
    ${grp(`
      ${row(t('set.model'), 'set-wm', modelPicker('set-wm', st.workerModel, 'Worker'))}
      ${row(t('set.design'), 'set-fm', modelPicker('set-fm', st.designModel, t('set.design')))}
      ${row(t('set.defaultEffort'), 'set-we', segc('set-we', st.workerEffort, effortOpts(), t('set.effort')), 'wrap')}
      ${row(t('set.effortPerTask'), 'set-ept', sw('set-ept', st.effortPerTask))}`, t('set.workers'))}`;

  /* ---------- Work: how Workers run, what they ask before, where they work ---------- */

  const workers = `${grp(`
      ${row(t('set.maxWorkers'), 'set-maxw', stepper('set-maxw', st.maxWorkers, MAX_WORKERS_MIN, MAX_WORKERS_MAX, t('set.maxWorkers')))}
      ${row(t('set.waitSlot'), 'set-wslot', stepper('set-wslot', st.waitSlotMinutes, 0, WAIT_SLOT_MAX, t('set.waitSlot'), 'set.unitMin'))}
      ${row(t('set.pauseSlot'), 'set-pslot', sw('set-pslot', st.pauseFreesSlot !== false))}
      ${row(t('set.keepAwake'), 'set-awake', sw('set-awake', st.keepAwake !== false), 'note')}`, t('set.capRun'))}${grp(`
      ${row(t('set.selfReview'), 'set-srev', sw('set-srev', st.selfReview))}`, t('set.capReview'))}`;

  const permissions = grp(
    ASK_RULES.map((r) => row(cap1(t(r)), `ask-${r}`, `<input class="switch ask-rule" id="ask-${r}" data-rule="${r}" type="checkbox" ${st.askOff.includes(r) ? '' : 'checked'}>`)).join(''), t('set.alwaysAsk'));

  const workspace = `${grp(`
      ${row(t('set.home'), 'set-home-v', `<input type="hidden" id="set-home" value="${esc(st.home)}"><span class="sval path" id="set-home-v" tabindex="0" aria-label="${esc(`${t('set.home')}: ${st.home}`)}" data-tip="${esc(st.home)}">${esc(midPath(st.home))}</span>${iconBtn('pick-home', 's-pencil', t('choose'))}`)}
      ${row(t('set.archive'), 'set-arch', stepper('set-arch', st.archiveDays, 0, 90, t('set.archive'), 'set.unitDays'))}`, t('set.capFolders'))}${grp(workspaceRows(row), t('set.capOpen'))}${grp(`
      ${row(t('set.shellProfile'), 'set-shprof', sw('set-shprof', st.shellProfile !== false))}
      ${row(t('set.shellRelay'), 'set-shrelay', segc('set-shrelay', st.shellRelay, RELAY_WHEN.map((x) => ({ value: x, label: t(`set.shellRelay.${x}`) })), t('set.shellRelay')))}`, t('set.capShell'))}`;

  /* ---------- App: the window itself ---------- */

  const general = grp(`
      ${row(t('set.language'), 'set-lang', segc('set-lang', st.language, [{ value: 'en', label: 'English' }, { value: 'ko', label: '한국어' }], t('set.language')))}
      ${row(t('set.background'), 'set-bg', sw('set-bg', st.background))}
      ${row(t('set.openAtLogin'), 'set-login', sw('set-login', st.openAtLogin))}
      ${row(t('set.quickKey'), 'set-qkey', `<input class="inp w" id="set-qkey" value="${esc(quickKeyLabel(st.quickKey, isMac))}" spellcheck="false" autocomplete="off">`)}`);

  const display = `<div class="te-rest"${te.open ? ' hidden' : ''}>${grp(`
      ${themeRows(row, st)}
      ${row(t('set.font'), 'set-font', `<span class="combo"><input class="inp" id="set-font" value="${esc(st.fontFamily)}" placeholder="${t('set.fontSystem')}" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false">${iconButton('', 's-updown', t('set.font'), { place: 'field', cls: 'combo-btn', attrs: ' data-combo="set-font" tabindex="-1"' })}</span>`)}
      ${row(t('set.fontSize'), 'set-fsize', `${iconBtn('font-reset', 's-undo', t('set.fontReset'))}${stepper('set-fsize', st.fontSize, FONT_SIZE_MIN, FONT_SIZE_MAX, t('set.fontSize'))}`)}`)}
    <div class="fprev" aria-hidden="true"><span class="me">${t('set.preview1')}</span><span class="ai">${t('set.preview2')}</span></div>${customGroup(grp)}${mascotGroups(row, grp, sw, segc, st)}</div>${themeEditor()}`;

  const alerts = `${grp(`
      ${row(t('set.osNoti'), 'set-noti', sw('set-noti', st.notifications))}
      ${row(t('set.notiResults'), 'set-nres', sw('set-nres', st.notifyDone))}
      ${row(t('set.quiet'), 'set-qfrom', `<input class="inp time" id="set-qfrom" value="${esc(st.quietFrom)}" placeholder="--:--" inputmode="numeric" aria-label="${t('set.quietFrom')}"><span class="dash" aria-hidden="true">–</span><input class="inp time" id="set-qto" value="${esc(st.quietTo)}" placeholder="--:--" inputmode="numeric" aria-label="${t('set.quietTo')}">`)}`)}${grp(`
      ${row(t('set.sound'), 'set-sound', `<button class="btn btn-icon" data-action="sound-test" data-tip="${t('set.soundTest')}" aria-label="${t('set.soundTest')}">${sym('s-play')}</button>${segc('set-sound', st.sound, DECISION_SOUNDS.map((x) => ({ value: x, label: t(`sound.${x}` as Key) })), t('set.sound'), 'data-change="sound-kind"')}`, 'wrap')}
      ${row(t('set.soundFile'), 'set-sfile', `<input class="inp w" id="set-sfile" value="${esc(st.customSound)}" placeholder="mp3, wav, ogg, m4a">${iconBtn('pick-sound', 's-pencil', t('choose'))}`, 'custom-row')}
      ${row(t('set.doneSound'), 'set-dsound', `<button class="btn btn-icon" data-action="sound-test" data-v="done" data-tip="${t('set.soundTest')}" aria-label="${t('set.soundTest')}">${sym('s-play')}</button>${segc('set-dsound', st.doneSound, DONE_SOUNDS.map((x) => ({ value: x, label: t(`sound.${x}` as Key) })), t('set.doneSound'))}`, 'wrap dsound-row')}
      ${row(t('set.volume'), 'set-vol', slider('set-vol', st.soundVolume, t('set.volume')), 'vol')}`, t('set.capSounds'))}`;

  /* ---------- Connections: what the app remembers and what it talks to ---------- */

  const ci = ui.claude;
  const rulesText = !ci ? '…' : ci.rules.length ? ci.rules.join(', ') : t('set.claudeNoRules');
  const memory = `${grp(`
      ${row(t('set.memFolder'), 'set-memdir', `<span class="sval" id="set-memdir" data-tip="${esc(st.home)}">${esc(shortPath(`${st.home}/memory`))}</span>${iconBtn('reveal-memory', 's-folder', t('set.open'))}`)}
      ${row(t('set.memRemote'), 'set-mem', `<input class="inp w" id="set-mem" value="${esc(st.memoryRemote)}" placeholder="https://github.com/me/agent-memory.git">`)}
      <div id="set-msync" hidden></div>
      ${row(t('set.memSuggest'), 'set-msug', sw('set-msug', st.memorySuggest))}`, t('set.ideMemory'))}
    ${grp(`
      ${row(t('set.claudeRules'), 'set-crules', `<span class="sval${ci && !ci.rules.length ? ' muted' : ''}" data-tip="${esc(ci ? ci.home : '')}">${esc(rulesText)}</span>${sw('set-crules', st.claudeRules)}`)}
      ${row(t('set.claudeMemory'), 'set-cmem', sw('set-cmem', st.claudeMemory))}
      ${row(t('set.claudeFolder'), 'set-cdir', `<span class="sval" id="set-cdir" data-tip="${esc(ci ? ci.home : '')}">${esc(ci ? shortPath(ci.home, 2) : '…')}</span>${iconBtn('reveal-claude', 's-folder', t('set.open'))}`)}`, 'Claude Code')}`;

  const integrations = `${grp(`
      ${row(t('set.ghHost'), 'set-gh', `<input class="inp w" id="set-gh" value="${esc(st.githubHost)}" placeholder="github.com">`)}`, 'GitHub')}${grp(`
      ${row(t('set.jiraUrl'), 'set-jurl', `<input class="inp w" id="set-jurl" value="${esc(st.jiraUrl)}" placeholder="https://company.atlassian.net" spellcheck="false" autocomplete="off">`)}
      ${row(t('set.jiraEmail'), 'set-jmail', `<input class="inp w" id="set-jmail" value="${esc(st.jiraEmail)}" placeholder="${t('set.jiraEmailPh')}" spellcheck="false" autocomplete="off">`)}
      ${row(t('set.jiraToken'), 'set-jtok', `<input class="inp w" id="set-jtok" type="password" placeholder="${st.jiraTokenSet ? t('set.jiraTokenSet') : ''}" autocomplete="off" spellcheck="false">${st.jiraTokenSet ? iconBtn('jira-token-clear', 's-x', t('set.jiraTokenClear')) : ''}`)}`, 'Jira')}${telegramGroup()}${grp(`
      ${row(t('set.claudeConnectors'), 'set-cconn', sw('set-cconn', st.claudeConnectors))}
      ${row(t('set.artifactAutoReply'), 'set-creply', sw('set-creply', st.artifactAutoReply))}`, 'claude.ai')}`;

  /* ---------- About: the app's own state ---------- */

  const about = `${grp(`<div id="pre-rows">${preflightRows()}</div>`, `${t('pre.title')}<button class="btn btn-icon btn-sm clear-x always" data-action="preflight-run" data-tip="${t('diff.refresh')}" aria-label="${t('diff.refresh')}"><svg><use href="#s-refresh"/></svg></button>`)}${grp(`
      ${row(t('upd.version'), 'set-ver-v', `<span class="sval" id="set-ver-v" tabindex="0">${ui.version ? `v${esc(ui.version)}` : ''}</span>`)}
      ${row(t('set.updateCheck'), 'set-upd', sw('set-upd', st.updateCheck))}
      <div id="upd-rows">${updateRows()}</div>`, t('upd.group'))}${grp(`
      ${row(t('set.diag'), 'set-diag', `<button class="btn btn-lg" id="set-diag" data-action="diag-export">${t('set.diagExport')}</button>`)}`)}`;

  const body: Record<Pane, string> = {
    accounts, ollama, models, workers, permissions, workspace, general, display, alerts,
    voice: voicePane(row, grp, segc), memory, integrations, about,
  };
  // A mark on the pane that holds what is wrong: no account yet, or a tool the app needs is missing.
  const dot = (id: Pane) => ((id === 'accounts' && s.setupNeeded) || (id === 'about' && s.preflightFailed) ? '<i class="dot"></i>' : '');
  const nav = navGroups().map((g) => `<div class="snav-g" role="group" data-g="${g.id}"${g.key ? ` aria-labelledby="snav-h-${g.id}"` : ''}>${g.key ? `<span class="snav-h" id="snav-h-${g.id}">${t(g.key)}</span>` : ''}${g.panes.map((p) => `<button class="snav-i${ui.pane === p.id ? ' on' : ''}" data-action="pane" data-id="${p.id}"${ui.pane === p.id ? ' aria-current="page"' : ''}>${sym(p.glyph)}<span>${t(p.key)}</span>${dot(p.id)}</button>`).join('')}</div>`).join('');

  return `<header class="stopbar drag">
      <button class="btn btn-lg sback" data-action="close-settings">${sym('s-back')}${t('set.back')}${caps('Esc')}</button>
      <h1>${sym('s-gear')}<span>${t('set.title')}</span></h1>
    </header>
    <div class="sbody">
      <nav class="snav" aria-label="${t('set.title')}">
        <label class="search ssearch">${sym('s-search')}<input id="set-q" type="search" placeholder="${t('set.search')}" aria-label="${t('set.search')}" value="${esc(ui.setQ)}"></label>
        ${nav}
        <p class="snav-none" id="set-none" role="status" hidden>${t('search.none')}</p>
        <span class="ver"><span id="ver-n">${ui.version ? `v${esc(ui.version)}` : ''}</span><span id="ver-upd">${updateLink('upd')}</span></span>
      </nav>
      <main class="spanes"><div class="sinner">${PANES.map((p) => pane(p.id, body[p.id])).join('')}</div></main>
    </div>
    ${ui.accRename ? '<div class="click-catch" data-action="acc-dismiss"></div>' : ''}
    ${removeDialog()}
    ${restartDialog()}
    ${telegramDialog()}`;
}

/** After the IDE home folder changes: it takes effect on the next launch. */
export function restartDialog() {
  if (!ui.restartAsk) return '';
  return `<div class="dlg-back" data-action="restart-later"></div>
  <div class="dlg" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t">
    ${dlgHead({ id: 'dlg-t', title: t('set.restartTitle'), lead: tile('s-refresh', 'acc') })}
    <div class="pp-bd"><p>${t('set.restartBody')}</p></div>
    <footer class="pp-ft dlg-btns"><button class="btn" data-action="restart-later">${t('set.restartLater')}</button><button class="btn btn-primary" data-action="restart-now">${t('set.restartNow')}</button></footer>
  </div>`;
}

/** Re-render the settings window, keeping unsaved field values. */
/** Claude Code rule files for the Memory pane; read each time Settings opens. */
export async function loadClaudeInfo() {
  ui.claude = (await call<ClaudeInfo>('claude:info')) ?? null;
  // Not under a list the user just opened (Display's theme list, for one): it would close it.
  whenPopClosed(() => { if (ui.settingsShown) openSettings(); });
}

export let sheetTimer: number | undefined;

export function openSettings(pane?: Pane) {
  // A state update while a name is being typed with an IME waits for the syllable (core.ts, holdWhileComposing).
  if (!pane && ui.settingsShown && holdWhileComposing($('#sheet'), () => { if (ui.settingsShown) openSettings(); }, 'input, textarea')) return;
  if (pane) ui.pane = cleanPane(pane);
  // Each time the window opens (button, shortcut or first run), not on every re-render.
  if (!ui.settingsShown) { void loadClaudeInfo(); void loadPreflight(); void refreshEditors(); loadPane(ui.pane); }
  closePop();
  const root = $('#sheet');
  const keep = new Map<string, string | boolean>();
  if (ui.settingsShown) root.querySelectorAll<HTMLInputElement>('.spanes input').forEach((el) => { if (el.id && el.id !== 'acc-rename') keep.set(el.id, el.type === 'checkbox' ? el.checked : el.value); });
  // An account's name being typed stays through a redraw the user did not ask for.
  const naming = document.getElementById('acc-rename') as HTMLInputElement | null;
  layerOpen('settings');
  syncMascot();
  const had = root.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
  const focusId = had?.id ?? '';
  // A choice in a segmented control has no id: its group and value find it again. A theme editor's control (a theme's
  // delete, a colour swatch) by its kind, its theme and its token (T-0323).
  const teSel = (d: DOMStringMap) => `[data-te="${CSS.escape(d.te ?? '')}"]${d.id ? `[data-id="${CSS.escape(d.id)}"]` : ''}${d.tok ? `[data-tok="${CSS.escape(d.tok)}"]` : ''}`;
  const focusSel = !had || focusId ? null : had.dataset.segc ? `[data-segc="${had.dataset.segc}"][data-v="${CSS.escape(had.dataset.v ?? '')}"]` : had.dataset.te ? teSel(had.dataset) : focusSelector(had.tagName, had.dataset);
  const scroll = root.querySelector('.spanes')?.scrollTop ?? 0;
  clearTimeout(sheetTimer);
  root.classList.remove('closing');
  if (!ui.settingsShown) swapIn(root);
  ui.settingsShown = true;
  root.innerHTML = settingsHtml();
  renderMemSync();
  keep.forEach((v, id) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (!el) return;
    if (el.type === 'checkbox') el.checked = v as boolean; else el.value = v as string;
  });
  syncSegs(root);
  const vol = document.getElementById('set-vol') as HTMLInputElement | null;
  if (vol) syncSlider(vol);
  const ren = document.getElementById('acc-rename') as HTMLInputElement | null;
  if (ren && naming && ren.dataset.id === naming.dataset.id) {
    const sel = [naming.selectionStart, naming.selectionEnd] as const;
    ren.value = naming.value;
    ren.focus();
    ren.setSelectionRange(...sel);
  } else if (ren) { ren.focus(); ren.select(); } else if (focusId) document.getElementById(focusId)?.focus(); else if (focusSel) root.querySelector<HTMLElement>(focusSel)?.focus();
  if (!pane) scrollQuietly(root.querySelector<HTMLElement>('.spanes')!, scroll);
  syncSoundRows();
  markQuiet();
  syncAccRows();
  filterPanes();
  root.hidden = false;
  document.body.classList.add('modal');
  // The keyboard goes where the eyes are: into a dialog over the sheet, or to the pane that is open.
  const over = root.querySelector<HTMLElement>('.dlg[aria-modal="true"]');
  if (over) layerFocus(over, over.querySelector<HTMLElement>('.dlg-btns .btn'));
  else layerFocus(root, root.querySelector<HTMLElement>('.snav-i.on') ?? root.querySelector<HTMLElement>('.snav-i'));
  syncAccMenu(root);
  if (!ui.version) void call<string>('app:version').then((v) => { if (v) { ui.version = v; for (const el of root.querySelectorAll('#ver-n, #set-ver-v')) el.textContent = `v${v}`; } });
  void installedFonts().then(() => { const f = document.getElementById('set-font') as HTMLInputElement | null; if (f) markFont(f); });
}

/** The account whose menu was open at the last draw. */
let accMenuWas = '';

/**
 * An account's menu is drawn with its card (`ui.accMenu`), at its button by the styles, and is of the kind of what asks
 * inside Settings: Back closes it and Settings stays. However it closes, the keyboard goes back to its button, unless
 * its choice asks for a name or a yes.
 */
const accPop = anchoredPop({
  name: 'account-menu', kind: 'ask', refocus: 'always',
  back: () => (ui.settingsShown && !ui.accRename && !ui.accRemove ? accButton() : null),
  closed: () => { if (ui.settingsShown && ui.accMenu) { ui.accMenu = null; openSettings(); } },
});
const accButton = () => document.querySelector<HTMLElement>(`#sheet [data-action="acc-menu"][data-id="${CSS.escape(accMenuWas)}"]`);

/** Settings has been drawn: the menu in it opens, goes on in its new element, or has closed. */
function syncAccMenu(root: HTMLElement) {
  const menu = root.querySelector<HTMLElement>('.acc-more .menu');
  if (!menu || !ui.accMenu) { accPop.close(); return; }
  const opens = !accPop.isOpen() || accMenuWas !== ui.accMenu;
  accMenuWas = ui.accMenu;
  accPop.open(menu, accButton, () => { /* placed by the styles */ });
  // The keys of every menu (C4): arrows, Home and End move; Tab leaves and closes it.
  menu.addEventListener('keydown', (e) => {
    if (menuKeys(e, menu)) { e.stopPropagation(); return; }
    if (e.key === 'Tab') accPop.close();
  });
  if (opens) menu.querySelector<HTMLElement>('.menu-item')?.focus();
}

export function syncSlider(el: HTMLInputElement) {
  el.style.setProperty('--val', `${el.value}%`);
  const out = el.parentElement?.querySelector('output');
  if (out) out.textContent = el.value;
}

export function syncAccRows() {
  const kind = ($('#acc-kind') as HTMLInputElement | null)?.value ?? 'token';
  document.querySelectorAll<HTMLElement>('.acc-token-row').forEach((el) => { el.hidden = kind !== 'token'; });
  // A ChatGPT account's plan comes from Codex.
  document.querySelectorAll<HTMLElement>('.acc-plan-row').forEach((el) => { el.hidden = kind === 'chatgpt'; });
  const show = (id: string, on: boolean) => { const el = document.getElementById(id); if (el) el.hidden = !on; };
  show('acc-add-btn', kind === 'token');
  show('acc-login-btn', kind === 'login');
  show('acc-chatgpt-btn', kind === 'chatgpt');
}

export function syncSoundRows() {
  const kind = ($('#set-sound') as HTMLInputElement | null)?.value;
  document.querySelectorAll<HTMLElement>('.custom-row').forEach((el) => { el.hidden = kind !== 'custom'; });
  // "Notify when a task ends" off: no task-end sound plays, so there is none to choose or to try.
  const ends = ($('#set-nres') as HTMLInputElement | null)?.checked ?? true;
  document.querySelectorAll<HTMLElement>('.dsound-row').forEach((el) => {
    el.classList.toggle('off', !ends);
    el.querySelectorAll('button').forEach((b) => { b.disabled = !ends; });
  });
}

/** Do-not-disturb needs both times: with one only it is off, and the empty side says why. */
export function markQuiet() {
  const from = document.getElementById('set-qfrom') as HTMLInputElement | null;
  const to = document.getElementById('set-qto') as HTMLInputElement | null;
  if (!from || !to) return;
  const a = !!from.value.trim(), b = !!to.value.trim();
  if (!a) markBad(from, b);
  if (!b) markBad(to, a);
}

/* Settings save as they change: switches, segments, pickers and steppers at once; typed text after a
   short pause or when the field loses focus; the home folder only when it loses focus or is picked. */

export let saveTimer = 0;

export function saveSoon(delay = 600) {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void saveSettingsNow(), delay);
}

export async function saveSettingsNow() {
  clearTimeout(saveTimer);
  if (!ui.settingsShown || !S || !document.getElementById('set-lang')) return;
  const f = readSettingsForm() as Record<string, unknown>;
  const cur = S.settings as unknown as Record<string, unknown>;
  const patch = Object.fromEntries(Object.entries(f).filter(([k, v]) => v !== cur[k])) as Partial<ReturnType<typeof readSettingsForm>>;
  if (!Object.keys(patch).length) return;
  const langChanged = patch.language !== undefined;
  Object.assign(S.settings, patch); // the new values count before the state comes back (font, labels)
  applyTheme(S.settings);
  setCustomCache(null);
  if (langChanged) { ui.settingsShown = false; applyStaticText(); openSettings(); }
  const r = await call<{ restart: boolean; quickKeyOk?: boolean }>('settings:save', patch);
  if (patch.quickKey && r?.quickKeyOk === false) { toast(t('quick.taken'), true); markBad(document.getElementById('set-qkey'), true); }
  if (r?.restart && ui.settingsShown) { ui.restartAsk = true; openSettings(); }
}

/* ---------- Workspace: the editor and the terminal a Worker's folder opens in (item 3A) ---------- */

type Row = (label: string, forId: string, control: string, cls?: string) => string;

function ddPick(id: string, value: string, label: string, kind: 'editor' | 'terminal', face: string) {
  return `<span class="dd"><input type="hidden" id="${id}" value="${esc(value)}">${ddTrigger(face, label, { attrs: ` data-dd="${id}" data-pick="${kind}"` })}</span>`;
}

function editorFace(id: EditorId, cmd: string) {
  if (id === 'custom') return `<span>${t('set.editorCustom')}</span>`;
  const l = editorLabel(id, cmd);
  return `${badge(id, l.badge)}<span>${esc(l.name)}</span>`;
}

function workspaceRows(row: Row) {
  const st = S!.settings;
  // A preset that is not on this computer shows its command, marked, so it can be fixed here; a custom one always.
  const missing = editorsFound[st.editor] === false && (st.editor !== 'custom' || !!st.editorCmd);
  const showCmd = st.editor === 'custom' || missing;
  const cmd = st.editor === 'custom' ? st.editorCmd : presetTemplate(st.editor);
  const warn = missing ? `<span class="ewarn" role="alert">${sym('s-alert')}${esc(t('set.editorMissing', { prog: editorProgram(st.editor, st.editorCmd) }))}</span>` : '';
  return `${row(t('set.editor'), 'set-editor', ddPick('set-editor', st.editor, t('set.editor'), 'editor', editorFace(st.editor, st.editorCmd)))}
    ${showCmd ? row(t('set.editorCmd'), 'set-ecmd', `${warn}<input class="inp w mono${missing ? ' is-warning' : ''}" id="set-ecmd" value="${esc(cmd)}" placeholder="code -n {path}" spellcheck="false" autocomplete="off"${missing ? ' aria-invalid="true"' : ''}>`, 'ecmd') : ''}
    ${row(t('set.terminal'), 'set-term', ddPick('set-term', st.terminal, t('set.terminal'), 'terminal', `<span>${esc(terminalName(st.terminal))}</span>`))}`;
}

/** Saves a pick from a list at once and draws Settings again for it. */
function saveAndRedraw() {
  void saveSettingsNow().then(() => { if (ui.settingsShown) openSettings(); });
}

/** The theme list of a Display row (ui/themes.ts). */
export function openThemeList(btn: HTMLElement) {
  openThemePicker(btn, saveAndRedraw);
}

/** One theme or the OS's (ui/themes.ts). */
export function themeModeChanged(mode: string) {
  pickThemeMode(mode, saveAndRedraw);
}

/** The editor or terminal list of the Workspace group. Picking saves at once; the rows are drawn again for it. */
export function openWorkspacePicker(btn: HTMLElement) {
  if (pop.owner === btn) { closePop(); return; }
  const inp = document.getElementById(btn.dataset.dd!) as HTMLInputElement | null;
  if (!inp) return;
  const items: Opt[] = btn.dataset.pick === 'editor'
    ? [...EDITORS.map((e) => ({ value: e.id, label: e.name, html: badge(e.id, e.badge) })), { value: 'custom', label: t('set.editorCustom') }]
    : terminalsFor(ide.platform).map((x) => ({ value: x.id, label: terminalName(x.id) }));
  openPop(btn, items, inp.value, (v) => {
    if (v === inp.value) return;
    inp.value = v;
    // A preset picked over a shown command: that command is the old editor's, not an edit that makes it custom.
    if (btn.dataset.pick === 'editor' && v !== 'custom') document.getElementById('set-ecmd')?.closest('.srow')?.remove();
    void saveSettingsNow().then(() => { if (ui.settingsShown) openSettings(); });
  }, 220);
}

/** The editor the form asks for: typing a command other than the preset's makes it a custom one. */
function formEditor() {
  const st = S!.settings;
  const picked = cleanEditor(($('#set-editor') as HTMLInputElement | null)?.value ?? st.editor);
  const field = document.getElementById('set-ecmd') as HTMLInputElement | null;
  const typed = field ? field.value.trim() : st.editorCmd;
  const custom = picked === 'custom' || (!!field && typed !== presetTemplate(picked));
  return { editor: custom ? 'custom' as const : picked, editorCmd: custom ? typed : st.editorCmd };
}

/** Which editors there are is read each time Settings opens; the rows are drawn again when that changed. */
export async function refreshEditors() {
  const before = JSON.stringify(editorsFound);
  await loadEditors();
  if (ui.settingsShown && JSON.stringify(editorsFound) !== before) openSettings();
}

/** A settings row's search words: its label and the names of its controls, not the values they hold. */
const rowWords = (r: Element) => [...r.querySelectorAll('.lbl, .scap')].map((x) => x.textContent ?? '').concat([...r.querySelectorAll('[aria-label], [title]')].map((x) => `${x.getAttribute('aria-label') ?? ''} ${x.getAttribute('title') ?? ''}`)).join(' ');

/** The first matching row of the pane on screen comes into view. */
function revealHit() {
  document.querySelector<HTMLElement>('.pane:not([hidden]) .srow.srow-hit')?.scrollIntoView({ block: 'nearest' });
}

/** Search box: keep only the sections with a match, ring the matching rows, and show the first one. */
export function filterPanes() {
  const q = ui.setQ.trim();
  const hits: Pane[] = [];
  document.querySelectorAll<HTMLButtonElement>('.snav-i').forEach((b) => {
    const id = b.dataset.id as Pane;
    const sec = document.querySelector(`.pane[data-pane="${id}"]`);
    let rowHit = false;
    sec?.querySelectorAll('.srow:not([hidden])').forEach((r) => { const on = !!q && searchHit(q, rowWords(r)); r.classList.toggle('srow-hit', on); rowHit ||= on; });
    // Beyond the rows: the pane's own name and headings, as one phrase.
    const words = [b.textContent ?? '', ...[...(sec?.querySelectorAll('.lbl, .scap, h2') ?? [])].map((x) => x.textContent ?? '')].join(' ').toLowerCase();
    const hit = !q || rowHit || words.includes(q.toLowerCase());
    b.hidden = !hit;
    if (hit) hits.push(id);
  });
  if (q && hits.length && !hits.includes(ui.pane)) showPane(hits[0]);
  else if (q) revealHit();
  // A heading stays only over a pane that is still listed.
  const groups = groupsShown(hits) as string[];
  document.querySelectorAll<HTMLElement>('.snav-g').forEach((g) => { g.hidden = !groups.includes(g.dataset.g ?? ''); });
  // Nothing matches: the list says so, and no pane stays on screen as if it were the answer.
  const none = !!q && !hits.length;
  const msg = document.getElementById('set-none');
  if (msg) msg.hidden = !none;
  const panes = document.querySelector<HTMLElement>('#sheet .sinner');
  if (panes) panes.hidden = none;
}

export function showPane(id: Pane) {
  ui.pane = id;
  document.querySelectorAll<HTMLElement>('.pane').forEach((p) => { p.hidden = p.dataset.pane !== id; if (!p.hidden) swapIn(p); });
  document.querySelectorAll<HTMLButtonElement>('.snav-i').forEach((b) => {
    const on = b.dataset.id === id;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  const sp = document.querySelector('.spanes');
  if (sp instanceof HTMLElement) scrollQuietly(sp, 0);
  if (ui.setQ.trim()) revealHit();
  loadPane(id);
}

/** What a pane reads when it comes on screen: the model list (the Ollama servers are read with it), the speech model. */
function loadPane(id: Pane) {
  if (id === 'models' || id === 'ollama') void loadModels('fresh');
  if (id === 'voice') void loadVoicePane();
}

/** What is open or asks inside Settings, the top one first. */
const settingsAsk = () => (ui.accRemove || ui.accRename ? 'account' : telegramAsking() ? 'telegram' : ui.restartAsk ? 'restart' : te.del && ui.pane === 'display' ? 'theme' : null);

/** Closes what asks inside Settings (an account's, the Telegram warning, the restart, a theme's delete), one at a time; Settings stays. */
function closeSettingsAsk() {
  // The focus goes back to what asked: the switch, or the theme's delete button.
  let back = '';
  switch (settingsAsk()) {
    case 'account': ui.accRemove = ui.accRename = null; break;
    case 'telegram': telegramClosed(); back = '#tg-on'; break;
    case 'restart': ui.restartAsk = false; break;
    case 'theme': back = `[data-te="del"][data-id="${CSS.escape(te.del)}"]`; te.del = ''; break;
    default: return;
  }
  openSettings();
  if (back) document.querySelector<HTMLElement>(`#sheet ${back}`)?.focus();
}
addLayer({ name: 'settings-ask', kind: 'ask', open: () => ui.settingsShown && !!settingsAsk(), close: closeSettingsAsk });
addLayer({ name: 'settings', kind: 'sheet', open: () => ui.settingsShown, close: closeSettings });

export function closeSettings() {
  void saveSettingsNow(); // reads the form before it goes away
  closePop();
  closeColorPick();
  ui.settingsShown = false;
  ui.accMenu = ui.accRename = ui.accRemove = null;
  accPop.close();
  ui.restartAsk = false;
  te.del = '';
  telegramClosed();
  ui.setQ = '';
  const sheet = $('#sheet');
  const gone = () => { sheet.hidden = true; sheet.innerHTML = ''; sheet.classList.remove('closing'); };
  const d = ms('--dur-fast');
  clearTimeout(sheetTimer);
  if (d) { sheet.classList.add('closing'); sheetTimer = window.setTimeout(gone, d); } else gone();
  document.body.classList.remove('modal');
  layerClose('settings');
  if (S) applyFont(S.settings.fontFamily, S.settings.fontSize);
  syncMascot();
}

/** The company GitHub host keeps only the host name: no scheme, path or capitals. */
export const hostOnly = (v: string) => v.trim().replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '').toLowerCase();

export function readSettingsForm() {
  const v = (id: string) => ($(`#${id}`) as HTMLInputElement).value.trim();
  return {
    language: v('set-lang') as Lang,
    home: v('set-home') || S!.settings.home,
    githubHost: hostOnly(v('set-gh')),
    // 0 = never.
    archiveDays: Math.min(90, Math.max(0, Math.round(stepNum($<HTMLInputElement>('#set-arch'))))) || 0,
    notifications: ($('#set-noti') as HTMLInputElement).checked,
    notifyDone: ($('#set-nres') as HTMLInputElement).checked,
    usageWarnAt: clampWarnAt(v('set-uwarn')),
    usageForecast: ($('#set-ufc') as HTMLInputElement).checked,
    usageNotify: ($('#set-unoti') as HTMLInputElement).checked,
    usageSwitch: ($('#set-uswitch') as HTMLInputElement).checked,
    usageHold: ($('#set-uhold') as HTMLInputElement).checked,
    usageHoldAt: clampHoldAt(v('set-uholdat')),
    quietFrom: typedTime(v('set-qfrom'), S!.settings.quietFrom),
    quietTo: typedTime(v('set-qto'), S!.settings.quietTo),
    background: ($('#set-bg') as HTMLInputElement).checked,
    openAtLogin: ($('#set-login') as HTMLInputElement).checked,
    keepAwake: ($('#set-awake') as HTMLInputElement).checked,
    pauseFreesSlot: ($('#set-pslot') as HTMLInputElement).checked,
    shellProfile: ($('#set-shprof') as HTMLInputElement).checked,
    shellRelay: cleanRelayWhen(v('set-shrelay')),
    updateCheck: ($('#set-upd') as HTMLInputElement).checked,
    // Shown only where this build can build main; elsewhere it stays as saved.
    ...(document.getElementById('set-usrc') ? { updateSource: cleanSource(v('set-usrc')) } : {}),
    // An unreadable shortcut keeps the one in use; the field shows it is not taken.
    quickKey: normalizeQuickKey(($('#set-qkey') as HTMLInputElement).value) ?? S!.settings.quickKey,
    jiraUrl: v('set-jurl'),
    jiraEmail: v('set-jmail'),
    askOff: [...document.querySelectorAll<HTMLInputElement>('.ask-rule')].filter((x) => !x.checked).map((x) => x.dataset.rule ?? ''),
    sound: v('set-sound') as SoundName,
    doneSound: v('set-dsound') as SoundName,
    customSound: v('set-sfile'),
    soundVolume: Number(v('set-vol')),
    memoryRemote: v('set-mem'),
    memorySuggest: ($('#set-msug') as HTMLInputElement).checked,
    voiceOn: ($('#set-von') as HTMLInputElement).checked,
    voiceMode: cleanVoiceMode(v('set-vmode')),
    voiceBy: cleanVoiceBy(v('set-vby')),
    voiceLang: cleanVoiceLang(v('set-vlang')),
    voiceCorrect: ($('#set-vfix') as HTMLInputElement).checked,
    dispatcherModel: v('set-dm'),
    workerModel: v('set-wm'),
    designModel: v('set-fm'),
    dispatcherEffort: v('set-de') as Effort,
    workerEffort: v('set-we') as Effort,
    effortPerTask: ($('#set-ept') as HTMLInputElement).checked,
    selfReview: ($('#set-srev') as HTMLInputElement).checked,
    maxWorkers: clampMaxWorkers(v('set-maxw')),
    waitSlotMinutes: clampWaitSlot(stepNum($<HTMLInputElement>('#set-wslot'))),
    taskBudgetUsd: clampBudget(stepNum($<HTMLInputElement>('#set-tbudget'))),
    dayBudgetUsd: clampBudget(stepNum($<HTMLInputElement>('#set-dbudget'))),
    fontFamily: normalizeFontFamily(v('set-font')),
    fontSize: clampFontSize(v('set-fsize')),
    theme: cleanTheme(v('set-theme'), S!.settings.customThemes.map((c) => c.id)),
    themeLight: cleanSlot(v('set-tlight'), S!.settings.customThemes, 'light'),
    themeDark: cleanSlot(v('set-tdark'), S!.settings.customThemes, 'dark'),
    claudeRules: ($('#set-crules') as HTMLInputElement).checked,
    claudeMemory: ($('#set-cmem') as HTMLInputElement).checked,
    claudeConnectors: ($('#set-cconn') as HTMLInputElement).checked,
    artifactAutoReply: ($('#set-creply') as HTMLInputElement).checked,
    ...formEditor(),
    terminal: (($('#set-term') as HTMLInputElement | null)?.value ?? S!.settings.terminal) as SettingsView['terminal'],
    ...readMascotForm(),
  };
}
