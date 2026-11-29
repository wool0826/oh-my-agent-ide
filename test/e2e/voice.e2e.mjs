// End-to-end flows: voice input (T-0202, mock-up 2A). Chromium's fake microphone plays a tone and the fake engine
// (src/main/voice/fake.ts) "hears" one more word of its sentence for each 0.3 s of it. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import { flow } from './harness.mjs';

const MIC = ['--use-fake-device-for-media-stream'];
const ON = { settings: { voiceOn: true }, args: MIC };
const SAID = '오마이 에이전트 IDE 저장소 챗.ts에서 플랜 페이스트가 줄바꿈을 잃어';
const MOD = process.platform === 'darwin' ? 4 : 2;
const SHIFT = 8;

/** Ctrl/Cmd+Shift+M down, and up again (as two steps, so a flow can hold it). */
const keyDown = (app) => app.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'KeyM', key: 'M', windowsVirtualKeyCode: 77, modifiers: MOD | SHIFT });
const keyUp = (app) => app.cdp('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyM', key: 'M', windowsVirtualKeyCode: 77, modifiers: MOD | SHIFT });
const press = async (app, code, key, vk) => app.key(code, key, vk);

/** Where the recording row sits in its composer: both gutters, and its dot and ✓ over the + and send buttons. */
const rowFit = (box) => `const f = document.querySelector('#${box}-form').getBoundingClientRect(), r = document.querySelector('#${box}-vrow').getBoundingClientRect();
  const c = (sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return b.left + b.width / 2; };
  const row = document.querySelector('#${box}-vrow');
  return { left: Math.round(r.left - f.left), right: Math.round(f.right - r.right), dot: Math.round(c('#${box}-vrow .vdot') - c('#${box}-att')), ok: Math.round(c('#${box}-vrow .vok') - c('#${box}-send')),
    clipped: [...row.children].filter((el) => !el.hidden && el.getBoundingClientRect().width > 0 && (el.getBoundingClientRect().right > r.right + 0.5 || el.getBoundingClientRect().left < r.left - 0.5)).map((el) => el.className),
    wide: document.documentElement.scrollWidth > innerWidth };`;

flow('voice input is off by default: no mic in the composer, and its key does nothing', { args: MIC }, async (app) => {
  assert.equal(await app.evaluate("document.querySelector('#chat-mic').offsetParent === null"), true);
  await app.evaluate("document.querySelector('#chat-input').focus(); return 1;");
  await keyDown(app);
  await keyUp(app);
  assert.equal(await app.evaluate("document.querySelector('#chat-vrow').hidden"), true);
});

flow('a tap on the voice key records until Enter, with the heard text in the input and the recording row inset as the buttons', ON, async (app) => {
  const mic = await app.evaluate("const m = document.querySelector('#chat-mic'), s = document.querySelector('#chat-send'); return { name: m.getAttribute('aria-label'), text: m.textContent.trim(), key: m.dataset.tipKey, before: m.nextElementSibling === s };");
  assert.deepEqual(mic, { name: 'Voice input', text: '', key: process.platform === 'darwin' ? '⌘⇧M' : 'Ctrl+Shift+M', before: true });
  await app.evaluate("document.querySelector('#chat-input').focus(); return 1;");
  await keyDown(app);
  await keyUp(app);
  await app.until("!document.querySelector('#chat-vrow').hidden && document.querySelector('#chat-form').classList.contains('vrec') && document.querySelector('#chat-mic').classList.contains('rec')", 'the recording row');
  assert.equal(await app.evaluate("document.querySelector('#chat-vrow .vmode').textContent"), 'On until stopped');
  // The words come as the sound does, the last ones grey until they are sure.
  await app.until("document.querySelector('#chat-input').value.startsWith('오마이 에이전트 IDE') && document.querySelector('#chat-vmirror .pend').textContent.length > 0", 'the partial text with a grey end');
  assert.equal(await app.evaluate("document.querySelector('#chat-input').readOnly"), true);
  for (const w of [900, 1280, 1920]) {
    await app.size(w);
    const fit = await app.evaluate(rowFit('chat'));
    assert.equal(fit.left, fit.right, `at ${w}px the row is ${fit.left}px from the left and ${fit.right}px from the right`);
    assert.ok(fit.left >= 6, `at ${w}px the row is ${fit.left}px from the edges`);
    assert.ok(Math.abs(fit.dot) <= 1 && Math.abs(fit.ok) <= 1, `at ${w}px the dot is ${fit.dot}px and ✓ ${fit.ok}px off the + and send`);
    assert.deepEqual(fit.clipped, [], `at ${w}px clipped: ${fit.clipped}`);
    assert.equal(fit.wide, false, `at ${w}px the page scrolls sideways`);
  }
  // Enter puts the whole text in; it is not sent.
  await press(app, 'Enter', 'Enter', 13);
  await app.until(`document.querySelector('#chat-vrow').hidden && document.querySelector('#chat-input').value === ${JSON.stringify(SAID)}`, 'the final text in the input');
  assert.equal(await app.evaluate("!document.querySelector('#chat-input').readOnly && !document.querySelector('#chat-form').classList.contains('vrec')"), true);
  assert.equal((await app.state()).chat.filter((m) => m.role === 'user').length, 0);
});

flow('held, the mic is push to talk: letting go puts the text after what was typed', ON, async (app) => {
  await app.evaluate("const i = document.querySelector('#chat-input'); i.focus(); i.value = 'Look at'; i.setSelectionRange(7, 7); return 1;");
  const at = await app.drag('#chat-mic', 0, { hold: true, ready: "document.querySelector('#chat-input').value.startsWith('Look at 오마이') && document.querySelector('#chat-mic').classList.contains('hold')" });
  assert.equal(await app.evaluate("document.querySelector('#chat-vrow .vmode').textContent"), 'While held');
  await app.release(at);
  await app.until(`document.querySelector('#chat-vrow').hidden && document.querySelector('#chat-input').value === ${JSON.stringify(`Look at ${SAID}`)}`, 'the text after the typed words');
  assert.equal(await app.evaluate("document.activeElement?.id"), 'chat-input');
});

flow('Esc throws a recording away and the text is as it was; ✗ does too', ON, async (app) => {
  await app.evaluate("const i = document.querySelector('#chat-input'); i.focus(); i.value = 'draft'; return 1;");
  await keyDown(app);
  await keyUp(app);
  await app.until("document.querySelector('#chat-input').value.startsWith('draft 오마이')", 'the partial text after the draft');
  await press(app, 'Escape', 'Escape', 27);
  await app.until("document.querySelector('#chat-vrow').hidden && document.querySelector('#chat-input').value === 'draft'", 'the draft back');
  await keyDown(app);
  await keyUp(app);
  await app.until("!document.querySelector('#chat-vrow').hidden", 'a second recording');
  await app.click('#chat-vrow .vx');
  await app.until("document.querySelector('#chat-vrow').hidden && document.querySelector('#chat-input').value === 'draft'", 'the draft back after ✗');
});

flow('a recording that puts nothing in says why over the input: no microphone access, no speech, no model', ON, async (app) => {
  await app.evaluate("await window.ide.call('e2e:voice', { access: 'denied' }); document.querySelector('#chat-input').focus(); return 1;");
  await keyDown(app);
  await keyUp(app);
  await app.until("!document.querySelector('#chat-verr').hidden", 'the access row');
  assert.deepEqual(await app.evaluate("const e = document.querySelector('#chat-verr'); return { text: e.querySelector('span').textContent, act: e.querySelector('[data-v=\"privacy\"]')?.textContent, wide: e.querySelector('[data-v=\"privacy\"]').getBoundingClientRect().width > 60, off: document.querySelector('#chat-mic').classList.contains('off'), row: document.querySelector('#chat-vrow').hidden };"),
    { text: 'No microphone access', act: 'Open settings', wide: true, off: true, row: true });
  await app.click('#chat-verr [data-v="x"]');
  await app.until("document.querySelector('#chat-verr').hidden", 'the row closed');

  await app.evaluate("await window.ide.call('e2e:voice', { access: 'granted', fail: 'nospeech' }); return 1;");
  await keyDown(app);
  await keyUp(app);
  await app.until("!document.querySelector('#chat-vrow').hidden", 'the recording row');
  await app.click('#chat-vrow .vok');
  await app.until("!document.querySelector('#chat-verr').hidden && document.querySelector('#chat-verr').classList.contains('warn')", 'the no-speech row');
  assert.equal(await app.evaluate("document.querySelector('#chat-verr span').textContent"), 'No speech heard');
  assert.equal(await app.evaluate("document.querySelector('#chat-input').value"), '');

  await app.evaluate("await window.ide.call('e2e:voice', { fail: '', notReady: 'model' }); return 1;");
  await keyDown(app);
  await keyUp(app);
  await app.until("document.querySelector('#chat-verr span')?.textContent === 'No voice model'", 'the no-model row');
  assert.equal(await app.evaluate("document.querySelector('#chat-vrow').hidden && !document.querySelector('#chat-input').readOnly"), true);
});

flow("a Worker's composer has its own mic, with the row inset the same", ON, async (app) => {
  await app.say('@fake task - Check the build\n@@fake result Done.');
  await app.until("(document.querySelectorAll('#chat-ins .res').length >= 1)", 'the task done');
  const wid = (await app.state()).workers[0].id;
  await app.click('#side [data-action="done-toggle"]');
  await app.until(`!!document.querySelector('#side [data-action="open-worker"][data-id="${wid}"]')`, 'the Worker in the sidebar');
  await app.click(`#side [data-action="open-worker"][data-id="${wid}"]`);
  await app.until("!!document.querySelector('#ws-form').offsetParent && !!document.querySelector('#ws-mic').offsetParent", "the Worker conversation with its mic");
  await app.evaluate("document.querySelector('#ws-input').focus(); return 1;");
  await keyDown(app);
  await keyUp(app);
  await app.until("!document.querySelector('#ws-vrow').hidden && document.querySelector('#ws-input').value.length > 0", "the recording row in the Worker's composer");
  const fit = await app.evaluate(rowFit('ws'));
  assert.equal(fit.left, fit.right);
  assert.ok(Math.abs(fit.dot) <= 1 && Math.abs(fit.ok) <= 1, `the dot is ${fit.dot}px and ✓ ${fit.ok}px off`);
  assert.deepEqual(fit.clipped, []);
  await app.click('#ws-vrow .vok');
  await app.until(`document.querySelector('#ws-vrow').hidden && document.querySelector('#ws-input').value === ${JSON.stringify(SAID)}`, "the text in the Worker's input");
});

flow('with no voice model the row downloads it: its size, the progress, and then the mic records; a failed download says so', ON, async (app) => {
  await app.evaluate("await window.ide.call('e2e:voice', { notReady: 'model', downloadFail: true }); document.querySelector('#chat-input').focus(); return 1;");
  await keyDown(app);
  await keyUp(app);
  await app.until("document.querySelector('#chat-verr [data-v=\"dl\"]')?.textContent === '0.6 GB'", 'the download button with the size');
  assert.equal(await app.evaluate("document.querySelector('#chat-verr [data-v=\"dl\"]').getAttribute('aria-label')"), 'Download voice model · 0.6 GB');
  await app.click('#chat-verr [data-v="dl"]');
  await app.until("document.querySelector('#chat-verr span')?.textContent === 'Voice model download failed' && !!document.querySelector('#chat-verr [data-v=\"dl\"]')", 'the failed row with a retry');
  await app.evaluate("await window.ide.call('e2e:voice', { downloadFail: false }); return 1;");
  await app.click('#chat-verr [data-v="dl"]');
  await app.until("!!document.querySelector('#chat-verr .vbar') && document.querySelector('#chat-verr .vdl').textContent.endsWith(' / 575 MB')", 'the progress row');
  const fit = await app.evaluate("const f = document.querySelector('#chat-form').getBoundingClientRect(), r = document.querySelector('#chat-verr').getBoundingClientRect(), b = document.querySelector('#chat-verr .vbar').getBoundingClientRect(); return { left: Math.round(r.left - f.left), right: Math.round(f.right - r.right), bar: b.width > 40 };");
  assert.deepEqual(fit, { left: fit.right, right: fit.left, bar: true });
  await app.until("document.querySelector('#chat-verr').hidden && !document.querySelector('#chat-mic').classList.contains('off')", 'the row gone with the model there');
  await keyDown(app);
  await keyUp(app);
  await app.until("!document.querySelector('#chat-vrow').hidden", 'a recording');
  await press(app, 'Escape', 'Escape', 27);
});
