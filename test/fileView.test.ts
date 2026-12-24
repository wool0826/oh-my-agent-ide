import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VIEW_CUT_BYTES, VIEW_MAX_BYTES, jsonLines, viewCap, FRAME_OPEN_GAP, PAGE_CSP, PAGE_ZOOM_BRIDGE, VIEW_ZOOMS, stepViewZoom, viewZoom, zoomIntent, navIntent, stepIntent, fileStepKey, stepFile, STEP_MSG, frameLoads, frameOpens, PAGE_SANDBOX, headingLevels, outlineHtml, pageDoc, pagePath, pageUrl, IMAGE_CSP, imageRoot, localRefs, pathIn, viewImageType, plainText, insWidths, fileOpens, viewKind, viewSiblings, viewText } from '../src/shared/fileView';
import { mdHtml } from '../src/shared/markdown';

test('fileView: local Markdown and HTML files open in the viewer, nothing else does', () => {
  assert.equal(viewKind('C:\\w\\T-1\\README.md'), 'md');
  assert.equal(viewKind('/home/u/out/notes.MARKDOWN'), 'md');
  assert.equal(viewKind('C:/w/report.html'), 'html');
  assert.equal(viewKind('/w/page.htm'), 'html');
  // JSON, YAML, diffs and text too (T-0507).
  assert.equal(viewKind('C:\\w\\data.json'), 'json');
  assert.equal(viewKind('/w/rows.JSONL'), 'json');
  assert.equal(viewKind('/w/rows.ndjson'), 'json');
  assert.equal(viewKind('/w/ci.yml'), 'yaml');
  assert.equal(viewKind('/w/ci.yaml'), 'yaml');
  assert.equal(viewKind('/w/fix.diff'), 'diff');
  assert.equal(viewKind('/w/fix.patch'), 'diff');
  assert.equal(viewKind('/w/a.txt'), 'text');
  assert.equal(viewKind('/w/run.log'), 'text');
  assert.equal(jsonLines('/w/rows.ndjson'), true);
  assert.equal(jsonLines('/w/data.json'), false);
  // Images keep the image viewer; other kinds open in their app.
  for (const p of ['C:\\w\\shot.png', '/w/data.csv', '/w/a.pdf', '/w/a.ts', '/w/a.constructor', '/w/a.__proto__']) assert.equal(viewKind(p), null, p);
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
  // Pictures from data, blobs and the page's own scheme (T-0564), which serves only allowed image files.
  assert.match(PAGE_CSP, /img-src data: blob: oma-view:;/);
  // Nothing from a host, no fetch or socket, no eval, no frames or workers of its own.
  assert.doesNotMatch(PAGE_CSP, /connect-src|frame-src|worker-src|unsafe-eval|https?:|\*/);
  const meta = `<meta http-equiv="Content-Security-Policy" content="${PAGE_CSP}">${PAGE_ZOOM_BRIDGE}`;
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
  // Its folders are the address's own (T-0564), so a relative picture resolves beside it.
  assert.equal(url, 'oma-view://page/C%3A/work/T-1/a%20b%23%3F.html?v=1735');
  assert.equal(pagePath(url), p);
  assert.equal(pagePath(`${url}#part`), p);
  assert.equal(pagePath(new URL('img/화면 1.png', url).href), 'C:\\work\\T-1\\img\\화면 1.png');
  assert.equal(pagePath(new URL('../shots/a%2523.png', url).href), 'C:\\work\\shots\\a%23.png');
  const mac = pageUrl('/Users/me/r.html', 1);
  assert.equal(mac, 'oma-view://page/Users/me/r.html?v=1');
  assert.equal(pagePath(mac), '/Users/me/r.html');
  assert.equal(pagePath('oma-view://page/C:/r/100%.png'), 'C:\\r\\100%.png');
  // The old one-part address still names its file.
  assert.equal(pagePath(`oma-view://page/${encodeURIComponent(p)}`), p);
  // Mixed or doubled slashes come back as one kind; a file at the top or a Mac name with \ keeps the one-part form.
  assert.equal(pagePath(pageUrl('C:\\work/T-1//page.html', 1)), 'C:\\work\\T-1\\page.html');
  for (const q of ['/r.html', '/a\\b/c.html']) assert.equal(pagePath(pageUrl(q, 1)), q, q);
  for (const u of ['https://page/x', 'about:srcdoc', 'oma-view://other/x', 'oma-view://page/%E0%A4%A', 'oma-view://page/C:/a/%2E%2E/b.png', 'oma-view://page/C:/a/x%2F..%2Fb.png', 'oma-view://page/C:/a//b.png', 'oma-view://page/C:/a%00.png']) assert.equal(pagePath(u), null, u);
});

test('fileView: a page shows image files by type only, from the folder above its own, never a drive top or the home', () => {
  for (const [f, t] of [['a.PNG', 'image/png'], ['b.jpeg', 'image/jpeg'], ['c.jpg', 'image/jpeg'], ['d.gif', 'image/gif'], ['e.webp', 'image/webp'], ['f.svg', 'image/svg+xml'], ['g.avif', 'image/avif']]) assert.equal(viewImageType(`C:\\r\\${f}`), t, f);
  for (const f of ['a.html', 'a.txt', 'a.png.exe', 'a', 'a.ico']) assert.equal(viewImageType(`/r/${f}`), null, f);
  const home = 'C:\\Users\\me';
  assert.equal(imageRoot('C:\\Users\\me\\ws\\T-1', 'C:\\Users\\me\\ws', home), 'C:\\Users\\me\\ws');
  // Its parent is the home or a drive's top: the page's folder only.
  assert.equal(imageRoot('C:\\Users\\me\\ws', home, home), 'C:\\Users\\me\\ws');
  assert.equal(imageRoot('D:\\r', 'D:\\', home), 'D:\\r');
  // The page in the home, a drive's top or above the home: nothing.
  for (const [d, u] of [[home, 'C:\\Users'], ['C:\\', 'C:\\'], ['C:\\Users', 'C:\\'], ['/', '/']]) assert.equal(imageRoot(d, u, home), null, d);
  assert.equal(imageRoot('/Users/me/ws/T-1', '/Users/me/ws', '/Users/me'), '/Users/me/ws');
  assert.equal(pathIn('C:\\Users\\Me\\ws', 'c:/users/me/ws/img/a.png'), true);
  assert.equal(pathIn('C:\\ws', 'C:\\ws2\\a.png'), false);
  assert.equal(pathIn('/a/b', '/a/b'), true);
  assert.equal(pathIn('/a/b', '/a/bc/x.png'), false);
  assert.match(IMAGE_CSP, /default-src 'none'.*sandbox/);
});

test('fileView: a page names local files by file: URLs and Windows paths as page addresses; web addresses stay', () => {
  assert.equal(localRefs('<img src="file:///C:/a%20b/x.png">'), '<img src="/C:/a%20b/x.png">');
  assert.equal(localRefs("<img src='C:\\r\\a#1%.png'>"), "<img src='/C:/r/a%231%25.png'>");
  assert.equal(localRefs('<img srcset="file:///Users/me/a.png 1x, C:\\b.png 2x">'), '<img srcset="/Users/me/a.png 1x, /C:/b.png 2x">');
  assert.equal(localRefs(`<div style="background:url('file:///C:/bg.png')">`), `<div style="background:url('/C:/bg.png')">`);
  for (const h of ['<img src="https://x.dev/a.png">', '<img src="img/a.png">', '<img src="data:image/png;base64,AA==">', '<a href="#top">', '<p>C:\\not\\a\\link</p>']) assert.equal(localRefs(h), h);
});

test('fileView: rewriting local links leaves scripts and script-like words alone', () => {
  for (const h of ['<p>URL.createObjectURL(b) new URL(x) c.toDataURL()</p>', '<script>el.src = "C:\\\\r\\\\a.png"; new URL(u); c.toDataURL()</script>', "<div style=\"background:URL('img/a.png')\">"]) assert.equal(localRefs(h), h, h);
  assert.equal(localRefs(`<img alt='say "hi"' src="file:///C:/a'b.png">`), `<img alt='say "hi"' src="/C:/a'b.png">`);
  assert.equal(localRefs('<script>x()</script><img src="file:///C:/a.png">'), '<script>x()</script><img src="/C:/a.png">');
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

test('fileView: zoom steps between 50% and 200% and stops at the ends; 0 resets', () => {
  assert.equal(VIEW_ZOOMS[0], 50);
  assert.equal(VIEW_ZOOMS.at(-1), 200);
  assert.equal(stepViewZoom(100, 1), 110);
  assert.equal(stepViewZoom(100, -1), 90);
  assert.equal(stepViewZoom(200, 1), 200);
  assert.equal(stepViewZoom(50, -1), 50);
  assert.equal(stepViewZoom(175, 0), 100);
});

test('fileView: a stored zoom is held to the nearest level, and junk is 100%', () => {
  assert.equal(viewZoom('125'), 125);
  assert.equal(viewZoom(130), 125);
  assert.equal(viewZoom(999), 200);
  assert.equal(viewZoom(-5), 50);
  for (const v of [null, undefined, '', 'big', NaN, {}]) assert.equal(viewZoom(v), 100);
  assert.equal(stepViewZoom(130, 1), 150);
});

test('fileView: a page message is a zoom step only as a plain { omaZoom: 1 | -1 }', () => {
  assert.equal(zoomIntent({ omaZoom: 1 }), 1);
  assert.equal(zoomIntent({ omaZoom: -1 }), -1);
  for (const m of [null, 'omaZoom', [1], { omaZoom: 2 }, { omaZoom: '1' }, { omaZoom: 0 }, { omaZoom: 1, set: 500 }, { zoom: 1 }]) assert.equal(zoomIntent(m), null);
});

test('fileView: the zoom bridge only posts a direction and reads nothing back', () => {
  assert.match(PAGE_ZOOM_BRIDGE, /^<script>[^<]*<\/script>$/);
  assert.match(PAGE_ZOOM_BRIDGE, /postMessage\(\{omaZoom:/);
  assert.doesNotMatch(PAGE_ZOOM_BRIDGE, /addEventListener\('message'|onmessage|eval|fetch/);
});

test('fileView: a page message is Back or Forward only as a plain { omaNav: back | forward }', () => {
  assert.equal(navIntent({ omaNav: 'back' }), 'back');
  assert.equal(navIntent({ omaNav: 'forward' }), 'forward');
  for (const m of [null, 'omaNav', ['back'], { omaNav: 'up' }, { omaNav: 3 }, { omaNav: 'back', to: 'x' }, { nav: 'back' }]) assert.equal(navIntent(m), null);
});

test('fileView: the page bridge posts a mouse side button as Back or Forward and blocks its own history', () => {
  const on: Record<string, ((e: unknown) => void)[]> = {};
  const posted: unknown[] = [];
  const run = new Function('addEventListener', 'parent', PAGE_ZOOM_BRIDGE.replace(/^<script>|<\/script>$/g, ''));
  run((t: string, f: (e: unknown) => void) => { (on[t] ??= []).push(f); }, { postMessage: (m: unknown) => posted.push(m) });
  const fire = (t: string, button: number) => {
    let prevented = false;
    for (const f of on[t] ?? []) f({ button, preventDefault: () => { prevented = true; } });
    return prevented;
  };
  for (const t of ['mousedown', 'auxclick', 'mouseup']) assert.equal(fire(t, 3), true, t);
  assert.equal(fire('mouseup', 4), true);
  assert.equal(fire('mouseup', 0), false);
  assert.equal(fire('mousedown', 1), false);
  assert.deepEqual(posted, [{ omaNav: 'back' }, { omaNav: 'forward' }]);
});

test('fileView: a Markdown or HTML file too big is not shown; any other kind shows its first part (T-0507)', () => {
  assert.deepEqual(viewCap('md'), { bytes: VIEW_MAX_BYTES, cuts: false });
  assert.deepEqual(viewCap('html'), { bytes: VIEW_MAX_BYTES, cuts: false });
  for (const k of ['json', 'yaml', 'diff', 'text'] as const) assert.deepEqual(viewCap(k), { bytes: VIEW_CUT_BYTES, cuts: true }, k);
});

test('fileView: a file chip opens in the viewer when it shows the file, else and on Ctrl/Cmd+click in its app', () => {
  assert.equal(fileOpens('/w/report.md', false), 'viewer');
  assert.equal(fileOpens('/w/report.md', true), 'app');
  assert.equal(fileOpens('/w/shot.png', false), 'app');
  assert.equal(fileOpens('/w/app.exe', false), 'app');
});

test('fileView: a page asks for a file step only as a plain { omaStep: 1 | -1 }', () => {
  assert.equal(stepIntent({ [STEP_MSG]: 1 }), 1);
  assert.equal(stepIntent({ omaStep: -1 }), -1);
  for (const m of [null, 'omaStep', [1], { omaStep: 2 }, { omaStep: '1' }, { omaStep: 1, to: 'x' }]) assert.equal(stepIntent(m), null);
  assert.ok(PAGE_ZOOM_BRIDGE.includes(STEP_MSG));
});

const key = (k: string, more: Partial<Parameters<typeof fileStepKey>[0]> = {}) => fileStepKey({ key: k, alt: false, ctrl: false, meta: false, shift: false, composing: false, prevented: false, owned: false, sideways: false, ...more });

test('fileView: Left and Right step to the previous and next file', () => {
  assert.equal(key('ArrowLeft'), -1);
  assert.equal(key('ArrowRight'), 1);
  assert.equal(key('ArrowUp'), null);
  assert.equal(key('j'), null);
});

test('fileView: an arrow with a modifier, while selecting, composing, taken, in a field or sideways scroller is left alone', () => {
  for (const more of [{ alt: true }, { ctrl: true }, { meta: true }, { shift: true }, { composing: true }, { prevented: true }, { owned: true }, { sideways: true }]) {
    assert.equal(key('ArrowRight', more), null, JSON.stringify(more));
  }
});

test('fileView: a step stops at either end of the list and needs the file in it', () => {
  const list = ['a.md', 'b.yaml', 'c.json'];
  assert.equal(stepFile(list, 'b.yaml', 1), 'c.json');
  assert.equal(stepFile(list, 'b.yaml', -1), 'a.md');
  assert.equal(stepFile(list, 'c.json', 1), null);
  assert.equal(stepFile(list, 'a.md', -1), null);
  assert.equal(stepFile(list, 'x.md', 1), null);
});
