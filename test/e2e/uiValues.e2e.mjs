// End-to-end flows: Settings › UI values (T-0760): the editor with its example, apply, restart, reset and the recovery key.
// Each flow starts the built app on its own empty profile with fake agents and a stand-in for gh. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import { flow } from './harness.mjs';

const FRAME = "const f = document.querySelector('#uv iframe'), d = f.contentDocument, w = f.contentWindow;";
const cssVar = (name) => `getComputedStyle(document.documentElement).getPropertyValue('${name}').trim()`;
const inExample = (name) => `(() => { ${FRAME} return w.getComputedStyle(d.documentElement).getPropertyValue('${name}').trim(); })()`;
const stored = "(await window.ide.call('state')).settings";

async function openEditor(app) {
  await app.click('[data-action="open-settings"]');
  await app.until("!!document.querySelector('.uv-entry [data-uv=\"open\"]') || (document.querySelector('[data-action=\"set-tab\"][data-id=\"display\"], .snav [data-tab=\"display\"]')?.click(), false)", 'the row in Settings › Display');
  await app.click('.uv-entry [data-uv="open"]');
  await app.until(`return (() => { ${FRAME} return !!d?.querySelector('#chat-thread .bub') && !document.getAnimations().some((a) => a.effect?.target?.contains(f)); })()`, 'the example is drawn, the editor in its place');
}
/** Types a value as the keyboard does: the whole text, in place of the old one. */
const type = (app, id, text) => app.evaluate(`const f = document.getElementById('uv-${id}'); f.focus(); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
const press = (app, action, v) => app.click(`#uv [data-uv="${action}"]${v ? `[data-v="${v}"]` : ''}`);

flow('a UI value is changed in the example first, applied to the app, kept over a restart and reset', { own: true }, async (app) => {
  await openEditor(app);
  assert.equal(await app.evaluate(`return ${inExample('--read-max')}`), '720px');

  // An edit reaches the example only.
  await type(app, 'chatMax', '1000');
  await app.until(`return ${inExample('--read-max')} === '1000px'`, 'the edit in the example');
  assert.equal(await app.evaluate(cssVar('--read-max')), '720px');

  // Before and after swap in place: same frame, same scroll position.
  const place = `(() => { ${FRAME} const r = f.getBoundingClientRect(); return [r.x, r.y, r.width, r.height, d.querySelector('#chat-thread').scrollTop]; })()`;
  await app.evaluate(`${FRAME} d.querySelector('#chat-thread').scrollTop = 120; return 1;`);
  const was = await app.evaluate(`return ${place}`);
  await press(app, 'side', 'before');
  await app.until(`return ${inExample('--read-max')} === '720px'`, 'the example before the edit');
  await press(app, 'side', 'after');
  await app.until(`return ${inExample('--read-max')} === '1000px'`, 'the example after the edit');
  assert.deepEqual(await app.evaluate(`return ${place}`), was);

  // Out of range: marked, and neither shown nor counted.
  await type(app, 'chatMax', '5000');
  assert.deepEqual(await app.evaluate("const r = document.querySelector('.uv-row[data-id=\"chatMax\"]'); return [r.querySelector('.step').classList.contains('bad'), r.querySelector('.uv-err').textContent];"), [true, '480–1600']);
  assert.equal(await app.evaluate(`return ${inExample('--read-max')}`), '1000px');
  // The window of a flow is in the background, where leaving a field fires no event of its own.
  await app.evaluate("document.activeElement.dispatchEvent(new Event('focusout', { bubbles: true })); return 1;");
  assert.equal(await app.evaluate("document.getElementById('uv-chatMax').value"), '1000');

  await press(app, 'apply');
  await app.until("!document.getElementById('uv')", 'the editor closes');
  await app.until(`${cssVar('--read-max')} === '1000px'`, 'the value in the app');
  assert.deepEqual(await app.evaluate(`return ${stored}.uiValues;`), { chatMax: 1000 });

  const quick = await app.openQuick();
  assert.equal(await quick.evaluate(cssVar('--read-max')), '1000px');

  await app.restart();
  await app.until(`${cssVar('--read-max')} === '1000px'`, 'the value after a restart');

  await openEditor(app);
  await app.click('.uv-row[data-id="chatMax"] [data-uv="undo"]');
  await press(app, 'apply');
  await app.until(`${cssVar('--read-max')} === '720px'`, 'the default again');
  assert.deepEqual(await app.evaluate(`return ${stored}.uiValues;`), {});
});

flow('cancel drops the edits, and search and the changed filter list only what they name', {}, async (app) => {
  await openEditor(app);
  await type(app, 'chatShare', '60');
  assert.equal(await app.evaluate("document.querySelector('.uv-row[data-id=\"chatShare\"]').classList.contains('ch')"), true);
  await press(app, 'only');
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('.uv-row')].map((r) => r.dataset.id);"), ['chatShare']);
  await press(app, 'cancel');
  assert.equal(await app.evaluate("document.querySelector('#uv [data-uv=\"apply\"]').disabled"), true);
  await app.until(`return ${inExample('--read-share')} === '78%'`, 'the example without the edit');
  await app.evaluate("const q = document.getElementById('uv-q'); q.focus(); q.value = '--card-max'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('.uv-row')].map((r) => r.dataset.id);"), ['cardMax']);
  // Escape ends the search, then the editor, and Settings stays.
  await app.key('Escape', 'Escape', 27);
  assert.equal(await app.evaluate("document.getElementById('uv-q').value"), '');
  await app.key('Escape', 'Escape', 27);
  await app.until("!document.getElementById('uv')", 'the editor closes');
  assert.equal(await app.evaluate("document.getElementById('sheet').hidden"), false);
});

flow('a press in the example does nothing', {}, async (app) => {
  await openEditor(app);
  const before = await app.evaluate("return JSON.stringify((await window.ide.call('state')).chat.length);");
  assert.equal(await app.evaluate(`${FRAME} const html = d.querySelector('#chat-thread').innerHTML; const act = [...d.querySelectorAll('button')]; act.forEach((b) => b.click()); return [act.length > 5, d.querySelector('#chat-thread').innerHTML === html, w.ide !== window.ide].join();`), 'true,true,true');
  assert.equal(await app.evaluate("return JSON.stringify((await window.ide.call('state')).chat.length);"), before);
});

flow('a colour that hides the text goes back by itself unless it is kept', {}, async (app) => {
  await openEditor(app);
  await press(app, 'tab', 'color');
  await type(app, 'text', 'zzz');
  assert.equal(await app.evaluate("document.querySelector('.uv-row[data-id=\"text\"] .te-hex').classList.contains('bad')"), true);
  const text = await app.evaluate(cssVar('--text-primary'));
  await type(app, 'text', '#202024');
  await app.until("!!document.querySelector('.uv-row[data-id=\"text\"] .uv-warn')", 'the low contrast is marked');
  await press(app, 'apply');
  await app.until(`${cssVar('--text-primary')} !== ${JSON.stringify(text)}`, 'the colour in the app');
  // One more change over it does not keep it, and the open editor goes back with the app.
  const reopen = async () => { await app.until("!document.getElementById('uv')", 'the editor closes'); await app.click('.uv-entry [data-uv="open"]'); };
  await reopen();
  await type(app, 'chatMax', '1000');
  await press(app, 'apply');
  await app.until(`${cssVar('--read-max')} === '1000px'`, 'the second change in the app');
  await reopen();
  assert.equal(await app.evaluate("document.querySelectorAll('.uv-row.ch').length > 0"), true);
  await app.until(`${cssVar('--text-primary')} === ${JSON.stringify(text)}`, 'the colour goes back by itself', 30_000);
  assert.equal(await app.evaluate(cssVar('--read-max')), '720px');
  assert.deepEqual(await app.evaluate("return [document.querySelectorAll('.uv-row.ch').length, document.querySelector('#uv [data-uv=\"apply\"]').disabled];"), [0, true]);
});

flow('Ctrl+Alt+0 puts every value back and keeps the saved themes, and the change can be undone', { settings: { uiValues: { chatMax: 900, font: 18, gone: 3, row: 9999 } } }, async (app) => {
  await app.until(`${cssVar('--read-max')} === '900px'`, 'the stored value');
  await openEditor(app);
  await press(app, 'tab', 'color');
  await type(app, 'accent', '#c2410c');
  await press(app, 'apply');
  await app.until("!document.getElementById('uv')", 'the editor closes');
  const customs = await app.evaluate(`return ${stored}.customThemes.length;`);
  assert.equal(customs, 1);

  await app.evaluate("await window.ide.call('e2e:key', '0', ['control', 'alt']); return 1;");
  await app.until(`${cssVar('--read-max')} === '720px'`, 'the defaults');
  const s = await app.evaluate(`return ${stored};`);
  assert.deepEqual([s.uiValues, s.customThemes.length, s.themeDark], [{}, customs, 'dark']);
  await app.evaluate("[...document.querySelectorAll('.toast button')].find((b) => b.textContent.trim() === 'Undo').click(); return 1;");
  await app.until(`${cssVar('--read-max')} === '900px'`, 'the values before the reset');
});

// Each row with all it can hold at once: the change dot, the reset button and a badge or a warning (T-0873).
const FULL_ROWS = `[...document.querySelectorAll('.uv-row')].map((r) => {
  const lim = r.querySelector('.uv-lim'), was = lim.innerHTML, ch = r.classList.contains('ch'), h = r.offsetHeight;
  r.classList.add('ch');
  lim.innerHTML = r.querySelector('.step') ? '<span class="pill" data-tone="warning">Actual 1602</span>' : '<span class="uv-warn"><svg></svg>12.5</span><button type="button" class="btn btn-icon"></button>';
  const row = r.getBoundingClientRect(), field = r.querySelector('.step, .te-hex').getBoundingClientRect(), undo = r.querySelector('.uv-undo').getBoundingClientRect();
  const texts = [...r.querySelectorAll('.lbl, .uv-lim > *')].map((x) => x.getBoundingClientRect());
  const out = { id: r.dataset.id, gap: Math.round(row.right - field.right), clear: texts.every((x) => x.right <= undo.left + 1 && x.left >= row.left) && undo.right <= field.left, grew: r.offsetHeight - h };
  lim.innerHTML = was;
  r.classList.toggle('ch', ch);
  return out;
})`;

for (const language of ['en', 'ko']) flow(`the field of every row stays inside it and in line, with a badge, the dot and the reset button shown (${language})`, { settings: { language } }, async (app) => {
  await app.size(900, 700);
  await openEditor(app);
  // In the app's font and in a wider one, as on a Mac.
  for (const font of ['#uv { font-family: Verdana, "DejaVu Sans"; letter-spacing: .02em; }', '']) {
    await app.evaluate(`const s = document.getElementById('wide') ?? document.head.appendChild(Object.assign(document.createElement('style'), { id: 'wide' })); s.textContent = ${JSON.stringify(font)}; return 1;`);
    for (const tab of ['width', 'size', 'text', 'color']) {
      await press(app, 'tab', tab);
      const rows = await app.evaluate(`return ${FULL_ROWS}`);
      assert.ok(rows.length > 1, tab);
      assert.deepEqual(rows.filter((r) => r.gap !== 12 || !r.clear), [], `${tab}${font && ', wide font'}`);
      if (!font) assert.deepEqual(rows.filter((r) => r.grew), [], `${tab}: a row grows`);
    }
  }

  const place = "(() => { const r = document.querySelector('.uv-row[data-id=\"chatMax\"]'); return [r, ...r.querySelectorAll('.lbl, .step, .slider')].map((x) => { const b = x.getBoundingClientRect(); return [x.className.split(' ')[0], b.x, b.y, b.width, b.height].join(' '); }); })()";
  const badge = "(() => { const p = document.querySelector('.uv-row[data-id=\"chatMax\"] .uv-lim .pill'); return !!p && getComputedStyle(p).visibility === 'visible'; })()";
  await press(app, 'tab', 'width');
  // The badge comes and goes with the value, and nothing in the row moves.
  await type(app, 'chatMax', '1600');
  await app.until(`return ${badge}`, 'the badge with the width that is reached');
  const shown = await app.evaluate(`return ${place}`);
  for (const n of ['1000', '990', '480']) {
    await type(app, 'chatMax', n);
    if (n === '480') await app.until(`return !${badge}`, 'no badge for a width that is reached');
    assert.deepEqual(await app.evaluate(`return ${place}`), shown, n);
  }
});
