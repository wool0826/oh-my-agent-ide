import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FRAME_OPEN_GAP, PAGE_CSP, frameLoads, frameOpens, PAGE_SANDBOX, headingLevels, outlineHtml, pageDoc, pagePath, pageUrl, plainText, insWidths, viewKind, viewSiblings, viewText } from '../src/shared/fileView';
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

test('fileView: the viewer keeps a width of its own, so the panels keep theirs (T-0504)', () => {
  assert.deepEqual(insWidths(null, null, false), { ins: 344, view: 560, moved: false });
  assert.deepEqual(insWidths('400', '900', true), { ins: 400, view: 900, moved: false });
  assert.deepEqual(insWidths('700', null, false), { ins: 700, view: 560, moved: false });
  assert.deepEqual(insWidths('400', 'wide', true), { ins: 400, view: 560, moved: false });
});

test('fileView: a width the viewer once widened goes to the viewer, and the panels get the default back (T-0504)', () => {
  assert.deepEqual(insWidths('960', null, true), { ins: 344, view: 960, moved: true });
  assert.deepEqual(insWidths('560', null, true), { ins: 344, view: 560, moved: true });
  assert.deepEqual(insWidths('400', null, true), { ins: 400, view: 560, moved: true });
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

test('fileView: an HTML file runs its inline scripts in an opaque origin with nothing fetched, its policy before anything it loads', () => {
  // Scripts only: never same-origin, forms, popups or top navigation.
  assert.deepEqual(PAGE_SANDBOX.split(/\s+/), ['allow-scripts']);
  assert.match(PAGE_CSP, /default-src 'none'/);
  assert.match(PAGE_CSP, /script-src 'unsafe-inline';/);
  assert.match(PAGE_CSP, /img-src data: blob:;/);
  // Nothing from a host, no fetch or socket, no eval, no frames or workers of its own.
  assert.doesNotMatch(PAGE_CSP, /connect-src|frame-src|worker-src|unsafe-eval|https?:|\*/);
  const meta = `<meta http-equiv="Content-Security-Policy" content="${PAGE_CSP}">`;
  // After its doctype, so the page keeps standards mode and the policy comes before its <head> links.
  assert.equal(pageDoc('<!DOCTYPE html><html><head><link rel="stylesheet" href="https://x.dev/a.css">'), `<!DOCTYPE html>${meta}<html><head><link rel="stylesheet" href="https://x.dev/a.css">`);
  // A bare fragment gets a doctype; a BOM goes.
  assert.equal(pageDoc('\uFEFF<h1>Report</h1>'), `<!doctype html>${meta}<h1>Report</h1>`);
  // A comment before the doctype does not hide it.
  assert.ok(pageDoc('<!-- r --><!doctype html><p>x').startsWith(`<!-- r --><!doctype html>${meta}`));
});

test('fileView: a page address names its file and time, and no other address names a file', () => {
  const p = 'C:\\work\\T-1\\a b#?.html';
  const url = pageUrl(p, 1734.6);
  assert.equal(url, `oma-view://page/${encodeURIComponent(p)}?v=1735`);
  assert.equal(pagePath(url), p);
  assert.equal(pagePath(`${url}#part`), p);
  for (const u of ['https://page/x', 'about:srcdoc', 'oma-view://other/x', 'oma-view://page/a/b', 'oma-view://page/%E0%A4%A']) assert.equal(pagePath(u), null, u);
});

test('fileView: a viewer page opens web links in the browser, at most one each few seconds', () => {
  assert.equal(frameOpens('https://x.dev/a', 10_000, -Infinity), true);
  assert.equal(frameOpens('https://x.dev/b', 10_000 + FRAME_OPEN_GAP - 1, 10_000), false);
  assert.equal(frameOpens('http://x.dev/c', 10_000 + FRAME_OPEN_GAP, 10_000), true);
  for (const u of ['file:///C:/x', 'javascript:alert(1)', 'oma-view://page/x', 'mailto:a@b']) assert.equal(frameOpens(u, 10_000, -Infinity), false, u);
});

test('fileView: the viewer frame loads a page the window set, or its own page again, and nothing else', () => {
  const a = pageUrl('C:\\r\\a.html', 1), b = pageUrl('C:\\r\\b.html', 1);
  assert.equal(frameLoads(a, 'about:blank', true), true);
  assert.equal(frameLoads(b, a, true), true);
  assert.equal(frameLoads(`${a}#part`, a, false), true);
  assert.equal(frameLoads(b, a, false), false);
  assert.equal(frameLoads('about:blank', a, false), true);
  for (const u of ['https://x.dev', 'about:srcdoc', 'data:text/html,x', 'file:///C:/r/a.html']) assert.equal(frameLoads(u, a, true), false, u);
});
