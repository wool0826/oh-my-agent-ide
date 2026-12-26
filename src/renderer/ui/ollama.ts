// Settings › Ollama: the servers registered as accounts (T-0365), in a pane of their own since T-0368. Everything
// Ollama adds to Settings lives here: the pane, the add form's rows and button, what a card shows, the actions.
import type { AccountView } from '../../shared/types';
import { OLLAMA_DEFAULT_URL, OLLAMA_MIN_CTX, serverModels } from '../../shared/ollama';
import { kTokens } from '../../shared/context';
import { DEFAULT_PERMIT, OLLAMA_PERMITS } from '../../shared/ollamaPermit';
import { mrow } from './popup';
import { $, esc, iconButton, t, toast, tryCall, ui } from './core';
import { loadModels } from './settings';
import { grp, row } from './settingsRows';

/** The last test of the add form: what the server said, or why it failed (or was not added). Cleared when the server is added, its address or key is typed again, or Settings closes. */
let tested: { ok: boolean; text: string; warn?: string } | null = null;

const iconBtn = (action: string, glyph: string, label: string, attrs = '') => iconButton(action, glyph, label, { place: 'set', attrs });

/**
 * The Ollama pane: the registered servers as account cards, the models they offer with each one's context, and the
 * form that adds a server. Which model an agent uses is picked in Settings › Models, where these models are listed too.
 */
export function ollamaPane(o: { banner: string; cards: string; count: string; servers: AccountView[]; full: boolean }): string {
  const models = serverModels(o.servers);
  const line = (m: (typeof models)[number]) => `<div class="srow oll-model"><span class="lbl">${esc(m.id)}</span><span class="sval muted">${esc([m.server, m.ctx ? kTokens(m.ctx) : ''].filter(Boolean).join(' · '))}</span></div>`;
  return `${o.banner}${grp(o.cards || `<div class="srow"><span class="lbl muted">${t('acc.ollamaNone')}</span></div>`, `${t('acc.ollamaServers')}${o.count ? ` <small>${esc(o.count)}</small>` : ''}`)}
    ${models.length ? grp(models.map(line).join(''), `${t('set.models')} <small>${models.length}</small>`, ' id="oll-models"') : ''}
    ${o.full ? '' : grp(`
      ${row(t('acc.name'), 'acc-ollama-label', `<input class="inp w" id="acc-ollama-label" placeholder="Ollama" autocomplete="off">`)}
      ${ollamaAddRows()}
      <div class="srow end"><button class="btn btn-lg btn-primary" data-action="acc-ollama-add" id="acc-ollama-btn">${t('acc.addOllama')}</button></div>`, t('acc.ollamaAdd'))}`;
}

/** The add form's rows for an Ollama server: its address, an optional API key, and a connection test with its result. */
function ollamaAddRows(): string {
  const res = tested
    ? `<span class="sval${tested.ok ? '' : ' err'}" id="acc-ollama-res" role="status">${esc(tested.text)}</span>${tested.warn ? `<span class="pill" data-tone="warning" id="acc-ollama-warn">${esc(tested.warn)}</span>` : ''}`
    : `<span class="sval" id="acc-ollama-res" role="status"></span>`;
  return `${row(t('acc.ollamaUrl'), 'acc-ollama-url', `<input class="inp w" id="acc-ollama-url" placeholder="${OLLAMA_DEFAULT_URL}" autocomplete="off" spellcheck="false">`)}
      ${row(t('acc.ollamaKey'), 'acc-ollama-key', `<input class="inp w" id="acc-ollama-key" type="password" autocomplete="off" spellcheck="false">`)}
      ${row(t('acc.ollamaTest'), 'acc-ollama-res', `${res}${iconBtn('acc-ollama-test', 's-bolt', t('acc.ollamaTest'))}`)}`;
}

/** What an Ollama account's card says under its name: the server's address. */
export function ollamaKind(a: AccountView): string {
  return esc(a.ollama?.url.replace(/^https?:\/\//, '') ?? t('acc.kindOllama'));
}

/**
 * In place of usage meters: how many models the server offered at its last check, and its permission setting when it
 * is not the default (T-0403); Allow all as a warning.
 */
export function ollamaMeta(a: AccountView): string {
  const n = a.ollama?.models.length ?? 0;
  const p = a.ollamaPermit ?? DEFAULT_PERMIT;
  const pill = p === 'all'
    ? `<span class="pill acc-permit" data-tone="warning" tabindex="0" data-tip="${esc(t('acc.permitAllWarn'))}" data-tip-kind="warn" aria-label="${esc(`${t('acc.permit.all')}: ${t('acc.permitAllWarn')}`)}">${esc(t('acc.permit.all'))}</span>`
    : p === 'safe' ? `<span class="pill acc-permit" data-tip="${esc(t('acc.permit'))}">${esc(t('acc.permit.safe'))}</span>` : '';
  return `<span class="sval muted acc-ollama-n">${esc(t('acc.ollamaModels', { n }))}</span>${pill}`;
}

/** The card menu's permission choice: what the server's sessions run without a card (shared/ollamaPermit.ts). */
export function ollamaPermitRows(a: AccountView): string {
  const cur = a.ollamaPermit ?? DEFAULT_PERMIT;
  return `<span class="menu-h">${t('acc.permit')}</span>${OLLAMA_PERMITS.map((p) => mrow({
    label: t(`acc.permit.${p}`), badge: '<span class="mi"></span>', role: 'menuitemradio', checked: cur === p, action: 'acc-permit',
    attrs: ` data-id="${esc(a.id)}" data-v="${p}"`, danger: p === 'all',
  })).join('')}`;
}

const formUrl = () => ($('#acc-ollama-url') as HTMLInputElement | null)?.value.trim() || OLLAMA_DEFAULT_URL;
const formKey = () => ($('#acc-ollama-key') as HTMLInputElement | null)?.value ?? '';

type TestResult = { url: string; version: string | null; models: number; ctxNow: number | null };

function resultOf(r: TestResult): NonNullable<typeof tested> {
  const text = t('acc.ollamaOk', { version: r.version ?? '?', n: r.models });
  return { ok: true, text, ...(r.ctxNow && r.ctxNow < OLLAMA_MIN_CTX ? { warn: t('acc.ollamaCtx', { n: r.ctxNow }) } : {}) };
}

/** The Ollama actions of Settings; false for any other action. */
export async function ollamaAction(action: string, el: HTMLElement, redraw: () => void): Promise<boolean> {
  switch (action) {
    case 'acc-ollama-test': {
      const out = document.getElementById('acc-ollama-res');
      if (out) { out.textContent = '…'; out.classList.remove('err'); }
      const r = await tryCall<TestResult>('account:testOllama', { url: formUrl(), key: formKey() });
      tested = r.ok ? resultOf(r.v) : { ok: false, text: r.error };
      redrawResult();
      return true;
    }
    case 'acc-ollama-check': {
      // A registered server, from its card's menu: its models are read again and a failure shows on the card.
      ui.accMenu = null;
      redraw();
      const r = await tryCall<TestResult>('account:testOllama', { id: el.dataset.id });
      if (r.ok) { const res = resultOf(r.v); toast(res.warn ? `${res.text} · ${res.warn}` : res.text); void loadModels('now'); } else toast(r.error, true);
      return true;
    }
    case 'acc-ollama-add': {
      const label = ($('#acc-ollama-label') as HTMLInputElement | null)?.value ?? '';
      const r = await tryCall<string>('account:addOllama', label, formUrl(), formKey());
      if (!r.ok) {
        tested = { ok: false, text: r.error };
        // Settings closed meanwhile: a toast says it.
        if (!redrawResult()) { tested = null; toast(r.error, true); }
        return true;
      }
      tested = null;
      // The form is drawn again with what was typed kept (openSettings): a server that is in is not offered twice.
      for (const field of ['acc-ollama-label', 'acc-ollama-url', 'acc-ollama-key']) { const f = document.getElementById(field) as HTMLInputElement | null; if (f) f.value = ''; }
      toast(t('toast.ollamaAdded'));
      redraw();
      void loadModels('now');
      return true;
    }
    default:
      return false;
  }
}

/** What the last test said is no longer about what is in the form. */
export function ollamaForget() {
  if (!tested) return;
  tested = null;
  redrawResult();
}

/** Only the result line changes after a test, so what was typed in the form stays; false when it is not on the screen. */
function redrawResult(): boolean {
  const row = document.getElementById('acc-ollama-res')?.parentElement;
  if (!row || !ui.settingsShown) return false;
  row.querySelector('#acc-ollama-warn')?.remove();
  const out = row.querySelector<HTMLElement>('#acc-ollama-res')!;
  out.textContent = tested?.text ?? '';
  out.classList.toggle('err', !!tested && !tested.ok);
  if (tested?.warn) out.insertAdjacentHTML('afterend', `<span class="pill" data-tone="warning" id="acc-ollama-warn">${esc(tested.warn)}</span>`);
  return true;
}
