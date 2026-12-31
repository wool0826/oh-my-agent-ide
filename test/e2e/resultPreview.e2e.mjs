// End-to-end flows: the files of a result card with their first lines or first screen (T-0689).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { flow, waitFor } from './harness.mjs';
import { cardFiles, filesState } from './resultPreviewState.mjs';

const T = '#chat-thread';
const art = 'https://claude.ai/artifact/AbCdEf12345';
/** The card of the task named `title`. */
const card = (title) => `[...document.querySelectorAll('${T} .attach')].find((x) => x.querySelector('.rsec-head b').textContent === ${JSON.stringify(title)})`;
/** What a card's files zone shows, box by box, then its chips, its label and its links. */
const shown = (title) => `const c = ${card(title)}, z = c.querySelector('.rsec-files'); const txt = (s, el = c) => [...el.querySelectorAll(s)].map((x) => x.textContent); const l = z?.querySelector('.zl'); return {
  boxes: z ? txt('.rpv .nm', z) : [], chips: z ? txt('.fchip .nm', z) : [], label: l && getComputedStyle(l).display !== 'none' ? l.textContent : '', links: [...c.querySelectorAll('.rsec a[data-action="open-url"]')].map((a) => a.closest('.rsec-links') ? 'zone' : a.closest('.rpv') ? 'box' : a.closest('.rsec-files') ? 'files' : 'text') };`;
const box = (n) => `document.querySelector('${T} .rpv[data-path$="${n}"]')`;
const body = (n) => `${box(n)}?.querySelector('.rpv-b')`;
const settled = `[...document.querySelectorAll('${T} .rpv-b')].every((b) => b.firstElementChild && (b.firstElementChild.tagName !== 'IMG' || b.firstElementChild.naturalWidth > 0))`;
const said = (title, files, more = '') => [`@fake task - ${title}`, '@@fake result Done.', ...files.map((f) => `@@fake file ${f}`), more].filter(Boolean).join('\n');

function folder(app) {
  const dir = path.join(app.home, 'out');
  fs.mkdirSync(dir, { recursive: true });
  const f = (n) => path.join(dir, n);
  return { f, put: (n, text) => { fs.writeFileSync(f(n), text); return f(n); } };
}
/** Messages until the card is far off screen; a picture of the window makes the frame that a hidden one skips. */
async function away(app, title) {
  for (let i = 0; i < 6; i++) await app.say(`Note ${i}\n${'line\n'.repeat(20)}`);
  await app.until(`${card(title)}.getBoundingClientRect().bottom < -400`, 'the card far off screen');
  await app.capture();
}

/** The colour of a picture the window shows, at its middle, read from the kept file (the window may not read its pixels). */
const colourOf = (app, n) => app.evaluate(`const u = ${body(n)}.querySelector('img').src.split('/').pop(); return u;`).then((u) => {
  const data = fs.readFileSync(path.join(app.home, 'data', 'previews', u.split('?')[0])).toString('base64');
  return app.evaluate(`const b = Uint8Array.from(atob(${JSON.stringify(data)}), (c) => c.charCodeAt(0)); const m = await createImageBitmap(new Blob([b])); const c = new OffscreenCanvas(m.width, m.height).getContext('2d'); c.drawImage(m, 0, 0); return [m.width, ...c.getImageData(m.width >> 1, m.height >> 1, 1, 1).data.slice(0, 3)];`);
});

flow('a result card shows the first lines of each text file, escaped, and opens the file (T-0689)', {}, async (app) => {
  const { put } = folder(app);
  const files = [
    put('ci.yaml', 'name: ci\n# checks\non: [push]\n'), put('data.json', '{\n  "size": 3,\n  "x": "<img src=x onerror=window.__ran=1>"\n}\n'),
    put('notes.md', '# Notes <b>raw</b>\n\n<script>window.__ran = 1</script>\n'), put('runs.csv', 'flow,fail\n"tray, top",7\n<i>p</i>,3\n'),
  ];
  await app.say(said('Text', files));
  await app.until(`document.querySelectorAll('${T} .rpv').length === 4 && ${settled}`, 'four boxes with their text');
  assert.equal(await app.evaluate(`return ${body('ci.yaml')}.textContent;`), 'name: ci\n# checks\non: [push]');
  assert.deepEqual(await app.evaluate(`return [...${body('ci.yaml')}.querySelectorAll('.hl-fn')].map((x) => x.textContent);`), ['name', 'on']);
  assert.match(await app.evaluate(`return ${body('data.json')}.textContent;`), /"x": "<img src=x onerror/);
  assert.equal(await app.evaluate(`return ${body('notes.md')}.querySelector('b').textContent;`), '# Notes <b>raw</b>');
  assert.deepEqual(await app.evaluate(`return [...${body('runs.csv')}.querySelectorAll('tr')].map((r) => [...r.children].map((c) => c.textContent).join('|'));`), ['flow|fail', 'tray, top|7', '<i>p</i>|3']);
  // The words of a file are words: nothing of them is an element or runs.
  assert.deepEqual(await app.evaluate(`return [document.querySelectorAll('${T} .rpv :is(script, i, img)').length, window.__ran ?? null];`), [0, null]);
  assert.deepEqual(await app.evaluate(shown('Text')), { boxes: ['ci.yaml', 'data.json', 'notes.md', 'runs.csv'], chips: [], label: 'Files 4', links: [] });
  // Two to a row, all of one height, none wider than the card, at a narrow window too.
  for (const [w, h] of [[1320, 900], [900, 800]]) {
    await app.size(w, h);
    assert.deepEqual(await app.evaluate(`const c = ${card('Text')}, r = [...c.querySelectorAll('.rpv')].map((x) => x.getBoundingClientRect()); return [new Set(r.map((x) => Math.round(x.height))).size, new Set(r.map((x) => Math.round(x.top))).size, c.scrollWidth <= c.clientWidth, r.every((x) => x.right <= c.getBoundingClientRect().right)];`), [1, 2, true, true]);
  }
  await app.size(1320, 900);
  // A press opens the file as its chip does; the copy button copies its path and opens nothing.
  await app.evaluate('window.__copied = []; navigator.clipboard.writeText = (s) => { window.__copied.push(s); return Promise.resolve(); }; return 1;');
  await app.click(`${T} .rpv[data-path$="notes.md"] .copy-b`);
  await app.until('window.__copied.length === 1', 'the path copied');
  assert.deepEqual([await app.evaluate('return window.__copied[0];'), await app.evaluate("return !!document.querySelector('#chat-ins .fv');")], [files[2], false]);
  await app.click(`${T} .rpv[data-path$="notes.md"] .rpv-b`);
  await app.until("document.querySelector('#chat-ins .fv')?.textContent.includes('Notes')", 'the file in the viewer');
  // The keyboard opens it from its name.
  await app.evaluate(`${box('ci.yaml')}.querySelector('.nm').focus(); return 1;`);
  await app.key('Enter', 'Enter', 13);
  await app.until("document.querySelector('#chat-ins .fv .fv-t')?.textContent.includes('ci.yaml')", 'the YAML file in the viewer');
});

flow('an HTML file is a picture of its first screen beside its artifact link, with nothing fetched (T-0689)', {}, async (app) => {
  const { f, put } = folder(app);
  const asked = [];
  const out = http.createServer((q, r) => { asked.push(q.url); r.end('body { background: #f00 !important }'); });
  await new Promise((ok) => out.listen(0, '127.0.0.1', ok));
  const at = `http://127.0.0.1:${out.address().port}`;
  try {
    // Beside it a key, which a page may not show either.
    put('server.key', '-----BEGIN PRIVATE KEY-----');
    put('page.html', `<!doctype html><link rel="stylesheet" href="${at}/a.css"><body style="margin:0;background:#00aa77"><iframe src="server.key" onload="1"></iframe><img src="${at}/b.png"><script>fetch('${at}/c').catch(() => {}); new Image().src = '${at}/d'; try { parent.window.__ran = 1; } catch {} </script>`);
    await app.say(said('Mock-up', [f('page.html')], `@@fake link ${art}\n@@fake link https://example.com/notes`));
    await app.until(`document.querySelectorAll('${T} .rpv-b > img').length === 1 && ${settled}`, 'the picture of the page');
    // One item: the file, its artifact at the end of its name, no count over it; the other link stays in its zone.
    assert.deepEqual(await app.evaluate(shown('Mock-up')), { boxes: ['page.html'], chips: [], label: '', links: ['box', 'zone'] });
    assert.equal(await app.evaluate(`return ${box('page.html')}.querySelector('a:not(.nm)').textContent;`), 'Artifact ↗');
    const [w, ...rgb] = await colourOf(app, 'page.html');
    assert.equal(w, 960);
    assert.deepEqual(rgb, [0, 0xaa, 0x77]);
    assert.deepEqual([asked, await app.evaluate('return window.__ran ?? null;')], [[], null]);
    // The page is a picture only: no frame of it in the chat.
    assert.equal(await app.evaluate(`return document.querySelectorAll('${T} iframe').length;`), 0);
    await app.click(`${T} .rpv a:not(.nm)`);
    await app.until("return (await window.ide.call('e2e:opened')).some((o) => o[0] === 'open:external')", 'the artifact opened');
    assert.deepEqual(await app.evaluate("return [(await window.ide.call('e2e:opened')).filter((o) => o[0] === 'open:external').map((o) => o[1]), !!document.querySelector('#chat-ins .fv')];"), [[art], false]);
    await app.click(`${T} .rpv .rpv-b`);
    await app.until("!!document.querySelector('#chat-ins .fv iframe.fv-page')", 'the page in the viewer');
    // The inbox keeps its chip and its link.
    await app.click('#ins-tab-inbox');
    await app.until("document.querySelectorAll('#chat-ins .res .fchip').length === 1 && document.querySelectorAll('#chat-ins .res .rsec-links a').length === 2", 'the inbox row as it was');
  } finally { out.close(); }
});

flow('pages drawn at once each show the files beside them only, and a slow page holds up no picture (T-0878)', {}, async (app) => {
  const png = Buffer.from((await app.capture()).result.data, 'base64');
  const out = path.join(app.home, 'out');
  // Green only when its own picture came and the other page's did not.
  const page = (other) => `<!doctype html><body style="margin:0;background:#00f"><script>
    const got = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(true); i.onerror = () => ok(false); i.src = src; });
    Promise.all([got('own.png'), got('../${other}/own.png')]).then(([a, b]) => { document.body.style.background = a && !b ? '#00aa77' : '#ff0000'; });
  </script>`;
  const files = [['one', 'two'], ['two', 'one']].map(([d, other]) => {
    fs.mkdirSync(path.join(out, d), { recursive: true });
    fs.writeFileSync(path.join(out, d, 'own.png'), png);
    fs.writeFileSync(path.join(out, d, `${d}.html`), page(other));
    return path.join(out, d, `${d}.html`);
  });
  await app.say(said('Two pages', files));
  await app.until(`document.querySelectorAll('${T} .rpv-b > img').length === 2 && ${settled}`, 'the two pages');
  for (const n of ['one.html', 'two.html']) assert.deepEqual((await colourOf(app, n)).slice(1), [0, 0xaa, 0x77], n);

  // The Files tab: the picture is there while the slow page is still being drawn.
  const slow = path.join(out, 'a-slow.html'), shot = path.join(out, 'b-shot.png');
  fs.writeFileSync(slow, '<!doctype html><script>const t = Date.now(); while (Date.now() - t < 4000);</script>');
  fs.writeFileSync(shot, png);
  const ask = (p) => `window.ide.call('files:preview', ${JSON.stringify(p)}, 'tile')`;
  await app.say(said('Slow', [shot, slow]));
  await app.until("window.ide.call('state').then((s) => s.tasks.filter((t) => t.status === 'done').length === 2)", 'the second task done');
  const first = await app.evaluate(`return await Promise.race([${ask(slow)}.then(() => 'page'), ${ask(shot)}.then((v) => v.state + ' ' + v.how)]);`);
  assert.equal(first, 'ok image');
});

flow('files with no preview keep their chips, and a gone page leaves its link (T-0689)', {}, async (app) => {
  const { f, put } = folder(app);
  const files = [put('data.txt', Buffer.from([0x50, 0x4b, 3, 4, 0, 0, 0])), put('huge.html', Buffer.alloc(5 * 1024 * 1024, 32)), put('key.txt', '-----BEGIN RSA PRIVATE KEY-----\nMIIabc')];
  await app.say(said('None of these', files));
  await app.until(`${card('None of these')}?.querySelectorAll('.fchip').length === 3`, 'three chips');
  assert.deepEqual(await app.evaluate(shown('None of these')), { boxes: [], chips: ['data.txt', 'huge.html', 'key.txt'], label: 'Files 3', links: [] });
  // Boxes became chips, and the thread is at its end still.
  await app.until(`Math.abs(document.querySelector('${T}').scrollHeight - document.querySelector('${T}').scrollTop - document.querySelector('${T}').clientHeight) < 2`, 'the thread at its end');
  assert.equal(await app.evaluate(`return ${card('None of these')}.textContent.includes('MIIabc');`), false);

  // Kinds with none, and files that hold secrets: never asked about.
  await app.say(said('Never read', [put('.env', 'TOKEN=abc'), put('secrets.yaml', 'token: abc'), put('trace.zip', 'PK')]));
  await app.until(`${card('Never read')}?.querySelectorAll('.fchip').length === 3`, 'three chips');
  assert.equal(await app.evaluate(`return ${card('Never read')}.querySelectorAll('.rprev').length;`), 0);
  for (const n of ['.env', 'secrets.yaml']) assert.equal((await app.evaluate(`return await window.ide.call('files:preview', ${JSON.stringify(f(n))}, 'card');`)).state, 'none');

  // Files deleted later: their boxes go the next time the card is on screen, and the page's link stays.
  await app.say(said('Gone page', [put('gone.html', '<h1>Here</h1>'), put('gone.md', 'here')], `@@fake link ${art}`));
  await app.until(`${card('Gone page')}?.querySelectorAll('.rpv-b > :is(img, pre)').length === 2`, 'both previews');
  for (const n of ['gone.html', 'gone.md']) fs.rmSync(f(n));
  await away(app, 'Gone page');
  await app.evaluate(`${card('Gone page')}.scrollIntoView({ block: 'center' }); return 1;`);
  await app.until(`!${card('Gone page')}.querySelector('.rpv')`, 'no box');
  assert.deepEqual(await app.evaluate(shown('Gone page')), { boxes: [], chips: ['gone.md'], label: 'Files 2', links: ['files'] });
  await app.say(said('Only a link', [], `@@fake link ${art}`));
  await app.until(`!!${card('Only a link')}`, 'the card with a link');
  assert.deepEqual(await app.evaluate(shown('Only a link')), { boxes: [], chips: [], label: '', links: ['zone'] });
});

const seeded = { files: { ...cardFiles(), 'data/state.json': (home) => JSON.stringify(filesState(home)) } };

flow('previews are made for the cards on screen only, and the reader\'s place stays while they come (T-0689)', seeded, async (app) => {
  const pics = () => { try { return fs.readdirSync(path.join(app.home, 'data', 'previews')).filter((n) => n.endsWith('.png')).length; } catch { return 0; } };
  const done = (title) => `${card(title)}.querySelectorAll('.rpv-b > :is(img, pre)').length === 2 && !!${card(title)}.querySelector('.fchip')`;
  await app.until(`document.querySelectorAll('${T} .rprev').length > 5`, 'the cards of the last page');
  const cards = await app.evaluate(`document.querySelectorAll('${T} .rprev').length`);
  // The card's last lines are just above the first message in view: its gone file, a box until now, becomes a chip there.
  const top = `Math.round(window.__mark.getBoundingClientRect().top)`;
  const tall = await app.evaluate(`const th = document.querySelector('${T}'), c = ${card('Page 35')}; window.__mark = [...th.querySelectorAll('.bub')].find((x) => x.textContent.startsWith('Question 35-0')); th.scrollTop += window.__mark.getBoundingClientRect().top - th.getBoundingClientRect().top - 4; window.__was = ${top}; return c.offsetHeight;`);
  await app.capture();
  await app.until(done('Page 35'), 'the previews of the card above');
  await app.capture();
  const [was, is, height] = await app.evaluate(`return [window.__was, ${top}, ${card('Page 35')}.offsetHeight];`);
  assert.ok(height < tall, `the card is shorter: ${height} of ${tall}`);
  assert.equal(is, was);
  // Only the cards the reader passed have a picture.
  assert.ok(pics() < cards / 2, `${pics()} pictures for ${cards} cards`);
});

flow('a changed file has a new preview when its card is on screen again, an unchanged one keeps its own (T-0689)', {}, async (app) => {
  const { f, put } = folder(app);
  const page = (c) => `<!doctype html><body style="margin:0;background:${c}">`;
  await app.say(said('Two pages', [put('a.html', page('#0000ff')), put('b.html', page('#00ff00')), put('c.yaml', 'v: 1\n')]));
  await app.until(`document.querySelectorAll('${T} .rpv').length === 3 && ${settled}`, 'three previews');
  const src = (n) => app.evaluate(`return ${body(n)}.querySelector('img').src;`);
  const was = [await src('a.html'), await src('b.html')];
  const dir = path.join(app.home, 'data', 'previews');
  const at = fs.readdirSync(dir).length;
  fs.writeFileSync(f('a.html'), page('#ff0000 '));
  fs.writeFileSync(f('c.yaml'), 'v: 22\n');
  // Away from the card and back.
  await away(app, 'Two pages');
  assert.equal(await src('a.html'), was[0]);
  await app.evaluate(`${card('Two pages')}.scrollIntoView({ block: 'center' }); return 1;`);
  await app.until(`${body('a.html')}.querySelector('img')?.src !== ${JSON.stringify(was[0])} && ${body('c.yaml')}.textContent.includes('22') && ${settled}`, 'the new previews');
  assert.deepEqual((await colourOf(app, 'a.html')).slice(1), [255, 0, 0]);
  assert.equal(await src('b.html'), was[1]);
  await waitFor(() => fs.readdirSync(dir).length === at + 1, 'one new picture only');
});
