import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notePublished, publishedFrom, publishedUrl, publishUse } from '../src/shared/published';
import type { ReportLink } from '../src/shared/linkify';

const A = 'https://claude.ai/artifact/AbCdEf123', B = 'https://claude.ai/artifact/ZyXwVu987';
const link = (url: string): ReportLink => ({ url, kind: 'artifact', name: '' });
const web: ReportLink = { url: 'https://example.com/a', kind: 'link', name: 'example.com' };

test('published: only a call that puts an HTML page up counts', () => {
  assert.deepEqual(publishUse('Artifact', { file_path: 'C:\\o\\a.html', icon: 'chart' }), { path: 'C:\\o\\a.html', url: null });
  assert.deepEqual(publishUse('Artifact', { action: 'publish', file_path: '/o/a.html', url: A }), { path: '/o/a.html', url: A });
  for (const [name, input] of [['Write', { file_path: '/o/a.html' }], ['Artifact', { action: 'read', url: A }], ['Artifact', { file_path: '/o/a.png', asset: true, url: A }], ['Artifact', { file_path: '/o/a.html', asset: true, url: A }],
    ['Artifact', { file_path: '/o/data.json', url: A }], ['Artifact', {}], ['Artifact', null]] as const) assert.equal(publishUse(name, input), null);
});

test('published: the address is the page updated, else the first artifact the result names', () => {
  assert.equal(publishedUrl({ path: '/o/a.html', url: A }, `Published ${B}`), A);
  assert.equal(publishedUrl({ path: '/o/a.html', url: null }, `Published at ${B}. See https://example.com too.`), B);
  assert.equal(publishedUrl({ path: '/o/a.html', url: null }, 'Published.'), null);
});

test('published: a page published again keeps its newest file, once', () => {
  const l = notePublished(notePublished(notePublished(undefined, { url: A, path: '/o/a.html' }), { url: B, path: '/o/b.html' }), { url: A, path: '/o/a2.html' });
  assert.deepEqual(l, [{ url: B, path: '/o/b.html' }, { url: A, path: '/o/a2.html' }]);
  let many = l;
  for (let i = 0; i < 60; i++) many = notePublished(many, { url: `${A}${i}`, path: '/o/a.html' });
  assert.equal(many.length, 50);
});

test('published: a link goes with the file its call named, however its Windows path was written', () => {
  const files = ['C:/o/one.html', 'C:/o/two.html', 'C:/o/n.md'];
  const said = [{ url: A, path: 'c:\\o\\TWO.html' }];
  assert.deepEqual([...publishedFrom(files, [link(A), web], said)], [['C:/o/two.html', link(A)]]);
  assert.deepEqual([...publishedFrom(files, [link(B), link(A)], [...said, { url: B, path: 'C:\\o\\one.html' }])].map(([f, l]) => [f, l.url]), [['C:/o/one.html', B], ['C:/o/two.html', A]]);
});

test('published: with no call noted, one page and one artifact belong together; more are not guessed', () => {
  assert.deepEqual([...publishedFrom(['/o/a.html', '/o/n.md'], [link(A), web])], [['/o/a.html', link(A)]]);
  assert.equal(publishedFrom(['/o/a.html', '/o/b.html'], [link(A)]).size, 0);
  assert.equal(publishedFrom(['/o/a.html'], [link(A), link(B)]).size, 0);
  assert.equal(publishedFrom(['/o/n.md'], [link(A)]).size, 0);
});

test('published: a call that named another file or another page is not guessed over', () => {
  assert.equal(publishedFrom(['/o/a.html'], [link(A)], [{ url: A, path: '/o/other.html' }]).size, 0);
  assert.equal(publishedFrom(['/o/a.html'], [link(A)], [{ url: B, path: '/o/a.html' }]).size, 0);
});
