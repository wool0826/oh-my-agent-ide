/**
 * What is typed and not sent, saved or made yet, kept while its field is off the screen: `Kept` for any field or form
 * (T-0631), `Drafts` for the composers. In memory; only the composers' are also written to disk (5A).
 */

import type { Mention } from './types';

/** `mentions`: the "@" chips over the text (decision 7C), left out when there are none. */
export interface Draft<R> { text: string; files: string[]; reply: R | null; mentions?: Mention[] }

const blank = (d: Draft<unknown>) => !d.text.trim() && !d.files.length && !d.reply && !d.mentions?.length;
const copy = <R>(d: Draft<R>): Draft<R> => ({ text: d.text, files: [...d.files], reply: d.reply, ...(d.mentions?.length ? { mentions: [...d.mentions] } : {}) });

/**
 * One draft for each key (a file, a bot, a way into a dialog). The screen that is left puts what it holds, and the one
 * that is opened takes it. `blank` says when there is nothing worth keeping.
 */
export class Kept<T> {
  protected map = new Map<string, T>();

  constructor(private blank: (d: T) => boolean, private copy: (d: T) => T = (d) => d) {}

  /** Keep `d` for `id`. A blank one leaves nothing. */
  put(id: string, d: T): void {
    if (this.blank(d)) this.map.delete(id);
    else this.map.set(id, this.copy(d));
  }

  /** The draft for `id`, handed to the screen: it is no longer kept here. */
  take(id: string): T | null {
    const d = this.peek(id);
    this.drop(id);
    return d;
  }

  /** The draft for `id`, still kept here. */
  peek(id: string): T | null {
    return this.map.get(id) ?? null;
  }

  has(id: string): boolean {
    return this.map.has(id);
  }

  drop(id: string): void {
    this.map.delete(id);
  }

  /** Drop the drafts of what is gone (a Worker, a bot). */
  keep(there: (id: string) => boolean): void {
    for (const id of [...this.map.keys()]) if (!there(id)) this.map.delete(id);
  }
}

/** The composers' drafts: one field serves every Worker, so each keeps its own. An empty composer leaves nothing. */
export class Drafts<R> extends Kept<Draft<R>> {
  constructor() {
    super(blank, copy);
  }

  /** The draft for `id`, handed to the composer; an empty one when there is none. */
  override take(id: string): Draft<R> {
    return super.take(id) ?? { text: '', files: [], reply: null };
  }

  /**
   * A message for `id` went while another Worker was on screen. What went leaves the draft;
   * text written after the send, and files added after it, stay.
   */
  sent(id: string, text: string, files: string[], reply: R | null, mentions: readonly Mention[] = []): void {
    const d = this.map.get(id);
    if (!d) return;
    const went = (m: Mention) => mentions.some((x) => x.kind === m.kind && x.id === m.id && x.repo === m.repo);
    this.put(id, {
      text: d.text === text ? '' : d.text, files: d.files.filter((f) => !files.includes(f)), reply: d.reply === reply ? null : d.reply,
      mentions: (d.mentions ?? []).filter((m) => !went(m)),
    });
  }

  /**
   * The drafts as they are kept on disk for the next start (5A): the ones held here, with what the composers on
   * screen hold now in `shown` (by Worker id, or DISPATCHER_DRAFT). Empty composers leave nothing.
   */
  saved(shown: Record<string, Draft<R>>): Record<string, Draft<R>> {
    const out: Record<string, Draft<R>> = {};
    for (const [id, d] of this.map) out[id] = d;
    for (const [id, d] of Object.entries(shown)) {
      if (blank(d)) delete out[id];
      else out[id] = copy(d);
    }
    return out;
  }

  /** The drafts kept by the last run, for the Workers still `there`; a saved entry that is not a draft is left out. */
  load(v: unknown, there: (id: string) => boolean, reply: (r: unknown) => R | null): void {
    if (!v || typeof v !== 'object') return;
    for (const [id, d] of Object.entries(v as Record<string, unknown>)) {
      const p = parseDraft(d, reply);
      if (p && there(id)) this.put(id, p);
    }
  }
}

/** The key of the Dispatcher composer's draft among the Workers' ones. */
export const DISPATCHER_DRAFT = 'dispatcher';

/** A draft read back from disk, or null when it is not one. */
export function parseDraft<R>(v: unknown, reply: (r: unknown) => R | null): Draft<R> | null {
  const o = v as Partial<Record<keyof Draft<R>, unknown>> | null;
  if (!o || typeof o.text !== 'string') return null;
  const files = Array.isArray(o.files) ? o.files.filter((f): f is string => typeof f === 'string') : [];
  const mentions = Array.isArray(o.mentions) ? o.mentions.filter(isMention) : [];
  return { text: o.text, files, reply: o.reply ? reply(o.reply) : null, ...(mentions.length ? { mentions } : {}) };
}

const KINDS: readonly string[] = ['repo', 'file', 'pr', 'task', 'worker'];
function isMention(v: unknown): v is Mention {
  const m = v as Partial<Record<keyof Mention, unknown>> | null;
  return !!m && typeof m.kind === 'string' && KINDS.includes(m.kind) && typeof m.id === 'string' && typeof m.label === 'string'
    && [m.title, m.repo, m.detail].every((x) => x === undefined || typeof x === 'string');
}
