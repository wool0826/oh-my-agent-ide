// The Settings window.
import { MENU_SEP, anchoredPop, caps, dlgHead, mrow, tile } from './popup';
import type { ClaudeInfo, ModelList, AccountView, SettingsView } from '../../shared/types';
import { MAX_ACCOUNTS } from '../../shared/types';
import { ASK_RULES } from '../../shared/grants';
import { type Key } from '../../shared/i18n';
import { quickKeyLabel } from '../../shared/quickKey';
import { applyTheme, openThemePicker, pickThemeMode, themeRows } from './themes';
import { customGroup, te, themeEditor } from './themeEdit';
import { mascotGroups } from './mascotSettings';
import { syncMascot } from './mascot';
import { focusSelector } from '../../shared/focusKey';
import { inFolder, midPath } from '../../shared/pathText';
import { NO_BLOCKERS, checkFailed, mayApply, type ApplyBlockers } from '../../shared/update';
import { updateStatus } from './updateChip';
import { closeColorPick } from './colorPick';
import { refitFields } from './field';
import { syncBell } from './rail';
import { addLayer } from './close';
import { focusOver, layerClose, layerFocus, layerOpen } from './layer';
import { glideSoon, segc, syncSegs } from './segments';
import { uiValuesRow } from './uiValues';
import { clampFontSize, fontStack } from '../../shared/font';
import { closePop, installedFonts, markFont, menuKeys, openPop, Opt, pop, whenPopClosed } from './controls';
import { $, applyStaticText, call, cap1, errLine, esc, holdWhileComposing, ide, isMac, meterLevel, markBad, modelLabel, Pane, pct, placeToasts, S, scrollQuietly, setCustomCache, swapIn, sym, t, toast, ui, when, ddTrigger, iconButton } from './core';
import { patchElement } from './patch';
import { renderMemSync } from './memory';
import { loadPreflight, preflightRows } from './repos';
import { ms, offText, untilText, usageWindows } from './sidebar';
import { activeOf, allPaused, assignMode, runningOn } from '../../shared/accountPause';
import { telegramAsking, telegramClosed, telegramDialog, telegramGroup } from './telegram';
import { EDITORS, cleanEditor, editorLabel, editorProgram, presetTemplate, terminalsFor, type EditorId } from '../../shared/openWith';
import { badge, editorsFound, loadEditors, terminalName } from './openWith';
import { grp, iconBtn, readRows, row, sectionRows, syncNeeds } from './settingsRows';
import { loadVoicePane, voicePane } from './voiceSettings';
import { ollamaForget, ollamaKind, ollamaMeta, ollamaPane, ollamaPermitRows } from './ollama';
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
  refitFields();
}

export function previewFont() {
  applyFont($<HTMLInputElement>('#set-font').value, Number($<HTMLInputElement>('#set-fsize').value));
}

export const PLAN_OPTS: Opt[] = [{ value: 'team', label: 'Team' }, { value: 'enterprise', label: 'Enterprise' }];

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
  ], t('acc.assignOf', { name: a.label }), `data-change="acc-assign" data-id="${esc(a.id)}"`, 'seg-s', ` data-tip="${esc(t('acc.assign'))}"`);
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

/** Why the account in the add form was not added; it stays in the form until something is typed or picked there. */
let addError = '';

const addErrorHtml = () => (addError ? errLine(esc(addError), '', '', false) : '');

export function accAddError(text: string) {
  if (text === addError) return;
  addError = text;
  const el = document.getElementById('acc-add-err');
  if (el) el.innerHTML = addErrorHtml();
  syncAccRows();
}

/** An account was not added: the form says why, or a toast once that form is no longer on the screen. */
export function accAddFailed(kind: typeof ui.accKind, text: string) {
  if (ui.settingsShown && ui.accKind === kind) accAddError(text); else toast(text, true);
}

/** A folder as a row's value: its middle left out where it is long, whole in the tooltip and for a screen reader. */
const pathVal = (id: string, label: string, path: string) => `<span class="sval path" id="${id}" tabindex="0" aria-label="${esc(`${label}: ${path}`)}" data-tip="${esc(path)}">${esc(midPath(path))}</span>`;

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
  const warn = grp(sectionRows('accounts.warn', st), t('acc.usageWarn'));
  const budget = grp(sectionRows('accounts.budget', st), t('acc.budget'));
  // Adding one comes first while there is none (T-0651).
  const add = full ? '' : grp(`
      ${methods.length < 2 ? '' : row(t('acc.method'), 'acc-kind', segc('acc-kind', ui.accKind, methods, t('acc.method'), 'data-change="acc-kind"'))}
      ${row(t('acc.name'), 'acc-label', `<input class="inp w" id="acc-label" placeholder="${t('acc.namePh')}">`)}
      ${row(t('acc.plan'), 'acc-plan', segc('acc-plan', 'team', PLAN_OPTS, t('acc.plan')), 'acc-plan-row')}
      ${row(t('acc.token'), 'acc-token', `<input class="inp w" id="acc-token" type="password" placeholder="sk-ant-…" autocomplete="off" spellcheck="false" aria-describedby="acc-add-err">`, 'acc-token-row')}
      <div class="srow end"><div class="acc-err" id="acc-add-err" role="alert">${addErrorHtml()}</div><button class="btn btn-lg btn-primary" data-action="acc-add" id="acc-add-btn">${t('acc.addToken')}</button><button class="btn btn-lg btn-primary" data-action="acc-add-login" id="acc-login-btn">${t('acc.addLogin')}</button><button class="btn btn-lg btn-primary" data-action="acc-add-chatgpt" id="acc-chatgpt-btn">${t('acc.addChatgpt')}</button></div>`, t('acc.add'));
  const accounts = `${none}${grp(cards(signedIn) || `<div class="srow"><span class="lbl muted">${t('acc.none')}</span></div>`, `${t('acc.registered')} <small>${esc(count(signedIn))}</small>`)}${signedIn.length ? `${warn}${budget}${add}` : `${add}${warn}${budget}`}`;

  const ollama = ollamaPane({ banner: servers.length ? none : '', cards: cards(servers), count: servers.length ? count(servers) : '', servers, full });

  const models = `${grp(`
      ${row(t('set.modelList'), 'set-mlist', `<span class="sval${ui.models.error ? ' bad' : ''}" id="set-mlist">${modelsStatusHtml()}</span>${iconBtn('models-refresh', 's-refresh', t('diff.refresh'))}`)}`)}
    ${grp(sectionRows('models.dispatcher', st), 'Dispatcher')}
    ${grp(sectionRows('models.workers', st), t('set.workers'))}`;

  /* ---------- Work: how Workers run, what they ask before, where they work ---------- */

  const workers = `${grp(sectionRows('workers.run', st), t('set.capRun'))}${grp(sectionRows('workers.review', st), t('set.capReview'))}`;

  const permissions = grp(
    ASK_RULES.map((r) => row(cap1(t(r)), `ask-${r}`, `<input class="switch ask-rule" id="ask-${r}" data-rule="${r}" type="checkbox" ${st.askOff.includes(r) ? '' : 'checked'}>`)).join('') + sectionRows('permissions.ask', st), t('set.alwaysAsk'));

  const homeRow = () => row(t('set.home'), 'set-home-v', `<input type="hidden" id="set-home" value="${esc(st.home)}">${pathVal('set-home-v', t('set.home'), st.home)}${iconBtn('pick-home', 's-pencil', t('choose'))}`);
  const workspace = grp(sectionRows('workspace.folders', st, { home: { row: homeRow } }), t('set.capFolders'))
    + grp(workspaceRows(), t('set.capOpen')) + grp(sectionRows('workspace.shell', st), t('set.capShell'));

  /* ---------- App: the window itself ---------- */

  const general = grp(sectionRows('general.app', st, {
    quickKey: { control: () => `<input class="inp w" id="set-qkey" value="${esc(quickKeyLabel(st.quickKey, isMac))}" spellcheck="false" autocomplete="off">` },
  }));

  // The three themes are fields of one row or two (ui/themes.ts).
  const look = grp(sectionRows('display.look', st, {
    fontFamily: { control: () => `<span class="combo"><input class="inp" id="set-font" value="${esc(st.fontFamily)}" placeholder="${t('set.fontSystem')}" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false">${iconButton('', 's-updown', t('set.font'), { place: 'field', cls: 'combo-btn', attrs: ' data-combo="set-font" tabindex="-1"' })}</span>` },
    fontSize: { control: (c) => iconBtn('font-reset', 's-undo', t('set.fontReset')) + c },
    theme: { row: () => themeRows(st) },
    themeLight: { row: () => '' },
    themeDark: { row: () => '' },
  }) + uiValuesRow());
  const display = `<div class="te-rest"${te.open ? ' hidden' : ''}>${look}
    <div class="fprev" aria-hidden="true"><span class="me">${t('set.preview1')}</span><span class="ai">${t('set.preview2')}</span></div>${customGroup()}${mascotGroups(st)}</div>${themeEditor()}`;

  const time = (id: string, value: string, label: Key) => `<input class="inp time" id="${id}" value="${esc(value)}" placeholder="--:--" inputmode="numeric" aria-label="${t(label)}">`;
  const tryBtn = (attrs = '') => `<button class="btn btn-icon" data-action="sound-test"${attrs} data-tip="${t('set.soundTest')}" aria-label="${t('set.soundTest')}">${sym('s-play')}</button>`;
  const alerts = grp(sectionRows('alerts.notices', st, {
    // From and to are one row.
    quietFrom: { control: () => `${time('set-qfrom', st.quietFrom, 'set.quietFrom')}<span class="dash" aria-hidden="true">–</span>${time('set-qto', st.quietTo, 'set.quietTo')}` },
    quietTo: { row: () => '' },
  })) + grp(sectionRows('alerts.sounds', st, {
    sound: { control: (c) => tryBtn() + c },
    customSound: { control: (c) => c + iconBtn('pick-sound', 's-pencil', t('choose')) },
    doneSound: { control: (c) => tryBtn(' data-v="done"') + c },
  }), t('set.capSounds'));

  /* ---------- Connections: what the app remembers and what it talks to ---------- */

  const ci = ui.claude;
  const rulesText = !ci ? '…' : ci.rules.length ? ci.rules.join(', ') : t('set.claudeNoRules');
  const memFolder = row(t('set.memFolder'), 'set-memdir', `${pathVal('set-memdir', t('set.memFolder'), inFolder(st.home, 'memory'))}${iconBtn('reveal-memory', 's-folder', t('set.open'))}`);
  const claudeFolder = row(t('set.claudeFolder'), 'set-cdir', `${ci ? pathVal('set-cdir', t('set.claudeFolder'), ci.home) : '<span class="sval" id="set-cdir">…</span>'}${iconBtn('reveal-claude', 's-folder', t('set.open'))}`);
  const memory = grp(memFolder + sectionRows('memory.ide', st, {
    memoryRemote: { row: (r) => `${r}<div id="set-msync" hidden></div>` },
  }), t('set.ideMemory')) + grp(sectionRows('memory.claude', st, {
    claudeRules: { control: (c) => `<span class="sval${ci && !ci.rules.length ? ' muted' : ''}" data-tip="${esc(ci ? ci.home : '')}">${esc(rulesText)}</span>${c}` },
  }) + claudeFolder, 'Claude Code');

  // The token goes to the main process by itself (ui/events.ts): it is no setting of the form.
  const jiraToken = row(t('set.jiraToken'), 'set-jtok', `<input class="inp w" id="set-jtok" type="password" placeholder="${st.jiraTokenSet ? t('set.jiraTokenSet') : ''}" autocomplete="off" spellcheck="false">${st.jiraTokenSet ? iconBtn('jira-token-clear', 's-x', t('set.jiraTokenClear')) : ''}`);
  const integrations = grp(sectionRows('integrations.github', st), 'GitHub') + grp(sectionRows('integrations.jira', st) + jiraToken, 'Jira')
    + telegramGroup() + grp(sectionRows('integrations.claude', st), 'claude.ai');

  /* ---------- About: the app's own state ---------- */

  const about = `${grp(`<div id="pre-rows">${preflightRows()}</div>`, `${t('pre.title')}<button class="btn btn-icon btn-sm clear-x always" data-action="preflight-run" data-tip="${t('diff.refresh')}" aria-label="${t('diff.refresh')}"><svg><use href="#s-refresh"/></svg></button>`)}${grp(`
      ${row(t('upd.version'), 'set-ver-v', `<span class="sval" id="set-ver-v" tabindex="0">${ui.version ? `v${esc(ui.version)}` : ''}</span>`)}
      ${sectionRows('about.updates', st, { updateSource: { row: () => `<div class="srows" id="upd-rows">${updateRows()}</div>` } })}`, t('upd.group'))}${grp(`
      ${row(t('set.diag'), 'set-diag', `<button class="btn btn-lg" id="set-diag" data-action="diag-export">${t('set.diagExport')}</button>`)}`)}`;

  const body: Record<Pane, string> = {
    accounts, ollama, models, workers, permissions, workspace, general, display, alerts,
    voice: voicePane(), memory, integrations, about,
  };
  // A mark on the pane that holds what is wrong: no account yet, or a tool the app needs is missing.
  const dot = (id: Pane) => ((id === 'accounts' && s.setupNeeded) || (id === 'about' && s.preflightFailed) ? '<i class="dot"></i>' : '');
  const nav = navGroups().map((g) => `<div class="snav-g" role="group" data-g="${g.id}"${g.key ? ` aria-labelledby="snav-h-${g.id}"` : ''}>${g.key ? `<span class="snav-h" id="snav-h-${g.id}">${t(g.key)}</span>` : ''}${g.panes.map((p) => `<button class="snav-i${ui.pane === p.id ? ' on' : ''}" data-action="pane" data-id="${p.id}"${ui.pane === p.id ? ' aria-current="page"' : ''}>${sym(p.glyph)}<span>${t(p.key)}</span>${dot(p.id)}</button>`).join('')}</div>`).join('');

  return `<header class="stopbar drag">
      <button class="btn btn-lg sback" data-action="close-settings">${sym('s-back')}${t('set.back')}${caps('Esc')}</button>
      <h1 id="set-title">${sym('s-gear')}<span>${t('set.title')}</span></h1>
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
  const opens = !ui.settingsShown;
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
  if (opens) swapIn(root);
  ui.settingsShown = true;
  if (opens) placeToasts();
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
  syncNeeds();
  markQuiet();
  syncAccRows();
  filterPanes();
  root.hidden = false;
  document.body.classList.add('modal');
  // The keyboard goes where the eyes are: into a dialog over the sheet, or to the pane that is open. A state update that
  // draws the open sheet again leaves it in what lies over it (T-0896).
  const over = root.querySelector<HTMLElement>('.dlg[aria-modal="true"]');
  if (!opens && !pane && focusOver(root)) { /* it stays */ } else if (over) layerFocus(over, over.querySelector<HTMLElement>('.dlg-btns .btn'));
  // No account yet: Accounts opens on its token.
  else if (pane === 'accounts' && S!.setupNeeded && ui.accKind === 'token') layerFocus(root, document.getElementById('acc-token'));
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
  markBad(document.getElementById('acc-token'), !!addError && kind === 'token');
}

export function syncSoundRows() {
  const kind = ($('#set-sound') as HTMLInputElement | null)?.value;
  document.querySelectorAll<HTMLElement>('.custom-row').forEach((el) => { el.hidden = kind !== 'custom'; });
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

function ddPick(id: string, value: string, label: string, kind: 'editor' | 'terminal', face: string) {
  return `<span class="dd"><input type="hidden" id="${id}" value="${esc(value)}">${ddTrigger(face, label, { attrs: ` data-dd="${id}" data-pick="${kind}"` })}</span>`;
}

function editorFace(id: EditorId, cmd: string) {
  if (id === 'custom') return `<span>${t('set.editorCustom')}</span>`;
  const l = editorLabel(id, cmd);
  return `${badge(id, l.badge)}<span>${esc(l.name)}</span>`;
}

function workspaceRows() {
  const st = S!.settings;
  // A preset that is not on this computer shows its command, marked, so it can be fixed here; a custom one always.
  const missing = editorsFound[st.editor] === false && (st.editor !== 'custom' || !!st.editorCmd);
  const showCmd = st.editor === 'custom' || missing;
  const cmd = st.editor === 'custom' ? st.editorCmd : presetTemplate(st.editor);
  const warn = missing ? `<span class="ewarn" role="alert">${sym('s-alert')}${esc(t('set.editorMissing', { prog: editorProgram(st.editor, st.editorCmd) }))}</span>` : '';
  return sectionRows('workspace.open', st, {
    editor: { control: () => ddPick('set-editor', st.editor, t('set.editor'), 'editor', editorFace(st.editor, st.editorCmd)) },
    editorCmd: {
      control: () => `${warn}<input class="inp w mono${missing ? ' is-warning' : ''}" id="set-ecmd" value="${esc(cmd)}" placeholder="code -n {path}" spellcheck="false" autocomplete="off"${missing ? ' aria-invalid="true"' : ''}>`,
      row: (r) => (showCmd ? r : ''),
    },
    terminal: { control: () => ddPick('set-term', st.terminal, t('set.terminal'), 'terminal', `<span>${esc(terminalName(st.terminal))}</span>`) },
  });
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
export function closeSettingsAsk() {
  // The focus goes back to what asked: the account's ⋯, the switch, or the theme's delete button.
  let back = '';
  switch (settingsAsk()) {
    case 'account': back = `[data-action="acc-menu"][data-id="${CSS.escape(ui.accRemove ?? ui.accRename ?? '')}"]`; ui.accRemove = ui.accRename = null; break;
    case 'telegram': telegramClosed(); back = '#tg-on'; break;
    case 'restart': ui.restartAsk = false; break;
    case 'theme': back = `[data-te="del"][data-id="${CSS.escape(te.del)}"]`; te.del = ''; break;
    default: return;
  }
  openSettings();
  if (back) document.querySelector<HTMLElement>(`#sheet ${back}`)?.focus();
}
addLayer({ name: 'settings-ask', kind: 'ask', open: () => ui.settingsShown && !!settingsAsk(), close: closeSettingsAsk });
/** Escape in a search shows every pane again before it closes Settings; what asks goes first (by name, shared/layers.ts). */
function clearSearch() {
  ui.setQ = '';
  const q = document.getElementById('set-q') as HTMLInputElement | null;
  if (q) q.value = '';
  filterPanes();
}
addLayer({ name: 'settings-search', kind: 'ask', open: () => ui.settingsShown && !!ui.setQ, close: clearSearch });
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
  addError = '';
  ollamaForget();
  const sheet = $('#sheet');
  const gone = () => { sheet.hidden = true; sheet.innerHTML = ''; sheet.classList.remove('closing'); };
  const d = ms('--dur-fast');
  clearTimeout(sheetTimer);
  if (d) { sheet.classList.add('closing'); sheetTimer = window.setTimeout(gone, d); } else gone();
  document.body.classList.remove('modal');
  layerClose('settings');
  syncBell(); // the inbox under it is on screen again
  if (S) applyFont(S.settings.fontFamily, S.settings.fontSize);
  syncMascot();
  placeToasts();
}

/** What Settings asks for: the rows of the table, and by hand the always-ask switches and the editor with its command. */
export function readSettingsForm(): Partial<SettingsView> {
  return {
    ...readRows(),
    askOff: [...document.querySelectorAll<HTMLInputElement>('.ask-rule')].filter((x) => !x.checked).map((x) => x.dataset.rule ?? ''),
    ...formEditor(),
  };
}
