// read_files (T-0529): several files, line ranges or pattern matches in one Worker tool call, with a bounded output,
// so a Worker spends one call (and one re-read of its context) where it spent one Read, cat, sed or grep each.

export const READ_MAX_ITEMS = 12;
/** Lines one item shows at most (a range, or the matches with their context). */
export const READ_MAX_LINES = 400;
/** A longer line is cut (minified code, data). */
export const READ_LINE_CHARS = 400;
/** The whole answer at most, about 10K tokens. */
export const READ_TOTAL_CHARS = 40_000;
export const READ_MAX_CONTEXT = 10;
const PATTERN_CHARS = 300;
/** A pattern is matched against this much of each line. */
export const MATCH_CHARS = 2000;
/** How long one item's pattern search may run (off the main thread) before it is stopped: a runaway pattern. */
export const PATTERN_TIMEOUT_MS = 5000;
const NOTE_CHARS = 80;

export interface ReadAsk {
  path: string;
  /** First line, 1-based. */
  offset?: number;
  /** Lines from offset. */
  limit?: number;
  /** The limit asked for was past READ_MAX_LINES and cut to it: a range says where to read on. */
  limitCut?: boolean;
  /** A regular expression: only matching lines, with `context` lines around each (default 2). */
  pattern?: string;
  context?: number;
  ignoreCase?: boolean;
}

export const READ_FILES_TOOL = `Read several files, line ranges or pattern matches in one call, instead of one Read, cat, sed, head, Get-Content or grep call each. Up to ${READ_MAX_ITEMS} items; each is a path (relative to your working folder, or absolute inside it or your output folder) with an optional offset (first line, 1-based) and limit (at most ${READ_MAX_LINES} lines), or a pattern (a regular expression: the matching lines with context lines around them, searched in the offset/limit range when given). Lines come numbered; the answer is at most ${READ_TOTAL_CHARS.toLocaleString('en-US')} characters, and a cut part says where to read on.`;
export const READ_ITEM_DESC = {
  path: 'A file: relative to your working folder, or absolute inside it or your output folder.',
  offset: 'First line to show, 1-based.',
  limit: `Number of lines from offset, at most ${READ_MAX_LINES}.`,
  pattern: 'A regular expression (JavaScript syntax): show only matching lines, with context lines around each.',
  context: `Lines before and after each match, 0–${READ_MAX_CONTEXT} (default 2).`,
  ignore_case: 'Match the pattern in any case.',
} as const;

const int = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : null);

/** The tool's input as asks, or why it is refused. */
export function readAsks(input: unknown): { asks: ReadAsk[] } | { error: string } {
  const reads = (input as { reads?: unknown } | null)?.reads;
  if (!Array.isArray(reads) || !reads.length) return { error: 'read_files needs reads: a list of { path, offset?, limit?, pattern? }.' };
  if (reads.length > READ_MAX_ITEMS) return { error: `read_files takes at most ${READ_MAX_ITEMS} items; split the rest into another call.` };
  const asks: ReadAsk[] = [];
  for (const [i, r] of reads.entries()) {
    const o = (r ?? {}) as Record<string, unknown>;
    const at = `reads[${i}]`;
    if (typeof o.path !== 'string' || !o.path.trim()) return { error: `${at} needs a path.` };
    const ask: ReadAsk = { path: o.path.trim() };
    if (o.offset != null) {
      const n = int(o.offset);
      if (n == null || n < 1) return { error: `${at}.offset is a line number from 1.` };
      ask.offset = n;
    }
    if (o.limit != null) {
      const n = int(o.limit);
      if (n == null || n < 1) return { error: `${at}.limit is a number of lines from 1.` };
      ask.limit = Math.min(n, READ_MAX_LINES);
      if (n > READ_MAX_LINES) ask.limitCut = true;
    }
    if (o.pattern != null && o.pattern !== '') {
      if (typeof o.pattern !== 'string' || o.pattern.length > PATTERN_CHARS) return { error: `${at}.pattern is a regular expression of at most ${PATTERN_CHARS} characters.` };
      try { new RegExp(o.pattern); } catch { return { error: `${at}.pattern is not a valid regular expression.` }; }
      ask.pattern = o.pattern;
      const c = o.context == null ? 2 : int(o.context);
      if (c == null || c < 0) return { error: `${at}.context is a number of lines from 0.` };
      ask.context = Math.min(c, READ_MAX_CONTEXT);
      if (o.ignore_case === true || o.ignoreCase === true) ask.ignoreCase = true;
    }
    asks.push(ask);
  }
  return { asks };
}

const cut = (line: string) => (line.length > READ_LINE_CHARS ? `${line.slice(0, READ_LINE_CHARS)} … (${line.length} chars)` : line);
const numbered = (lines: string[], from: number) => lines.map((l, i) => `${from + i}\t${cut(l)}`);

/**
 * A file's bytes as text, or null for a binary file. A byte-order mark picks UTF-16 (whose text has zero bytes) or is
 * dropped from UTF-8; with none, a zero byte near the start means binary.
 */
export function textOf(bytes: Uint8Array): string | null {
  const [a, b, c] = bytes;
  if (a === 0xff && b === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (a === 0xfe && b === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  if (bytes.subarray(0, 8000).includes(0)) return null;
  return new TextDecoder('utf-8').decode(a === 0xef && b === 0xbb && c === 0xbf ? bytes.subarray(3) : bytes);
}

/** A file's text as lines; a last newline adds no empty line. */
export function linesOf(text: string) {
  const lines = text.split(/\r?\n/);
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** The lines (0-based, end excluded) a pattern search of a file with `total` lines looks at. */
const searchSpan = (total: number, ask: ReadAsk) => {
  const start = ask.offset ?? 1;
  return { from: start - 1, to: ask.limit ? Math.min(total, start + ask.limit - 1) : total };
};

/**
 * What a pattern item searches: the start of each line in its range, or null when it searches nothing (no pattern,
 * an empty file, an offset past the end). The search runs apart from the app (main/agents/patternSearch.ts).
 */
export function searchLines(text: string, ask: ReadAsk): string[] | null {
  if (!ask.pattern || text === '') return null;
  const lines = linesOf(text);
  const { from, to } = searchSpan(lines.length, ask);
  if (from >= lines.length) return null;
  // Only a line's start is searched: a minified line costs no more than that.
  return lines.slice(from, to).map((l) => l.slice(0, MATCH_CHARS));
}

/**
 * The indexes of the lines the pattern matches. Self-contained (no outer names), as its source is what the search
 * thread runs.
 */
export function matchHits(lines: string[], pattern: string, ignoreCase: boolean): number[] {
  const re = new RegExp(pattern, ignoreCase ? 'i' : '');
  const hits: number[] = [];
  for (let i = 0; i < lines.length; i++) if (re.test(lines[i])) hits.push(i);
  return hits;
}

/** A pattern item whose search ran past PATTERN_TIMEOUT_MS and was stopped. */
export function patternTimedOut(name: string, ask: ReadAsk, ms = PATTERN_TIMEOUT_MS): string {
  return `==> ${name}: the search for /${ask.pattern}/ was stopped after ${ms / 1000} s; use a simpler pattern (nested repeats such as (a+)+ backtrack without end)`;
}

/**
 * One item's answer for a file's text: a header line, then the numbered lines and what was left out. A pattern item
 * takes its `hits` from searchLines' lines as matchHits gives them; without them it searches here, on this thread.
 */
export function readSection(name: string, text: string, ask: ReadAsk, hits?: number[]): string {
  const lines = linesOf(text);
  const total = text === '' ? 0 : lines.length;
  const start = ask.offset ?? 1;
  if (total === 0) return `==> ${name}: empty file`;
  if (start > total) return `==> ${name}: has ${total} lines, none from ${start}`;
  if (!ask.pattern) {
    const n = ask.limit ?? READ_MAX_LINES;
    const end = Math.min(total, start + n - 1);
    const body = numbered(lines.slice(start - 1, end), start);
    const left = (!ask.limit || ask.limitCut) && end < total ? [`… ${total - end} more lines; read on with offset ${end + 1}`] : [];
    return [`==> ${name} (lines ${start}-${end} of ${total})`, ...body, ...left].join('\n');
  }
  const end = searchSpan(total, ask).to;
  const found = (hits ?? matchHits(searchLines(text, ask) ?? [], ask.pattern, !!ask.ignoreCase)).map((h) => h + start - 1);
  const where = start > 1 || end < total ? ` in lines ${start}-${end}` : '';
  if (!found.length) return `==> ${name}: no match for /${ask.pattern}/${where} (${total} lines)`;
  const c = ask.context ?? 2;
  const out: string[] = [];
  let shown = 0;
  let last = -2;
  let cutOff = false;
  for (const h of found) {
    const a = Math.max(start - 1, h - c, last + 1);
    const b = Math.min(end - 1, h + c);
    // A match already shown as context only adds the context after it.
    if (b < a) continue;
    if (shown + (b - a + 1) > READ_MAX_LINES) { cutOff = true; break; }
    if (out.length && a > last + 1) out.push('--');
    out.push(...numbered(lines.slice(a, b + 1), a + 1));
    shown += b - a + 1;
    last = b;
  }
  const more = cutOff ? found.filter((h) => h > last).length : 0;
  // Only a search with no limit is cut here (a limit is at most READ_MAX_LINES lines), so going on needs no limit.
  const tail = more ? [`… ${more} more ${more === 1 ? 'match' : 'matches'} after line ${last + 1}; read on with offset ${last + 2}`] : [];
  return [`==> ${name}: ${found.length} ${found.length === 1 ? 'match' : 'matches'} for /${ask.pattern}/${where} (${total} lines)`, ...out, ...tail].join('\n');
}

/** The items' answers joined, cut at the total budget; items past it are named as left out. */
export function joinSections(sections: { name: string; text: string }[], budget = READ_TOTAL_CHARS): string {
  const out: string[] = [];
  let left = budget;
  const leftOut = (name: string) => `==> ${name}: left out (the answer reached ${budget.toLocaleString('en-US')} characters); read it in another call`;
  for (const s of sections) {
    const room = left - (out.length ? 2 : 0);
    if (s.text.length <= room) {
      out.push(s.text);
      left = room - s.text.length;
      continue;
    }
    // Room is kept for the note that says where to read on.
    const lastLine = room > NOTE_CHARS ? s.text.slice(0, room - NOTE_CHARS).lastIndexOf('\n') : -1;
    // Not even the header line fits: the item is named, not cut.
    if (lastLine <= 0) {
      out.push(leftOut(s.name));
      left = 0;
      continue;
    }
    const body = s.text.slice(0, lastLine);
    const lastNo = /(?:^|\n)(\d+)\t[^\n]*$/.exec(body)?.[1];
    out.push(`${body}\n… cut at ${budget.toLocaleString('en-US')} characters${lastNo ? `; read on with offset ${Number(lastNo) + 1}` : ''}`);
    left = 0;
  }
  return out.join('\n\n');
}
