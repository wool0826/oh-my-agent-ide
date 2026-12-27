import test from 'node:test';
import assert from 'node:assert/strict';
import { titledLists } from '../src/shared/titledList';
import { mdHtml } from '../src/shared/markdown';

const of = (src: string) => titledLists(mdHtml(src));
const plain = (html: string) => html.replace(/<br>/g, '\n').replace(/<[^>]*>/g, '');

test('titledList: a list whose items start with a bold title is marked', () => {
  const html = of('- **One:** first\n- **Two**: second\n- **Three** — third');
  assert.match(html, /<ul class="tl">/);
  assert.equal(html.match(/<b class="tl-t">/g)?.length, 3);
});

test('titledList: the text stays the same', () => {
  const src = '- **One:** first\n- **Two**: second **bold**\n- **Three** — third';
  assert.equal(plain(of(src)), plain(mdHtml(src)));
});

test('titledList: a numbered list keeps its first number', () => {
  assert.match(of('3. **One:** first\n4. **Two:** second'), /<ol class="tl" start="3">/);
});

test('titledList: an item without a title leaves the whole list as it is', () => {
  for (const src of ['- **One:** first\n- second', '- **One:** first\n- **Two:**', '- **One:** only item', '- **W-04**가 해요\n- **W-05**가 해요', `- **${'a'.repeat(50)}:** first\n- **Two:** second`]) assert.equal(of(src), mdHtml(src));
});

test('titledList: nested and quoted lists are not laid out', () => {
  const nested = of('- **One:** first\n  - **In:** a\n  - **Out:** b\n- **Two:** second');
  assert.equal(nested.match(/class="tl"/g)?.length, 1);
  assert.match(nested, /<li><b>In:<\/b>/);
  const only = '- first\n  - **In:** a\n  - **Out:** b';
  assert.equal(of(only), mdHtml(only));
  const quoted = '> - **One:** first\n> - **Two:** second';
  assert.equal(of(quoted), mdHtml(quoted));
});

test('titledList: each list of a message is judged on its own', () => {
  const html = of('- **One:** first\n- **Two:** second\n\nThen\n\n- a\n- b');
  assert.equal(html.match(/class="tl"/g)?.length, 1);
  assert.match(html, /<ul><li>a/);
});

test('titledList: a second pass changes nothing', () => {
  const once = of('- **One:** first\n- **Two:** second');
  assert.equal(titledLists(once), once);
});
