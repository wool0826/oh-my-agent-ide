// Ollama servers as accounts (T-0365). A Worker or the Dispatcher on an Ollama model runs Claude Code against the
// server's Anthropic-compatible API (/v1/messages): only the environment differs from a Claude account.

/** The local server's address, the default for a new Ollama account. */
export const OLLAMA_DEFAULT_URL = 'http://localhost:11434';

/** Claude Code needs at least this much context; Ollama's default on a small GPU is 4k and it cuts the rest silently. */
export const OLLAMA_MIN_CTX = 64_000;

/** A model the server offers: its name (`qwen3-coder:30b`) and the most context it supports, when known. */
export interface OllamaModel { id: string; ctx: number | null }

/** What an Ollama account keeps about its server. The API key, when any, is kept encrypted with the account's token. */
export interface OllamaServer {
  url: string;
  models: OllamaModel[];
  version: string | null;
  checkedAt: string | null;
}

/**
 * The server's base address from what the user typed: a scheme and Ollama's port are added when missing
 * (`localhost` -> `http://localhost:11434`; `https://` keeps its own port), a trailing slash or `/api`, `/v1` goes.
 * Null when it is not an http(s) address.
 */
export function normalizeOllamaUrl(raw: string): string | null {
  let s = raw.trim();
  if (!s) return OLLAMA_DEFAULT_URL;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `http://${s}`;
  let u: URL;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (!u.hostname || u.username || u.password || u.search || u.hash) return null;
  // `new URL` drops a port that is the scheme's default (:80), so look at what was typed.
  const authority = s.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split('/')[0];
  if (u.protocol === 'http:' && !/:\d+$/.test(authority)) u.port = '11434';
  const p = u.pathname.replace(/\/+$/, '').replace(/\/(api|v1)$/i, '');
  return `${u.protocol}//${u.host}${p}`;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : null);

/** The model names `/api/tags` lists, in its order, without duplicates. */
export function parseTags(j: unknown): string[] {
  const list = (j as { models?: unknown })?.models;
  if (!Array.isArray(list)) return [];
  const ids = list.map((m) => (m as { name?: unknown; model?: unknown })?.name ?? (m as { model?: unknown })?.model).filter((x): x is string => typeof x === 'string' && !!x.trim());
  return [...new Set(ids)];
}

/**
 * What `/api/show` says about a model: whether it can call tools (an agent needs them; a server that reports no
 * capabilities at all is trusted) and its context length (`<arch>.context_length` in `model_info`).
 */
export function parseShow(j: unknown): { tools: boolean; ctx: number | null } {
  const o = (j ?? {}) as { capabilities?: unknown; model_info?: Record<string, unknown> };
  const caps = Array.isArray(o.capabilities) ? o.capabilities.map(String) : null;
  const info = o.model_info && typeof o.model_info === 'object' ? o.model_info : {};
  const key = Object.keys(info).find((k) => /\.context_length$/.test(k));
  return { tools: !caps || caps.includes('tools'), ctx: key ? num(info[key]) : null };
}

/** The smallest context among the models the server has loaded now (`/api/ps`), null when none is loaded. */
export function parsePsCtx(j: unknown): number | null {
  const list = (j as { models?: unknown })?.models;
  if (!Array.isArray(list)) return null;
  const ctx = list.map((m) => num((m as { context_length?: unknown })?.context_length)).filter((x): x is number => x !== null);
  return ctx.length ? Math.min(...ctx) : null;
}

/**
 * The environment Claude Code needs to run `model` on an Ollama server, added to the app's usual one. Every model
 * alias Claude Code might call for background work (the small fast model, subagents) is the same model, since the
 * server has no Claude models. The compaction window is set with the session's settings (compactWindow).
 */
export function ollamaEnv(url: string, key: string, model: string): Record<string, string> {
  const env: Record<string, string> = {
    ANTHROPIC_BASE_URL: url,
    ANTHROPIC_AUTH_TOKEN: key || 'ollama',
    ANTHROPIC_API_KEY: '',
    ANTHROPIC_MODEL: model,
    ANTHROPIC_DEFAULT_OPUS_MODEL: model,
    ANTHROPIC_DEFAULT_SONNET_MODEL: model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: model,
    ANTHROPIC_DEFAULT_FABLE_MODEL: model,
    ANTHROPIC_SMALL_FAST_MODEL: model,
    CLAUDE_CODE_SUBAGENT_MODEL: model,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  };
  return env;
}

/**
 * The permission mode Claude Code runs a session in (T-0399). Auto mode's safety check runs on Anthropic's server, so
 * on an Ollama server it never gives a verdict and Claude Code refuses every call that needs it ("Auto mode is
 * unavailable"), without asking the app. There, `auto` runs as `acceptEdits`: what auto mode lets through without its
 * check (reads, file edits in the session's folders) still goes through, and every other call asks through the app's
 * permission handler (canUseTool). Other modes and Claude accounts are unchanged.
 */
export function sessionMode<M extends string>(mode: M, ollama: boolean): M | 'acceptEdits' {
  return ollama && mode === 'auto' ? 'acceptEdits' : mode;
}

/**
 * A permission answer as Claude Code gets it on that account: a switch to `auto` it carries (a plan's approval)
 * becomes the mode `sessionMode` runs instead.
 */
export function sessionModeAnswer<R>(r: R, ollama: boolean): R {
  const ups = (r as { updatedPermissions?: unknown[] } | null)?.updatedPermissions;
  if (!ollama || !Array.isArray(ups)) return r;
  const mapped = ups.map((u) => {
    const p = u as { type?: unknown; mode?: unknown };
    return p?.type === 'setMode' && p.mode === 'auto' ? { ...p, mode: 'acceptEdits' } : u;
  });
  return { ...r, updatedPermissions: mapped };
}

/**
 * A session's Claude Code settings on that account: auto mode switched off, since plan mode uses its check too
 * (`useAutoModeDuringPlan`) and so would any switch to it. A settings file's path is passed as it is.
 */
export function withoutAutoMode<S>(settings: S, ollama: boolean): S {
  return ollama && settings && typeof settings === 'object' ? { ...settings, disableAutoMode: 'disable' } : settings;
}

/**
 * The window Claude Code compacts in for a model on an Ollama server: the app's window, or the model's own context
 * when smaller. Claude Code takes an unknown model for a Claude one with a large window and would never compact in
 * time. Not below OLLAMA_MIN_CTX, under which its 33K reserve would leave no room to work.
 */
export function compactWindow(window: number, ctx: number | null): number {
  return ctx ? Math.min(window, Math.max(ctx, OLLAMA_MIN_CTX)) : window;
}

export type OllamaFault = 'unreachable' | 'key' | 'credits' | 'model' | 'busy' | 'limit' | 'other';

/** Why a request to the server failed, from its HTTP status (0 = no answer) or the error's text. */
export function ollamaFault(status: number, text = ''): OllamaFault {
  if (status === 401 || status === 403) return 'key';
  if (status === 402) return 'credits';
  if (status === 404) return 'model';
  if (status === 429) return 'limit';
  if (status === 502 || status === 503) return 'busy';
  if (status) return 'other';
  if (/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|timed? ?out|abort|fetch failed|connection error|unable to connect/i.test(text)) return 'unreachable';
  return 'other';
}

/**
 * The fault in an error Claude Code reported for a turn on an Ollama server, or null when the text is not about the
 * server (a tool's own failure, the model's answer).
 */
export function turnFault(text: string, status?: number | null): OllamaFault | null {
  if (status) return ollamaFault(status);
  if (/connection error|ECONNREFUSED|ENOTFOUND|unable to connect|fetch failed/i.test(text)) return 'unreachable';
  // Only the API's own status line: a 401 in a test count or a path is not about the server.
  if (/API Error:?\s*40[13]\b|authentication_error|permission_error/i.test(text)) return 'key';
  if (/API Error:?\s*402\b/i.test(text)) return 'credits';
  if (/model ['"]?[^'"\s]+['"]? not found|not_found_error/i.test(text)) return 'model';
  return null;
}

/**
 * How long a 429 or an overloaded server holds the account (ms): 30 or 2 minutes. Claude Code does not pass the
 * server's Retry-After on to the app.
 */
export function holdMs(fault: 'limit' | 'busy'): number {
  return fault === 'limit' ? 30 * 60_000 : 2 * 60_000;
}

/** An Ollama server as read back from the settings file: what is not a server is dropped. */
export function cleanOllama(v: unknown): OllamaServer | null {
  const o = v as Partial<OllamaServer> | null | undefined;
  if (!o || typeof o.url !== 'string' || !o.url) return null;
  const models = (Array.isArray(o.models) ? o.models : [])
    .filter((m): m is OllamaModel => !!m && typeof m.id === 'string' && !!m.id)
    .map((m) => ({ id: m.id, ctx: num(m.ctx) }));
  const str = (x: unknown) => (typeof x === 'string' ? x : null);
  return { url: o.url, models, version: str(o.version), checkedAt: str(o.checkedAt) };
}

/** The server holds `model` (an exact name, or a bare name for its `:latest`). */
export function serves(server: Pick<OllamaServer, 'models'> | null | undefined, model: string): boolean {
  if (!server) return false;
  return server.models.some((m) => m.id === model || m.id === `${model}:latest`);
}

/** The model's context on that server, when known. */
export function ctxOf(server: Pick<OllamaServer, 'models'> | null | undefined, model: string): number | null {
  return server?.models.find((m) => m.id === model || m.id === `${model}:latest`)?.ctx ?? null;
}

/** A model line of Settings › Ollama: the model, its context when known, and its server's name when there are several servers. */
export interface ServerModel { id: string; ctx: number | null; server: string | null }

/**
 * The models of the registered servers, in the servers' order and each server's own. The same model on two servers is
 * two lines, since each server has its own copy and context; the server is named only when there is more than one.
 */
export function serverModels(accounts: readonly { label: string; ollama?: OllamaServer | null }[]): ServerModel[] {
  const servers = accounts.filter((a) => !!a.ollama);
  return servers.flatMap((a) => a.ollama!.models.map((m) => ({ id: m.id, ctx: m.ctx, server: servers.length > 1 ? a.label : null })));
}
