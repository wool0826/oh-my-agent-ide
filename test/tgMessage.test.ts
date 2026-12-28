import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TG_CAPTION_MAX, TG_TEXT_MAX, card, clip, cutHtml, esc, htmlProblem, linkLabel, linkParts, mdHtml, messageParts, note, plainLength, plainOf,
  replyHtml, safeUrl, splitHtml, taskTag,
} from '../src/shared/tgMessage';

const say = ((k: string, v?: Record<string, string | number>) => `${k}${v ? JSON.stringify(v) : ''}`) as never;

test('tgMessage: escaping covers what Telegram reads as markup, and the shown text reads it back', () => {
  assert.equal(esc('a < b & "c" > d'), 'a &lt; b &amp; &quot;c&quot; &gt; d');
  assert.equal(plainOf('<b>a &lt; b</b> &amp; &#128512;'), 'a < b & 😀');
  assert.equal(plainLength('<b>a&amp;b</b>'), 3);
  assert.equal(plainLength('😀'), 2);
  assert.equal(plainLength('&#128512;&#65;'), 3);
});

test('tgMessage: a task id is a hashtag', () => {
  assert.equal(taskTag('T-0199'), '#T0199');
  assert.equal(taskTag('---'), '');
});

test('tgMessage: clip never cuts through an emoji', () => {
  assert.equal(clip('abc', 5), 'abc');
  assert.equal(clip('ab😀cd', 4), 'ab…');
  assert.equal(clip('abcdef', 4), 'abc…');
});

test('tgMessage: a cut closes the tags it leaves open and never splits an entity', () => {
  const html = `<b>bold <i>${'x'.repeat(20)}</i></b> &amp; tail`;
  const cut = cutHtml(html, 12);
  assert.equal(cut, '<b>bold <i>xxxxxx…</i></b>');
  assert.equal(htmlProblem(cut), null);
  assert.ok(plainLength(cut) <= 12);
  assert.equal(cutHtml('a &amp; b', 3), 'a…');
  assert.equal(cutHtml('short', 10), 'short');
});

test('tgMessage: a cut right after an opening tag drops the empty tag', () => {
  assert.equal(cutHtml(`ab <b>${'x'.repeat(10)}</b>`, 4), 'ab…');
});

test('tgMessage: long HTML splits at line breaks, reopening the tags open at each cut', () => {
  const html = `<blockquote>${Array.from({ length: 40 }, (_, i) => `line ${i} ${'y'.repeat(20)}`).join('\n')}</blockquote>`;
  const parts = splitHtml(html, 300, 3);
  assert.equal(parts.length, 3);
  for (const p of parts) {
    assert.equal(htmlProblem(p), null, p);
    assert.ok(plainLength(p) <= 300);
    assert.match(p, /^<blockquote>/);
    assert.match(p, /<\/blockquote>$/);
  }
  assert.match(parts[0], /line 0 /);
  assert.match(parts[2], /\n…<\/blockquote>$/);
});

test('tgMessage: short text is one part, empty text none', () => {
  assert.deepEqual(splitHtml('<b>hi</b>'), ['<b>hi</b>']);
  assert.deepEqual(splitHtml('  '), []);
});

test('tgMessage: text with no break splits where it is full, never through an emoji', () => {
  const parts = splitHtml('😀'.repeat(300), 100, 3);
  for (const p of parts) {
    assert.ok(plainLength(p) <= 100);
    assert.doesNotMatch(p, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  }
});

test('tgMessage: message parts carry an n/m mark and stay within the limit', () => {
  const html = Array.from({ length: 600 }, (_, i) => `para ${i} ${'z'.repeat(10)}`).join('\n');
  const parts = messageParts(html);
  assert.equal(parts.length, 3);
  parts.forEach((p, i) => {
    assert.ok(plainLength(p) <= TG_TEXT_MAX);
    assert.match(p, new RegExp(`\\n<i>${i + 1}/3</i>$`));
    assert.equal(htmlProblem(p), null);
  });
  assert.deepEqual(messageParts('one'), ['one']);
});

test('tgMessage: a card is the title in bold, its facts in italics, the quote, and the end lines', () => {
  assert.equal(
    card({ icon: '✅', title: 'Add <login>', meta: ['done', null, 'W-01', '', '#T1'], quote: 'Did it.', end: '→ <b>x</b>', foot: '14:10' }),
    '✅ <b>Add &lt;login&gt;</b>\n<i>done · W-01 · #T1</i>\n<blockquote>Did it.</blockquote>\n→ <b>x</b>\n<i>14:10</i>',
  );
  assert.equal(card({ title: '  ' }), '<b>·</b>');
});

test('tgMessage: a quote folds past five lines or 300 characters, or when asked', () => {
  assert.match(card({ title: 't', quote: '1\n2\n3\n4\n5' }), /<blockquote>/);
  assert.match(card({ title: 't', quote: '1\n2\n3\n4\n5\n6' }), /<blockquote expandable>/);
  assert.match(card({ title: 't', quote: 'x'.repeat(301) }), /<blockquote expandable>/);
  assert.match(card({ title: 't', quote: 'x', fold: true }), /<blockquote expandable>/);
});

test('tgMessage: a card never passes its limit; the quote gives way first', () => {
  const big = card({ icon: '📝', title: 'Plan', meta: ['W-01'], quote: 'word '.repeat(2000), end: '→ <b>ok</b>' });
  assert.ok(plainLength(big) <= TG_TEXT_MAX);
  assert.match(big, /…<\/blockquote>\n→ <b>ok<\/b>$/);
  assert.equal(htmlProblem(big), null);
  const caption = card({ title: 'File', quote: '&'.repeat(2000), max: TG_CAPTION_MAX });
  assert.ok(plainLength(caption) <= TG_CAPTION_MAX);
  assert.equal(htmlProblem(caption), null);
});

test('tgMessage: a note is escaped, with its icon', () => {
  assert.equal(note('Locked <now>', '🔒'), '🔒 Locked &lt;now&gt;');
  assert.equal(note('a&b'), 'a&amp;b');
});

test('tgMessage: only plain http(s) links may go out', () => {
  assert.equal(safeUrl('https://github.com/o/r/pull/7'), 'https://github.com/o/r/pull/7');
  for (const u of ['javascript:alert(1)', 'file:///etc/passwd', 'https://x.example/a b', 'https://x.example/"><b>', 'not a url', '', null]) assert.equal(safeUrl(u), null, String(u));
});

test('tgMessage: a link is named after its own address', () => {
  assert.equal(linkLabel(say, 'https://github.com/o/r/pull/7'), 'noti.pr{"n":"7"}');
  assert.equal(linkLabel(say, 'https://github.com/o/r/issues/3'), 'tg.l.issue{"n":"3"}');
  assert.equal(linkLabel(say, 'https://git.example.com/o/r/issues/3#issuecomment-1'), 'tg.l.issue{"n":"3"}');
  assert.equal(linkLabel(say, 'https://claude.ai/artifact/abc'), 'tg.l.artifact');
  assert.equal(linkLabel(say, 'https://www.example.com/x'), 'example.com');
});

test('tgMessage: up to three links are buttons, numbered when named alike; more are a list; unsafe ones are left out', () => {
  assert.deepEqual(linkParts(say, ['https://a.example/1', 'https://a.example/2', 'javascript:x', null, 'https://a.example/1']), {
    buttons: [[{ text: 'a.example', url: 'https://a.example/1' }, { text: 'a.example 2', url: 'https://a.example/2' }]],
    rows: [],
  });
  const many = linkParts(say, ['https://a.example/', 'https://b.example/', 'https://c.example/', 'https://d.example/?q=1&r=2']);
  assert.deepEqual(many.buttons, []);
  assert.equal(many.rows.length, 4);
  assert.equal(many.rows[3], '• <a href="https://d.example/?q=1&amp;r=2">d.example</a>');
  assert.deepEqual(linkParts(say, []), { buttons: [], rows: [] });
});

test('tgMessage: a link kept with a title is a button too, named after its address, and once when it comes bare as well (T-0605)', () => {
  assert.deepEqual(linkParts(say, ['[UI audit](https://claude.ai/artifact/abc)', 'https://claude.ai/artifact/abc', '[claude.ai](https://e.example/docs)', '[x](javascript:alert)']), {
    buttons: [[{ text: 'tg.l.artifact', url: 'https://claude.ai/artifact/abc' }, { text: 'e.example', url: 'https://e.example/docs' }]],
    rows: [],
  });
});

test('tgMessage: Dispatcher Markdown keeps bold, code, headings and bullets, and shows every address', () => {
  assert.equal(mdHtml('# Title\n- **a** <b>\n* `x<y`\n[site](https://e.example/a)'), '<b>Title</b>\n• <b>a</b> &lt;b&gt;\n• <code>x&lt;y</code>\nsite (https://e.example/a)');
  assert.equal(mdHtml('**not closed'), '**not closed');
});

test('tgMessage: a long Dispatcher answer keeps its opening paragraph above a folded quote', () => {
  const long = `Short lead.\n\n${'body line\n'.repeat(30)}`;
  const html = replyHtml(long);
  assert.match(html, /^Short lead\.\n<blockquote expandable>body line\n/);
  assert.match(html, /<\/blockquote>$/);
  assert.equal(replyHtml('just **this**'), 'just <b>this</b>');
  assert.match(replyHtml('x'.repeat(1300)), /^<blockquote expandable>x+<\/blockquote>$/);
});

test('tgMessage: the checker refuses what Telegram would', () => {
  assert.equal(htmlProblem('<b>ok</b> &amp; <a href="https://x.example">y</a> <blockquote expandable>q</blockquote>'), null);
  assert.equal(htmlProblem('<b>open'), 'unclosed <b>');
  assert.equal(htmlProblem('<b><i>x</b></i>'), 'unexpected </b>');
  assert.equal(htmlProblem('<div>x</div>'), 'unsupported tag div');
  assert.equal(htmlProblem('a < b'), 'unescaped <');
  assert.equal(htmlProblem('&nbsp;'), 'bad entity &nbsp;');
  assert.equal(htmlProblem('<a href="javascript:x">y</a>'), 'bad link');
  assert.equal(htmlProblem('<blockquote>a<blockquote>b</blockquote></blockquote>'), 'nested blockquote');
  assert.equal(htmlProblem('<code><b>x</b></code>'), 'b inside code');
  assert.equal(htmlProblem('<pre><code>x</code></pre>'), null);
  assert.equal(htmlProblem('<span style="x">y</span>'), 'bad span');
  assert.equal(htmlProblem('<span class="tg-spoiler">y</span>'), null);
  assert.equal(htmlProblem('&#0;'), 'bad entity &#0;');
  // A long answer folds its rest: bold may sit inside the quote, as Telegram allows.
  assert.equal(htmlProblem(replyHtml(`lead\n\n${'**b** line\n'.repeat(40)}`)), null);
});
