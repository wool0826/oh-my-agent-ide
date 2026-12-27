import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RESULT_PREVIEW, resultPreviews } from '../src/shared/resultPreview';
import type { ReportLink } from '../src/shared/linkify';

const A: ReportLink = { url: 'https://claude.ai/artifact/AbCdEf123', kind: 'artifact', name: '' };
const W: ReportLink = { url: 'https://example.com/a', kind: 'link', name: 'example.com' };
const paths = (r: ReturnType<typeof resultPreviews>) => r.items.map((x) => x.path);

test('resultPreview: files with a preview get one, the rest stay chips in their order', () => {
  const r = resultPreviews(['/o/a.zip', '/o/a.yaml', '/o/fix.patch', '/o/b.json', '/o/.env'], []);
  assert.deepEqual(paths(r), ['/o/a.yaml', '/o/b.json']);
  assert.deepEqual(r.chips, ['/o/a.zip', '/o/fix.patch', '/o/.env']);
});

test('resultPreview: an artifact is one item with its file and leaves the links', () => {
  const r = resultPreviews(['/o/n.md', '/o/a.html'], [W, A]);
  assert.deepEqual(r.items, [{ path: '/o/a.html', link: A }, { path: '/o/n.md', link: null }]);
  assert.deepEqual(r.links, [W]);
});

test('resultPreview: an artifact with no local file stays a link', () => {
  assert.deepEqual(resultPreviews([], [A]), { items: [], chips: [], links: [A] });
});

test('resultPreview: past the limit files are chips, and the one with its artifact is never past it', () => {
  const r = resultPreviews([...'abcdef'].map((x) => `/o/${x}.md`).concat('/o/p.html'), [A]);
  assert.equal(r.items.length, RESULT_PREVIEW.max);
  assert.deepEqual(paths(r), ['/o/p.html', '/o/a.md', '/o/b.md', '/o/c.md']);
  assert.deepEqual(r.chips, ['/o/d.md', '/o/e.md', '/o/f.md']);
});
