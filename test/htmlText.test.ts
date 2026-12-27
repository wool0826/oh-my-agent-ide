import test from 'node:test';
import assert from 'node:assert/strict';
import { mapHtmlText, NO_LINK } from '../src/shared/htmlText';

const up = (html: string, skip = NO_LINK) => mapHtmlText(html, skip, (x) => x.toUpperCase());

test('htmlText: changes the words and leaves the tags', () => {
  assert.equal(up('<b class="x">a</b> b<br>c'), '<b class="x">A</b> B<br>C');
});

test('htmlText: the text of a skipped element and of a chip stays', () => {
  assert.equal(up('a <code>b <i>c</i></code> d'), 'A <code>b <i>c</i></code> D');
  assert.equal(up('<span data-tref>a</span> b'), '<span data-tref>a</span> B');
});

test('htmlText: an element left open does not shift what is skipped', () => {
  assert.equal(up('<ul><li>a<li><code>b</code></ul>c'), '<ul><li>A<li><code>b</code></ul>C');
});
