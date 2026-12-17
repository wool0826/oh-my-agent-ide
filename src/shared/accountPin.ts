// A task the Dispatcher pins to one account (T-0334): which account a name means, whether it can carry the task's
// model, and why it cannot take the task now. A pinned task never moves to another account; it waits for its own.

import type { AccountView, ModelInfo, Provider } from './types';
import { isPaused, pauseEnd, type Pausable } from './accountPause';
import { modelBlocked, ofFamily, type ModelLimits } from './modelLimit';
import { modelLabel } from './models';
import { isExhausted, runsModel } from './usage';
import type { OllamaServer } from './ollama';

export interface NamedAccount {
  id: string;
  label: string;
  /** Unset on accounts saved before ChatGPT accounts existed: Claude. */
  provider?: Provider;
  /** An Ollama account's server (T-0365): it runs only the models it holds. */
  ollama?: Pick<OllamaServer, 'models'> | null;
}

const norm = (s: string) => s.trim().toLowerCase();

/** The account a name means: its label, else its id, ignoring case and surrounding spaces. Null when none does. */
export function matchAccount<T extends NamedAccount>(list: readonly T[], name: string | null | undefined): T | null {
  const want = norm(name ?? '');
  if (!want) return null;
  return list.find((a) => norm(a.label) === want) ?? list.find((a) => norm(a.id) === want) ?? null;
}

/**
 * Whether a task on `provider`'s model can be pinned to `name`: the account (ok), no account by that name
 * (`unknown`), one whose agent cannot run that model (`provider`), or an Ollama server without `model` (`model`).
 */
export function pinAccount<T extends NamedAccount>(list: readonly T[], name: string, provider: Provider, model?: string | null): { ok: T } | { error: 'unknown' } | { error: 'provider' | 'model'; account: T } {
  const a = matchAccount(list, name);
  if (!a) return { error: 'unknown' };
  if ((a.provider ?? 'claude') !== provider) return { error: 'provider', account: a };
  if (!runsModel(a, model)) return { error: 'model', account: a };
  return { ok: a };
}

/** What a pinned account needs to know about itself. */
export interface PinnedAccount extends Pausable {
  limitedUntil: string | null;
  modelLimits?: ModelLimits | null;
}

/**
 * Why a pinned account cannot take its task now: switched off (`off`), off for an hour (`pause`, until `at`), a
 * usage limit or the model's own weekly limit (`limit`, until `at` when known). Null when it can.
 */
export type PinWait = { kind: 'off' } | { kind: 'pause' | 'limit'; at: number | null };

export function pinWait(a: PinnedAccount, model?: string | null, now = Date.now()): PinWait | null {
  if (isPaused(a, now)) {
    const end = pauseEnd(a, now);
    return end === null ? { kind: 'off' } : { kind: 'pause', at: end };
  }
  if (isExhausted(a, now)) return { kind: 'limit', at: Date.parse(a.limitedUntil!) };
  if (modelBlocked(a.modelLimits, model, now)) {
    const ends = Object.entries(a.modelLimits ?? {}).filter(([f]) => ofFamily(model, f)).map(([, u]) => Date.parse(u)).filter((ms) => ms > now);
    return { kind: 'limit', at: ends.length ? Math.min(...ends) : null };
  }
  return null;
}

/** A model id the model list has; before the list is read, any id passes (the agent says when it is wrong). */
export function knownModel(models: readonly ModelInfo[], id: string) {
  return !models.length || models.some((m) => m.id === id);
}

type ListedAccount = Pick<AccountView, 'id' | 'label' | 'provider' | 'fiveHour' | 'sevenDay' | 'limitedUntil' | 'paused' | 'pausedUntil'> & Partial<Pick<AccountView, 'ollama' | 'ollamaPermit' | 'lastError'>>;

/**
 * What the Dispatcher's list_accounts shows (T-0334): each account with its provider, whether it can take work now
 * and its usage, the Workers whose session is on it, then the model ids create_task's model_id takes. `time` formats
 * a moment for the Dispatcher (its clock).
 */
export function accountListText(o: {
  accounts: ListedAccount[];
  workers: { id: string; status: string; accountId?: string | null }[];
  models: readonly ModelInfo[];
  defaults: { worker: string; design: string };
  time: (ms: number) => string;
  now?: number;
}): string {
  const now = o.now ?? Date.now();
  const pct = (u: number | null) => (u === null ? '?' : `${Math.round(u)}%`);
  const state = (a: ListedAccount) => {
    const w = pinWait(a, null, now);
    if (!w) return 'on';
    if (w.kind === 'off') return 'off until the user switches it on';
    if (w.kind === 'pause') return `off until ${o.time(w.at!)}`;
    return `at its usage limit${w.at ? ` until ${o.time(w.at)}` : ''}`;
  };
  const lines = o.accounts.map((a) => {
    const ws = o.workers.filter((w) => w.status !== 'archived' && w.accountId === a.id).map((w) => `${w.id} (${w.status})`);
    // An Ollama server has no usage windows: what it holds and whether its last check failed instead (T-0365).
    if (a.provider === 'ollama') {
      const held = (a.ollama?.models ?? []).map((m) => m.id).join(', ') || 'none';
      return `- ${a.label} (ollama): ${state(a)}${a.lastError ? `; last check failed: ${a.lastError}` : ''}; models: ${held}; permission: ${a.ollamaPermit ?? 'ask'}; Workers: ${ws.join(', ') || 'none'}`;
    }
    return `- ${a.label} (${a.provider}): ${state(a)}; usage 5h ${pct(a.fiveHour.utilization)}, 7d ${pct(a.sevenDay.utilization)}; Workers: ${ws.join(', ') || 'none'}`;
  });
  const ctx = (m: ModelInfo) => (m.ctx ? `, context ${Math.round(m.ctx / 1000)}k` : '');
  const models = o.models.map((m) => `- ${m.id}: ${modelLabel(m.id, o.models)} (${m.provider ?? 'claude'}${ctx(m)})`);
  return [
    `Accounts (create_task's account takes the label; case does not matter):`,
    lines.join('\n') || '- none registered',
    '',
    `Models (create_task's model_id takes the id; it runs only on an account of its provider):`,
    models.join('\n') || '- the model list has not been read yet; use model opus or fable',
    `Defaults: opus = ${o.defaults.worker}, fable = ${o.defaults.design}.`,
  ].join('\n');
}
