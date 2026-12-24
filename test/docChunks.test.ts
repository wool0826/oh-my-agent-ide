import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK_GROUP, CHUNK_LINES, LAZY_BLOCKS_BYTES, PAINT_CHARS, PAINT_MAX, chunkLines, chunkedDoc, chunksToPlain, fillUntil, lazyBlocks, textAt } from '../src/shared/docChunks';

const lines = (n: number, len = 10) => Array.from({ length: n }, (_, i) => String(i).padEnd(len, 'x'));

test('docChunks: lines are cut into chunks of at most CHUNK_LINES, in order and covering every line', () => {
  const cs = chunkLines(lines(CHUNK_LINES * 2 + 5));
  assert.deepEqual(cs, [{ from: 0, to: CHUNK_LINES }, { from: CHUNK_LINES, to: CHUNK_LINES * 2 }, { from: CHUNK_LINES * 2, to: CHUNK_LINES * 2 + 5 }]);
});

test('docChunks: a chunk ends before the line that would pass the characters, and a long line is a chunk alone', () => {
  assert.deepEqual(chunkLines(['aaaa', 'bbbb', 'c'.repeat(50), 'dd'], 100, 12), [{ from: 0, to: 2 }, { from: 2, to: 3 }, { from: 3, to: 4 }]);
});

test('docChunks: no lines make no chunks, and one empty line is one chunk', () => {
  assert.deepEqual(chunkLines([]), []);
  assert.deepEqual(chunkLines(['']), [{ from: 0, to: 1 }]);
});

test('docChunks: a chunked doc keeps every line as plain text and paints a chunk from its own lines', () => {
  const L = CHUNK_LINES;
  const ls = lines(L * 2 + 50);
  const seen: [number, number, number][] = [];
  const d = chunkedDoc(ls, (c, i) => { seen.push([i, c.from, c.to]); return `<i>${i}</i>`; });
  assert.equal(d.count, 3);
  assert.equal([0, 1, 2].map(d.text).join('\n'), ls.join('\n'));
  assert.deepEqual(d.lines, [L, L, 50]);
  assert.equal(d.paint?.(2), '<i>2</i>');
  assert.deepEqual(seen, [[2, L * 2, L * 2 + 50]]);
  assert.equal(chunkedDoc(ls, null).paint, null);
});

test('docChunks: nothing turns plain while at most PAINT_MAX chunks are painted', () => {
  assert.deepEqual(chunksToPlain(Array.from({ length: PAINT_MAX }, (_, i) => i), [0], new Set()), []);
});

test('docChunks: past PAINT_MAX the painted chunks farthest from the screen turn plain first', () => {
  assert.deepEqual(chunksToPlain([0, 1, 2, 3, 10, 11, 12, 20], [10, 11], new Set(), 5).sort((a, b) => a - b), [0, 1, 20]);
});

test('docChunks: a chunk on screen or one the selection holds never turns plain', () => {
  const out = chunksToPlain([0, 1, 2, 3, 4], [4], new Set([0]), 2);
  assert.ok(!out.includes(4) && !out.includes(0));
  assert.equal(out.length, 3);
});

test('docChunks: an offset in joined texts is found in its text, an end on a boundary stays in the text before', () => {
  const starts = [0, 5, 9];
  assert.deepEqual(textAt(starts, 0), [0, 0]);
  assert.deepEqual(textAt(starts, 5), [1, 0]);
  assert.deepEqual(textAt(starts, 5, true), [0, 5]);
  assert.deepEqual(textAt(starts, 7), [1, 2]);
  assert.deepEqual(textAt(starts, 12), [2, 3]);
});

test('docChunks: a chunk past PAINT_CHARS stays plain, the others are painted', () => {
  const d = chunkedDoc(['short', 'x'.repeat(PAINT_CHARS + 1), 'short'], () => '<i></i>');
  assert.equal(d.count, 3);
  assert.equal(d.paint?.(0), '<i></i>');
  assert.equal(d.paint?.(1), null);
});

test('docChunks: only a Markdown file past LAZY_BLOCKS_BYTES gets lazy blocks', () => {
  assert.equal(lazyBlocks(LAZY_BLOCKS_BYTES), false);
  assert.equal(lazyBlocks(LAZY_BLOCKS_BYTES + 1), true);
});

test('docChunks: a fill takes whole groups until their text passes the characters, at least one, and ends at the last chunk', () => {
  const d = { count: CHUNK_GROUP * 3 + 5, text: () => 'x'.repeat(10) };
  assert.equal(fillUntil(d, 0, 1), CHUNK_GROUP);
  assert.equal(fillUntil(d, 0, CHUNK_GROUP * 10 + 1), CHUNK_GROUP * 2);
  assert.equal(fillUntil(d, CHUNK_GROUP * 3, 1), d.count);
  assert.equal(fillUntil(d, 0, Infinity), d.count);
});
