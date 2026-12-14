// Settings > Accounts: Ollama servers (T-0365). Everything Ollama adds to the pane lives here (the add form's rows and
// button, what a card shows, the actions), so it moves as one piece when the Settings window is redesigned.
import type { AccountView } from '../../shared/types';
import { OLLAMA_DEFAULT_URL, OLLAMA_MIN_CTX } from '../../shared/ollama';
import { $, call, esc, sym, t, toast, tryCall, ui } from './core';
import { loadModels } from './settings';

type Row = (label: string, forId: string, control: string, cls?: string) => string;

/** The last test of the add form: what the server said, or why it failed. Cleared when the form is drawn for another kind. */
let tested: { ok: boolean; text: string; warn?: string } | null = null;

const iconBtn = (action: string, glyph: string, label: string, attrs = '') =>
  `<button class="btn btn-icon btn-lg" data-action="${action}" data-tip="${esc(label)}" aria-label="${esc(label)}"${attrs}>${sym(glyph)}</button>`;

/** The add form's rows for an Ollama server: its address, an optional API key, and a connection test with its result. */
export function ollamaAddRows(row: Row): string {
  const res = tested
    ? `<span class="sval${tested.ok ? '' : ' err'}" id="acc-ollama-res" role="status">${esc(tested.text)}</span>${tested.warn ? `<span class="pill" data-tone="warning" id="acc-ollama-warn">${esc(tested.warn)}</span>` : ''}`
    : `<span class="sval" id="acc-ollama-res" role="status"></span>`;
  return `${row(t('acc.ollamaUrl'), 'acc-ollama-url', `<input class="inp w" id="acc-ollama-url" placeholder="${OLLAMA_DEFAULT_URL}" autocomplete="off" spellcheck="false">`, 'acc-ollama-row')}
      ${row(t('acc.ollamaKey'), 'acc-ollama-key', `<input class="inp w" id="acc-ollama-key" type="password" autocomplete="off" spellcheck="false">`, 'acc-ollama-row')}
      ${row(t('acc.ollamaTest'), 'acc-ollama-res', `${res}${iconBtn('acc-ollama-test', 's-bolt', t('acc.ollamaTest'))}`, 'acc-ollama-row')}`;
}

/** The add form's button for an Ollama server, shown with the Ollama sign-in kind. */
export function ollamaAddButton(): string {
  return `<button class="btn btn-lg btn-primary" data-action="acc-ollama-add" id="acc-ollama-btn">${t('acc.addOllama')}</button>`;
}

/** Show the Ollama rows and button only for the Ollama kind. */
export function syncOllamaRows(kind: string) {
  document.querySelectorAll<HTMLElement>('.acc-ollama-row').forEach((el) => { el.hidden = kind !== 'ollama'; });
  const btn = document.getElementById('acc-ollama-btn');
  if (btn) btn.hidden = kind !== 'ollama';
}

/** What an Ollama account's card says under its name: the server's address. */
export function ollamaKind(a: AccountView): string {
  return esc(a.ollama?.url.replace(/^https?:\/\//, '') ?? t('acc.kindOllama'));
}

/** In place of usage meters: how many models the server offered at its last check. */
export function ollamaMeta(a: AccountView): string {
  const n = a.ollama?.models.length ?? 0;
  return `<span class="sval muted acc-ollama-n">${esc(t('acc.ollamaModels', { n }))}</span>`;
}

const formUrl = () => ($('#acc-ollama-url') as HTMLInputElement | null)?.value.trim() || OLLAMA_DEFAULT_URL;
const formKey = () => ($('#acc-ollama-key') as HTMLInputElement | null)?.value ?? '';

type TestResult = { url: string; version: string | null; models: number; ctxNow: number | null };

function resultOf(r: TestResult): NonNullable<typeof tested> {
  const text = t('acc.ollamaOk', { version: r.version ?? '?', n: r.models });
  return { ok: true, text, ...(r.ctxNow && r.ctxNow < OLLAMA_MIN_CTX ? { warn: t('acc.ollamaCtx', { n: r.ctxNow }) } : {}) };
}

/** The Ollama actions of the Accounts pane; false for any other action. */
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
      const label = ($('#acc-label') as HTMLInputElement | null)?.value ?? '';
      const id = await call<string>('account:addOllama', label, formUrl(), formKey());
      if (!id) return true;
      tested = null;
      ui.accKind = 'token';
      toast(t('toast.ollamaAdded'));
      redraw();
      void loadModels('now');
      return true;
    }
    default:
      return false;
  }
}

/** Only the result line changes after a test, so what was typed in the form stays. */
function redrawResult() {
  const row = document.getElementById('acc-ollama-res')?.parentElement;
  if (!row || !tested) return;
  row.querySelector('#acc-ollama-warn')?.remove();
  const out = row.querySelector<HTMLElement>('#acc-ollama-res')!;
  out.textContent = tested.text;
  out.classList.toggle('err', !tested.ok);
  if (tested.warn) out.insertAdjacentHTML('afterend', `<span class="pill" data-tone="warning" id="acc-ollama-warn">${esc(tested.warn)}</span>`);
}
