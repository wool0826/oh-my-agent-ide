// End-to-end flows: the user's own words on a decision card (T-0682): beside an option, alone, kept, and as they are sent.
// Each flow starts the built app on its own empty profile with fake agents and a stand-in for gh. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { flow, waitFor } from './harness.mjs';

const DEC = '#chat-tray .dec';
const F = `${DEC} .reply:not([hidden]) textarea`;
const opt = (val) => `${DEC} [data-action="answer"][data-val="${val}"]`;
const pick = (val) => `${DEC} [data-action="dec-pick"][data-val="${val}"]`;
const at = (n) => `document.querySelector('${DEC} .dq-steps [aria-selected="true"]')?.dataset.v === 'go:${n}'`;
const last = async (app) => (await app.state()).decisions.at(-1);
const kept = (app, js, what) => app.until(`const d = (await window.ide.call('state')).decisions.at(-1); return ${js};`, what);
const gone = (app) => app.until(`!document.querySelector('${DEC}')`, 'the card answered');
const type = async (app, text) => {
  await app.evaluate(`document.querySelector('${F}').focus(); return 1;`);
  await app.cdp('Input.insertText', { text });
};
const enter = (app) => app.key('Enter', 'Enter', 13);
const heard = (app, re, what) => app.until(`return (await window.ide.call('state')).chat.some((m) => m.kind === 'dispatcher' && ${re}.test(m.text));`, what);

flow('a card with one question has its field open: a press alone answers at once, words alone answer, and both go together', {}, async (app) => {
  // Buttons only, as before.
  await app.say('@fake ask Merge it? | *Now | Later');
  await app.until(`!!document.querySelector('${F}')`, 'the field, open from the start');
  assert.deepEqual(await app.evaluate(`const f = document.querySelector('${F}'); return [f.placeholder, f.getAttribute('aria-label'), document.querySelectorAll('${DEC} [data-fold="reply"]').length];`), ['Your opinion', 'Your opinion', 0]);
  await app.press(opt('Now'));
  await gone(app);
  let d = await last(app);
  assert.deepEqual([d.answer, d.say], ['Now', undefined]);

  // Words alone. A line of them makes the fake Dispatcher repeat what it was sent.
  await app.say('@fake ask Tag it? | Yes | No');
  await app.until(`!!document.querySelector('${opt('Yes')}')`, 'the second card');
  await type(app, 'Neither, wait a week\n@fake echo :');
  await app.click(`${DEC} [data-action="answer-custom"]`);
  await gone(app);
  await heard(app, "/Question: Tag it\\?\\n(.*\\n)*The user's own words: Neither, wait a week/", 'the words, marked as the user\'s');
  await heard(app, '/Answer: \\(no option picked\\)/', 'no option picked');

  // Both: with words in the field a press only marks the option, and Enter sends the two.
  await app.say('@fake ask Ship it? | *Yes | No');
  await app.until(`!!document.querySelector('${opt('Yes')}')`, 'the third card');
  await type(app, 'but only after lunch\n@fake echo :');
  await app.press(opt('Yes'));
  await app.until(`document.querySelector('${opt('Yes')}')?.getAttribute('aria-pressed') === 'true' && document.activeElement === document.querySelector('${F}')`, 'the option marked, the focus back in the words');
  d = await last(app);
  assert.deepEqual([d.status, d.pick, d.say], ['pending', 'Yes', 'but only after lunch\n@fake echo :']);
  await enter(app);
  await gone(app);
  d = await last(app);
  assert.equal(d.answer, 'Yes');
  await heard(app, "/Question: Ship it\\?\\nAnswer: Yes\\n(.*\\n)*The user's own words: but only after lunch/", 'the option as written, then the words');
});

/** The tray over the composer stands still: it grows up as a card comes, and what is measured before moves on its own. */
const STILL = "!document.querySelector('.dtray:has(.dec)')?.getAnimations().length";
/**
 * A press with a state push that changes the card (`change`, an act of decision:step) between the button going down and
 * up. The button must be the same element at the same place (its middle: a pressed one shrinks around it) until the mouse is let go, on it or at `off`.
 */
async function pressOver(app, selector, change, off) {
  // A tray that still grows up is waited for, as `press` does, and a card just shown, which takes no answer yet (T-0629).
  await app.until(`const el = document.querySelector('${selector}'); el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(); const was = window.__at; window.__at = [r.x, r.y].join(); return was === window.__at && !el.closest('[data-fresh]') && !el.closest('.dtray')?.getAnimations().length && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));`, 'the button still, not covered and taking answers');
  await app.hover(selector);
  const spot = () => app.evaluate(`const b = document.querySelector('${selector}'); const r = b.getBoundingClientRect(); window.__btn ??= b; return { x: r.left + r.width / 2, y: r.top + r.height / 2, same: b === window.__btn };`);
  await app.evaluate('window.__btn = null; return 1;');
  const was = await spot();
  const [x, y] = [Math.round(was.x), Math.round(was.y)];
  await app.evaluate("window.__down = null; document.addEventListener('pointerdown', (e) => { window.__down = e.target; }, { capture: true, once: true }); return 1;");
  await app.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await app.until('window.__btn.contains(window.__down)', 'the press on the button');
  // The window draws a push as it gets it; this listener comes after the window's own.
  await app.evaluate(`await window.ide.call('decision:step', '${(await last(app)).id}', ${JSON.stringify(change)}); window.__pushed = false; window.ide.onState(() => { window.__pushed = true; }); return 1;`);
  await app.until('window.__pushed', 'the push during the press');
  const now = await spot();
  assert.ok(now.same && Math.abs(now.x - was.x) < 0.5 && Math.abs(now.y - was.y) < 0.5, `the button neither moved nor was replaced under the pointer: ${JSON.stringify([was, now])}`);
  if (off) await app.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...off, button: 'left', buttons: 1 });
  await app.release(off ?? { x, y });
}

flow('a card with one question: the first press on an option answers after its field was opened and left empty, also over a redraw (T-0850)', {}, async (app) => {
  await app.say('@fake ask Merge it? | Now | Later');
  await app.until(`!!document.querySelector('${F}')`, 'the card');
  await app.press(F);
  await app.until(`document.activeElement === document.querySelector('${F}')`, 'the focus in the field');
  await app.press(opt('Now'));
  await gone(app);
  let d = await last(app);
  assert.deepEqual([d.answer, d.say], ['Now', undefined]);

  await app.say('@fake ask Tag it? | Yes | No');
  await app.until(`!!document.querySelector('${opt('Yes')}')`, 'the second card');
  await app.press(F);
  // Let go beside the button: nothing is answered, and the card shows what came during the press.
  await pressOver(app, opt('Yes'), { act: 'mark', label: 'No' }, { x: 3, y: 3 });
  await app.until(`document.querySelector('${opt('No')}')?.getAttribute('aria-pressed') === 'true'`, 'the card drawn after the press');
  await app.press(F);
  await pressOver(app, opt('Yes'), { act: 'mark', label: null });
  await gone(app);
  d = await last(app);
  assert.deepEqual([d.answer, d.say], ['Yes', undefined]);
});

flow('a card with several questions: with the field open and empty the first press on every button works, and words stay (T-0850)', {}, async (app) => {
  await app.say('@fake asks Audit || L3 Gap | A | *B || L4 Text | X | Y || L5 Tone | P | Q || L6 Icon | M | N');
  await app.until(at(0), 'the first question');
  const part = (v) => `${DEC} .dq-foot [data-action="dec-part"][data-v="${v}"]`;
  await app.press(F);
  await app.press(pick('A'));
  await app.until(at(1), 'an option goes on at once');
  await app.press(F);
  await app.press(part('next'));
  await app.until(at(2), 'the arrow too');
  await app.press(F);
  await app.press(part('back'));
  await app.until(at(1), 'and back');
  await app.press(F);
  await app.press(`${DEC} .dq-steps [data-v="go:2"]`);
  await app.until(at(2), 'a tab');
  await app.press(F);
  await pressOver(app, pick('Q'), { act: 'pick', q: 2, label: 'P', stay: true });
  await app.until(at(3), 'an option over a redraw');
  // With words the first press of an option marks it and the first press of the arrow goes on; both stay.
  await type(app, 'not too big');
  await app.press(pick('N'));
  await app.until(`${at(3)} && document.querySelector('${pick('N')}').getAttribute('aria-pressed') === 'true'`, 'the option marked');
  await app.press(part('next'));
  await app.until(at(4), 'the summary');
  // The summary's note, opened and left empty.
  await app.press(`${DEC} [data-fold="reply"]`);
  await app.until(`document.activeElement === document.querySelector('${F}')`, 'the note');
  await app.press(`${DEC} [data-action="dec-send"]`);
  await gone(app);
  const d = await last(app);
  assert.deepEqual(d.parts.map((p) => [p.answer ?? null, p.say ?? '']), [['A', ''], [null, ''], ['Q', ''], ['N', 'not too big']]);
});

flow('a marked option pressed again is off, and one left without words is sent by Enter alone', {}, async (app) => {
  await app.say('@fake ask Merge it? | Now | Later');
  await app.until(`!!document.querySelector('${F}')`, 'the card');
  await type(app, 'x');
  await app.press(opt('Now'));
  const marked = (v) => `document.querySelector('${opt('Now')}')?.getAttribute('aria-pressed') === ${v}`;
  await app.until(`${marked("'true'")} && document.activeElement === document.querySelector('${F}')`, 'the option marked, the focus in the field');
  await app.press(opt('Now'));
  await app.until(marked('null'), 'the mark off again');
  await app.press(opt('Later'));
  await kept(app, "d.pick === 'Later'", 'the other option marked');
  await app.key('Backspace', 'Backspace', 8);
  await app.until(`document.querySelector('${F}').value === ''`, 'the words gone');
  await enter(app);
  await gone(app);
  const d = await last(app);
  assert.deepEqual([d.answer, d.say], ['Later', undefined]);
});

flow('Korean being composed is neither sent by Enter nor cut by a draw, and typing does not move the card', {}, async (app) => {
  await app.say('@fake ask Merge it? | Now | Later');
  await app.until(`!!document.querySelector('${F}') && ${STILL}`, 'the card, at rest');
  await app.evaluate(`window.ends = 0; document.addEventListener('compositionend', () => window.ends++, true); document.querySelector('${F}').focus(); window.__top = document.querySelector('${DEC}').getBoundingClientRect().top; window.__f = document.querySelector('${F}'); return 1;`);
  await app.cdp('Input.imeSetComposition', { text: '하', selectionStart: 1, selectionEnd: 1 });
  await app.key('Enter', 'Enter', 229);
  // The draft is saved and the inbox gets another card while the syllable is open.
  await kept(app, "d.say === '하'", 'the draft kept in main');
  await app.say('@fake task - Something else\n@@fake result Done.');
  await app.until("return (await window.ide.call('state')).tasks.some((t) => t.title === 'Something else' && t.status === 'done')", 'something new in the window');
  assert.equal(await app.evaluate('return window.ends;'), 0, 'still composing');
  await app.cdp('Input.imeSetComposition', { text: '한', selectionStart: 1, selectionEnd: 1 });
  await app.cdp('Input.insertText', { text: '한' });
  await app.cdp('Input.insertText', { text: '글로' });
  await kept(app, "d.say === '한글로'", 'the whole word kept');
  assert.deepEqual(await app.evaluate(`const f = document.querySelector('${F}'); return [f.value, f === window.__f, document.activeElement === f, Math.abs(document.querySelector('${DEC}').getBoundingClientRect().top - window.__top) < 1];`), ['한글로', true, true, true]);
  await enter(app);
  await gone(app);
  assert.equal((await last(app)).answer, '한글로');
});

flow('an option pressed out of a half-composed syllable is marked at the first press, and the syllable stays (T-0850)', {}, async (app) => {
  await app.say('@fake ask Merge it? | Now | Later');
  await app.until(`!!document.querySelector('${F}')`, 'the card');
  await app.press(F);
  await app.cdp('Input.imeSetComposition', { text: '한', selectionStart: 1, selectionEnd: 1 });
  await kept(app, "d.say === '한'", 'the draft kept in main');
  // Its draw waits for the syllable, then for the press that ends it.
  await pressOver(app, opt('Now'), { act: 'mark', label: 'Later' });
  await kept(app, "d.pick === 'Now' && d.say === '한'", 'the option marked, the syllable kept');
  await app.until(`document.querySelector('${opt('Now')}')?.getAttribute('aria-pressed') === 'true' && document.querySelector('${F}').value === '한'`, 'both on the card');
});

flow('words and the mark outlive another view, a fold, an update of the card and a restart', { own: true }, async (app) => {
  await app.say('@fake ask Merge it? | Now | Later');
  await app.until(`!!document.querySelector('${F}')`, 'the card');
  await type(app, 'after the build');
  await app.press(opt('Later'));
  await kept(app, "d.pick === 'Later'", 'the option marked');
  const shows = (mark) => app.until(`document.querySelector('${F}')?.value === 'after the build' && document.querySelectorAll('${DEC} [aria-pressed="true"]').length === ${mark}`, `the words, ${mark} option marked`);
  await app.click('#views [data-v="worker"]');
  await app.until(`!document.querySelector('${DEC}')?.checkVisibility()`, 'another view');
  await app.click('#views [data-v="chat"]');
  await shows(1);
  await app.click('#chat-tray [data-tray-fold]');
  await app.until("document.querySelector('#chat-tray').classList.contains('fold')", 'the tray folded');
  await app.click('#chat-tray [data-tray-fold]');
  await shows(1);
  // The options change: the words stay, the mark on an option that is gone does not.
  await app.say('@fake recard Merge it today? | Now | Tomorrow');
  await app.until(`!!document.querySelector('${opt('Tomorrow')}')`, 'the card updated');
  await shows(0);
  await app.press(opt('Tomorrow'));
  await kept(app, "d.pick === 'Tomorrow'", 'the new option marked');
  const saved = () => { try { return JSON.parse(fs.readFileSync(path.join(app.home, 'data', 'state.json'), 'utf8')).decisions.at(-1); } catch { return null; } };
  await waitFor(() => saved()?.pick === 'Tomorrow', 'the mark on disk');
  await app.restart();
  await app.until(`!!document.querySelector('${F}')`, 'the card after the restart');
  await shows(1);
  await app.click(`${DEC} [data-action="answer-custom"]`);
  await gone(app);
  const d = await last(app);
  assert.deepEqual([d.answer, d.say], ['Tomorrow', 'after the build']);
});

flow('each question of a card takes an option, words or both; the summary shows them apart and goes back, and one answer has them all', {}, async (app) => {
  await app.say('@fake asks Audit || L3 Gap | A | *B || L4 Text | X | Y || L5 Tone | P | Q || L6 Icon | M | N');
  await app.until(at(0), 'the first question');
  assert.ok(await app.evaluate(`return !!document.querySelector('${F}');`), 'its field');
  await app.press(pick('A'));
  await app.until(at(1), 'the next question at once: only a button was pressed');
  // Words written, then left with the arrow and come back to.
  await type(app, 'An icon with a word');
  await app.click(`${DEC} [data-action="dec-part"][data-v="next"]`);
  await app.until(at(2), 'the third question');
  assert.equal(await app.evaluate(`return document.querySelector('${F}').value;`), '', 'an empty field of its own');
  await app.click(`${DEC} [data-action="dec-part"][data-v="back"]`);
  await app.until(`${at(1)} && document.querySelector('${F}').value === 'An icon with a word'`, 'the words of the second question');
  await app.press(F);
  await enter(app);
  await app.until(at(2), 'Enter goes on');
  // Both.
  await type(app, 'on errors only');
  await app.press(pick('Q'));
  await app.until(`${at(2)} && document.querySelector('${pick('Q')}').getAttribute('aria-pressed') === 'true'`, 'the option marked, the question still shown');
  await enter(app);
  await app.until(at(3), 'then the fourth');
  // The focus is on the card: Enter selects it, and a number picks as before.
  await app.until(`document.activeElement?.matches('${DEC}[data-dec]')`, 'the focus on the card');
  await enter(app);
  await app.key('Digit1', '1', 49);
  await app.until(at(4), 'the summary');
  const rows = () => app.evaluate(`return [...document.querySelectorAll('${DEC} .dq-row')].map((r) => [r.querySelector('.dq-a')?.innerText ?? '', r.querySelector('.dq-w')?.innerText ?? '']);`);
  assert.deepEqual(await rows(), [['A', ''], ['', '“An icon with a word”'], ['Q', '“on errors only”'], ['M', '']]);
  for (const w of [1440, 900]) {
    await app.size(w);
    await app.until(`const c = document.querySelector('${DEC}'); return c.scrollWidth <= c.clientWidth;`, `nothing wider than the card at ${w}px`);
  }
  await app.click(`${DEC} .dq-row[data-v="go:2"]`);
  await app.until(`${at(2)} && document.querySelector('${F}').value === 'on errors only'`, 'its question again');
  await app.click(`${DEC} .dq-steps [data-v="go:4"]`);
  await app.until(at(4), 'the summary again');
  await app.click(`${DEC} [data-fold="reply"]`);
  await app.until(`document.activeElement === document.querySelector('${F}')`, "the summary's note");
  await app.cdp('Input.insertText', { text: 'After lunch\n@fake echo L' });
  await app.click(`${DEC} [data-action="dec-send"]`);
  await gone(app);
  const d = await last(app);
  assert.match(d.answer, /^L3 Gap: A \(recommended: B\)\nL4 Text: \(no option picked\)\n {2}The user's own words: An icon with a word\nL5 Tone: Q\n {2}The user's own words: on errors only\nL6 Icon: M\nNote: After lunch/);
  await heard(app, '/L3 Gap: A \\(recommended: B\\)[\\s\\S]*L5 Tone: Q[\\s\\S]*L6 Icon: M/', 'every answer at the Dispatcher');
});

flow("a Worker's question takes both, from the inbox and from the composer of its conversation", {}, async (app) => {
  await app.say('@fake task - Pick a split\n@@fake ask Split the PR? | Split | Keep as one\n@@fake ask Which side? | Left | Right\n@@fake result Went with the answer.');
  await app.until(`!!document.querySelector('${opt('Split')}')`, 'the question');
  const wid = (await app.state()).workers[0].id;
  await type(app, 'two parts at most');
  await app.press(opt('Split'));
  await kept(app, "d.pick === 'Split'", 'the option marked');
  await enter(app);
  await app.until(`!!document.querySelector('${opt('Left')}')`, 'the next question');
  assert.match(await app.workerLog(wid), /Answer: Split\nThe user's own words: two parts at most/);
  await app.click(`#side [data-action="open-worker"][data-id="${wid}"]`);
  const own = (v) => `#ws-tray [data-action="answer"][data-val="${v}"]`;
  await app.until(`!!document.querySelector('${own('Left')}')`, 'the card over the composer');
  await app.evaluate("document.querySelector('#ws-input').focus(); return 1;");
  await app.cdp('Input.insertText', { text: 'for now' });
  // The state changes during the press here too (T-0850).
  await pressOver(app, own('Left'), { act: 'mark', label: 'Right' });
  await app.until(`document.querySelector('${own('Left')}')?.getAttribute('aria-pressed') === 'true' && document.activeElement?.id === 'ws-input'`, 'marked, the focus in the composer');
  await enter(app);
  await app.until("return (await window.ide.call('state')).tasks.some((t) => t.title === 'Pick a split' && t.status === 'done')", 'the task done');
  assert.match(await app.workerLog(wid), /Answer: Left\nThe user's own words: for now/);
});
