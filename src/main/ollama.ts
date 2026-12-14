/* eslint-disable @typescript-eslint/no-explicit-any -- the Ollama API answers untyped JSON, read in shared/ollama.ts. */
import { log } from './log';
import { ollamaFault, parsePsCtx, parseShow, parseTags, type OllamaFault, type OllamaModel, type OllamaServer } from '../shared/ollama';

/** How long one request to an Ollama server may take. */
const TIMEOUT_MS = 8_000;
/** At most this many models are read with /api/show per check. */
const MAX_MODELS = 60;

export type OllamaProbe =
  | { ok: true; server: OllamaServer; ctxNow: number | null }
  | { ok: false; fault: OllamaFault; status: number; detail: string };

class Fault extends Error {
  constructor(readonly status: number, detail: string) { super(detail); }
}

async function call(url: string, key: string, path: string, body?: unknown): Promise<any> {
  let res: Response;
  try {
    res = await fetch(`${url}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    const err = e as Error & { cause?: { code?: string } };
    throw new Fault(0, `${err.cause?.code ?? ''} ${err.message}`.trim());
  }
  if (!res.ok) throw new Fault(res.status, (await res.text().catch(() => '')).slice(0, 200));
  return res.json().catch(() => ({}));
}

/**
 * Check a server and read what it offers: its version, the models that can call tools with their context length,
 * and the context of a model loaded now (to warn about a small one). Never throws.
 */
export async function probeOllama(url: string, key: string): Promise<OllamaProbe> {
  try {
    const ver = await call(url, key, '/api/version');
    const ids = parseTags(await call(url, key, '/api/tags')).slice(0, MAX_MODELS);
    // A few at a time: a small server answers /api/show by reading each model's file.
    const shown: { id: string; tools: boolean; ctx: number | null }[] = [];
    for (let i = 0; i < ids.length; i += 6) {
      shown.push(...await Promise.all(ids.slice(i, i + 6).map(async (id) => {
        try { return { id, ...parseShow(await call(url, key, '/api/show', { model: id })) }; } catch { return { id, tools: true, ctx: null }; }
      })));
    }
    const models: OllamaModel[] = shown.filter((m) => m.tools).map((m) => ({ id: m.id, ctx: m.ctx }));
    const ctxNow = await call(url, key, '/api/ps').then(parsePsCtx, () => null);
    return { ok: true, server: { url, models, version: typeof ver?.version === 'string' ? ver.version : null, checkedAt: new Date().toISOString() }, ctxNow };
  } catch (e) {
    const status = e instanceof Fault ? e.status : 0;
    const detail = (e as Error).message;
    log.warn('ollama', url, status || '', detail);
    return { ok: false, fault: ollamaFault(status, detail), status, detail };
  }
}
