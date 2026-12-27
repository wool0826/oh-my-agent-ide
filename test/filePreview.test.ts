import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PREVIEW, PreviewStore, cacheKey, csvRows, fileExt, imageSize, fileKind, fileMeta, previewHow, pruneList, textLines, thumbName, thumbUrl, thumbable, tooBig, tooManyPixels, type Preview } from '../src/shared/filePreview';

test('filePreview: a file\'s kind comes from its extension', () => {
  assert.equal(fileExt('C:\\out\\Report.Final.MD'), 'md');
  assert.equal(fileExt('/home/u/.gitignore'), '');
  assert.equal(fileExt('/home/u/Makefile'), '');
  assert.deepEqual(['a.png', 'a.HTML', 'a.md', 'a.log', 'a.ts', 'a.jsonl', 'a.tsv', 'a.pdf', 'a.zip', 'noext'].map(fileKind),
    ['img', 'html', 'md', 'text', 'code', 'json', 'csv', 'pdf', 'other', 'other']);
});

test('filePreview: each kind has its way of preview, and only a path on this computer\'s disks has one', () => {
  assert.deepEqual(['/o/a.png', '/o/a.html', '/o/a.md', '/o/a.py', '/o/a.json', '/o/a.csv', '/o/a.pdf', '/o/a.zip'].map(previewHow),
    ['image', 'page', 'text', 'text', 'text', 'table', 'none', 'none']);
  assert.equal(previewHow('C:\\out\\shot.png'), 'image');
  // Relative, on the network, or with a ".." step: its icon only.
  assert.equal(previewHow('out/shot.png'), 'none');
  assert.equal(previewHow('\\\\host\\share\\shot.png'), 'none');
  assert.equal(previewHow('/o/../etc/notes.md'), 'none');
});

test('filePreview: a file too large for its kind gets no preview; text never is', () => {
  assert.equal(tooBig('/o/a.png', 'image', PREVIEW.imageBytes), false);
  assert.equal(tooBig('/o/a.png', 'image', PREVIEW.imageBytes + 1), true);
  // A picture shown as it is has the lower limit.
  assert.equal(thumbable('/o/a.JPG'), true);
  assert.equal(thumbable('/o/a.webp'), false);
  assert.equal(tooBig('/o/a.webp', 'image', PREVIEW.rawImageBytes + 1), true);
  assert.equal(tooBig('/o/a.html', 'page', PREVIEW.pageBytes + 1), true);
  assert.equal(tooBig('/o/a.log', 'text', 5_000_000_000), false);
});

test('filePreview: text is its first lines, without a line the head cut in two', () => {
  assert.deepEqual(textLines('\uFEFF# Title\r\n\r\n- one\n\tindented\n', true), ['# Title', '', '- one', '  indented']);
  assert.deepEqual(textLines('first\nsecond\nthi', false), ['first', 'second']);
  assert.deepEqual(textLines('only one long li', false), ['only one long li']);
  const many = textLines(Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n'), true)!;
  assert.equal(many.length, PREVIEW.lines);
  const long = textLines('x'.repeat(500), true)!;
  assert.equal(long[0].length, PREVIEW.lineChars);
  assert.ok(long[0].endsWith('…'));
});

test('filePreview: a file that is not text has no lines', () => {
  assert.equal(textLines('PK\u0003\u0004\0\0binary', true), null);
  assert.equal(textLines('\u0001\u0002\u0003\u0004abc', true), null);
  assert.deepEqual(textLines('', true), []);
});

test('filePreview: a table is its first rows and columns, by the separator its header uses', () => {
  assert.deepEqual(csvRows('flow,shard,fail\n"decision, tray",macos 2/3,7\n\n"say ""hi""",x,1\n', true), [['flow', 'shard', 'fail'], ['decision, tray', 'macos 2/3', '7'], ['say "hi"', 'x', '1']]);
  assert.deepEqual(csvRows('a\tb\n1\t2\n3\t', false), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(csvRows('a;b\n1;2', true), [['a', 'b'], ['1', '2']]);
  const wide = csvRows(Array.from({ length: 30 }, () => Array.from({ length: 12 }, (_, i) => `c${i}`).join(',')).join('\n'), true)!;
  assert.equal(wide.length, PREVIEW.rows);
  assert.equal(wide[0].length, PREVIEW.cols);
  assert.equal(csvRows('a,b\0', true), null);
});

test('filePreview: a kept picture is named by the file\'s path, change time and size', () => {
  const k = cacheKey('/o/a.png', 1700000000123.7, 2048);
  assert.equal(k, cacheKey('/o/a.png', 1700000000123.2, 2048));
  assert.notEqual(k, cacheKey('/o/a.png', 1700000001123, 2048));
  assert.notEqual(k, cacheKey('/o/a.png', 1700000000123, 2049));
  assert.notEqual(k, cacheKey('/o/b.png', 1700000000123, 2048));
  // A tile's picture keeps its name; a card's wider one of the same file is another.
  assert.equal(k, cacheKey('/o/a.png', 1700000000123, 2048, PREVIEW.thumb));
  assert.notEqual(k, cacheKey('/o/a.png', 1700000000123, 2048, PREVIEW.card));
});

test('filePreview: over the limit, the pictures used longest ago are deleted first', () => {
  const files = [{ name: 'new.png', size: 40, at: 300 }, { name: 'old.png', size: 40, at: 100 }, { name: 'mid.png', size: 40, at: 200 }];
  assert.deepEqual(pruneList(files, 120), []);
  assert.deepEqual(pruneList(files, 100), ['old.png']);
  assert.deepEqual(pruneList(files, 40), ['old.png', 'mid.png']);
  assert.deepEqual(pruneList(files, 0), ['old.png', 'mid.png', 'new.png']);
  assert.deepEqual(pruneList([]), []);
});

test('filePreview: a thumb address names a kept picture only, never a path', () => {
  const name = `${'ab12'.repeat(10)}.png`;
  assert.equal(thumbName(thumbUrl(name)), name);
  assert.equal(thumbName(`oma-shot://thumb/..%2F..%2Fstate.json`), null);
  assert.equal(thumbName(`oma-shot://thumb/${'ab12'.repeat(10)}.png/../x`), null);
  assert.equal(thumbName(`oma-shot://file/${name}`), null);
  assert.equal(thumbName(`https://thumb/${name}`), null);
  assert.equal(thumbName('not a url'), null);
});

test('filePreview: the card\'s line is the extension, then the size when it is known', () => {
  assert.equal(fileMeta('/o/shot.png', '212 KB'), 'PNG · 212 KB');
  assert.equal(fileMeta('/o/shot.png', null), 'PNG');
  assert.equal(fileMeta('/o/Makefile', '1 KB'), '1 KB');
});

test('filePreview: a tile asks once, shows "loading" until the answer, and asks again only when stale', () => {
  const s = new PreviewStore();
  const p = '/o/a.md';
  const v: Preview = { state: 'ok', how: 'text', lines: ['# a'], size: 3 };
  assert.equal(s.wants(p), true);
  assert.equal(s.loading(p), true);
  s.begin(p);
  assert.equal(s.wants(p), false);
  assert.equal(s.set(p, v), true);
  assert.equal(s.wants(p), false);
  assert.equal(s.loading(p), false);
  assert.deepEqual(s.get(p), v);
  // The tab opened anew: it still shows what it had and asks again; the same answer draws nothing.
  s.stale();
  assert.equal(s.wants(p), true);
  assert.equal(s.loading(p), false);
  s.begin(p);
  assert.equal(s.set(p, { ...v }), false);
  assert.equal(s.wants(p), false);
  s.stale();
  s.begin(p);
  assert.equal(s.set(p, { ...v, lines: ['# b'] }), true);
  // A kind with no preview never asks.
  assert.equal(s.wants('/o/a.zip'), false);
  assert.equal(s.loading('/o/a.zip'), false);
  // A picture that did not load is forgotten and asked again.
  s.drop(p);
  assert.equal(s.wants(p), true);
});

test('filePreview: the window holds a limited number of previews, the oldest leave first', () => {
  const s = new PreviewStore(2);
  const v: Preview = { state: 'na', size: 1 };
  s.set('/o/1.md', v);
  s.set('/o/2.md', v);
  s.set('/o/1.md', v);
  s.set('/o/3.md', v);
  assert.equal(s.get('/o/2.md'), undefined);
  assert.deepEqual([s.get('/o/1.md'), s.get('/o/3.md')], [v, v]);
});

test('filePreview: the size of a PNG or a JPEG comes from the header, before decoding', () => {
  const png = new Uint8Array(24);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x0f, 0xa0, 0, 0, 0x0b, 0xb8]);
  assert.deepEqual(imageSize(png), { width: 4000, height: 3000 });
  // SOI, an APP0 segment of 4 bytes, then SOF0: precision, height 480, width 640.
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0x01, 0xe0, 0x02, 0x80, 3, 0, 0]);
  assert.deepEqual(imageSize(jpg), { width: 640, height: 480 });
  assert.equal(imageSize(new Uint8Array([0x47, 0x49, 0x46, 0x38])), null);
  assert.equal(imageSize(png.subarray(0, 20)), null);
});

test('filePreview: a picture with too many pixels, or no readable size, is not decoded', () => {
  assert.equal(tooManyPixels({ width: 4000, height: 3000 }), false);
  assert.equal(tooManyPixels({ width: 16000, height: 16000 }), true);
  assert.equal(tooManyPixels({ width: 0, height: 10 }), true);
  assert.equal(tooManyPixels(null), true);
});

test('filePreview: a .env-style file gets no text preview', () => {
  assert.equal(previewHow('C:/p/prod.env'), 'none');
});

test('filePreview: one file can be asked about again without the others', () => {
  const s = new PreviewStore();
  for (const p of ['C:/a.md', 'C:/b.md']) s.set(p, { state: 'ok', how: 'text', lines: ['x'], size: 1 });
  s.stale('C:/a.md');
  s.stale('C:/not-held.md');
  assert.deepEqual([s.wants('C:/a.md'), s.wants('C:/b.md')], [true, false]);
  assert.equal(s.loading('C:/a.md'), false);
});
