// Settings > Integrations > Telegram (decision 245): the switch, the bot token, the pairing code, the paired
// account and what it is sent (decision 246). The token goes to the main process once and is cleared from the field; the page never holds it.
import type { Key } from '../../shared/i18n';
import { codeLeft, showPairCode, type TelegramView } from '../../shared/remote';
import { REMOTE_EVENTS, type RemoteEvent } from '../../shared/remoteNotice';
import { call, esc, iconButton, keepFocus, keepInputs, patchInto, S, sym, t, toast, tryCall, switchHtml } from './core';
import { focusFirst, focusLost } from './layer';
import { dlgHead, tile } from './popup';
import { segc } from './segments';

const TONE: Record<TelegramView['status'], string> = { off: '', token: 'warning', pairing: 'accent', connected: 'success', retrying: 'warning', invalid: 'danger', elsewhere: 'danger' };

/** The warning before turning it on is open. */
let asking = false;
/** Just turned on from the warning: the focus goes on to the bot token as soon as its field is there. */
let toToken = false;
let tick = 0;

const view = (): TelegramView | undefined => S?.telegram;

const iconBtn = (action: string, glyph: string, label: string) => iconButton(action, glyph, label, { place: 'set' });

function rows(v: TelegramView): string {
  const row = (label: string, control: string, forId = '') => `<div class="srow">${forId ? `<label class="lbl" for="${forId}">${label}</label>` : `<span class="lbl">${label}</span>`}${control}</div>`;
  const out = [row(t('tg.on'), switchHtml(v.enabled, ' id="tg-on"'), 'tg-on')];
  if (!v.enabled) return out.join('');
  out.push(row(t('tg.token'), `<input class="inp w" id="tg-tok" data-keep="tg-tok" type="password" placeholder="${v.tokenSet ? esc(`${t('tg.tokenSet')}${v.bot ? ` · @${v.bot}` : ''}`) : '123456:ABC…'}" autocomplete="off" spellcheck="false">${v.tokenSet ? iconBtn('tg-clear', 's-trash', t('tg.tokenClear')) : ''}`, 'tg-tok'));
  if (v.owner) {
    out.push(row(t('tg.owner'), `<span class="sval" id="tg-owner">${esc(`${v.owner.name} · ${v.owner.id}`)}</span><button class="btn btn-lg" data-action="tg-disconnect">${t('tg.disconnect')}</button>`));
    out.push(row(t('tg.test'), iconBtn('tg-test', 's-up', t('tg.testSend'))));
  } else if (v.candidate) {
    out.push(row(t('tg.candidate'), `<span class="sval" id="tg-cand">${esc(`${v.candidate.name} · ${v.candidate.id}`)}</span>${iconBtn('tg-reject', 's-x', t('tg.reject'))}<button class="btn btn-lg btn-primary" data-action="tg-confirm">${t('tg.confirm')}</button>`));
  } else if (v.tokenSet && (v.status === 'pairing' || v.status === 'retrying')) {
    const code = v.code
      ? `<code class="tg-code" id="tg-code">${esc(showPairCode(v.code))}</code><span class="sval muted" id="tg-left" data-ends="${v.codeEnds ?? 0}">${codeLeft(v.codeEnds ?? 0, Date.now())}</span>${iconBtn('tg-copy', 's-doc', t('tg.codeCopy'))}${v.link ? `<button class="btn btn-icon btn-lg" data-action="open-url" data-href="${esc(v.link)}" data-tip="${t('tg.codeOpen')}" aria-label="${t('tg.codeOpen')}">${sym('s-external')}</button>` : ''}`
      : `<span class="sval muted" id="tg-code">${t('tg.codeNone')}</span>`;
    out.push(row(t('tg.code'), `${code}${iconBtn('tg-code', 's-refresh', t('tg.codeNew'))}`));
  }
  return out.join('');
}

/** What goes to the phone once paired: a switch per kind of news, and how much of it. */
function news(v: TelegramView): string {
  const sw = (e: RemoteEvent) => `<div class="srow"><label class="lbl" for="tg-ev-${e}">${t(`tg.ev.${e}` as Key)}</label>${switchHtml(!!v.prefs.events[e], ` id="tg-ev-${e}"`)}</div>`;
  const level = segc('tg-level', v.prefs.level, [{ value: 'title', label: t('tg.level.title') }, { value: 'summary', label: t('tg.level.summary') }], t('tg.level'));
  const sw2 = (id: string, key: 'tg.requests' | 'tg.buttons' | 'tg.files', on: boolean) => `<div class="srow"><label class="lbl" for="${id}">${t(key)}</label>${switchHtml(on, ` id="${id}"`)}</div>`;
  const req = sw2('tg-req', 'tg.requests', v.prefs.requests) + sw2('tg-btn', 'tg.buttons', v.prefs.buttons) + sw2('tg-files', 'tg.files', v.prefs.files);
  return `${req}${REMOTE_EVENTS.map(sw).join('')}<div class="srow"><span class="lbl">${t('tg.level')}</span>${level}</div>`;
}

function groupInner(v: TelegramView): string {
  const chip = v.status === 'off' ? '' : `<span class="pill" id="tg-st" role="status" data-tone="${TONE[v.status]}">${t(`tg.status.${v.status}` as Key)}</span>`;
  return `<h3 class="scap">Telegram${chip}</h3><div class="sgrp">${rows(v)}</div>${v.enabled && v.owner ? `<div class="sgrp" id="tg-news">${news(v)}</div>` : ''}`;
}

/** The group in the Notifications pane. */
export function telegramGroup(): string {
  const v = view();
  if (!v) return '';
  syncTick();
  return `<div class="sgrp-wrap" id="tg-grp">${groupInner(v)}</div>`;
}

/**
 * Any state update while Settings is open: what changed in the group (the status, the code, the account) is patched in,
 * and a token being typed stays in its field, with the focus and the caret (T-0607).
 */
export function drawTelegram() {
  const el = document.getElementById('tg-grp');
  const v = view();
  if (!el || !v) return;
  keepFocus(el, () => keepInputs(el, () => patchInto(el, groupInner(v))));
  syncTick();
  landOnToken();
}

function landOnToken() {
  if (!toToken || !document.getElementById('tg-tok')) return;
  toToken = false;
  // Not when the user has moved on meanwhile.
  if (focusLost() || document.activeElement?.id === 'tg-on') focusFirst('#tg-tok');
}

/** The time left on the code counts down once a second while it shows. */
function syncTick() {
  if (tick) return;
  tick = window.setInterval(() => {
    const left = document.getElementById('tg-left');
    if (!left) { clearInterval(tick); tick = 0; return; }
    left.textContent = codeLeft(Number(left.dataset.ends), Date.now());
  }, 1000);
}

/** The warning before the switch goes on: what leaves the computer, and that Telegram can read it. */
export function telegramDialog(): string {
  if (!asking) return '';
  return `<div class="dlg-back" data-action="tg-warn-no"></div>
  <div class="dlg" role="alertdialog" aria-modal="true" aria-labelledby="tg-dlg-t">
    ${dlgHead({ id: 'tg-dlg-t', title: t('tg.warnTitle'), lead: tile('s-alert', 'dan') })}
    <div class="pp-bd"><ul class="dlg-list whole"><li>${t('tg.warn1')}</li><li>${t('tg.warn2')}</li></ul></div>
    <footer class="pp-ft dlg-btns"><button class="btn" data-action="tg-warn-no">${t('cancel')}</button><button class="btn btn-danger-fill" data-action="tg-warn-yes">${t('tg.warnOn')}</button></footer>
  </div>`;
}

/** Saves a choice of what goes to the phone. Not saved: the group shows the one in use again. */
async function prefer(change: object) {
  const r = await tryCall('telegram:prefs', change);
  if (r.ok) return;
  toast(r.error, true);
  const el = document.getElementById('tg-grp');
  const v = view();
  if (el && v) keepInputs(el, () => { el.innerHTML = groupInner(v); });
}

/** A change in the group; true when it was one of its fields. `redraw` draws Settings again (for the dialog). */
export async function telegramChange(el: HTMLInputElement, redraw: () => void): Promise<boolean> {
  if (el.id === 'tg-on') {
    if (el.checked) { el.checked = false; asking = true; redraw(); } else await call('telegram:enable', false);
    return true;
  }
  if (el.id.startsWith('tg-ev-')) { await prefer({ event: el.id.slice(6), on: el.checked }); return true; }
  if (el.id === 'tg-level') { await prefer({ level: el.value }); return true; }
  if (el.id === 'tg-req') { await prefer({ requests: el.checked }); return true; }
  if (el.id === 'tg-btn') { await prefer({ buttons: el.checked }); return true; }
  if (el.id === 'tg-files') { await prefer({ files: el.checked }); return true; }
  if (el.id === 'tg-tok') {
    const tok = el.value.trim();
    el.value = '';
    if (!tok) return true;
    const r = await tryCall('telegram:token', tok);
    // Not saved: the token goes back into its field, unless another is being typed there.
    const now = document.getElementById('tg-tok') as HTMLInputElement | null;
    if (!r.ok && now && !now.value) now.value = tok;
    toast(r.ok ? t('tg.saved') : r.error, !r.ok);
    return true;
  }
  return false;
}

/** A button in the group or its dialog; true when it was one. */
export async function telegramAction(a: string, el: HTMLElement, redraw: () => void): Promise<boolean> {
  const v = view();
  switch (a) {
    case 'tg-warn-yes':
      asking = false;
      redraw();
      focusFirst('#tg-on');
      toToken = true;
      await call('telegram:enable', true);
      landOnToken();
      return true;
    case 'tg-warn-no': asking = false; redraw(); focusFirst('#tg-on'); return true;
    case 'tg-clear': case 'tg-disconnect': await call('telegram:disconnect'); return true;
    case 'tg-code': await call('telegram:code'); return true;
    case 'tg-confirm': await call('telegram:confirm'); return true;
    case 'tg-reject': await call('telegram:reject'); return true;
    case 'tg-copy': if (v?.code) void navigator.clipboard.writeText(v.code).then(() => toast(t('sel.copied')), () => {}); return true;
    case 'tg-test': {
      (el as HTMLButtonElement).disabled = true;
      const r = await tryCall('telegram:test');
      (el as HTMLButtonElement).disabled = false;
      toast(r.ok ? t('tg.testSent') : r.error, !r.ok);
      return true;
    }
  }
  return false;
}

/** Settings closed: no dialog is left open for next time. */
export function telegramClosed() { asking = toToken = false; }

/** The warning before the switch goes on is open. */
export const telegramAsking = () => asking;
