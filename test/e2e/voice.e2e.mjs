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

flow('a recording ends at its limit in a window that draws no frames, with the text put in', ON, async (app) => {
  await app.evaluate("document.querySelector('#chat-input').focus(); return 1;");
  await keyDown(app);
  await keyUp(app);
  await app.until("document.querySelector('#chat-input').value.startsWith('오마이')", 'words heard');
  // A hidden window gets no frames; then six minutes pass on the page's clock.
  await app.evaluate('window.requestAnimationFrame = () => 0; const was = performance.now.bind(performance); performance.now = () => was() + 6 * 60000; return 1;');
  await app.until(`document.querySelector('#chat-vrow').hidden && !document.querySelector('#chat-input').readOnly && document.querySelector('#chat-input').value.startsWith('오마이')`, 'the recording over and its text in the input', 20_000);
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
  await app.click('#side [data-action="open-today"]');
  await app.until(`!!document.querySelector('#today-main .tref[data-worker="${wid}"]')`, 'the task in the Today view');
  await app.click(`#today-main .tref[data-worker="${wid}"]`);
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

const FIXED = 'oh-my-agent-ide 저장소 chat.ts에서 planPaste가 줄바꿈을 잃어';
const value = (box = 'chat') => `document.querySelector('#${box}-input').value`;
const marks = (box = 'chat') => `[...document.querySelectorAll('#${box}-vmirror .fx')].map((s) => s.textContent)`;
/** Records one sentence with a tap, and Enter puts it in: the correction pass starts from there. */
const dictate = async (app) => {
  await app.evaluate("document.querySelector('#chat-input').focus(); return 1;");
  await keyDown(app);
  await keyUp(app);
  await app.until("!document.querySelector('#chat-vrow').hidden && document.querySelector('#chat-input').value.length > 0", 'the recording row with text');
  await press(app, 'Enter', 'Enter', 13);
};

flow('after Enter the names Whisper got wrong are fixed: underlined, each back from its card, all back with Ctrl+Z', ON, async (app) => {
  await app.evaluate(`await window.ide.call('e2e:voice', { fix: ${JSON.stringify(FIXED)}, fixMs: 800 }); return 1;`);
  await dictate(app);
  // The heard text is in at once, shimmering while the pass runs.
  await app.until(`document.querySelector('#chat-vrow').classList.contains('vfix') && !!document.querySelector('#chat-vmirror .shim') && ${value()} === ${JSON.stringify(SAID)}`, 'the correcting row over the heard text');
  assert.deepEqual(await app.evaluate("const r = document.querySelector('#chat-vrow'); return { label: r.querySelector('.vmode').textContent, skip: r.querySelector('[data-v=\"fx-x\"]').getAttribute('aria-label'), spin: !!r.querySelector('.vspark.spin'), ro: document.querySelector('#chat-input').readOnly };"),
    { label: 'Correcting', skip: 'Skip correction', spin: true, ro: false });
  await app.until(`${value()} === ${JSON.stringify(FIXED)} && document.querySelectorAll('#chat-vmirror .fx').length === 3`, 'the fixed text with three marks');
  assert.deepEqual(await app.evaluate(`return ${marks()};`), ['oh-my-agent-ide', 'chat.ts', 'planPaste']);
  assert.deepEqual(await app.evaluate("const r = document.querySelector('#chat-vrow'); return { label: r.querySelector('.vmode').textContent, all: r.querySelector('[data-v=\"fx-undo\"]').getAttribute('aria-label') };"),
    { label: '3 fixed', all: 'Revert all' });
  for (const w of [900, 1280]) {
    await app.size(w);
    const fit = await app.evaluate("const f = document.querySelector('#chat-form').getBoundingClientRect(), r = document.querySelector('#chat-vrow').getBoundingClientRect(), b = document.querySelector('#chat-vrow [data-v=\"fx-undo\"]').getBoundingClientRect(), s = document.querySelector('#chat-send').getBoundingClientRect(); return { left: Math.round(r.left - f.left), right: Math.round(f.right - r.right), btn: Math.round(b.left + b.width / 2 - s.left - s.width / 2), wide: document.documentElement.scrollWidth > innerWidth };");
    assert.equal(fit.left, fit.right, `at ${w}px the row is ${fit.left}px from the left and ${fit.right}px from the right`);
    assert.ok(Math.abs(fit.btn) <= 1, `at ${w}px the revert button is ${fit.btn}px off the send button`);
    assert.equal(fit.wide, false, `at ${w}px the page scrolls sideways`);
  }
  // The card over a fixed word: what was heard, what it is now, and a button that puts the heard word back.
  const at = await app.evaluate("const r = document.querySelector('#chat-vmirror .fx[data-i=\"1\"]').getClientRects()[0]; return { x: r.left + r.width / 2, y: r.top + r.height / 2 };");
  await app.hover(at);
  await app.until("!!document.querySelector('.vpop')", 'the card over chat.ts');
  const pop = await app.evaluate("const p = document.querySelector('.vpop'), r = p.getBoundingClientRect(); return { from: p.querySelector('s').textContent, to: p.querySelector('b').textContent, back: p.querySelector('[data-v=\"fx-one\"]').getAttribute('aria-label'), inside: r.left >= 8 && r.right <= innerWidth - 8 && r.top >= 0 };");
  assert.deepEqual(pop, { from: '챗.ts', to: 'chat.ts', back: 'Revert', inside: true });
  await app.click('.vpop [data-v="fx-one"]');
  await app.until(`${value()} === 'oh-my-agent-ide 저장소 챗.ts에서 planPaste가 줄바꿈을 잃어' && document.querySelectorAll('#chat-vmirror .fx').length === 2 && !document.querySelector('.vpop')`, 'chat.ts back as heard');
  assert.equal(await app.evaluate("document.querySelector('#chat-vrow .vmode').textContent"), '2 fixed');
  await app.evaluate("document.querySelector('#chat-input').focus(); return 1;");
  await app.key('KeyZ', 'z', 90, MOD);
  await app.until(`${value()} === ${JSON.stringify(SAID)} && document.querySelector('#chat-vrow').hidden && document.querySelector('#chat-vmirror').hidden`, 'all of it back as heard');
});

flow('a pass ends when the text changes meanwhile or Esc skips it, and typing into a fixed name drops its mark', ON, async (app) => {
  await app.evaluate(`await window.ide.call('e2e:voice', { fix: ${JSON.stringify(FIXED)}, fixMs: 1500 }); return 1;`);
  await dictate(app);
  await app.until("!!document.querySelector('#chat-vmirror .shim')", 'the pass under way');
  await app.cdp('Input.insertText', { text: '!' });
  await app.until(`document.querySelector('#chat-vrow').hidden && ${value()} === ${JSON.stringify(`${SAID}!`)}`, 'the pass dropped by typing');

  await app.evaluate("const i = document.querySelector('#chat-input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  await dictate(app);
  await app.until("!!document.querySelector('#chat-vmirror .shim')", 'a second pass under way');
  await press(app, 'Escape', 'Escape', 27);
  await app.until(`document.querySelector('#chat-vrow').hidden && ${value()} === ${JSON.stringify(SAID)}`, 'the pass skipped with Esc');

  await app.evaluate("await window.ide.call('e2e:voice', { fixMs: 100 }); const i = document.querySelector('#chat-input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  await dictate(app);
  await app.until(`${value()} === ${JSON.stringify(FIXED)} && document.querySelectorAll('#chat-vmirror .fx').length === 3`, 'a third pass with its marks');
  const end = FIXED.indexOf('chat.ts') + 'chat.ts'.length;
  await app.evaluate(`const i = document.querySelector('#chat-input'); i.focus(); i.setSelectionRange(${end}, ${end}); return 1;`);
  await app.cdp('Input.insertText', { text: 'x' });
  await app.until(`${value()}.includes('chat.tsx') && JSON.stringify(${marks()}) === '["oh-my-agent-ide","planPaste"]'`, 'the chat.ts mark gone, the others kept');
  assert.equal(await app.evaluate("document.querySelector('#chat-vrow .vmode').textContent"), '2 fixed');
});

flow('Settings opened mid-recording puts the draft back, and Esc meant for another control leaves the correction pass running (T-0323)', ON, async (app) => {
  // The recording goes with the composer off screen; the heard words go with it, the draft stays.
  await app.evaluate("const i = document.querySelector('#chat-input'); i.focus(); i.value = 'draft'; return 1;");
  await keyDown(app);
  await keyUp(app);
  await app.until("document.querySelector('#chat-input').value.startsWith('draft 오마이')", 'the partial text after the draft');
  await app.click('[data-action="open-settings"]');
  await app.until("document.querySelector('#chat-vrow').hidden && document.querySelector('#chat-input').value === 'draft'", 'the draft back once Settings is open');
  await press(app, 'Escape', 'Escape', 27);
  await app.until("!document.querySelector('#chat-input').readOnly && document.querySelector('#chat-input').value === 'draft'", 'the draft as it was after Settings');
  // Esc with the focus outside the composer is not the pass's: the pass goes on to its fixed text.
  await app.evaluate(`await window.ide.call('e2e:voice', { fix: ${JSON.stringify(FIXED)}, fixMs: 1500 }); const i = document.querySelector('#chat-input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  await dictate(app);
  await app.until("!!document.querySelector('#chat-vmirror .shim')", 'the pass under way');
  await app.evaluate("document.querySelector('[data-action=\"open-settings\"]').focus(); return 1;");
  await press(app, 'Escape', 'Escape', 27);
  await app.until(`${value()} === ${JSON.stringify(FIXED)} && document.querySelectorAll('#chat-vmirror .fx').length === 3`, 'the pass not skipped: its fixed text');
});

flow('Settings › Voice turns voice input on, sets how the key works, and keeps the words the user adds', { args: MIC }, async (app) => {
  const saved = (k, v) => `return JSON.stringify((await window.ide.call('state')).settings.${k}) === ${JSON.stringify(JSON.stringify(v))};`;
  await app.click('[data-action="open-settings"]');
  await app.click('.snav-i[data-id="voice"]');
  await app.until("!document.querySelector('.pane[data-pane=\"voice\"]').hidden && !!document.querySelector('#set-vmodel .vok-tag')", 'the voice pane with the model ready');
  assert.equal(await app.evaluate("document.querySelector('#set-vkey').textContent"), process.platform === 'darwin' ? '⌘⇧M' : 'Ctrl+Shift+M');
  await app.click('#set-von');
  await app.until(saved('voiceOn', true), 'voice input on');
  await app.click('[data-segc="set-vmode"][data-v="ptt"]');
  await app.until(saved('voiceMode', 'ptt'), 'push to talk saved');
  await app.click('[data-segc="set-vlang"][data-v="en"]');
  await app.until(saved('voiceLang', 'en'), 'English saved');
  await app.click('#set-vfix');
  await app.until(saved('voiceCorrect', false), 'correction off');
  // Words: Enter adds (a comma splits), × takes one off, Backspace in the empty field the last.
  await app.evaluate("document.querySelector('#set-vterm').focus(); return 1;");
  await app.cdp('Input.insertText', { text: 'planPaste, oh-my-agent-ide' });
  // An Enter of the input method (key code 229) only ends the syllable: nothing is added yet (T-0638).
  await press(app, 'Enter', 'Enter', 229);
  assert.equal(await app.evaluate("document.querySelector('#set-vterm').value"), 'planPaste, oh-my-agent-ide');
  assert.equal(await app.evaluate("document.querySelectorAll('#set-vmine .vterm').length"), 0);
  await press(app, 'Enter', 'Enter', 13);
  await app.until(saved('voiceTerms', ['planPaste', 'oh-my-agent-ide']), 'two words saved');
  await app.until("document.querySelectorAll('#set-vmine .vterm').length === 2 && document.querySelector('#set-vterm').value === ''", 'two chips');
  await app.click('#set-vmine [data-w="planPaste"]');
  await app.until(saved('voiceTerms', ['oh-my-agent-ide']), 'one word removed');
  await app.evaluate("document.querySelector('#set-vterm').focus(); return 1;");
  await press(app, 'Backspace', 'Backspace', 8);
  await app.until(saved('voiceTerms', []), 'the last word removed');
  await app.until("!document.querySelector('#set-vmine .vterm')", 'no chips');
  assert.equal(await app.evaluate("document.documentElement.scrollWidth > innerWidth"), false);
  await app.click('[data-action="close-settings"]');
  await app.until("!!document.querySelector('#chat-mic').offsetParent", 'the mic in the composer');
});

flow('Settings › Voice picks the system\'s dictation: its key and settings show, Whisper\'s rows go, and the mic and the key only focus the input', ON, async (app) => {
  const saved = (k, v) => `return JSON.stringify((await window.ide.call('state')).settings.${k}) === ${JSON.stringify(JSON.stringify(v))};`;
  const mac = process.platform === 'darwin';
  const osKey = mac ? 'Fn Fn' : 'Win+H';
  const shown = "[...document.querySelectorAll('.pane[data-pane=\"voice\"] .srow')].filter((r) => r.offsetParent).map((r) => r.querySelector('.lbl').textContent)";
  await app.click('[data-action="open-settings"]');
  await app.click('.snav-i[data-id="voice"]');
  await app.until("!!document.querySelector('#set-vmodel .vok-tag')", 'the voice pane with the model ready');
  assert.deepEqual(await app.evaluate(shown), ['Voice input', 'Method', 'Shortcut', 'Press', 'Language', 'Speech model', 'Engine', 'Fix names with Claude', 'My words']);
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('[data-segc=\"set-vby\"]')].map((b) => b.textContent.trim())"), ['Built-in Whisper', 'OS dictation']);

  await app.click('[data-segc="set-vby"][data-v="os"]');
  await app.until(saved('voiceBy', 'os'), 'the system\'s dictation saved');
  assert.deepEqual(await app.evaluate(shown), ['Voice input', 'Method', 'Shortcut', 'Language']);
  assert.equal(await app.evaluate("document.querySelector('#set-vkey').textContent"), osKey);
  assert.equal(await app.evaluate("document.querySelector('#set-voslang').textContent"), 'System');
  assert.equal(await app.evaluate("[...document.querySelectorAll('.pane[data-pane=\"voice\"] .scap')].filter((c) => c.offsetParent).length"), 0);
  assert.deepEqual(await app.evaluate("const b = document.querySelector('[data-action=\"voice-os-settings\"]'); return { label: b.getAttribute('aria-label'), tip: b.dataset.tip, text: b.textContent.trim(), icon: !!b.querySelector('svg') };"),
    { label: 'System settings', tip: 'System settings', text: '', icon: true });
  await app.click('[data-action="voice-os-settings"]');
  await app.until(`return (await window.ide.call('e2e:opened')).some(([c, u]) => c === 'open:external' && u.startsWith('${mac ? 'x-apple.systempreferences:' : 'ms-settings:'}'));`, 'the system\'s settings opened');
  assert.equal(await app.evaluate("document.documentElement.scrollWidth > innerWidth"), false);
  // The other settings of the pane keep their values (their rows are hidden, not gone).
  assert.deepEqual(await app.evaluate("const s = (await window.ide.call('state')).settings; return [s.voiceOn, s.voiceMode, s.voiceLang, s.voiceCorrect];"), [true, 'both', 'ko', true]);
  await app.click('[data-action="close-settings"]');

  // The composer: the mic names the system's dictation and its key, and neither it nor the app's key records.
  await app.until(`document.querySelector('#chat-mic').dataset.tipKey === '${osKey}'`, 'the mic with the system\'s key');
  assert.deepEqual(await app.evaluate("const m = document.querySelector('#chat-mic'); return [!!m.offsetParent, m.getAttribute('aria-label'), m.dataset.tip];"), [true, 'OS dictation', 'OS dictation']);
  await app.evaluate("document.activeElement?.blur(); return 1;");
  await app.drag('#chat-mic', 1);
  await app.until("document.activeElement?.id === 'chat-input'", 'the input focused by the mic');
  assert.equal(await app.evaluate("document.querySelector('#chat-vrow').hidden && document.querySelector('#chat-verr').hidden"), true);
  await app.evaluate("document.activeElement?.blur(); return 1;");
  await keyDown(app);
  await keyUp(app);
  await app.until("document.activeElement?.id === 'chat-input'", 'the input focused by the key');
  assert.equal(await app.evaluate("document.querySelector('#chat-vrow').hidden"), true);

  // Back to Whisper: its rows and its key again, and the key records.
  await app.click('[data-action="open-settings"]');
  await app.click('.snav-i[data-id="voice"]');
  await app.click('[data-segc="set-vby"][data-v="whisper"]');
  await app.until(saved('voiceBy', 'whisper'), 'Whisper saved');
  assert.equal(await app.evaluate(`${shown}.length`), 9);
  assert.equal(await app.evaluate("document.querySelector('#set-vkey').textContent"), mac ? '⌘⇧M' : 'Ctrl+Shift+M');
  await app.click('[data-action="close-settings"]');
  await app.evaluate("document.querySelector('#chat-input').focus(); return 1;");
  await keyDown(app);
  await keyUp(app);
  await app.until("!document.querySelector('#chat-vrow').hidden", 'a recording with Whisper');
  await press(app, 'Escape', 'Escape', 27);
  await app.until("document.querySelector('#chat-vrow').hidden", 'the recording thrown away');
});

flow('with the model there but no engine, the mic says so and Settings › Voice names why; ↻ looks again until it is ready', ON, async (app) => {
  await app.evaluate("await window.ide.call('e2e:voice', { engine: 'bin' }); document.querySelector('#chat-input').focus(); return 1;");
  await keyDown(app);
  await keyUp(app);
  await app.until("document.querySelector('#chat-verr span')?.textContent === 'Voice engine not available'", 'the no-engine row');
  assert.equal(await app.evaluate("document.querySelector('#chat-vrow').hidden && document.querySelector('#chat-mic').classList.contains('off')"), true);
  await app.click('#chat-verr [data-v="x"]');

  await app.click('[data-action="open-settings"]');
  await app.click('.snav-i[data-id="voice"]');
  await app.until("!!document.querySelector('#set-vmodel .vok-tag') && document.querySelector('#set-vbin .sval.bad')?.textContent === 'Engine missing'", 'the model ready and the engine missing');
  assert.deepEqual(await app.evaluate("const b = document.querySelector('#set-vbin [data-action=\"voice-check\"]'); return { label: b.getAttribute('aria-label'), tip: b.dataset.tip, text: b.textContent.trim(), icon: !!b.querySelector('svg') };"),
    { label: 'Check again', tip: 'Check again', text: '', icon: true });

  // A DLL that will not load shows the code Windows ended it with.
  await app.evaluate("await window.ide.call('e2e:voice', { engine: 'dll' }); return 1;");
  await app.click('#set-vbin [data-action="voice-check"]');
  await app.until("document.querySelector('#set-vbin .sval.bad')?.textContent === 'DLL missing · 0xC0000135'", 'the DLL fault with its code');

  await app.evaluate("await window.ide.call('e2e:voice', { engine: '' }); return 1;");
  await app.click('#set-vbin [data-action="voice-check"]');
  await app.until("!!document.querySelector('#set-vbin .vok-tag') && document.querySelector('#set-vbin .sval').textContent === 'whisper.cpp v1.9.6' && !document.querySelector('#set-vbin [data-action=\"voice-check\"]')", 'the engine ready with its version');
  assert.equal(await app.evaluate("document.documentElement.scrollWidth > innerWidth"), false);
  await app.click('[data-action="close-settings"]');

  await app.evaluate("document.querySelector('#chat-input').focus(); return 1;");
  await keyDown(app);
  await keyUp(app);
  await app.until("!document.querySelector('#chat-vrow').hidden", 'a recording once the engine is there');
  await press(app, 'Escape', 'Escape', 27);
});
