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
const NOTE_CHARS = 80;

export interface ReadAsk {
  path: string;
  /** First line, 1-based. */
  offset?: number;
  /** Lines from offset. */
  limit?: number;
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

/** A file's text as lines; a last newline adds no empty line. */
export function linesOf(text: string) {
  const lines = text.split(/\r?\n/);
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** One item's answer for a file's text: a header line, then the numbered lines and what was left out. */
export function readSection(name: string, text: string, ask: ReadAsk): string {
  const lines = linesOf(text);
  const total = text === '' ? 0 : lines.length;
  const start = ask.offset ?? 1;
  if (total === 0) return `==> ${name}: empty file`;
  if (start > total) return `==> ${name}: has ${total} lines, none from ${start}`;
  if (!ask.pattern) {
    const n = ask.limit ?? READ_MAX_LINES;
    const end = Math.min(total, start + n - 1);
    const body = numbered(lines.slice(start - 1, end), start);
    const left = !ask.limit && end < total ? [`… ${total - end} more lines; read on with offset ${end + 1}`] : [];
    return [`==> ${name} (lines ${start}-${end} of ${total})`, ...body, ...left].join('\n');
  }
  const end = ask.limit ? Math.min(total, start + ask.limit - 1) : total;
  const re = new RegExp(ask.pattern, ask.ignoreCase ? 'i' : '');
  const hits: number[] = [];
  // Only a line's start is searched: a minified line or a runaway pattern costs no more than that.
  for (let i = start - 1; i < end; i++) if (re.test(lines[i].slice(0, MATCH_CHARS))) hits.push(i);
  const where = start > 1 || end < total ? ` in lines ${start}-${end}` : '';
  if (!hits.length) return `==> ${name}: no match for /${ask.pattern}/${where} (${total} lines)`;
  const c = ask.context ?? 2;
  const out: string[] = [];
  let shown = 0;
  let last = -2;
  let cutOff = false;
  for (const h of hits) {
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
  const more = cutOff ? hits.filter((h) => h > last).length : 0;
  // Only a search with no limit is cut here (a limit is at most READ_MAX_LINES lines), so going on needs no limit.
  const tail = more ? [`… ${more} more ${more === 1 ? 'match' : 'matches'} after line ${last + 1}; read on with offset ${last + 2}`] : [];
  return [`==> ${name}: ${hits.length} ${hits.length === 1 ? 'match' : 'matches'} for /${ask.pattern}/${where} (${total} lines)`, ...out, ...tail].join('\n');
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
