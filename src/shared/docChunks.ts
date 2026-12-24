// A long text file in the viewer, drawn in chunks of lines (T-0558). Each chunk is first its plain text: one text node,
// which the browser lays out only on screen (content-visibility), so selecting, copying and finding reach the whole
// file. A chunk near the screen is coloured (painted); the colours of one far away go back to plain text, so a file of
// any length keeps a bounded number of elements.

/** Lines in a chunk, at most. */
export const CHUNK_LINES = 100;
/** Characters in a chunk, about: a chunk ends before the line that would pass this (one long line is a chunk alone). */
export const CHUNK_CHARS = 12_000;
/** Chunks in one group: a far group is skipped whole, so a file of thousands of chunks restyles only its groups. */
export const CHUNK_GROUP = 20;
/** Characters of plain text put in the viewer in one task (fillUntil). */
export const FILL_CHARS = 384 * 1024;
/** Painted chunks kept at most: past this, the ones farthest from the screen go back to plain text. */
export const PAINT_MAX = 12;
/** A chunk longer than this (one very long line, as a minified file has) stays plain text: its colours would be a flood of elements. */
export const PAINT_CHARS = 64_000;
/** Milliseconds of colouring and laying out chunks in one go, before the rest waits for the next task. */
export const PAINT_SLICE_MS = 12;

/** A Markdown file past this many bytes has its blocks laid out only near the screen (content-visibility). */
export const LAZY_BLOCKS_BYTES = 200 * 1024;
/** Whether a Markdown file of `bytes` is drawn with lazy blocks: a small one keeps the exact look of its margins. */
export const lazyBlocks = (bytes: number) => bytes > LAZY_BLOCKS_BYTES;
/** Top-level blocks (paragraphs, lists, tables…) in one lazy group of a long Markdown file. */
export const MD_GROUP_BLOCKS = 40;

/** A chunk: lines [from, to). */
export interface Chunk { from: number; to: number }

/** The lines cut into chunks, in order, none empty. */
export function chunkLines(lines: readonly string[], maxLines = CHUNK_LINES, maxChars = CHUNK_CHARS): Chunk[] {
  const out: Chunk[] = [];
  let from = 0;
  let chars = 0;
  for (let i = 0; i < lines.length; i++) {
    if (i > from && (i - from >= maxLines || chars + lines[i].length > maxChars)) {
      out.push({ from, to: i });
      from = i;
      chars = 0;
    }
    chars += lines[i].length + 1;
  }
  if (lines.length) out.push({ from, to: lines.length });
  return out;
}

/**
 * The painted chunks to turn back to plain text: none while at most `max` are painted; else the ones farthest from
 * `near` (the chunks on or close to the screen), never one of `near` or one the selection holds (`held`).
 */
export function chunksToPlain(painted: readonly number[], near: readonly number[], held: ReadonlySet<number>, max = PAINT_MAX): number[] {
  if (painted.length <= max) return [];
  const keep = new Set([...near, ...held]);
  const mid = near.length ? (Math.min(...near) + Math.max(...near)) / 2 : 0;
  const far = painted.filter((i) => !keep.has(i)).sort((a, b) => Math.abs(b - mid) - Math.abs(a - mid) || b - a);
  return far.slice(0, painted.length - max);
}

/**
 * Where offset `at` of the texts joined falls: the text's index and the offset in it, given where each text starts
 * (`starts`, ascending, the first 0). An end offset (`end`) on a boundary stays at the end of the text before it.
 */
export function textAt(starts: readonly number[], at: number, end = false): [number, number] {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (end ? starts[m] < at : starts[m] <= at) lo = m; else hi = m - 1;
  }
  return [lo, at - starts[lo]];
}

/**
 * A file drawn in chunks: how many, each one's line count and plain text (made when first asked for), and how one is
 * coloured (null: plain text only; a chunk's null: that one stays plain, see PAINT_CHARS).
 */
export interface ChunkedDoc { count: number; lines: number[]; text: (i: number) => string; paint: ((i: number) => string | null) | null }

/** Lines in chunks (chunkLines), with `paint` colouring chunk i from its lines [from, to) (and the chunks before it). */
export function chunkedDoc(lines: readonly string[], paint: ((c: Chunk, i: number, all: readonly Chunk[]) => string) | null): ChunkedDoc {
  const cs = chunkLines(lines);
  const plain: string[] = [];
  const text = (i: number) => (plain[i] ??= lines.slice(cs[i].from, cs[i].to).join('\n'));
  return {
    count: cs.length,
    lines: cs.map((c) => c.to - c.from),
    text,
    paint: paint && ((i) => (text(i).length > PAINT_CHARS ? null : paint(cs[i], i, cs))),
  };
}

/**
 * The chunks put in the viewer in one go, from `from`: whole groups of CHUNK_GROUP, at least one, until their text
 * passes `chars`; the rest waits for the next task, so a long file never blocks the window at once. Returns the end.
 */
export function fillUntil(d: Pick<ChunkedDoc, 'count' | 'text'>, from: number, chars = FILL_CHARS): number {
  let at = from;
  let n = 0;
  while (at < d.count && (at === from || n < chars)) {
    const end = Math.min(at + CHUNK_GROUP, d.count);
    for (let i = at; i < end; i++) n += d.text(i).length;
    at = end;
  }
  return at;
}
