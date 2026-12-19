import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAGE_CSP, PAGE_SANDBOX, headingLevels, outlineHtml, pageDoc, plainText, viewKind, viewSiblings, viewText, viewerWidth } from '../src/shared/fileView';
import { mdHtml } from '../src/shared/markdown';

test('fileView: local Markdown and HTML files open in the viewer, nothing else does', () => {
  assert.equal(viewKind('C:\\w\\T-1\\README.md'), 'md');
  assert.equal(viewKind('/home/u/out/notes.MARKDOWN'), 'md');
  assert.equal(viewKind('C:/w/report.html'), 'html');
  assert.equal(viewKind('/w/page.htm'), 'html');
  // Images keep the image viewer; other kinds open in their app.
  for (const p of ['C:\\w\\shot.png', '/w/data.csv', '/w/a.pdf', '/w/a.txt']) assert.equal(viewKind(p), null, p);
  // Not a path on this computer from its root: a relative path, a share, a ".." step, a URL.
  for (const p of ['README.md', '\\\\host\\share\\a.md', '//host/a.html', 'C:\\w\\..\\a.md', 'https://x.dev/a.html']) assert.equal(viewKind(p), null, p);
});

test('fileView: a task\'s viewer files step in order, without images or repeats', () => {
  const files = ['C:\\w\\a.md', 'C:\\w\\shot.png', 'C:\\w\\b.html', 'C:\\w\\a.md', 'C:\\w\\c.csv'];
  assert.deepEqual(viewSiblings(files, 'C:\\w\\b.html'), { list: ['C:\\w\\a.md', 'C:\\w\\b.html'], at: 1 });
  assert.equal(viewSiblings(files, 'C:\\w\\other.md').at, -1);
});

test('fileView: the sidebar opens at 560 the first time, and keeps a width the user chose after', () => {
  assert.equal(viewerWidth(344, true), 560);
  assert.equal(viewerWidth(700, true), 700);
  assert.equal(viewerWidth(344, false), 344);
});

test('fileView: headings become h1-h3 with ids for the outline, code and quotes counted as md() draws them', () => {
  const src = '# Title\n\n## **Bold** part\n\n```\n# not a heading\n```\n\n> ### quoted\n\n#### deep\n\n| a | b |\n|---|---|\n| x<br>y | `z` |';
  const { html, toc } = outlineHtml(mdHtml(src), headingLevels(src));
  assert.deepEqual(toc.map((h) => [h.lv, h.id]), [[1, 'fv-h-0'], [2, 'fv-h-1'], [3, 'fv-h-2'], [3, 'fv-h-3']]);
  assert.equal(toc[1].html, '<b>Bold</b> part');
  assert.match(html, /<h2 class="mh" id="fv-h-1"><b>Bold<\/b> part<\/h2>/);
  assert.doesNotMatch(html, /<b class="mh">/);
  assert.match(html, /<td>x<br>y<\/td>/);
});

test('fileView: a file with Windows line ends reads as one with plain ones, and a heading has its words for a menu', () => {
  const src = viewText('# A &amp; B\r\n\r\n- x\r\n- y\r\n## C');
  const { html, toc } = outlineHtml(mdHtml(src), headingLevels(src));
  assert.deepEqual(toc.map((h) => [h.lv, h.text]), [[1, 'A &amp; B'], [2, 'C']]);
  assert.match(html, /<ul><li>x<\/li><li>y<\/li><\/ul>/);
  assert.equal(plainText('<b>R&amp;D</b> &lt;new&gt; &quot;x&quot; &#39;y&#39;'), `R&D <new> "x" 'y'`);
});

test('fileView: an HTML file is shown with no scripts and nothing fetched, its policy before anything it loads', () => {
  assert.equal(PAGE_SANDBOX, '');
  assert.match(PAGE_CSP, /default-src 'none'/);
  assert.doesNotMatch(PAGE_CSP, /script-src|connect-src|https?:/);
  const meta = `<meta http-equiv="Content-Security-Policy" content="${PAGE_CSP}">`;
  // After its doctype, so the page keeps standards mode and the policy comes before its <head> links.
  assert.equal(pageDoc('<!DOCTYPE html><html><head><link rel="stylesheet" href="https://x.dev/a.css">'), `<!DOCTYPE html>${meta}<html><head><link rel="stylesheet" href="https://x.dev/a.css">`);
  // A bare fragment gets a doctype; a BOM goes.
  assert.equal(pageDoc('\uFEFF<h1>Report</h1>'), `<!doctype html>${meta}<h1>Report</h1>`);
  // A comment before the doctype does not hide it.
  assert.ok(pageDoc('<!-- r --><!doctype html><p>x').startsWith(`<!-- r --><!doctype html>${meta}`));
});
