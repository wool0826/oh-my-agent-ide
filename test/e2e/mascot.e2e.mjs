// End-to-end flows: the mascot (T-0435): its home under the sidebar, its mood from the app state, Settings and packs.
// Each flow starts the built app on its own empty profile with fake agents. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { flow } from './harness.mjs';
import { encode } from './png.mjs';

const MSC = '#msc-layer .msc';
const shown = `[document.querySelector('${MSC}')].every((m) => !!m && !m.hidden && !m.classList.contains('out') && !m.inert)`;

/** A pending question from the Dispatcher, so the mascot has something to alert about. */
const ASKING = JSON.stringify({
  version: 2, counters: { worker: 0, task: 0 }, tasks: [], chat: [], sealed: { chat: 0, tasks: 0 },
  decisions: [{
    id: 'D-1', source: 'dispatcher', workerId: null, taskId: null, title: 'Pick a name', detail: '', code: null,
    options: [{ label: 'A' }, { label: 'B' }], questionKey: 'Pick a name', status: 'pending', answer: null,
    createdAt: new Date().toISOString(), answeredAt: null,
  }],
});

/** A copy of the built-in pack under another id, with `edit` applied to the folder. */
function packDir(id, edit = () => {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-msc-'));
  fs.cpSync(path.resolve('assets/mascot/placeholder'), dir, { recursive: true });
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'mascot.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'mascot.json'), JSON.stringify({ ...m, id, name: id }));
  edit(dir);
  return path.join(dir, 'mascot.json');
}

flow('the mascot is off at first; on, it stands under the sidebar\'s last section, clickable and covering nothing', {}, async (app) => {
  assert.equal(await app.evaluate("document.querySelector('#msc-layer').children.length"), 0);
  await app.evaluate("await window.ide.call('settings:save', { mascot: true }); return 1;");
  await app.until(shown, 'the mascot shown');
  const r = await app.evaluate(`const m = document.querySelector('${MSC}').getBoundingClientRect(), p = document.querySelector('.side-panel').getBoundingClientRect(), last = document.getElementById('side').lastElementChild?.getBoundingClientRect();
    const hit = document.elementFromPoint(m.left + m.width / 2, m.top + m.height / 2);
    return { inPanel: m.left >= p.left && m.right <= p.right && m.bottom <= p.bottom, belowLast: !last || m.top >= last.bottom, hit: !!hit?.closest('.msc'), h: Math.round(m.height) };`);
  assert.deepEqual(r, { inPanel: true, belowLast: true, hit: true, h: 64 });
  // The layer itself takes no clicks: the composer's send button is still what is under its centre.
  assert.equal(await app.evaluate("const b = document.querySelector('#chat-form button[type=submit], #chat-form .send') ?? document.querySelector('#chat-input'); const r = b.getBoundingClientRect(); return !document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('#msc-layer');"), true);
  // Nothing went into the sidebar.
  assert.equal(await app.evaluate("document.querySelectorAll('#side .msc, .side-panel .msc').length"), 0);
  // The sidebar growing with no state update (a section unfolded): no room left, so it leaves; back when it shrinks.
  await app.evaluate("const x = document.createElement('section'); x.id = 'e2e-tall'; x.style.height = '2000px'; document.getElementById('side').append(x); return 1;");
  await app.until(`!${shown}`, 'the mascot out with no room under the sections');
  await app.evaluate("document.getElementById('e2e-tall').remove(); return 1;");
  await app.until(shown, 'the mascot back');
  // Size L, and off again.
  await app.evaluate("await window.ide.call('settings:save', { mascotSize: 'l' }); return 1;");
  await app.until(`document.querySelector('${MSC}')?.getBoundingClientRect().height === 96`, 'the mascot at 96 px');
  await app.evaluate("await window.ide.call('settings:save', { mascot: false }); return 1;");
  await app.until("document.querySelector('#msc-layer').children.length === 0", 'the mascot gone');
});

flow('the mascot leaves with the folded sidebar and comes back with it; Settings hide it too', { settings: { mascot: true } }, async (app) => {
  await app.until(shown, 'the mascot shown');
  await app.click('[data-action="side-toggle"]');
  await app.until(`!${shown}`, 'the mascot out with the sidebar folded');
  await app.click('[data-action="side-toggle"]');
  await app.until(shown, 'the mascot back with the sidebar');
  await app.click('.side-foot [data-action="open-settings"]');
  await app.until(`!!document.getElementById('set-lang') && !${shown}`, 'the mascot out under Settings');
});

flow('a pending decision makes the mascot alert with its count; a click opens the decisions', { settings: { mascot: true }, files: { 'data/state.json': ASKING } }, async (app) => {
  await app.until(shown, 'the mascot shown');
  await app.until(`[document.querySelector('${MSC} .n')].every((n) => !!n && !n.hidden && n.textContent === '1')`, 'the badge with 1');
  assert.match(await app.evaluate(`document.querySelector('${MSC}').getAttribute('aria-label')`), /1/);
  // Scrolled away first: the click brings the decisions to the panel's top and does not fold the sidebar.
  await app.evaluate("const s = document.getElementById('side'); s.scrollTop = s.scrollHeight; return 1;");
  await app.evaluate(`document.querySelector('${MSC}').click(); return 1;`);
  await app.until("const s = document.getElementById('side'), d = s.querySelector('[data-sec=\"dec\"]'); return !document.querySelector('.win').classList.contains('side-min') && Math.abs(s.scrollTop - Math.min(d.offsetTop, s.scrollHeight - s.clientHeight)) <= 1;", 'the decisions at the top, the sidebar open');
  // Again: still open (the rail's button would fold it).
  await app.evaluate(`document.querySelector('${MSC}').click(); return 1;`);
  assert.equal(await app.evaluate("document.querySelector('.win').classList.contains('side-min')"), false);
});

flow('the mascot plays its frames, and none with reduced motion or at Still', { settings: { mascot: true } }, async (app) => {
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  const anims = "document.getAnimations().filter((a) => a.effect?.target?.closest?.('#msc-layer')).length";
  await app.until(shown, 'the mascot shown');
  await app.until(`(${anims}) > 0`, 'the idle frames playing');
  await app.evaluate("await window.ide.call('settings:save', { mascotMotion: 'still' }); return 1;");
  await app.until(`(${anims}) === 0`, 'no animation at Still');
  await app.evaluate("await window.ide.call('settings:save', { mascotMotion: 'full' }); return 1;");
  await app.until(`(${anims}) > 0`, 'the frames again at Full');
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await app.evaluate("await window.ide.call('settings:save', { mascotSize: 's' }); return 1;");
  await app.until(`(${anims}) === 0 && document.querySelector('${MSC}')?.getBoundingClientRect().height === 48`, 'no animation with reduced motion');
});

flow('Settings import a pack, say why one is refused, switch to it and remove it', { settings: { mascot: true } }, async (app) => {
  await app.click('.side-foot [data-action="open-settings"]');
  await app.until("!!document.getElementById('set-lang')", 'Settings open');
  await app.evaluate("const b = document.createElement('button'); b.dataset.action = 'open-settings'; b.dataset.v = 'display'; document.body.append(b); b.click(); b.remove(); return 1;");
  await app.until("!document.querySelector('.pane[data-pane=\"display\"]')?.hidden", 'the Display pane');
  await app.until("!!document.querySelector('#msc-group [data-action=\"msc-import\"]')", 'the Packs list');
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#msc-group .tc-row')].map((r) => [r.dataset.id, r.classList.contains('on')]);"), [['placeholder', true]]);

  const bad = packDir('nolicence', (dir) => fs.rmSync(path.join(dir, 'LICENSE.txt')));
  await app.evaluate(`await window.ide.call('e2e:mascotPick', ${JSON.stringify(bad)}); document.querySelector('#msc-group [data-action="msc-import"]').click(); return 1;`);
  await app.until("document.querySelector('#msc-group .msc-err')?.textContent.includes('LICENSE.txt missing')", 'the refusal said');

  const good = packDir('moss');
  await app.evaluate(`await window.ide.call('e2e:mascotPick', ${JSON.stringify(good)}); document.querySelector('#msc-group [data-action="msc-import"]').click(); return 1;`);
  await app.until("document.querySelector('#msc-group .tc-row.on')?.dataset.id === 'moss' && !document.querySelector('#msc-group .msc-err')", 'the new pack picked');
  assert.equal((await app.state()).settings.mascotPack, 'moss');

  // The same id again asks before replacing it.
  await app.evaluate(`await window.ide.call('e2e:mascotPick', ${JSON.stringify(good)}); document.querySelector('#msc-group [data-action="msc-import"]').click(); return 1;`);
  await app.until("!!document.querySelector('#msc-exists [data-action=\"msc-replace\"]')", 'the replace question');
  await app.click('#msc-exists [data-action="msc-replace"]');
  await app.until("!document.querySelector('#msc-exists') && document.querySelector('#msc-group .tc-row.on')?.dataset.id === 'moss'", 'replaced');

  await app.click('#msc-group .tc-row[data-id="moss"] [data-action="msc-del"]');
  await app.until("!!document.querySelector('#msc-group [data-action=\"msc-del-yes\"]')", 'the remove confirmation');
  await app.click('#msc-group [data-action="msc-del-yes"]');
  await app.until("!document.querySelector('#msc-group .tc-row[data-id=\"moss\"]') && document.querySelector('#msc-group .tc-row.on')?.dataset.id === 'placeholder'", 'back on the built-in pack');
  assert.equal((await app.state()).settings.mascotPack, 'placeholder');
});

flow('at 900 px the mascot keeps to the sidebar or leaves, and nothing scrolls sideways', { settings: { mascot: true } }, async (app) => {
  await app.until(shown, 'the mascot shown');
  await app.size(900, 700);
  await app.until(`const m = document.querySelector('${MSC}'); if (!m) return false; if (m.classList.contains('out')) return true; const r = m.getBoundingClientRect(), p = document.querySelector('.side-panel').getBoundingClientRect(); return r.right <= p.right && r.left >= p.left;`, 'the mascot in the sidebar or out');
  assert.equal(await app.evaluate('document.documentElement.scrollWidth <= innerWidth && document.querySelector("#win").scrollWidth <= document.querySelector("#win").clientWidth'), true);
});

flow('with roaming on and the sidebar folded it stands above the composer, covering no message, and the bubble hides it', { settings: { mascot: true, mascotRoam: true } }, async (app) => {
  await app.until(shown, 'the mascot shown');
  await app.click('[data-action="side-toggle"]');
  await app.until(`${shown} && document.querySelector('${MSC}').classList.contains('on-band')`, 'the mascot on the chat band');
  const r = await app.evaluate(`const m = document.querySelector('${MSC}').getBoundingClientRect(), f = document.getElementById('chat-form').getBoundingClientRect(), t = document.getElementById('chat-thread').getBoundingClientRect();
    const over = [...document.getElementById('chat-thread').children].filter((c) => !c.classList.contains('jump')).flatMap((c) => c.classList.contains('empty-view') ? [...c.children] : [c]).some((c) => { const b = c.getBoundingClientRect(); return b.width && b.height && b.left < m.right && b.right > m.left && b.top < m.bottom && b.bottom > m.top; });
    const i = document.getElementById('chat-input').getBoundingClientRect();
    return { above: m.bottom <= f.top + 1, inChat: m.left >= t.left && m.right <= t.right, over, input: !!document.elementFromPoint(i.left + i.width / 2, i.top + i.height / 2)?.closest('#msc-layer') };`);
  assert.deepEqual(r, { above: true, inChat: true, over: false, input: false });
  // Typing below it: see-through and click-through.
  await app.evaluate("document.getElementById('chat-input').focus(); document.getElementById('chat-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true })); return 1;");
  await app.until(`document.querySelector('${MSC}').classList.contains('shy') && getComputedStyle(document.querySelector('${MSC}')).pointerEvents === 'none'`, 'the mascot shy while typing');
  await app.until(`!document.querySelector('${MSC}').classList.contains('shy')`, 'the mascot back after typing');
  // Another view: it has no band there, and no home with the sidebar folded.
  await app.click('#views button[data-v="memory"]');
  await app.until(`!${shown}`, 'the mascot out away from the chat');
  await app.click('#views button[data-v="chat"]');
  await app.until(shown, 'the mascot back over the chat');
  // A click: the status bubble with the sidebar's counts; Hide turns it off.
  await app.evaluate(`document.querySelector('${MSC}').click(); return 1;`);
  await app.until("document.querySelectorAll('.menu.pop [role=option]').length === 6", 'the status bubble');
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('.menu.pop [role=option]')].map((o) => o.dataset.v);"), ['dec', 'run', 'queue', 'done', 'hide', 'settings']);
  await app.click('.menu.pop [data-v="hide"]');
  await app.until("document.querySelector('#msc-layer').children.length === 0", 'the mascot hidden');
  assert.equal((await app.state()).settings.mascot, false);
});

flow('Settings turn roaming on and off', { settings: { mascot: true } }, async (app) => {
  await app.click('.side-foot [data-action="open-settings"]');
  await app.until("!!document.getElementById('set-lang')", 'Settings open');
  await app.evaluate("const b = document.createElement('button'); b.dataset.action = 'open-settings'; b.dataset.v = 'display'; document.body.append(b); b.click(); b.remove(); return 1;");
  await app.until("!!document.getElementById('set-mroam')", 'the roam switch');
  assert.equal(await app.evaluate("document.getElementById('set-mroam').checked"), false);
  await app.evaluate("document.getElementById('set-mroam').click(); return 1;");
  await app.until("const s = document.getElementById('set-mroam'); return s.checked;", 'the switch on');
  await app.until("return (await window.ide.call('state')).settings.mascotRoam === true;", 'roaming saved');
});

flow('a visit takes it from its home to the chat and back; it leaves while the thread scrolls and goes see-through when the pointer reaches past it', { settings: { mascot: true, mascotRoam: true } }, async (app) => {
  const at = (where) => `${shown} && document.querySelector('${MSC}').classList.contains('on-band') === ${where === 'band'}`;
  await app.until(at('home'), 'the mascot at home');
  await app.evaluate("dispatchEvent(new CustomEvent('oma-mascot-visit', { detail: true })); return 1;");
  await app.until(at('band'), 'the mascot on the chat band');
  // The thread scrolling: out, and back once it stops.
  await app.evaluate("const t = document.getElementById('chat-thread'); const x = document.createElement('div'); x.id = 'e2e-long'; x.style.cssText = 'height:3000px;width:4px;flex:none'; t.prepend(x); t.scrollTop = 0; t.dispatchEvent(new Event('scroll')); return 1;");
  await app.until(`!${shown}`, 'the mascot out while the thread scrolls');
  await app.until(shown, 'the mascot back after the scrolling');
  // The pointer near it over something clickable under it.
  await app.evaluate(`const m = document.querySelector('${MSC}').getBoundingClientRect(); const b = document.createElement('button'); b.id = 'e2e-under'; b.style.cssText = 'position:fixed;left:' + m.left + 'px;top:' + m.top + 'px;width:' + m.width + 'px;height:' + m.height + 'px'; document.body.append(b);
    dispatchEvent(new PointerEvent('pointermove', { clientX: m.left + 2, clientY: m.top + 2 })); return 1;`);
  await app.until(`document.querySelector('${MSC}').classList.contains('shy')`, 'the mascot see-through over a button');
  await app.evaluate("document.getElementById('e2e-under').remove(); return 1;");
  await app.evaluate("dispatchEvent(new CustomEvent('oma-mascot-visit', { detail: false })); return 1;");
  await app.until(at('home'), 'the mascot home again');
});

/** A 1×1 GIF of `delays` frames (1/100 s each), black and white in turn, looping. */
function gif(delays) {
  const b = [...Buffer.from('GIF89a'), 1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255];
  b.push(0x21, 0xff, 11, ...Buffer.from('NETSCAPE2.0'), 3, 1, 0, 0, 0);
  delays.forEach((d, i) => {
    b.push(0x21, 0xf9, 4, 0, d & 255, d >> 8, 0, 0);
    b.push(0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0);
    // LZW, minimum code size 2: clear, the colour index, end.
    b.push(2, 2, i % 2 ? 0x4c : 0x44, 1, 0);
  });
  b.push(0x3b);
  return Buffer.from(b);
}

/** The built-in pack with its idle state as `idle.gif` holding `bytes`. */
const gifPack = (id, bytes) => packDir(id, (dir) => {
  fs.writeFileSync(path.join(dir, 'idle.gif'), bytes);
  const f = path.join(dir, 'mascot.json');
  const m = JSON.parse(fs.readFileSync(f, 'utf8'));
  fs.writeFileSync(f, JSON.stringify({ ...m, states: { ...m.states, idle: { file: 'idle.gif', loop: true } } }));
});

flow('an animated GIF state plays from its decoded frames; one too long or broken is refused', { settings: { mascot: true } }, async (app) => {
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await app.click('.side-foot [data-action="open-settings"]');
  await app.until("!!document.getElementById('set-lang')", 'Settings open');
  await app.evaluate("const b = document.createElement('button'); b.dataset.action = 'open-settings'; b.dataset.v = 'display'; document.body.append(b); b.click(); b.remove(); return 1;");
  await app.until("!!document.querySelector('#msc-group [data-action=\"msc-import\"]')", 'the Packs list');
  const imp = async (file) => app.evaluate(`await window.ide.call('e2e:mascotPick', ${JSON.stringify(file)}); document.querySelector('#msc-group [data-action="msc-import"]').click(); return 1;`);

  await imp(gifPack('long', gif([600, 600])));
  await app.until("document.querySelector('#msc-group .msc-err')?.textContent.includes('longer than 10 s')", 'the long GIF refused');
  assert.equal(await app.evaluate("!!document.querySelector('#msc-group .tc-row[data-id=\"long\"]')"), false);

  await imp(gifPack('broken', Buffer.from('GIF89a not really')));
  await app.until("document.querySelector('#msc-group .msc-err')?.textContent.includes('cannot be decoded')", 'the broken GIF refused');

  await imp(gifPack('blink', gif([10, 10, 10, 10])));
  await app.until("document.querySelector('#msc-group .tc-row.on')?.dataset.id === 'blink' && !document.querySelector('#msc-group .msc-err')", 'the GIF pack picked');
  await app.click('[data-action="close-settings"]');
  // Four frames side by side in one strip, stepped like a sheet row.
  const playing = `const i = document.querySelector('${MSC} img'); return !!i && i.src.startsWith('blob:') && i.naturalWidth === 4 * 128 && document.getAnimations().some((a) => a.effect?.target === i);`;
  await app.until(playing, 'the GIF strip playing');

  // A window loaded again decodes the chosen pack's GIF on its own and plays it once it is ready.
  await app.evaluate('window.__beforeReload = 1');
  void app.cdp('Page.reload').catch(() => {});
  await app.reconnect("!window.__beforeReload && !!document.querySelector('#ins-tab-inbox')");
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await app.until(playing, 'the GIF strip playing after a reload');
});

/** An opaque 16 px square as a PNG data: URL, for an image embedded in a Lottie file. */
const dot = `data:image/png;base64,${encode({ w: 16, h: 16, px: Buffer.alloc(16 * 16 * 4, 255) }).toString('base64')}`;
const still = { o: { a: 0, k: 100 }, r: { a: 0, k: 0 }, a: { a: 0, k: [0, 0, 0] }, s: { a: 0, k: [100, 100, 100] } };

/**
 * A Lottie file of `frames` frames at 10 fps from frame `ip`: an orange square sliding from left to right, and an
 * embedded image in the top left corner.
 */
const lottieJson = (frames, extra = {}, ip = 0) => ({
  v: '5.7.0', fr: 10, ip, op: ip + frames, w: 128, h: 128,
  assets: [{ id: 'dot', w: 16, h: 16, e: 1, u: '', p: dot }],
  layers: [{ ty: 2, ind: 2, refId: 'dot', ip, op: ip + frames, st: 0, ks: { ...still, p: { a: 0, k: [0, 0, 0] } } }, {
    ty: 4, ind: 1, ip, op: ip + frames, st: 0,
    ks: {
      ...still,
      p: { a: 1, k: [{ t: ip, s: [32, 64, 0], i: { x: [0.5], y: [0.5] }, o: { x: [0.5], y: [0.5] } }, { t: ip + frames - 1, s: [96, 64, 0] }], ...extra },
    },
    shapes: [{ ty: 'gr', it: [
      { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [40, 40] }, r: { a: 0, k: 0 } },
      { ty: 'fl', c: { a: 0, k: [1, 0.5, 0, 1] }, o: { a: 0, k: 100 } },
      { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
    ] }],
  }],
});

/** The built-in pack with its idle state as the Lottie file `idle.json`. */
const lottiePack = (id, json) => packDir(id, (dir) => {
  fs.writeFileSync(path.join(dir, 'idle.json'), JSON.stringify(json));
  const f = path.join(dir, 'mascot.json');
  const m = JSON.parse(fs.readFileSync(f, 'utf8'));
  fs.writeFileSync(f, JSON.stringify({ ...m, states: { ...m.states, idle: { lottie: 'idle.json', loop: true } } }));
});

flow('a Lottie state with an embedded image plays from frames cut once by the light player; one with expressions is refused', { settings: { mascot: true } }, async (app) => {
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await app.click('.side-foot [data-action="open-settings"]');
  await app.until("!!document.getElementById('set-lang')", 'Settings open');
  await app.evaluate("const b = document.createElement('button'); b.dataset.action = 'open-settings'; b.dataset.v = 'display'; document.body.append(b); b.click(); b.remove(); return 1;");
  await app.until("!!document.querySelector('#msc-group [data-action=\"msc-import\"]')", 'the Packs list');
  const imp = async (file) => app.evaluate(`await window.ide.call('e2e:mascotPick', ${JSON.stringify(file)}); document.querySelector('#msc-group [data-action="msc-import"]').click(); return 1;`);

  await imp(lottiePack('expr', lottieJson(8, { x: 'var $bm_rt = time;' })));
  await app.until("document.querySelector('#msc-group .msc-err')?.textContent.includes('uses expressions')", 'the Lottie with expressions refused');
  assert.equal(await app.evaluate("!!document.querySelector('#msc-group .tc-row[data-id=\"expr\"]')"), false);
  assert.equal(await app.evaluate("!!document.querySelector('script[src=\"lottie.js\"]')"), false, 'the player is not loaded before a Lottie plays');

  await imp(lottiePack('slide', lottieJson(8, {}, 5)));
  await app.until("document.querySelector('#msc-group .tc-row.on')?.dataset.id === 'slide' && !document.querySelector('#msc-group .msc-err')", 'the Lottie pack picked');
  await app.click('[data-action="close-settings"]');
  await app.until(`const i = document.querySelector('${MSC} img'); return !!i && i.src.startsWith('blob:') && i.naturalWidth === 8 * 128 && document.getAnimations().some((a) => a.effect?.target === i);`, 'the Lottie strip playing');
  // From frame `ip` on: the square on the left in the first frame, on the right in the last; the image in both.
  const alpha = await app.evaluate(`const i = document.querySelector('${MSC} img'); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const a = (px, py) => x.getImageData(px, py, 1, 1).data[3]; return [a(32, 64), a(96, 64), a(8, 8), a(7 * 128 + 96, 64), a(7 * 128 + 32, 64), a(7 * 128 + 8, 8)];`);
  assert.deepEqual(alpha, [255, 0, 255, 255, 0, 255]);
});
