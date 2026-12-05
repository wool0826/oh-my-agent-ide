// End-to-end flow for the document viewer (T-0267): Ctrl/⌘+click on a reported .md or .html file opens it rendered
// beside the chat; a plain click still opens it in its app. What it must keep out (scripts, other hosts, files no task
// reported) is checked here too. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { flow } from './harness.mjs';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const MOD = "window.ide.platform === 'darwin' ? { metaKey: true } : { ctrlKey: true }";
const row = (name) => `#chat-ins .frow[data-path$="${name}"]`;
/** A click on a file's row with the viewer's key held (or not). */
const clickRow = (app, name, mod = true) => app.evaluate(`const el = document.querySelector('${row(name)}'); if (!el) throw new Error('no row ${name}'); el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...(${mod} ? ${MOD} : {}) })); return 1;`);
const opened = (app) => app.evaluate("return await window.ide.call('e2e:opened');");

flow('Ctrl+click opens a reported .md or .html file in the viewer beside the chat, isolated from the app and the network', {}, async (app) => {
  const dir = path.join(app.home, 'out');
  fs.mkdirSync(dir);
  const report = path.join(dir, 'report.md'), page = path.join(dir, 'page.html'), notes = path.join(dir, 'notes.txt'), secret = path.join(dir, 'secret.md');
  fs.writeFileSync(report, '# Report\n\nSome **bold** words and a needle, another needle.\n\n<script>window.__pwn = 1</script>\n<img src=x onerror="window.__pwn = 2">\n\n- one\n- two\n');
  fs.writeFileSync(path.join(dir, 'pic.png'), Buffer.from(PNG, 'base64'));
  fs.writeFileSync(page, '<!doctype html><html><head><meta http-equiv="refresh" content="0;url=https://example.com/away"><script>parent.__pwn = 3</script></head>'
    + '<body style="margin:0"><a id="go" href="https://example.com/x" style="display:block;width:240px;height:60px">go</a>'
    + '<img src="pic.png"><img src="https://cdn.example.com/x.png"><img src="%2e%2e/out.png"></body></html>');
  fs.writeFileSync(path.join(app.home, 'out.png'), Buffer.from(PNG, 'base64'));
  fs.writeFileSync(notes, 'plain');
  fs.writeFileSync(secret, 'not reported');

  await app.say(['@fake task - Write the report', '@@fake result Wrote it.', `@@fake file ${report}`, `@@fake file ${page}`, `@@fake file ${notes}`].join('\n'));
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  await app.click('#ins-tab-files');
  await app.until(`!!document.querySelector('${row('report.md')}')`, 'the report in the Files tab');

  // A plain click opens it in its app, as before.
  await clickRow(app, 'report.md', false);
  await app.until("return (async () => (await window.ide.call('e2e:opened')).some(([c, p]) => c === 'open:path' && p.endsWith('report.md')))();", 'the report opened in its app');
  assert.equal(await app.evaluate('document.querySelector("#viewer").hidden'), true);

  // Under the pointer it names its key; with the key held, it is armed with the viewer's icon.
  await app.hover(row('report.md'));
  await app.until(`/click/i.test(document.querySelector('${row('report.md')}').dataset.tipKey ?? '')`, 'the row naming its Ctrl+click');
  const mac = await app.evaluate("window.ide.platform === 'darwin'");
  const key = mac ? { code: 'MetaLeft', key: 'Meta', windowsVirtualKeyCode: 91, modifiers: 4 } : { code: 'ControlLeft', key: 'Control', windowsVirtualKeyCode: 17, modifiers: 2 };
  await app.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key });
  await app.until(`document.querySelector('${row('report.md')}').classList.contains('vw-arm')`, 'the row armed');
  assert.equal(await app.evaluate(`document.querySelector('${row('report.md')}').dataset.tip`), 'Open in viewer');
  await app.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...key, modifiers: 0 });
  await app.until(`!document.querySelector('${row('report.md')}').classList.contains('vw-arm')`, 'the row back as it was');
  // Another kind of file is not armed.
  assert.equal(await app.evaluate(`document.querySelector('${row('notes.txt')}').classList.contains('vw-arm')`), false);

  // Ctrl+click: the viewer beside the chat, the sidebars put away, the markdown rendered with its HTML as text.
  const before = (await opened(app)).length;
  await clickRow(app, 'report.md');
  await app.until("!!document.querySelector('#viewer:not([hidden]) .vw-md')", 'the report rendered in the viewer');
  assert.equal((await opened(app)).length, before);
  assert.deepEqual(await app.evaluate("const w = document.querySelector('#win'); return [w.classList.contains('viewer-on'), w.classList.contains('viewer-solo'), w.classList.contains('side-min'), w.classList.contains('ins-min')];"), [true, false, true, true]);
  assert.equal(await app.evaluate("document.querySelector('#viewer .vw-name').textContent"), 'report.md');
  assert.equal(await app.evaluate("document.querySelector('#viewer .vw-md .mh.h1').textContent"), 'Report');
  assert.equal(await app.evaluate("document.querySelectorAll('#viewer .vw-md :is(script, img)').length"), 0);
  assert.match(await app.evaluate("document.querySelector('#viewer .vw-md').textContent"), /<script>window.__pwn = 1<\/script>/);
  assert.equal(await app.evaluate('window.__pwn'), undefined);
  // The chat is at its width beside it, and the result's chip carries the open dot.
  await app.until("Math.round(document.querySelector('main.content[data-view=\"chat\"]').getBoundingClientRect().width) === 430", 'the chat at 430 px');
  await app.until("!!document.querySelector('#chat-thread .fchip[data-path$=\"report.md\"][data-vw-open]')", 'the chip marked open');

  // Find marks every match and steps through them.
  await app.evaluate("document.querySelector('#viewer [data-vw=\"find\"]').click(); return 1;");
  await app.until("document.activeElement?.id === 'vw-q'", 'the find box focused');
  await app.evaluate("const q = document.querySelector('#vw-q'); q.value = 'NEEDLE'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  await app.until("document.querySelector('#vw-n').textContent === '1/2'", 'two matches');
  await app.evaluate("document.querySelector('#viewer [data-vw=\"findNext\"]').click(); return 1;");
  await app.until("document.querySelector('#vw-n').textContent === '2/2'", 'the second match');

  // The source, numbered, wrapping by choice.
  await app.evaluate("document.querySelector('#viewer [data-vw=\"mode\"][data-v=\"s\"]').click(); return 1;");
  await app.until("!!document.querySelector('#viewer .vw-src.wrap')", 'the source shown');
  assert.equal(await app.evaluate("document.querySelector('#viewer .vw-ln:first-child').textContent"), '1# Report');
  await app.evaluate("document.querySelector('#viewer [data-vw=\"wrap\"]').click(); return 1;");
  await app.until("!!document.querySelector('#viewer .vw-src:not(.wrap)')", 'the source not wrapping');

  // The HTML page: a sandboxed frame with no scripts and its own CSP first; its local image inlined, the remote one
  // blocked and counted.
  await clickRow(app, 'page.html');
  await app.until("!!document.querySelector('#viewer iframe.vw-frame')", 'the page in a frame');
  assert.equal(await app.evaluate("document.querySelectorAll('#viewer .vw-row').length"), 2);
  assert.equal(await app.evaluate("document.querySelector('#viewer .vw-row.on b').textContent"), 'page.html');
  const frame = await app.evaluate("const f = document.querySelector('#viewer iframe.vw-frame'); return { sandbox: f.getAttribute('sandbox'), doc: f.srcdoc, scripts: f.contentDocument?.scripts.length };");
  assert.equal(frame.sandbox, 'allow-same-origin');
  assert.equal(frame.scripts, 1);
  assert.match(frame.doc, /^<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none';/);
  assert.doesNotMatch(frame.doc, /refresh/);
  assert.match(frame.doc, /<img src="data:image\/png;base64,/);
  assert.match(frame.doc, /<img src="https:\/\/cdn\.example\.com\/x\.png">/);
  assert.match(frame.doc, /<img src="%2e%2e\/out\.png">/, 'an image outside the file\'s folder is never read');
  assert.equal(await app.evaluate("document.querySelector('#viewer .vw-sand').dataset.tip"), 'Scripts 1 blocked · Requests 1 blocked · Links → browser');
  assert.equal(await app.evaluate("document.querySelector('#viewer [data-vw=\"find\"]')"), null);

  // A link in the page opens in the browser; the frame stays on the page.
  await app.until("document.querySelector('#viewer iframe.vw-frame').getBoundingClientRect().width > 300", 'the frame laid out');
  const at = await app.evaluate("const r = document.querySelector('#viewer iframe.vw-frame').getBoundingClientRect(); return { x: Math.round(r.left + 40), y: Math.round(r.top + 20) };");
  await app.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
  await app.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1, buttons: 1 });
  await app.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1, buttons: 0 });
  await app.until("return (async () => (await window.ide.call('e2e:opened')).some(([c, u]) => c === 'open:external' && u === 'https://example.com/x'))();", 'the link sent to the browser');
  assert.equal(await app.evaluate("document.querySelector('#viewer iframe.vw-frame').getAttribute('srcdoc').length > 0"), true);
  assert.equal(await app.evaluate('window.__pwn'), undefined);
  assert.equal((await opened(app)).some(([, u]) => /example\.com\/away/.test(u)), false);

  // Main reads only .md and .html files a task reported.
  assert.deepEqual(await app.evaluate(`return await window.ide.call('viewer:read', ${JSON.stringify(secret)});`), { ok: false, why: 'unknown' });
  assert.deepEqual(await app.evaluate(`return await window.ide.call('viewer:read', ${JSON.stringify(notes)});`), { ok: false, why: 'kind' });
  assert.deepEqual(await app.evaluate(`return await window.ide.call('viewer:read', ${JSON.stringify([dir, 'x', '..', 'report.md'].join(path.sep))});`), { ok: false, why: 'unknown' });

  // A narrow window: the viewer alone, the chat a button away; Ctrl+click brings it back.
  await app.size(900);
  await app.until("document.querySelector('#win').classList.contains('viewer-solo') && !!document.querySelector('#viewer .vw-dd')", 'the viewer alone');
  assert.equal(await app.evaluate("document.querySelector('#viewer .vw-dd .n').textContent"), '2/2');
  assert.equal(await app.evaluate("document.querySelector('#win').scrollWidth <= document.querySelector('#win').clientWidth"), true);
  await app.evaluate("document.querySelector('#viewer [data-vw=\"chat\"]').click(); return 1;");
  await app.until("!document.querySelector('#win').classList.contains('viewer-on') && document.querySelector('#viewer').hidden", 'the chat back');
  await clickRow(app, 'report.md');
  await app.until("document.querySelector('#win').classList.contains('viewer-solo') && document.querySelector('#viewer .vw-dd .nm').textContent === 'report.md'", 'the viewer back on the report');

  // Closing each file, then the viewer, gives the window back as it was.
  await app.size(1320);
  await app.until("!document.querySelector('#win').classList.contains('viewer-solo') && !!document.querySelector('#viewer .vw-list')", 'side by side again');
  await app.evaluate("document.querySelector('#viewer .vw-row.on [data-vw=\"closeFile\"]').click(); return 1;");
  await app.until("document.querySelector('#viewer .vw-name')?.textContent === 'page.html'", 'the other file shown');
  await app.evaluate("document.querySelector('#viewer [data-vw=\"close\"]').click(); return 1;");
  await app.until("document.querySelector('#viewer').hidden && !document.querySelector('#win').classList.contains('viewer-on')", 'the viewer closed');
  await app.until("!document.querySelector('#chat-thread .fchip[data-vw-open]')", 'no chip marked open');

  // A reported file grown past the cap is not read.
  fs.writeFileSync(report, 'x'.repeat(2 * 1024 * 1024 + 1));
  assert.deepEqual(await app.evaluate(`return await window.ide.call('viewer:read', ${JSON.stringify(report)});`), { ok: false, why: 'big' });
});
