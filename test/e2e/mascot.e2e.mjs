// End-to-end flows: the mascot (T-0435): its home under the sidebar, its mood from the app state, Settings and packs;
// dragging it (T-0481); walking the floor along the window's bottom, swinging while held and falling when let go (T-0534).
// Each flow starts the built app on its own empty profile with fake agents. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { flow } from './harness.mjs';
import { encode } from './png.mjs';

const MSC = '#msc-layer .msc';
const shown = `[document.querySelector('${MSC}')].every((m) => !!m && !m.hidden && !m.classList.contains('out') && !m.inert)`;
/** The mascot's box, read in the page. */
const box = `document.querySelector('${MSC}').getBoundingClientRect()`;
/** Where the mascot's feet stand (the built-in pack's are 12 of its 128 px above its bottom): on the side panels' bottom
 * (`base`), on the composer's top (`top`), or on a slope between them (`ramp`, within 34 px of an edge over the composer). */
const FLOOR = `const m = ${box}, x = (m.left + m.right) / 2, feet = m.bottom - (m.height * 12) / 128;
  const panels = [...document.querySelectorAll('.side-rail, .side-panel, .inspector:not([hidden]), .ins-rail')].filter((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true })).map((e) => e.getBoundingClientRect()).filter((r) => r.width);
  const f = document.querySelector('#chat-form').getBoundingClientRect();
  const base = Math.max(...panels.map((r) => r.bottom));
  const edges = [f.left, f.right, ...panels.flatMap((r) => [r.left, r.right]).filter((e) => e > f.left && e < f.right)];
  return { x: Math.round(x), feet: Math.round(feet), base: Math.abs(m.bottom - base) <= 2, top: Math.abs(feet - f.top) <= 2 && x >= f.left && x <= f.right, ramp: edges.some((e) => Math.abs(x - e) <= 34) };`;
const onFloor = (r) => r.base || r.top || r.ramp;
/** Its corner as placed (its box turns while it swings, its translate does not). */
const corner = `const [x, y] = getComputedStyle(document.querySelector('${MSC}')).translate.split(' ').map(parseFloat); return { x, y: y || 0 };`;
/** Its corner at the next press, kept in `__pressed`: it may have started a walk by itself since any earlier look. The walk stops there. */
const atPress = `addEventListener('pointerdown', () => { document.getAnimations().filter((a) => a.effect?.target?.classList?.contains('msc')).forEach((a) => a.pause()); window.__pressed = (() => { ${corner} })(); }, { capture: true, once: true }); return 1;`;
/** No animation on the mascot's element itself: no walk, fall or landing playing. */
const resting = `!document.getAnimations().some((a) => a.effect?.target?.classList?.contains('msc'))`;
/** Let go and landed: the fall and the landing played to their end at once. */
const landed = `(() => { document.getAnimations().filter((a) => a.effect?.target?.classList?.contains('msc')).forEach((a) => a.finish()); return !document.querySelector('${MSC}').classList.contains('held') && ${resting}; })()`;
/** The largest lean written while held (a style change, so a window that draws few frames still shows it). */
const leans = `window.__rot = 0; const el = document.querySelector('${MSC}'); new MutationObserver(() => { window.__rot = Math.max(window.__rot, Math.abs(parseFloat(el.style.rotate) || 0)); }).observe(el, { attributes: true, attributeFilter: ['style'] }); return 1;`;
/** A walk played to its end at once, leg by leg as it is waited for (a 12 s trip, slopes and all, would outlast a wait). */
const walked = `(() => { document.getAnimations().filter((a) => a.effect?.target?.classList?.contains('msc')).forEach((a) => a.finish()); return ${shown} && ${resting}; })()`;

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
  await app.evaluate("await window.ide.call('settings:save', { mascot: true, mascotWander: false }); return 1;");
  await app.until(shown, 'the mascot shown');
  const r = await app.evaluate(`const m = document.querySelector('${MSC}').getBoundingClientRect(), p = document.querySelector('.side-panel').getBoundingClientRect(), last = document.getElementById('side').lastElementChild?.getBoundingClientRect();
    const hit = document.elementFromPoint(m.left + m.width / 2, m.top + m.height / 2);
    return { inPanel: m.left >= p.left && m.right <= p.right && m.bottom <= p.bottom, belowLast: !last || m.top >= last.bottom, hit: !!hit?.closest('.msc'), h: Math.round(m.height) };`);
  assert.deepEqual(r, { inPanel: true, belowLast: true, hit: true, h: 85 });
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
  await app.until(`document.querySelector('${MSC}')?.getBoundingClientRect().height === 128`, 'the mascot at 128 px');
  await app.evaluate("await window.ide.call('settings:save', { mascot: false }); return 1;");
  await app.until("document.querySelector('#msc-layer').children.length === 0", 'the mascot gone');
});

flow('with roaming off the mascot leaves with the folded sidebar and comes back with it; Settings hide it too', { settings: { mascot: true, mascotWander: false } }, async (app) => {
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
  await app.until(`(${anims}) === 0 && Math.round(document.querySelector('${MSC}')?.getBoundingClientRect().height) === 43`, 'no animation with reduced motion');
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

flow('at 900 px the mascot keeps to the sidebar or leaves with roaming off, walks the floor with it on, and nothing scrolls sideways', { settings: { mascot: true, mascotWander: false } }, async (app) => {
  await app.until(shown, 'the mascot shown');
  await app.size(900, 700);
  await app.until(`const m = document.querySelector('${MSC}'); if (!m) return false; if (m.classList.contains('out')) return true; const r = m.getBoundingClientRect(), p = document.querySelector('.side-panel').getBoundingClientRect(); return r.right <= p.right && r.left >= p.left;`, 'the mascot in the sidebar or out');
  assert.equal(await app.evaluate('document.documentElement.scrollWidth <= innerWidth && document.querySelector("#win").scrollWidth <= document.querySelector("#win").clientWidth'), true);
  await app.evaluate("await window.ide.call('settings:save', { mascotWander: true }); return 1;");
  await app.cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  for (let i = 0; i < 3; i++) {
    await app.evaluate("dispatchEvent(new Event('oma-mascot-walk')); return 1;");
    await app.until(`return ${walked}`, 'a walk done');
    assert.equal(await app.evaluate(`const m = ${box}; return m.left >= 0 && m.right <= innerWidth && m.bottom <= innerHeight;`), true);
    const r = await app.evaluate(FLOOR);
    assert.ok(onFloor(r), `on the floor: ${JSON.stringify(r)}`);
  }
  // The sidebars are folded at this width: dropped over the composer's left end, it lands on the composer's top.
  const dx = await app.evaluate(`const m = ${box}, f = document.querySelector('#chat-form').getBoundingClientRect(); return Math.round(f.left + 80 - (m.left + m.width / 2));`);
  await app.drag(MSC, dx, { dy: -150, steps: 4 });
  await app.until(`return ${landed}`, 'landed on the composer');
  const on = await app.evaluate(FLOOR);
  assert.ok(on.top, `on the composer: ${JSON.stringify(on)}`);
  assert.equal(await app.evaluate('document.documentElement.scrollWidth <= innerWidth && document.querySelector("#win").scrollWidth <= document.querySelector("#win").clientWidth'), true);
});

flow('roaming, it walks the floor along the window\'s bottom and up over the composer, and a click still opens the bubble', { settings: { mascot: true } }, async (app) => {
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await app.cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await app.size(1280, 800);
  await app.until(shown, 'the mascot shown');
  // Put at the window's left first, so walks to the right cross the composer.
  await app.drag(MSC, -300, { steps: 4 });
  await app.until(`return ${landed}`, 'landed at the left');
  const spots = [];
  // Every walk to the right, as far as a trip goes, also one it starts by itself between the waits.
  await app.evaluate('window.__random = Math.random; Math.random = () => 0.95; return 1;');
  for (let i = 0; i < 6; i++) {
    await app.evaluate("dispatchEvent(new Event('oma-mascot-walk')); return 1;");
    await app.until(`return ${walked}`, `walk ${i + 1} done`);
    const r = await app.evaluate(FLOOR);
    spots.push(r);
    assert.ok(onFloor(r), `walk ${i + 1} ended off the floor: ${JSON.stringify(r)}`);
  }
  assert.ok(spots.some((r) => r.top) && spots.some((r) => r.base && !r.ramp), `on the composer and beside it: ${JSON.stringify(spots)}`);
  await app.evaluate('Math.random = window.__random; return 1;');
  assert.ok(spots.at(-1).x - spots[0].x > 300, `it went across: ${JSON.stringify(spots)}`);
  // A click: the status bubble with the sidebar's counts; Hide turns it off.
  await app.evaluate(`document.querySelector('${MSC}').click(); return 1;`);
  await app.until("document.querySelectorAll('.menu.pop [role=option]').length === 6", 'the status bubble');
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('.menu.pop [role=option]')].map((o) => o.dataset.v);"), ['dec', 'run', 'queue', 'done', 'hide', 'settings']);
  await app.click('.menu.pop [data-v="hide"]');
  await app.until("document.querySelector('#msc-layer').children.length === 0", 'the mascot hidden');
  assert.equal((await app.state()).settings.mascot, false);
});

flow('Settings turn roaming off and on', { settings: { mascot: true } }, async (app) => {
  await app.click('.side-foot [data-action="open-settings"]');
  await app.until("!!document.getElementById('set-lang')", 'Settings open');
  await app.evaluate("const b = document.createElement('button'); b.dataset.action = 'open-settings'; b.dataset.v = 'display'; document.body.append(b); b.click(); b.remove(); return 1;");
  await app.until("!!document.getElementById('set-mroam')", 'the roam switch');
  assert.equal(await app.evaluate("document.getElementById('set-mroam').checked"), true);
  await app.evaluate("document.getElementById('set-mroam').click(); return 1;");
  await app.until("const s = document.getElementById('set-mroam'); return !s.checked;", 'the switch off');
  await app.until("return (await window.ide.call('state')).settings.mascotWander === false;", 'roaming off saved');
});

flow('dragged, it hangs from the pointer and swings, then settles; let go, it falls to the floor; the drop spot is kept', { settings: { mascot: true } }, async (app) => {
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await app.size(1280, 800);
  await app.until(shown, 'the mascot shown');
  await app.evaluate(leans);
  await app.evaluate(atPress);
  const at = await app.drag(MSC, 400, { dy: -250, steps: 8, hold: true });
  const before = await app.evaluate('return window.__pressed;');
  const held = await app.evaluate(corner);
  assert.ok(Math.abs(held.x - before.x - 400) <= 2 && Math.abs(held.y - before.y + 250) <= 2, `under the pointer: ${JSON.stringify({ before, held })}`);
  await app.release(at);
  await app.until(`return ${landed}`, 'landed');
  const down = await app.evaluate(corner);
  assert.ok(down.y > held.y + 100 && Math.abs(down.x - held.x) <= 2, `fell straight down: ${JSON.stringify({ held, down })}`);
  const r = await app.evaluate(FLOOR);
  assert.ok(onFloor(r), `on the floor: ${JSON.stringify(r)}`);
  // The drag was not a click: no bubble, and no poke.
  assert.equal(await app.evaluate("!!document.querySelector('.menu.pop')"), false);
  const kept = await app.evaluate("JSON.parse(localStorage.getItem('oma.mascot.spot'))");
  assert.ok(kept && kept.x > 0 && kept.x < 1, JSON.stringify(kept));
  // A quick drag across (in the page: this window gets real moves only about once a second, too slow to swing it): it
  // leans and swings, then settles with the pointer still; let go, it lands on the floor.
  await app.evaluate(leans);
  const swung = await app.evaluate(`const el = document.querySelector('${MSC}'), r = el.getBoundingClientRect();
    let x = r.left + r.width / 2; const y = r.top + r.height / 2 - 200;
    const send = (t) => el.dispatchEvent(new PointerEvent(t, { pointerId: 7, pointerType: 'mouse', isPrimary: true, button: 0, buttons: t === 'pointerup' ? 0 : 1, clientX: x, clientY: y, bubbles: true }));
    send('pointerdown');
    for (let i = 0; i < 12; i++) { await new Promise((ok) => setTimeout(ok, 16)); x -= 30; send('pointermove'); }
    window.__send = send;
    return { held: el.classList.contains('held'), lean: window.__rot };`);
  assert.ok(swung.held && swung.lean > 5, `it swung: ${JSON.stringify(swung)}`);
  await app.until(`document.querySelector('${MSC}').style.rotate === ''`, 'the swing settled with the pointer still');
  await app.evaluate("window.__send('pointerup'); return 1;");
  await app.until(`return ${landed}`, 'landed after the quick drag');
  assert.ok(onFloor(await app.evaluate(FLOOR)));
  // Far past the window's corner: kept inside it, on the floor at its right end.
  await app.drag(MSC, 3000, { dy: 3000, steps: 6 });
  await app.until(`return ${landed}`, 'dropped at the corner');
  assert.equal(await app.evaluate(`const m = ${box}; return m.right <= innerWidth && m.bottom <= innerHeight && m.right > innerWidth - 40 && m.bottom > innerHeight - 40;`), true);
  assert.ok((await app.evaluate(FLOOR)).base);
  // A press and release in place: the bubble, as a click.
  await app.drag(MSC, 2, { steps: 1 });
  await app.until("!!document.querySelector('.menu.pop')", 'the bubble from a short press');
  // Only the sprite takes the pointer: the layer around it does not.
  assert.equal(await app.evaluate(`const m = ${box}; return !document.elementFromPoint(m.left - 4, m.top - 4)?.closest('#msc-layer');`), true);
});

flow('with reduced motion it does not swing while held, and a drop puts it straight on the floor', { settings: { mascot: true } }, async (app) => {
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await app.size(1280, 800);
  await app.until(shown, 'the mascot shown');
  await app.evaluate(leans);
  const at = await app.drag(MSC, 400, { dy: -250, steps: 8, hold: true });
  await app.release(at);
  await app.until(`!document.querySelector('${MSC}').classList.contains('held')`, 'let go');
  assert.equal(await app.evaluate(resting), true, 'no fall or landing playing');
  assert.equal(await app.evaluate('window.__rot'), 0);
  const r = await app.evaluate(FLOOR);
  assert.ok(onFloor(r), `on the floor: ${JSON.stringify(r)}`);
});

flow('with roaming off, a dropped mascot falls to the floor, rests, then walks back home', { settings: { mascot: true, mascotWander: false, mascotSize: 'l' } }, async (app) => {
  await app.cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await app.size(1280, 800);
  await app.until(shown, 'the mascot shown');
  await app.drag(MSC, 260, { dy: -100, steps: 6 });
  await app.until(`return ${landed}`, 'dropped');
  const r = await app.evaluate(FLOOR);
  assert.ok(onFloor(r), `on the floor: ${JSON.stringify(r)}`);
  const inPanel = `const m = ${box}, p = document.querySelector('.side-panel').getBoundingClientRect(); return m.left >= p.left && m.right <= p.right;`;
  assert.equal(await app.evaluate(inPanel), false);
  assert.equal(await app.evaluate("localStorage.getItem('oma.mascot.spot')"), null);
  // Its rest cut short for the test: it walks home.
  await app.evaluate("dispatchEvent(new Event('oma-mascot-walk')); return 1;");
  await app.until(`if (!(${walked})) return false; ${inPanel}`, 'the mascot home again');
  // Home for good: it leaves with the folded sidebar again.
  await app.click('[data-action="side-toggle"]');
  await app.until(`!${shown}`, 'the mascot out with the sidebar folded');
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

/* ---------- Optional states: dangle, jump (T-0561) ---------- */

/** A strip of `frames` 128 px frames, each a plain box `w`×`h` standing on the ground line (y 116) and lifted `up` px. */
function boxStrip(frames, shape) {
  const W = 128 * frames, px = Buffer.alloc(W * 128 * 4);
  for (let i = 0; i < frames; i++) {
    const { w, h, up = 0 } = shape(i), x0 = i * 128 + 64 - w / 2, y1 = 116 - up;
    for (let y = y1 - h; y < y1; y++) for (let x = x0; x < x0 + w; x++) px.set([90, 150, 220, 255], (y * W + x) * 4);
  }
  return encode({ w: W, h: 128, px });
}
/** The built-in pack with `files` added and `states` set over its own. */
const boxPack = (id, states, files = {}) => packDir(id, (dir) => {
  for (const [n, b] of Object.entries(files)) fs.writeFileSync(path.join(dir, n), b);
  const f = path.join(dir, 'mascot.json');
  const m = JSON.parse(fs.readFileSync(f, 'utf8'));
  fs.writeFileSync(f, JSON.stringify({ ...m, states: { ...m.states, ...states } }));
});
const DANGLE = { 'dangle.png': boxStrip(6, (i) => ({ w: 40, h: 64 + (i % 3) * 4 })) };
const JUMP = { 'jump.png': boxStrip(8, (i) => ({ w: 48, h: [40, 36, 52, 56, 56, 52, 36, 44][i], up: [0, 0, 4, 10, 12, 10, 0, 0][i] })) };

/** Imports the pack at `file` in Settings, checks it is the one picked and closes Settings. */
async function usePack(app, file, id) {
  await app.click('.side-foot [data-action="open-settings"]');
  await app.until("!!document.getElementById('set-lang')", 'Settings open');
  await app.evaluate("const b = document.createElement('button'); b.dataset.action = 'open-settings'; b.dataset.v = 'display'; document.body.append(b); b.click(); b.remove(); return 1;");
  await app.until("!!document.querySelector('#msc-group [data-action=\"msc-import\"]')", 'the Packs list');
  await app.evaluate(`await window.ide.call('e2e:mascotPick', ${JSON.stringify(file)}); document.querySelector('#msc-group [data-action="msc-import"]').click(); return 1;`);
  await app.until(`document.querySelector('#msc-group .tc-row.on')?.dataset.id === ${JSON.stringify(id)} && !document.querySelector('#msc-group .msc-err')`, `the ${id} pack picked`);
  await app.click('[data-action="close-settings"]');
}

/** The state on screen (after its fallback) and its frames' playback rate (1 with no frames playing). */
const playing = `const el = document.querySelector('${MSC}'), a = el.querySelector('img').getAnimations()[0]; return { state: el.dataset.state, rate: a ? a.playbackRate : 1, frames: !!a };`;
/** Pointer events sent in the page (this window gets real moves only about once a second, too slow to swing it). */
const grabber = `const el = document.querySelector('${MSC}'), r = el.getBoundingClientRect();
  let x = r.left + r.width / 2; const y = r.top + r.height / 2 - 200;
  let y2 = y;
  window.__send = (t, dx = 0, dy = 0) => { x += dx; y2 += dy; el.dispatchEvent(new PointerEvent(t, { pointerId: 7, pointerType: 'mouse', isPrimary: true, button: 0, buttons: t === 'pointerup' ? 0 : 1, clientX: x, clientY: y2, bubbles: true })); };
  window.__shake = async (n, dx) => { for (let i = 0; i < n; i++) { await new Promise((ok) => setTimeout(ok, 16)); window.__send('pointermove', i % 6 < 3 ? dx : -dx); } };
  return 1;`;
/** Every state shown from now on, in order. */
const states = `window.__states = []; const el = document.querySelector('${MSC}'); new MutationObserver(() => { if (window.__states.at(-1) !== el.dataset.state) window.__states.push(el.dataset.state); }).observe(el, { attributes: true, attributeFilter: ['data-state'] }); return 1;`;

flow('held, a pack\'s dangle plays inside the swing and faster with a quick pointer; let go, it falls with it and lands', { settings: { mascot: true } }, async (app) => {
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await app.size(1280, 800);
  await usePack(app, boxPack('swingy', { dangle: { file: 'dangle.png', fps: 8 } }, DANGLE), 'swingy');
  await app.until(`${shown} && document.querySelector('${MSC}').dataset.state === 'idle'`, 'the mascot shown, idle');
  await app.evaluate(leans);
  await app.evaluate(grabber);
  // Grabbed and moved fast left and right: the dangle loop, at up to 2.5× its pace, inside the swing.
  // Lifted 250 px first, so letting go drops it.
  const fast = await app.evaluate(`window.__send('pointerdown'); window.__send('pointermove', 0, -250); await window.__shake(12, 30); return { ...(() => { ${playing} })(), lean: window.__rot, held: document.querySelector('${MSC}').classList.contains('held') };`);
  assert.ok(fast.held && fast.state === 'dangle' && fast.frames && fast.lean > 5, JSON.stringify(fast));
  assert.ok(fast.rate > 2 && fast.rate <= 2.5, `faster with the pointer: ${JSON.stringify(fast)}`);
  // The pointer still: back to its own pace, still dangling.
  await app.until(`const p = (() => { ${playing} })(); return p.state === 'dangle' && p.rate === 1;`, 'the dangle at its own pace with the pointer still');
  // Let go: it falls showing the dangle (the pack has no fall), at its own pace, then lands back in idle.
  const drop = await app.evaluate(`window.__send('pointerup'); ${playing}`);
  assert.deepEqual(drop, { state: 'dangle', rate: 1, frames: true });
  await app.until(`return ${landed}`, 'landed');
  await app.until(`document.querySelector('${MSC}').dataset.state === 'idle'`, 'idle on the floor');
  assert.ok(onFloor(await app.evaluate(FLOOR)));

  // Reduced motion: held, it shows the dangle's first frame, not playing and not swinging.
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await app.until(`!document.querySelector('${MSC} img').getAnimations().length`, 'no frames playing with reduced motion');
  await app.evaluate(leans);
  await app.evaluate(grabber);
  const calm = await app.evaluate(`window.__send('pointerdown'); await window.__shake(12, 30); return { ...(() => { ${playing} })(), lean: window.__rot };`);
  assert.deepEqual(calm, { state: 'dangle', rate: 1, frames: false, lean: 0 });
  await app.evaluate("window.__send('pointerup'); return 1;");
  await app.until(`document.querySelector('${MSC}').dataset.state === 'idle'`, 'idle again, put on the floor');
});

flow('a cheer starts with the pack\'s jump, lifted along its arc, then plays the cheer; not with reduced motion', { settings: { mascot: true, mascotWander: false } }, async (app) => {
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await usePack(app, boxPack('hoppy', { jump: { file: 'jump.png', fps: 12, loop: false, arc: { from: 2, to: 6, height: 24 } } }, JUMP), 'hoppy');
  await app.until(`${shown} && document.querySelector('${MSC}').dataset.state === 'idle'`, 'the mascot shown, idle');
  await app.evaluate(states);
  const jump = await app.evaluate(`dispatchEvent(new Event('oma-mascot-cheer'));
    const v = document.querySelector('${MSC} .msc-view'), a = v.getAnimations()[0];
    const lift = a ? Math.min(...a.effect.getKeyframes().map((k) => parseFloat(String(k.translate).split(' ')[1]) || 0)) : 0;
    return { state: document.querySelector('${MSC}').dataset.state, lift: Math.round(lift * 100) / 100, ms: a ? a.effect.getTiming().duration : 0 };`);
  // 24 frame px at M (85⅓ of 128 px), over the jump's 8 frames at 12 fps.
  assert.deepEqual(jump, { state: 'jump', lift: -16, ms: (8 / 12) * 1000 });
  await app.until("window.__states.includes('cheer') && ['idle', 'walk'].includes(window.__states.at(-1))", 'the cheer after the jump, then idle');
  assert.deepEqual((await app.evaluate('window.__states')).slice(0, 2), ['jump', 'cheer']);
  assert.equal(await app.evaluate(`document.querySelector('${MSC} .msc-view').getAnimations().length`), 0, 'the arc ended with the jump');

  // Reduced motion: no one-shots, so no jump.
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await app.until(`!document.querySelector('${MSC} img').getAnimations().length`, 'no frames playing with reduced motion');
  assert.equal(await app.evaluate(`dispatchEvent(new Event('oma-mascot-cheer')); return document.querySelector('${MSC}').dataset.state;`), 'idle');
});

flow('a pack without the new states dangles and cheers as before; one with a state the app does not know loads with a warning', { settings: { mascot: true } }, async (app) => {
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await app.size(1280, 800);
  await app.until(`${shown} && document.querySelector('${MSC}').dataset.state === 'idle'`, 'the built-in mascot shown, idle');
  // The built-in pack has no dangle or jump: held, idle at its own pace inside the swing; a cheer is just the cheer.
  await app.evaluate(leans);
  await app.evaluate(grabber);
  const held = await app.evaluate(`window.__send('pointerdown'); await window.__shake(12, 30); return { ...(() => { ${playing} })(), lean: window.__rot > 5 };`);
  assert.deepEqual(held, { state: 'idle', rate: 1, frames: true, lean: true });
  await app.evaluate("window.__send('pointerup'); return 1;");
  await app.until(`return ${landed}`, 'landed');
  await app.evaluate(states);
  assert.equal(await app.evaluate(`dispatchEvent(new Event('oma-mascot-cheer')); return document.querySelector('${MSC}').dataset.state;`), 'cheer');

  // A newer pack's state is skipped with a warning; the pack loads and plays.
  await usePack(app, boxPack('newer', { dance: { row: 4, frames: 8, fps: 12 } }), 'newer');
  const issues = await app.evaluate("const l = await window.ide.call('mascot:list'); return l.find((p) => p.id === 'newer').issues.filter((i) => i.file === 'mascot.json');");
  assert.deepEqual(issues, [{ code: 'value', file: 'mascot.json', vars: { field: 'states.dance' }, warn: true }]);
  await app.until(`${shown} && document.querySelector('${MSC}').dataset.state === 'idle'`, 'the newer pack shown');
});
