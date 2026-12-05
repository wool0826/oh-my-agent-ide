import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FRAME_CSP, blockedCounts, closeDoc, findRanges, frameDoc, imageMime, knownFile, localImageRef, localImages, openDoc,
  viewerKind, viewerLayout, withImages,
} from '../src/shared/viewer';

test('viewer: only .md and .html files are shown, any case', () => {
  assert.equal(viewerKind('C:\\w\\report.md'), 'md');
  assert.equal(viewerKind('/w/notes.MARKDOWN'), 'md');
  assert.equal(viewerKind('/w/page.html'), 'html');
  assert.equal(viewerKind('/w/page.HTM'), 'html');
  assert.equal(viewerKind('/w/after.png'), null);
  assert.equal(viewerKind('/w/report.md.exe'), null);
  assert.equal(viewerKind(undefined), null);
});

test('viewer: reads only a file a task reported, slashes and Windows case aside', () => {
  const files = ['C:\\Users\\me\\ws\\W-1\\T-1\\report.md', '/home/me/ws/plan.md'];
  assert.ok(knownFile('c:/users/me/ws/W-1/T-1/REPORT.md', files, true));
  assert.ok(!knownFile('c:/users/me/ws/W-1/T-1/REPORT.md', files, false));
  assert.ok(knownFile('/home/me/ws/plan.md', files, false));
  assert.ok(!knownFile('/home/me/ws/other.md', files, false));
  assert.ok(!knownFile('/home/me/ws/x/../plan.md', ['/home/me/ws/x/../plan.md'], false));
  assert.ok(!knownFile('', files, true));
});

test('viewer: the frame document starts with its CSP, after the doctype, without the page\'s own meta or base', () => {
  const doc = frameDoc('<!DOCTYPE html><html><head><meta http-equiv="refresh" content="0;url=https://x"><META HTTP-EQUIV="Content-Security-Policy" content="script-src *"><base href="https://x/"></head><body>Hi</body></html>');
  assert.ok(doc.startsWith(`<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}">`));
  assert.ok(!/refresh|script-src \*|<base/i.test(doc));
  assert.ok(doc.includes('<body>Hi</body>'));
  assert.ok(frameDoc('<p>x</p>').startsWith('<meta http-equiv="Content-Security-Policy"'));
  const quoted = frameDoc('<meta content=">" http-equiv="refresh" x="0;url=https://x"><base title=\'>\' href="https://x/"><meta charset="utf-8"><p>y</p>');
  assert.ok(!/refresh|<base|https:\/\/x/i.test(quoted), quoted);
  assert.ok(quoted.endsWith('<meta charset="utf-8"><p>y</p>'));
  assert.match(FRAME_CSP, /default-src 'none'/);
  assert.doesNotMatch(FRAME_CSP, /script-src|https?:/);
});

test('viewer: counts the scripts and the requests to other hosts the frame blocks', () => {
  const html = '<script>a()</script><SCRIPT src="x.js"></SCRIPT><img src="https://cdn/x.png"><img src="local.png">'
    + '<link rel="stylesheet" href="//fonts/x.css"><div style="background:url(\'http://x/y.png\')"></div><a href="https://site">link</a>';
  assert.deepEqual(blockedCounts(html), { scripts: 2, requests: 3 });
  assert.deepEqual(blockedCounts(''), { scripts: 0, requests: 0 });
});

test('viewer: an HTML file shows images only from its own folder, never a URL, absolute path or ".." step', () => {
  assert.ok(localImageRef('after.png'));
  assert.ok(localImageRef('shots/a b.JPG?v=2'));
  for (const bad of ['https://x/a.png', '//host/a.png', 'data:image/png;base64,AA', 'file:///C:/a.png', 'C:\\a.png', '/etc/a.png', '\\\\host\\a.png', '../a.png', 'a/../../b.png', 'notes.txt', ''])
    assert.ok(!localImageRef(bad), bad);
  const html = '<img src="a.png"><img alt="x" src=\'shots/b.webp\'><img src="https://x/c.png"><img src="a.png">';
  assert.deepEqual(localImages(html), ['a.png', 'shots/b.webp']);
  assert.equal(withImages(html, { 'a.png': 'data:image/png;base64,AA' }), '<img src="data:image/png;base64,AA"><img alt="x" src=\'shots/b.webp\'><img src="https://x/c.png"><img src="data:image/png;base64,AA">');
  assert.equal(imageMime('a.JPG'), 'image/jpeg');
  assert.equal(imageMime('a.svg'), 'image/svg+xml');
  assert.equal(imageMime('a.png'), 'image/png');
});

test('viewer: side by side the chat keeps its width within limits; too narrow a window shows the viewer alone', () => {
  assert.deepEqual(viewerLayout(1280, 430), { solo: false, chatW: 430 });
  assert.deepEqual(viewerLayout(1280, 2000), { solo: false, chatW: 1280 - 104 - 480 });
  assert.deepEqual(viewerLayout(1280, 100), { solo: false, chatW: 360 });
  assert.deepEqual(viewerLayout(1280, NaN), { solo: false, chatW: 430 });
  assert.equal(viewerLayout(900, 430).solo, true);
  assert.equal(viewerLayout(944, 430).solo, false);
  assert.equal(viewerLayout(943, 430).solo, true);
});

test('viewer: opening keeps one entry a file, the oldest giving way; closing shows the next one', () => {
  let list = openDoc([], { path: 'a', task: 'T-1' });
  list = openDoc(list, { path: 'b' });
  assert.deepEqual(openDoc(list, { path: 'a', task: 'T-9' }), list);
  assert.deepEqual(openDoc(list, { path: 'c' }, 2).map((d) => d.path), ['b', 'c']);
  const three = openDoc(list, { path: 'c' });
  assert.deepEqual(closeDoc(three, 'b', 'b'), { list: [three[0], three[2]], active: 'c' });
  assert.deepEqual(closeDoc(three, 'c', 'c').active, 'b');
  assert.deepEqual(closeDoc(three, 'a', 'c').active, 'c');
  assert.deepEqual(closeDoc([{ path: 'a' }], 'a', 'a'), { list: [], active: '' });
  assert.deepEqual(closeDoc(three, 'zz', 'a').list, three);
});

test('viewer: find gives every match, ignoring case, not overlapping', () => {
  assert.deepEqual(findRanges('Abc abc ABC', 'abc'), [0, 4, 8]);
  assert.deepEqual(findRanges('aaaa', 'aa'), [0, 2]);
  assert.deepEqual(findRanges('x', ''), []);
  assert.deepEqual(findRanges('a a a', 'a', 2), [0, 2]);
});
