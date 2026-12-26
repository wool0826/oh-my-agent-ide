// Searching what was said: the chat with the Dispatcher and Workers' conversations (decision 134).

/** The words of a query, lower-cased. Every one has to be in a text for it to match. */
export function searchWords(query: string): string[] {
  return query.toLowerCase().normalize('NFC').split(/\s+/).filter(Boolean);
}

export function textMatches(text: string, words: readonly string[]): boolean {
  if (!words.length) return false;
  const t = text.toLowerCase().normalize('NFC');
  return words.every((w) => t.includes(w));
}

/** The palette's rows are one short line: this much stands before the word found, so the word shows (T-0649). */
export const PALETTE_LEAD = 16;

/**
 * One line of the text around the words found, with … where it was cut: where they stand together as typed, else the
 * first of them. `lead`: how much of the text before them stays.
 */
export function snippet(text: string, words: readonly string[], radius = 48, lead = radius): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const low = flat.toLowerCase();
  let at = low.indexOf(words.join(' '));
  if (at < 0) for (const w of words) { const i = low.indexOf(w); if (i >= 0 && (at < 0 || i < at)) at = i; }
  if (at < 0) return flat.slice(0, radius * 2) + (flat.length > radius * 2 ? '…' : '');
  const start = Math.max(0, at - lead);
  const end = Math.min(flat.length, at + radius);
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`;
}

export interface TextHit {
  /** The Dispatcher chat, or a Worker's conversation by its id. */
  where: 'chat' | string;
  /** chat: the item's id. A Worker's conversation: the line's number in its log. */
  id: string;
  ts: string;
  snippet: string;
  /** The task it was said in, when the search was asked to find it (search_history, shared/historySearch.ts). */
  task?: string | null;
}

/**
 * How hits are cut for an agent rather than the palette: a longer excerpt, taken from the text after `clean` (secrets
 * out, before cutting, so a cut can never leave half a token in view), and the task of each item.
 */
export interface SearchOpts<T> {
  radius?: number;
  lead?: number;
  clean?: (text: string) => string;
  task?: (x: T) => string | null;
}

/** The newest `limit` items that match, newest first. */
export function searchItems<T extends { ts: string; text: string }>(items: readonly T[], query: string, limit: number, key: (x: T, index: number) => string, where: string, opts: SearchOpts<T> = {}): TextHit[] {
  const words = searchWords(query);
  const out: TextHit[] = [];
  for (let i = items.length - 1; i >= 0 && out.length < limit; i--) {
    const x = items[i];
    if (!textMatches(x.text, words)) continue;
    const hit: TextHit = { where, id: key(x, i), ts: x.ts, snippet: snippet(opts.clean ? opts.clean(x.text) : x.text, words, opts.radius, opts.lead ?? opts.radius ?? PALETTE_LEAD) };
    if (opts.task) hit.task = opts.task(x);
    out.push(hit);
  }
  return out;
}

/** Shorter than this, a query would match nearly everything said. */
export const SEARCH_MIN = 2;
