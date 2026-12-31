import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSON_GROUP, jsonFolds, jsonHtml, jsonLinesHtml, yamlBlockAfter, yamlHtml, yamlLinesHtml } from '../src/shared/codeView';
import { parseDiffText } from '../src/shared/diffText';
import { numberedLines } from '../src/shared/diffView';
import { escHtml } from '../src/shared/markdown';

const html = (r: ReturnType<typeof jsonHtml>) => { assert.ok('html' in r, JSON.stringify(r)); return r.html; };

test('codeView: JSON is coloured as written, keys, strings, numbers and words each their own', () => {
  const h = html(jsonHtml('{"a": "x", "n": 12345678901234567890, "ok": true, "z": null, "l": [1.5e3]}'));
  assert.match(h, /<span class="hl-fn">&quot;a&quot;<\/span>: <span class="hl-str">&quot;x&quot;<\/span>,/);
  // A long number keeps its digits: it is never read as a JS number.
  assert.match(h, /<span class="hl-num">12345678901234567890<\/span>/);
  assert.match(h, /<span class="hl-kw">true<\/span>/);
  assert.match(h, /<span class="hl-kw">null<\/span>/);
  assert.match(h, /<span class="hl-num">1.5e3<\/span>/);
});

test('codeView: JSON text is escaped, never markup', () => {
  const h = html(jsonHtml('{"<img onerror=x>": "</div><script>alert(1)</script>"}'));
  assert.doesNotMatch(h, /<img|<script|<\/div><script/);
  assert.match(h, /&lt;img onerror=x&gt;/);
  assert.match(h, /&lt;\/div&gt;&lt;script&gt;/);
});

test('codeView: a JSON tree folds past three levels or a hundred items, the top never', () => {
  const opens = (h: string) => [...h.matchAll(/<details class="j-r" data-j="\d+"( open)?>/g)].map((m) => !!m[1]);
  assert.deepEqual(opens(html(jsonHtml('{"a":{"b":{"c":{"d":1}}}}'))), [true, true, true, false]);
  const many = JSON.stringify({ big: Array.from({ length: 101 }, (_, i) => i) });
  assert.deepEqual(opens(html(jsonHtml(many))), [true, false]);
  assert.deepEqual(opens(html(jsonHtml(JSON.stringify(Array.from({ length: 500 }, () => 0))))), [true]);
  assert.match(html(jsonHtml('{"e":{},"f":[]}')), /\{\},.*\[\]/);
});

test('codeView: a long JSON list is in groups that know their height, a short one is not (T-0878)', () => {
  const list = (n: number) => html(jsonHtml(JSON.stringify(Array.from({ length: n }, () => ({ a: 1, b: [1] })))));
  assert.doesNotMatch(list(JSON_GROUP), /j-g/);
  const h = list(JSON_GROUP + 2);
  // Each object is open: its two ends, a, and b with its two ends and its item.
  assert.deepEqual([...h.matchAll(/<div class="j-g" style="--n: (\d+)">/g)].map((m) => Number(m[1])), [JSON_GROUP * 6, 2 * 6]);
  const lines = html(jsonHtml(Array.from({ length: JSON_GROUP + 1 }, () => '{}').join('\n'), true));
  assert.deepEqual([...lines.matchAll(/--n: (\d+)/g)].map((m) => Number(m[1])), [JSON_GROUP, 1]);
});

test('codeView: invalid JSON says the line and column where it stops', () => {
  assert.deepEqual(jsonHtml('{\n  "a": 1,\n  "b" 2\n}'), { error: { line: 3, col: 7 } });
  assert.deepEqual(jsonHtml('{"a": 1}  x'), { error: { line: 1, col: 11 } });
  assert.deepEqual(jsonHtml('{"a": [1, 2'), { error: { line: 1, col: 12 } });
  assert.deepEqual(jsonHtml(''), { error: { line: 1, col: 1 } });
  assert.ok('error' in jsonHtml('{"a": 01}'));
  // A bad escape is no JSON either.
  assert.deepEqual(jsonHtml('{"a": "x\\q"}'), { error: { line: 1, col: 10 } });
  assert.ok('error' in jsonHtml('"\\u12"'));
  assert.ok('html' in jsonHtml('"\\u00e9 \\n \\" \\\\ \\/"'));
  // Nesting too deep to draw is still JSON: no line and column.
  assert.deepEqual(jsonHtml('['.repeat(300) + ']'.repeat(300)), { error: null });
  // A byte order mark is not the file's text.
  assert.ok('html' in jsonHtml('\uFEFF{"a": 1}'));
});

test('codeView: a JSON fold the user changed stays so when drawn again', () => {
  const h = html(jsonHtml('{"a":{"b":1},"c":{"d":{"e":{"f":1}}}}'));
  const folds = (m: Map<string, boolean>) => [...jsonFolds(h, m).matchAll(/data-j="(\d+)"( open)?/g)].map((x) => `${x[1]}${x[2] ? '+' : '-'}`);
  assert.deepEqual(folds(new Map()), ['0+', '1+', '2+', '3+', '4-']);
  assert.deepEqual(folds(new Map([['1', false], ['4', true]])), ['0+', '1-', '2+', '3+', '4+']);
});

test('codeView: JSON Lines is one value per line, blank lines skipped, a bad line named', () => {
  const h = html(jsonHtml('{"a":1}\n\n[2]\n', true));
  assert.equal(h.match(/class="j-line"/g)?.length, 2);
  assert.deepEqual(jsonHtml('{"a":1}\n{"b":}', true), { error: { line: 2, col: 6 } });
});

test('codeView: YAML keys, strings, numbers, words, comments, anchors and document markers are coloured', () => {
  const h = yamlHtml('---\nname: "app" # the name\nport: 8080\ndebug: false\nbase: &b\n  tags: [a, 1]\nother: *b\nurl: http://x.dev/#top\n...');
  assert.match(h, /^<span class="hl-kw y-doc">---<\/span>\n/);
  assert.match(h, /<span class="hl-fn">name<\/span>: <span class="hl-str">&quot;app&quot;<\/span> <span class="hl-com"># the name<\/span>/);
  assert.match(h, /<span class="hl-fn">port<\/span>: <span class="hl-num">8080<\/span>/);
  assert.match(h, /<span class="hl-kw">false<\/span>/);
  assert.match(h, /<span class="hl-kw">&amp;b<\/span>/);
  assert.match(h, /\[<span class="hl-str">a<\/span>, <span class="hl-num">1<\/span>\]/);
  assert.match(h, /<span class="hl-kw">\*b<\/span>/);
  // A # inside a word is no comment.
  assert.match(h, /<span class="hl-str">http:\/\/x.dev\/#top<\/span>/);
  assert.match(h, /<span class="hl-kw y-doc">\.\.\.<\/span>$/);
});

test('codeView: a YAML block scalar is text, a list item keeps its key, a tag is only coloured, all escaped', () => {
  const h = yamlHtml('run: |\n  echo "a: b" # x\n  <b>\nnext: !!python/object x\n- key: \'v\'');
  assert.match(h, /\n<span class="hl-str"> {2}echo &quot;a: b&quot; # x<\/span>\n<span class="hl-str"> {2}&lt;b&gt;<\/span>\n/);
  assert.match(h, /<span class="hl-fn">next<\/span>: <span class="hl-kw">!!python\/object<\/span>/);
  assert.match(h, /- <span class="hl-fn">key<\/span>: <span class="hl-str">&#39;v&#39;<\/span>$/);
  assert.doesNotMatch(yamlHtml('a: <script>x</script>'), /<script/);
  assert.match(yamlHtml('key  : v'), /<span class="hl-fn">key<\/span> {2}:/);
  // A long blank run with no colon is drawn at once, not backtracked over.
  const t0 = Date.now();
  yamlHtml(`a${' '.repeat(200_000)}b`);
  assert.ok(Date.now() - t0 < 1000);
});

test('codeView: a .diff file\'s lines are headers, hunks, added, removed and context', () => {
  const files = parseDiffText('diff --git a/x.ts b/x.ts\nindex 1..2 100644\n--- a/x.ts\n+++ b/x.ts\n@@ -1,2 +1,2 @@\n keep\n-old\n+new\n');
  assert.equal(files.length, 1);
  assert.equal(files[0].path, 'x.ts');
  assert.deepEqual(numberedLines(files[0].patch).map((l) => [l.kind, l.text]), [['h', '@@ -1,2 +1,2 @@'], ['ctx', 'keep'], ['del', 'old'], ['add', 'new']]);
});

test('codeView: plain text is escaped as it is', () => {
  assert.equal(escHtml('a < b && "c" \'d\''), 'a &lt; b &amp;&amp; &quot;c&quot; &#39;d&#39;');
});

test('codeView: YAML coloured in chunks, each from the block scalar the one before ends in, is the whole coloured at once', () => {
  const text = 'a: 1\nrun: |\n  echo x\n  # not a comment\nb: "s" # c\nlist:\n  - x: >\n      folded\n      text\nc: 2';
  const lines = text.split('\n');
  const whole = yamlHtml(text);
  for (const cut of [1, 2, 3, 4, 7, 8]) {
    const block = yamlBlockAfter(lines, 0, cut);
    const head = yamlLinesHtml(lines, 0, cut);
    assert.equal(head.block, block);
    assert.equal(`${head.html}\n${yamlLinesHtml(lines, cut, lines.length, block).html}`, whole, `cut at ${cut}`);
  }
});

test('codeView: large JSON lines are coloured as the tree colours them, keys apart from strings, text kept', () => {
  const lines = ['{', '  "na\\"me": "a: \\"b\\"",', '  "n": -1.5e3, "ok": true, "v": null,', '  "list": ["x", 2]', '}', '<b>'];
  const h = jsonLinesHtml(lines, 1, lines.length);
  assert.ok(h.includes(String.raw`<span class="hl-fn">&quot;na\&quot;me&quot;</span>: <span class="hl-str">&quot;a: \&quot;b\&quot;&quot;</span>`));
  assert.ok(h.includes('<span class="hl-num">-1.5e3</span>') && h.includes('<span class="hl-kw">true</span>') && h.includes('<span class="hl-kw">null</span>'));
  assert.ok(h.includes('&lt;b&gt;') && !h.includes('<b>'));
  assert.equal(h.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'), lines.slice(1).join('\n'));
});
