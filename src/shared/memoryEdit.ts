// Changing one entry of a memory file (T-0393): the Dispatcher's forget and remember's replaces, the check that a
// save does not repeat an entry, and the entry a "Remember this?" card would replace. An entry is a "- " line with its
// indented lines, as main/memory.ts remember appends it: `- <text> _(<date>[, source: …])_`.
import { overlap } from './memorySuggest';
import type { PlaceRefusal } from './memoryTopics';

export interface Entry {
  /** Its first line and the line after its last, in the file's lines (split on \n). */
  start: number;
  end: number;
  /** As the file holds it, without line-end \r. */
  text: string;
}

const BULLET = /^(?:[-*]|\d+\.) /;
/** The date and source the app puts after an entry. */
const STAMP = /\s*_\(\d{4}-\d{2}-\d{2}[^)]*\)_\s*$/;
/** "preferences.md:13 " or "[ide] repos/x.md:4 " in front of a line recall gave. */
const WHERE = /^(?:[-*] )?(?:\[\w+\]\s+)?[\w./-]+\.md:\d+\s+/;
/** The same, or "repos/x.md: " as a [Memory updated] line has it: in a quote only, an entry can begin so itself. */
const QUOTED = /^(?:[-*] )?(?:\[\w+\]\s+)?([\w./-]+\.md):(?:\d+)?\s+/;
/** Shorter than this, a quote matches too much. */
const MIN_QUOTE = 8;
/** A quote matches an entry by words when each has at least this share of the other's words. */
export const MATCH_WORDS = 0.6;
/** A new entry repeats a saved one when each has at least this share of the other's words. */
export const SAME_WORDS = 0.8;
/** The saved entry a card shows as the one it would replace: at least this share one way or the other, but not a repeat. */
export const NEAR_WORDS = 0.5;

/** The file's entries in order. */
export function fileEntries(text: string): Entry[] {
  const lines = text.split('\n').map((l) => l.replace(/\r$/, ''));
  const out: Entry[] = [];
  let cur: Entry | null = null;
  lines.forEach((l, i) => {
    if (BULLET.test(l)) {
      cur = { start: i, end: i + 1, text: l };
      out.push(cur);
    } else if (cur && /^\s+\S/.test(l) && cur.end === i) {
      cur.end = i + 1;
      cur.text += `\n${l}`;
    } else cur = null;
  });
  return out;
}

/** What an entry or a quote of it says: no bullet, date, source or "file:line", in lower case with single spaces. */
export function entryBody(s: string): string {
  return s.split('\n').map((l) => l.replace(STAMP, '')).join(' ')
    .trim().replace(WHERE, '').replace(BULLET, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** An entry as a card shows it: its text without the bullet, date and source, on one line, case kept. */
export function entryShown(entry: string): string {
  return entry.split('\n').map((l) => l.replace(STAMP, '')).join(' ').trim().replace(BULLET, '').replace(/\s+/g, ' ').trim();
}

/** Words both ways: the smaller share of either text's words found in the other. */
const both = (a: string, b: string) => Math.min(overlap(a, b), overlap(b, a));

export type Miss = 'none' | 'many';

/** The file a quote was taken from and the quote without it, when the file is still in front of it. */
export function quotedFrom(quote: string): { file: string; text: string } | null {
  const m = QUOTED.exec(quote.trim());
  return m && { file: m[1], text: quote.trim().slice(m[0].length) };
}

/**
 * The entry a quote names: the one that holds it (or that it holds) word for word, else the one that shares most
 * words with it both ways (at least MATCH_WORDS). 'many' when two entries fit about as well, 'none' when none does.
 */
export function findEntry(text: string, quote: string): Entry | Miss {
  const r = findEntryIn([text], quote);
  return typeof r === 'string' ? r : r.e;
}

/** The same over several files (T-0670): the entry, and which of `texts` holds it. */
export function findEntryIn(texts: string[], quote: string): { at: number; e: Entry } | Miss {
  const q = entryBody(quote);
  if (q.length < MIN_QUOTE) return 'none';
  const all = texts.flatMap((text, at) => fileEntries(text).map((e) => ({ at, e, b: entryBody(e.text) })));
  const exact = all.filter(({ b }) => b === q || b.includes(q) || (b.length >= MIN_QUOTE && q.includes(b)));
  // The same words twice in one file: either is the one meant, so the older goes and a repeat can be taken out (T-0877).
  if (exact.length && exact.every((x) => x.at === exact[0].at && x.b === exact[0].b)) return { at: exact[0].at, e: exact[0].e };
  const pool = exact.length ? exact : all;
  const scored = pool.map((x) => ({ ...x, s: both(q, x.b) })).filter((x) => x.s >= MATCH_WORDS).sort((a, b) => b.s - a.s);
  if (!scored.length) return exact.length ? 'many' : 'none';
  if (scored.length > 1 && scored[0].s - scored[1].s < 0.1) return 'many';
  return { at: scored[0].at, e: scored[0].e };
}

const lineEnd = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n');

function splice(text: string, e: Entry, put: string[]): string {
  const eol = lineEnd(text);
  const lines = text.split('\n').map((l) => l.replace(/\r$/, ''));
  lines.splice(e.start, e.end - e.start, ...put);
  return lines.join('\n').replace(/\n/g, eol);
}

/** The file without the entries `gone` says yes to; everything else stays as it is. */
export function withoutEntries(text: string, gone: (entry: string) => boolean): string {
  return fileEntries(text).reverse().reduce((s, e) => (gone(e.text) ? splice(s, e, []) : s), text);
}

/** The file with `entry` (a whole "- …" entry, maybe of several lines) as its last one. */
export function appendEntry(text: string, entry: string): string {
  const eol = lineEnd(text);
  return `${text}${text.length && !text.endsWith('\n') ? eol : ''}${entry.replace(/\r?\n/g, eol)}${eol}`;
}

/** The file with `entry` (a whole "- …" entry, maybe of several lines) in place of `e`, or without `e` when it is null. */
export function swapEntry(text: string, e: Entry, entry: string | null): string {
  return splice(text, e, entry === null ? [] : entry.replace(/\r?\n$/, '').split('\n'));
}

/** A text as units: an entry with its indented lines is one, every other line is one. No \r, no spaces at the ends. */
function units(text: string): string[] {
  const lines = text.split('\n').map((l) => l.trimEnd());
  const entries = new Map(fileEntries(lines.join('\n')).map((e) => [e.start, e]));
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const e = entries.get(i);
    out.push(e ? e.text : lines[i]);
    if (e) i = e.end - 1;
  }
  return out;
}

const countOf = (list: string[], x: string) => list.reduce((n, y) => n + (y === x ? 1 : 0), 0);

/**
 * What a save of the memory editor writes (T-0607). `base` is the file as the editor took it, `now` the file at the
 * save and `mine` the editor's text. What came into the file since `base` is kept: put into `mine` behind the line it
 * follows in the file. What was taken out since goes from `mine` too, so a forgotten entry does not come back. An entry
 * changed on both sides is kept both ways.
 */
export function keepAdded(base: string, now: string, mine: string): string {
  const lf = (s: string) => s.replace(/\r\n?/g, '\n');
  [base, now, mine] = [lf(base), lf(now), lf(mine)];
  if (now === base || !now.trim()) return mine;
  if (mine === base) return now;
  const was = units(base), is = units(now), out = units(mine);
  if (out[out.length - 1] === '') out.pop();
  let changed = false;
  for (const x of new Set(was)) {
    if (!x) continue;
    const gone = Math.min(countOf(was, x) - countOf(is, x), countOf(out, x) - countOf(is, x));
    for (let n = 0; n < gone; n++) { out.splice(out.lastIndexOf(x), 1); changed = true; }
  }
  is.forEach((x, i) => {
    // Added since: more of it up to here than `base` has in all, and not in the editor's text already.
    const upTo = countOf(is.slice(0, i + 1), x);
    if (!x || upTo <= countOf(was, x) || upTo <= countOf(out, x)) return;
    let at = -1;
    for (let j = i - 1; j >= 0 && at < 0; j--) if (is[j]) at = out.lastIndexOf(is[j]);
    if (at < 0) at = out.length - 1;
    // Behind a heading comes its blank line first.
    else if (BULLET.test(x) && !BULLET.test(out[at])) while (out[at + 1] === '') at++;
    out.splice(at + 1, 0, x);
    changed = true;
  });
  return changed ? `${out.join('\n')}\n` : mine;
}

/**
 * A saved entry that already says what `candidate` says (SAME_WORDS both ways), or null. `exact`: only the same text
 * counts, for records that differ in a number or a date the word check leaves out (a bot's "released 0.7.0").
 */
export function sameEntry(text: string, candidate: string, exact = false): string | null {
  const c = entryBody(candidate);
  if (!c) return null;
  return fileEntries(text).find((e) => {
    const b = entryBody(e.text);
    return b === c || (!exact && both(c, b) >= SAME_WORDS);
  })?.text ?? null;
}

/**
 * The saved entry most like `candidate` that is not a repeat of it, or null: NEAR_WORDS of one text's words in the
 * other, either way, so a short rule inside a longer one counts.
 */
export function nearEntry(text: string, candidate: string): string | null {
  const c = entryBody(candidate);
  if (!c) return null;
  let best: { text: string; s: number } | null = null;
  for (const e of fileEntries(text)) {
    const b = entryBody(e.text);
    if (both(c, b) >= SAME_WORDS) continue;
    const s = Math.max(overlap(c, b), overlap(b, c));
    if (s >= NEAR_WORDS && (!best || s > best.s)) best = { text: e.text, s };
  }
  return best?.text ?? null;
}

/** An entry that says a rule was withdrawn or no longer holds (saved before forget existed). */
export function withdrawal(entry: string): boolean {
  return /\b(?:revoked|withdrawn|rescinded|superseded|no longer (?:applies|valid|needed|in effect))\b|철회|폐기|더 이상 (?:적용|유효)/i.test(entry);
}

/** Words an older entry shares with a later withdrawal for the withdrawal to name it. */
export const WITHDRAWN_WORDS = 0.5;

/**
 * The lines (1-based) of the entries a later withdrawal in the same file names: recall ranks them after every other
 * line (memoryBudget.ts rankHits), so a withdrawn rule does not come back as current ahead of its withdrawal.
 */
export function withdrawnLines(text: string): Set<number> {
  const all = fileEntries(text);
  const out = new Set<number>();
  all.forEach((w, i) => {
    if (!withdrawal(w.text)) return;
    const wb = entryBody(w.text);
    for (const e of all.slice(0, i)) {
      if (withdrawal(e.text)) continue;
      const b = entryBody(e.text);
      if (Math.max(overlap(b, wb), overlap(wb, b)) >= WITHDRAWN_WORDS) for (let n = e.start; n < e.end; n++) out.add(n + 1);
    }
  });
  return out;
}

/** What a save did (main/memory.ts saveEntry). */
export interface Saved {
  file: string;
  /** Nothing was added: this saved entry already says it. */
  kept?: string;
  /** The saved entry the new one took the place of. */
  replaced?: string;
  /** The file that one was in, when the new one went to another. */
  from?: string;
  /** `replaces` named no entry, or several: nothing was saved. */
  miss?: Miss;
  /** No file could be chosen for it: nothing was saved (memoryTopics.ts placeEntry). */
  refused?: PlaceRefusal;
  /** The topics the scope has, with `refused`. */
  topics?: string[];
  /** The file holds more characters than it should. */
  over?: boolean;
}

const REFUSED: Record<PlaceRefusal, (r: Saved) => string> = {
  full: (r) => `the always-read file ${r.file} is full. Save it to a topic instead, or first shorten, move (replaces with topic) or forget an entry there; ask the user which when it is not clear.`,
  name: () => 'topic needs a short name of a-z, 0-9 and "-".',
  about: (r) => `that topic has no file yet. Use one that is there (${r.topics?.join(', ') || 'none yet'}), leave topic out, or pass about: what the new file holds and when to read it.`,
  topics: (r) => `no more topic files can be made here. Use one that is there: ${r.topics?.join(', ')}.`,
};

const QUOTE_MORE = 'Quote the one entry more fully, or as recall shows it, with its file in front.';

/** What the Dispatcher's remember tool answers for a save; ok false when nothing was saved. */
export function savedReply(r: Saved): { ok: boolean; text: string } {
  if (r.refused) return { ok: false, text: `Nothing saved: ${REFUSED[r.refused](r)}` };
  if (r.miss === 'many') return { ok: false, text: `Nothing saved: the replaces quote fits several entries in ${r.file}. ${QUOTE_MORE}` };
  if (r.miss === 'none') return { ok: false, text: `Nothing saved: no entry in ${r.file} matches the replaces quote. Quote it as the memory digest or recall shows it.` };
  if (r.kept) return { ok: true, text: `Already saved in ${r.file}, so nothing was added: ${r.kept}. To change or move it, call remember again with replaces.` };
  const over = r.over ? ` ${r.file} is now longer than it should be: join entries that say the same with replaces, or tell the user it needs a Tidy in the Memory view.` : '';
  if (r.replaced) return { ok: true, text: `Saved to ${r.file} in place of${r.from ? ` the one in ${r.from}` : ''}: ${r.replaced}${over}` };
  return { ok: true, text: `Saved to ${r.file}.${over}` };
}

/** What the Dispatcher's forget tool answers. */
export function forgotReply(r: { file: string; removed?: string; miss?: Miss }): { ok: boolean; text: string } {
  if (r.miss === 'many') return { ok: false, text: `Nothing taken out: the quote fits several entries in ${r.file}. ${QUOTE_MORE}` };
  if (r.miss === 'none' || r.removed === undefined) return { ok: false, text: `Nothing taken out: no entry in ${r.file} matches. Quote it as the memory digest or recall shows it.` };
  return { ok: true, text: `Taken out of ${r.file}: ${r.removed}` };
}
