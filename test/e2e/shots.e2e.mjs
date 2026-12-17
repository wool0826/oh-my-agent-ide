// End-to-end flow for a report's screenshots (T-0102): the images a Worker names on FILE: lines show as before/after
// thumbnails on its result card and open at full size over the window. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { flow } from './harness.mjs';

const SHOT = '#ws-thread .bub.wk .shots .shot';
const DLG = '#dlg:not([hidden]) .shot-view';

/**
 * What lies at the window's top bar under an open dialog (T-0147): every toolbar and sidebar-top button's centre and
 * the bar's corners hit the dialog's layer, which cancels the drag regions there (Electron hit-tests those before the
 * page), and the panel starts below the bar, clear of the caption buttons and the traffic lights.
 */
const covered = (layer, panel) => `const bar = document.querySelector('.toolbar').getBoundingClientRect(), w = innerWidth;
  const pts = [[1, 1], [w - 2, 1], [1, bar.bottom - 2], [w - 2, bar.bottom - 2], [w / 2, bar.top + bar.height / 2]];
  for (const el of document.querySelectorAll('.toolbar button, nav button')) {
    const r = el.getBoundingClientRect();
    if (r.width && r.height && r.top < bar.bottom) pts.push([r.left + r.width / 2, r.top + r.height / 2], [r.left + 1, r.top + 1], [r.right - 2, r.top + 1]);
  }
  const region = (el) => { for (let n = el; n; n = n.parentElement) { const v = getComputedStyle(n).getPropertyValue('-webkit-app-region') || getComputedStyle(n).getPropertyValue('app-region'); if (v === 'drag' || v === 'no-drag') return v; } return 'none'; };
  const bad = pts.map(([x, y]) => [Math.round(x), Math.round(y)]).map(([x, y]) => { const el = document.elementFromPoint(x, y); return { x, y, el: el ? el.tagName + '.' + el.className : null, inside: !!el && document.querySelector('${layer}').contains(el), region: el ? region(el) : '' }; }).filter((p) => !p.inside || p.region !== 'no-drag');
  return { bad, panelBelowBar: document.querySelector('${panel}').offsetTop >= bar.bottom };`;

flow('a report\'s screenshots show as before/after thumbnails that open at full size', {}, async (app) => {
  // A real picture of the window as both shots, written where a Worker would leave them, and a note that stays a
  // file link. (A second capture of an unchanged page waits for a frame that never comes.)
  const dir = path.join(app.home, 'shots');
  fs.mkdirSync(dir);
  const before = path.join(dir, 'card-before.png'), after = path.join(dir, 'card-after.png'), note = path.join(dir, 'notes.md');
  const png = Buffer.from((await app.capture()).result.data, 'base64');
  fs.writeFileSync(before, png);
  fs.writeFileSync(after, png);
  fs.writeFileSync(note, 'notes');
  const gone = path.join(dir, 'inbox-after.png');

  // The report names the after shot first; the card still puts the before one ahead of it.
  await app.say(['@fake task - Polish the card', '@@fake result Polished the card.', `@@fake file ${after}`, `@@fake file ${note}`, `@@fake file ${before}`, `@@fake file ${gone}`, '@@fake file shots/rel-after.png'].join('\n'));
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  await app.click('button[data-v="worker"]');
  await app.until("!!document.querySelector('#wk-list .wrow [data-action=\"select-worker\"]')", 'the Worker in the list');
  await app.click('#wk-list .wrow [data-action="select-worker"]');
  await app.until(`document.querySelectorAll('${SHOT}').length === 3`, 'three thumbnails on the result card');
  // Two screens: card with its before next to its after, inbox with only an after (its file is gone).
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#ws-thread .bub.wk .shot-set')].map((s) => [s.querySelector('.shot-row b')?.innerText, [...s.querySelectorAll('.shot-h')].map((h) => h.innerText).join('/')])"), [['card', 'Before/After'], ['inbox', 'After']]);
  assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('#ws-thread .bub.wk .shot-set:first-child .shot')].map((b) => b.getAttribute('aria-label'))`), ['Before · card, card-before.png', 'After · card, card-after.png']);
  // Images are thumbnails, not file links; the note still is one, and so is an image named by a relative path.
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#ws-thread .bub.wk .rep-l a')].map((a) => a.innerText.trim())"), ['notes.md', 'rel-after.png']);
  await app.until(`[...document.querySelectorAll('${SHOT}:not(.broken) img')].filter((i) => i.complete && i.naturalWidth > 0).length === 2`, 'both pictures loaded from disk');
  // A file that is not there keeps its label, without a broken picture.
  await app.until(`document.querySelectorAll('${SHOT}.broken').length === 1 && document.querySelector('${SHOT}.broken').dataset.path.endsWith('inbox-after.png')`, 'the missing file marked');

  // A click opens the picture at full size, with the report's other shots a step away.
  const AFTER = `${SHOT}[data-path$="card-after.png"]`;
  await app.evaluate(`document.querySelector('${AFTER}').focus()`);
  await app.click(AFTER);
  await app.until(`!!document.querySelector('${DLG}') && document.querySelector('${DLG} .shot-img img').complete`, 'the after shot opened');
  const full = await app.evaluate(`const i = document.querySelector('${DLG} .shot-img img'); return { title: document.querySelector('#shot-t').textContent, w: i.naturalWidth, src: decodeURIComponent(i.src), pressed: [...document.querySelectorAll('${DLG} :is([aria-pressed="true"], [aria-checked="true"])')].map((b) => b.textContent || b.getAttribute('aria-label')) };`);
  // The width a PNG file gives in its header.
  const width = fs.readFileSync(after).readUInt32BE(16);
  assert.equal(full.title, 'After · card');
  // The switch of its version, and its place in the strip of the report's shots.
  assert.deepEqual(full.pressed, ['After', 'After · card']);
  assert.equal(full.w, width);
  assert.ok(full.src.endsWith(after), full.src);
  // Over the window and fitted inside it: nothing of the picture is cut off.
  const fit = await app.evaluate(`const b = document.querySelector('${DLG} .shot-img').getBoundingClientRect(), r = document.querySelector('${DLG} .shot-img img').getBoundingClientRect(); return { fixed: getComputedStyle(document.querySelector('${DLG}')).position, inside: r.width > 0 && r.left >= b.left - 1 && r.right <= b.right + 1 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1 };`);
  assert.deepEqual(fit, { fixed: 'fixed', inside: true });
  assert.deepEqual(await app.evaluate(covered('#dlg', '#dlg .dlg')), { bad: [], panelBelowBar: true });

  await app.key('ArrowLeft', 'ArrowLeft', 37);
  await app.until("document.querySelector('#shot-t')?.textContent === 'Before · card'", 'the before shot by the left arrow');
  await app.click(`${DLG} [data-action="shot-pick"][data-i="1"]`);
  await app.until("document.querySelector('#shot-t')?.textContent === 'After · card'", 'the after shot from the strip');
  await app.click(`${DLG} [data-action="shot-axis"][data-axis="role"][data-v="before"]`);
  await app.until("document.querySelector('#shot-t')?.textContent === 'Before · card'", 'the before shot from its switch');
  await app.click(`${DLG} [data-action="shot-axis"][data-axis="role"][data-v="after"]`);
  await app.until("document.querySelector('#shot-t')?.textContent === 'After · card'", 'the after shot again');

  // Escape closes it and gives the focus back to the thumbnail it was opened from.
  await app.evaluate(`document.querySelector('${DLG} [data-action="shot-close"].ubtn').focus()`);
  await app.key('Escape', 'Escape', 27);
  await app.until("document.querySelector('#dlg').hidden", 'the picture closed');
  await app.until(`document.activeElement?.matches('${SHOT}') && document.activeElement.dataset.path.endsWith('card-after.png')`, 'the focus back on the thumbnail');

  // A click at a toolbar button's centre behind the open picture lands on the backdrop: it closes the picture, and the
  // button's own action (the command palette) does not run. (CDP input skips the drag regions; `covered` checks those.)
  await app.click(AFTER);
  await app.until(`!!document.querySelector('${DLG}')`, 'the picture open again');
  const at = await app.evaluate("const r = document.querySelector('#cmdk-btn').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };");
  await app.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
  await app.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...at, button: 'left', buttons: 1, clickCount: 1 });
  await app.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at, button: 'left', buttons: 0, clickCount: 1 });
  await app.until("document.querySelector('#dlg').hidden", 'the picture closed by the backdrop');
  assert.equal(await app.evaluate("return document.querySelector('#cmdk').hidden;"), true, 'the command palette stays closed');

  // The command palette covers the bar the same way.
  await app.click('#cmdk-btn');
  await app.until("!document.querySelector('#cmdk').hidden && !!document.querySelector('#cmdk .cmdk')", 'the command palette open');
  assert.deepEqual(await app.evaluate(covered('#cmdk', '#cmdk .cmdk')), { bad: [], panelBelowBar: true });
  await app.key('Escape', 'Escape', 27);
  await app.until("document.querySelector('#cmdk').hidden", 'the command palette closed');
});

const CARD = '#chat-thread .attach[data-task]';
/** The file names the thumbnails under `root` show, in order. */
const shown = (root) => `[...document.querySelectorAll('${root} .shot[data-path]')].map((b) => b.dataset.path.split(/[\\\\/]/).pop())`;

flow('a result card shows one before/after pair of its screenshots, with switches for width and theme (T-0138)', { repos: ['demo'] }, async (app) => {
  // The 8 shots a UI task leaves (before/after × wide/narrow × dark/light), a report and a log beside them, and a PR.
  const dir = path.join(app.home, 'T-0136');
  fs.mkdirSync(dir);
  const png = Buffer.from((await app.capture()).result.data, 'base64');
  const shots = ['before', 'after'].flatMap((r) => ['wide', 'narrow'].flatMap((w) => ['dark', 'light'].map((t) => path.join(dir, `${r}-inbox-${w}-${t}.png`))));
  for (const f of shots) fs.writeFileSync(f, png);
  const report = path.join(dir, 'report.md'), log = path.join(dir, 'preflight-run-with-a-rather-long-name-2026-11-26.log');
  fs.writeFileSync(report, 'report');
  fs.writeFileSync(log, 'log');
  const url = 'https://github.com/o/demo/pull/7';
  await app.say(['@fake task demo Restyle the inbox', '@@fake write a.txt a', '@@fake commit Restyle', `@@fake pr ${url}`, '@@fake result Restyled the inbox.', ...[...shots, report, log].map((f) => `@@fake file ${f}`)].join('\n'));
  await app.until(`document.querySelectorAll('${CARD} .shot').length === 2`, 'one pair on the result card');

  // One pair, wide and light first; the other six behind the switches, counted.
  assert.deepEqual(await app.evaluate(shown(CARD)), ['before-inbox-wide-light.png', 'after-inbox-wide-light.png']);
  assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('${CARD} .shot-h')].map((h) => h.innerText)`), ['Before', 'After']);
  assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('${CARD} .shot-row .seg')].map((g) => g.getAttribute('aria-label') + ':' + [...g.querySelectorAll('button')].map((b) => b.innerText + (b.getAttribute('aria-checked') === 'true' ? '*' : '')).join('|'))`), ['Width:Wide*|Narrow', 'Theme:Light*|Dark']);
  assert.deepEqual(await app.evaluate(`const n = document.querySelector('${CARD} .shot-n'); return [n.innerText.trim(), n.dataset.tip];`), ['8', '8 images']);
  // The two thumbnails side by side, each half of the row.
  assert.equal(await app.evaluate(`const [a, b] = [...document.querySelectorAll('${CARD} .shot')].map((x) => x.getBoundingClientRect()); return Math.abs(a.top - b.top) < 1 && Math.abs(a.width - b.width) < 1 && a.width > 150;`), true);

  // The switches show the narrow, then the dark pair, and keep the focus.
  await app.click(`${CARD} [data-action="shot-axis"][data-v="narrow"]`);
  await app.until(`${shown(CARD)}.join() === 'before-inbox-narrow-light.png,after-inbox-narrow-light.png'`, 'the narrow pair');
  await app.click(`${CARD} [data-action="shot-axis"][data-v="dark"]`);
  await app.until(`${shown(CARD)}.join() === 'before-inbox-narrow-dark.png,after-inbox-narrow-dark.png'`, 'the narrow dark pair');
  assert.equal(await app.evaluate('document.activeElement?.dataset.v'), 'dark');

  // Opened, the picture takes the focus; B goes to neither the thumbnail behind nor the card under the pointer (T-0318 #3).
  await app.hover(`${CARD} .shot`);
  await app.evaluate(`document.querySelector('${CARD} .shot').focus(); return 1;`);
  // With nothing over it, B on the focused thumbnail marks the card, and again takes the mark off.
  await app.key('KeyB', 'b', 66);
  await app.until(`document.querySelector('${CARD} [data-action="mark"]').getAttribute('aria-pressed') === 'true'`, 'B marks the card');
  await app.key('KeyB', 'b', 66);
  await app.until(`document.querySelector('${CARD} [data-action="mark"]').getAttribute('aria-pressed') === 'false'`, 'B takes the mark off');
  await app.click(`${CARD} .shot`);
  await app.until(`!!document.querySelector('${DLG}') && document.querySelector('${DLG}').contains(document.activeElement)`, 'the focus inside the opened picture');
  await app.key('KeyB', 'b', 66);
  await app.key('Escape', 'Escape', 27);
  await app.until("document.querySelector('#dlg').hidden", 'the picture closed');
  assert.equal(await app.evaluate(`document.querySelector('${CARD} [data-action="mark"]').getAttribute('aria-pressed')`), 'false', 'no bookmark from behind the picture');
  await app.key('KeyB', 'b', 66);
  await app.until(`document.querySelector('${CARD} [data-action="mark"]').getAttribute('aria-pressed') === 'true'`, 'B marks the card once the picture is closed');
  await app.key('KeyB', 'b', 66);
  await app.until(`document.querySelector('${CARD} [data-action="mark"]').getAttribute('aria-pressed') === 'false'`, 'the mark off again');

  // The other files are one-line chips; the action row has the PR chip, icon-only buttons and the cost.
  // The long name is cut by the chip's room in its middle (T-0238): its start ends in an ellipsis, its end shows whole.
  assert.deepEqual(await app.evaluate(`return [...document.querySelectorAll('${CARD} .rfiles .fchip')].map((c) => { const h = c.querySelector('.nh'), t = c.querySelector('.nt'); return [c.querySelector('.fn').textContent, c.getBoundingClientRect().height, h.scrollWidth > h.clientWidth, !!t && t.scrollWidth === t.clientWidth && t.getBoundingClientRect().right <= c.querySelector('.fn').getBoundingClientRect().right + 0.5]; })`), [['report.md', 24, false, false], ['preflight-run-with-a-rather-long-name-2026-11-26.log', 24, true, true]]);
  // A chip with no remove button keeps the same room on both sides of its name (T-0142).
  const room = await app.evaluate(`return [...document.querySelectorAll('${CARD} .rfiles .fchip')].map((c) => {
    const s = getComputedStyle(c), r = c.getBoundingClientRect(), fn = c.querySelector('.fn').getBoundingClientRect();
    return [s.paddingLeft, s.paddingRight, Math.round(r.right - fn.right)];
  });`);
  room.forEach(([l, r, gap], i) => {
    assert.equal(r, l, `chip ${i} has ${l} on the left and ${r} on the right`);
    assert.ok(gap >= parseFloat(l), `chip ${i}'s name ends ${gap}px from its edge`);
  });
  const wid = (await app.state()).tasks.find((x) => x.title === 'Restyle the inbox').workerId;
  assert.deepEqual(await app.evaluate(`const c = document.querySelector('${CARD}'); return [c.querySelector('.rsec-prs .prchip').innerText.replace(/\\s+/g, ' ').trim(), [...c.querySelectorAll('.rsec-foot button')].map((b) => [b.innerText.trim(), b.getAttribute('aria-label')])];`), ['#7 Open', [['', `Open ${wid} conversation`], ['', 'Reply'], ['', 'Bookmark']]]);
  // All five zones, in order: the files and the PRs each under a label with how many.
  assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('${CARD} > .rsec')].map((z) => z.className.replace('rsec rsec-', '') + (z.querySelector(':scope > .zl') ? ':' + z.querySelector(':scope > .zl').innerText : ''))`), ['head', 'body', 'files:Files 10', 'prs:PRs 1', 'foot']);
  // No file is a bare link any more.
  assert.equal(await app.evaluate(`document.querySelectorAll('${CARD} :is(.rsec-links, .rsec-foot) [data-action="open-file"]').length`), 0);

  // A thumbnail opens the shot with the same switches, and a strip of all eight, pair by pair: each before right
  // ahead of its after, the light pairs ahead of the dark ones.
  await app.click(`${CARD} .shot[data-path$="after-inbox-narrow-dark.png"]`);
  await app.until(`!!document.querySelector('${DLG}')`, 'the shot opened');
  assert.equal(await app.evaluate("document.querySelector('#shot-t').textContent"), 'After · inbox · Narrow · Dark');
  assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('${DLG} .shot-segs .seg')].map((g) => g.getAttribute('aria-label'))`), ['Version', 'Width', 'Theme']);
  const pairs = ['Light', 'Dark'].flatMap((th) => ['Wide', 'Narrow'].flatMap((w) => ['Before', 'After'].map((r) => `${r} · inbox · ${w} · ${th}`)));
  assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('${DLG} .shot-strip button')].map((b) => b.getAttribute('aria-label'))`), pairs);
  await app.click(`${DLG} [data-action="shot-axis"][data-v="before"]`);
  await app.until("document.querySelector('#shot-t')?.textContent === 'Before · inbox · Narrow · Dark'", 'the before shot');
  await app.click(`${DLG} [data-action="shot-axis"][data-v="wide"]`);
  await app.until("document.querySelector('#shot-t')?.textContent === 'Before · inbox · Wide · Dark'", 'the wide shot');
  assert.equal(await app.evaluate(`document.querySelector('${DLG} .shot-strip [aria-pressed="true"]').dataset.i`), '4');
  await app.key('Escape', 'Escape', 27);
  await app.until("document.querySelector('#dlg').hidden", 'the shot closed');

  // The inbox row and the Worker's summary draw the same parts.
  await app.until("document.querySelectorAll('#chat-ins .res .shot').length === 2", 'the pair on the inbox row');
  assert.deepEqual(await app.evaluate(shown('#chat-ins .res')), ['before-inbox-wide-light.png', 'after-inbox-wide-light.png']);
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#chat-ins .res')].map((r) => [r.querySelectorAll('.rfiles .fchip').length, !!r.querySelector('.rsec-prs .prchip'), r.querySelectorAll('.shot-row .seg').length])"), [[2, true, 2]]);
  await app.click('button[data-v="worker"]');
  await app.until(`!!document.querySelector('#wk-list [data-action="select-worker"]')`, 'the Worker in the list');
  await app.click('#wk-list [data-action="select-worker"]');
  await app.until("!!document.querySelector('#ws-tab-summary')", 'the Summary tab');
  await app.click('#ws-tab-summary');
  await app.until("document.querySelectorAll('#ws-sum .sum-task .shot').length === 2", 'the pair on the summary');
  assert.deepEqual(await app.evaluate(shown('#ws-sum .sum-task')), ['before-inbox-wide-light.png', 'after-inbox-wide-light.png']);
  assert.deepEqual(await app.evaluate("const c = document.querySelector('#ws-sum .sum-task'); return [c.querySelectorAll('.rfiles .fchip').length, !!c.querySelector('.rsec-prs .prchip'), c.querySelectorAll('.shot-row .seg').length];"), [2, true, 2]);
});

flow('a result card puts every shot in two equal columns: pairs side by side, the others on rows of their own (T-0187)', {}, async (app) => {
  // The shots T-0181 reported: three pairs, a narrow shot of one of their screens, and two screens with one shot each.
  const dir = path.join(app.home, 'T-0181');
  fs.mkdirSync(dir);
  const png = Buffer.from((await app.capture()).result.data, 'base64');
  const names = ['worker-head-dark-before', 'worker-head-dark-after', 'export-head-dark-before', 'export-head-dark-after', 'publish-dark',
    'changes-dark-before', 'changes-dark-after', 'changes-split-light', 'changes-narrow-dark'];
  for (const n of names) fs.writeFileSync(path.join(dir, `${n}.png`), png);
  await app.say(['@fake task - Ship the C items', '@@fake result Shipped.', ...names.map((n) => `@@fake file ${path.join(dir, `${n}.png`)}`)].join('\n'));
  await app.until(`document.querySelectorAll('${CARD} .shot').length === 9`, 'all nine shots on the result card');
  for (const w of [1400, 900]) {
    await app.size(w, 860);
    await app.until(`return (() => { const ws = [...document.querySelectorAll('${CARD} .shot')].map((x) => Math.round(x.getBoundingClientRect().width)); return ws.length === 9 && ws.every((x) => x === ws[0]); })()`, `nine tiles of one size at ${w}px`);
    const sets = await app.evaluate(`return [...document.querySelectorAll('${CARD} .shot-set')].map((s) => {
      const grid = s.querySelector('.shot-grid').getBoundingClientRect();
      return [s.querySelector('.shot-row b')?.innerText, [...s.querySelectorAll('.shot-col')].map((c) => {
        const r = c.querySelector('.shot').getBoundingClientRect();
        return [c.querySelector('.shot-h')?.innerText, Math.round(r.left - grid.left), Math.round(r.top - grid.top), Math.round(r.width), Math.round(r.height)];
      })];
    })`);
    // Every tile the same size, in the left or the right half; a shot without a partner starts a row of its own.
    const [[, [[, , top, tw, th], [, R]]]] = sets, next = sets[2][1][2][2];
    assert.ok(tw > 100 && R > tw && next >= top + th, `tiles ${tw}×${th}, the right column at ${R}, the second row at ${next}`);
    const at = (h, x, y) => [h, x, y, tw, th];
    assert.deepEqual(sets, [
      ['worker head', [at('Before', 0, top), at('After', R, top)]],
      ['export head', [at('Before', 0, top), at('After', R, top)]],
      ['changes', [at('Before', 0, top), at('After', R, top), at('Narrow · Dark', 0, next)]],
      ['publish', [at('Dark', 0, top)]],
      ['changes split', [at('Light', 0, top)]],
    ], `at ${w}px`);
  }
  // The opened view still steps through them set by set, each before right ahead of its after.
  await app.click(`${CARD} .shot[data-path$="changes-narrow-dark.png"]`);
  await app.until(`!!document.querySelector('${DLG}')`, 'the shot opened');
  assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('${DLG} .shot-strip button')].map((b) => b.getAttribute('aria-label'))`), [
    'Before · worker head · Dark', 'After · worker head · Dark', 'Before · export head · Dark', 'After · export head · Dark',
    'Before · changes · Dark', 'After · changes · Dark', 'changes · Narrow · Dark', 'publish · Dark', 'changes split · Light']);
  assert.equal(await app.evaluate("document.querySelector('#shot-t').textContent"), 'changes · Narrow · Dark');
});

flow('the images a user attaches get previews that open in the same view as a report\'s shots (T-0152)', {}, async (app) => {
  const dir = path.join(app.home, 'mine');
  fs.mkdirSync(dir);
  // A 1×1 picture: a capture of a hidden window can wait for a frame that never comes.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
  // A screenshot saved with an upper-case extension, and a note beside it.
  const upper = path.join(dir, 'Screenshot 2026-11-26 at 15.42.17 (2).PNG'), note = path.join(dir, 'notes.txt');
  fs.writeFileSync(upper, png);
  fs.writeFileSync(note, 'note');

  // A screenshot pasted into the composer is saved and attached: its chip shows it in place of the file icon.
  await app.evaluate(`const b = Uint8Array.from(atob('${png.toString('base64')}'), (c) => c.charCodeAt(0)), dt = new DataTransfer();
    dt.items.add(new File([b], 'image.png', { type: 'image/png' }));
    document.querySelector('#chat-input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    return 1;`);
  const THUMB = '#chat-files .fchip .fthumb';
  await app.until(`[...document.querySelectorAll('${THUMB} img')].some((i) => i.complete && i.naturalWidth > 0)`, 'the pasted picture on its chip');
  const chip = await app.evaluate(`const c = document.querySelector('#chat-files .fchip'), r = c.getBoundingClientRect(); return { h: r.height, icon: !!c.querySelector('svg.sym'), name: c.querySelector('.fn').textContent, path: c.querySelector('.fthumb').dataset.path, remove: !!c.querySelector('[data-action="unattach"]') };`);
  assert.equal(chip.h, 24);
  assert.equal(chip.icon, false);
  assert.equal(chip.remove, true);
  assert.match(chip.name, /^pasted-.*\.png$/);
  assert.ok(fs.existsSync(chip.path), chip.path);

  // Its preview opens it at full size.
  await app.click(THUMB);
  await app.until(`!!document.querySelector('${DLG} .shot-img img')?.complete`, 'the pasted picture opened');
  assert.ok((await app.evaluate(`decodeURIComponent(document.querySelector('${DLG} .shot-img img').src)`)).endsWith(chip.path));
  await app.key('Escape', 'Escape', 27);
  await app.until("document.querySelector('#dlg').hidden", 'the picture closed');

  // Sent, the images are thumbnails in the message and the note stays a chip; a thumbnail opens with the other image.
  await app.evaluate(`await window.ide.call('chat:send', 'Two screens', ${JSON.stringify([upper, chip.path, note])}); return 1;`);
  const ME = '#chat-thread .bub.me';
  await app.until(`[...document.querySelectorAll('${ME} .shots .shot img')].filter((i) => i.complete && i.naturalWidth > 0).length === 2`, 'both pictures in the message');
  assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('${ME} .sent-files .fchip .fn')].map((f) => f.textContent)`), ['notes.txt']);
  await app.click(`${ME} .shot[data-path$=".PNG"]`);
  await app.until(`!!document.querySelector('${DLG} .shot-img img')?.complete`, 'the sent picture opened');
  assert.ok((await app.evaluate(`decodeURIComponent(document.querySelector('${DLG} .shot-img img').src)`)).endsWith(upper));
  assert.equal(await app.evaluate(`document.querySelectorAll('${DLG} .shot-strip button').length`), 2);
  await app.key('Escape', 'Escape', 27);
  await app.until("document.querySelector('#dlg').hidden", 'the picture closed again');
});

flow('an opened screenshot zooms with the wheel, a pinch, the keys, the buttons and a double click, and pans when zoomed (T-0201)', {}, async (app) => {
  // A picture of the window: larger than the view, so it opens shrunk to fit.
  const dir = path.join(app.home, 'zoom');
  fs.mkdirSync(dir);
  const png = Buffer.from((await app.capture()).result.data, 'base64');
  const one = path.join(dir, 'board-before.png'), two = path.join(dir, 'board-after.png');
  fs.writeFileSync(one, png);
  fs.writeFileSync(two, png);
  await app.evaluate(`await window.ide.call('chat:send', 'Zoom', ${JSON.stringify([one, two])}); return 1;`);
  const ME = '#chat-thread .bub.me .shots .shot';
  await app.until(`[...document.querySelectorAll('${ME} img')].filter((i) => i.complete && i.naturalWidth > 0).length === 2`, 'both pictures in the message');
  await app.click(`${ME}[data-path$="board-before.png"]`);
  const IMG = `${DLG} .shot-img.z img`;
  const state = `return window.__zoom()`;
  const define = `window.__zoom = () => { const i = document.querySelector('${IMG}'), p = i.parentElement, r = i.getBoundingClientRect(), b = p.getBoundingClientRect();
    return { pct: document.querySelector('${DLG} .shot-pct').textContent, w: r.width, left: r.left - b.left, top: r.top - b.top, boxW: p.clientWidth, boxH: p.clientHeight, h: r.height, pan: p.classList.contains('pan'),
      out: document.querySelector('${DLG} [data-action="shot-zoom"][data-d="-1"]').disabled, scrollY: document.scrollingElement.scrollTop }; }; return 1;`;
  await app.evaluate(define);
  // Measured once the view has finished opening (it grows in).
  await app.until(`!!document.querySelector('${IMG}') && !document.querySelector('#dlg').getAnimations({ subtree: true }).length`, 'the picture opened and fitted');
  const fit = await app.evaluate(state);
  // Fitted: whole and centred, below 100%, nothing to zoom out to.
  assert.ok(fit.w <= fit.boxW + 0.5 && fit.h <= fit.boxH + 0.5, JSON.stringify(fit));
  assert.ok(Math.abs(fit.left * 2 + fit.w - fit.boxW) < 1 && Math.abs(fit.top * 2 + fit.h - fit.boxH) < 1, JSON.stringify(fit));
  assert.match(fit.pct, /^\d+%$/);
  assert.ok(parseInt(fit.pct) < 100 && fit.out && !fit.pan, JSON.stringify(fit));

  // + zooms in, - out again, 0 back to fit.
  await app.key('Equal', '+', 187, 8);
  await app.until(`window.__zoom().w > ${fit.w + 1}`, 'the + key zoomed in');
  await app.key('Minus', '-', 189);
  await app.until(`window.__zoom().pct === '${fit.pct}'`, 'the - key zoomed back out');
  // The buttons do the same.
  await app.click(`${DLG} [data-action="shot-zoom"][data-d="1"]`);
  await app.until(`window.__zoom().w > ${fit.w + 1}`, 'the zoom-in button');
  // The zoom-out button disabled by its own press keeps the focus in the view.
  await app.evaluate(`const b = document.querySelector('${DLG} [data-action="shot-zoom"][data-d="-1"]'); b.focus(); b.click(); return 1;`);
  await app.until(`window.__zoom().pct === '${fit.pct}' && document.querySelector('${DLG}').contains(document.activeElement)`, 'fitted, with the focus still in the view');
  await app.key('Equal', '+', 187, 8);
  await app.until(`window.__zoom().w > ${fit.w + 1}`, 'zoomed in again');
  await app.key('Digit0', '0', 48);
  await app.until(`window.__zoom().pct === '${fit.pct}'`, 'the 0 key fitted it');

  // A double click shows it at 100%, with the point under the pointer kept, and can be dragged; again, fitted.
  await app.evaluate(`const p = document.querySelector('${DLG} .shot-img'), b = p.getBoundingClientRect(); p.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 })); return 1;`);
  await app.until(`window.__zoom().pct === '100%'`, 'a double click zoomed to 100%');
  const z = await app.evaluate(state);
  assert.ok(z.pan && z.left < 0, JSON.stringify(z));
  await app.drag(`${DLG} .shot-img`, 120, { dy: 0 });
  // It moves right, up to the left edge (an image only a little wider than the view has less room to go).
  await app.until(`window.__zoom().left >= ${Math.min(0, z.left + 60) - 0.5} && window.__zoom().left > ${z.left + 1}`, `the drag panned it from ${z.left}`);
  assert.ok((await app.evaluate(state)).left <= 0.5, 'no gap at the left edge');
  await app.evaluate(`const p = document.querySelector('${DLG} .shot-img'); p.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 10, clientY: 10 })); return 1;`);
  await app.until(`window.__zoom().pct === '${fit.pct}'`, 'a second double click fitted it');

  // The wheel zooms at the pointer, a pinch (ctrl + wheel) too, and neither scrolls or zooms the page behind.
  const ratio = await app.evaluate('return window.devicePixelRatio');
  const mid = await app.evaluate(`const b = document.querySelector('${DLG} .shot-img').getBoundingClientRect(); return { x: Math.round(b.left + b.width / 3), y: Math.round(b.top + b.height / 3) };`);
  await app.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: mid.x, y: mid.y, deltaX: 0, deltaY: -240 });
  await app.until(`window.__zoom().w > ${fit.w + 1}`, 'the wheel zoomed in');
  const wheeled = await app.evaluate(state);
  await app.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: mid.x, y: mid.y, deltaX: 0, deltaY: -20, modifiers: 2 });
  await app.until(`window.__zoom().w > ${wheeled.w + 1}`, 'a pinch zoomed in further');
  assert.equal(await app.evaluate('return window.devicePixelRatio'), ratio, 'the page itself not zoomed');
  assert.equal((await app.evaluate(state)).scrollY, 0);

  // The next image opens fitted again; the order and Escape still hold.
  await app.key('ArrowRight', 'ArrowRight', 39);
  await app.until(`decodeURIComponent(document.querySelector('${DLG} .shot-img img').src).endsWith('board-after.png') && window.__zoom().pct === '${fit.pct}'`, 'the next picture, fitted');
  await app.key('Escape', 'Escape', 27);
  await app.until("document.querySelector('#dlg').hidden", 'the picture closed');
});
