// End-to-end flows: The sidebar, memos and redraws: what stays in place, keeps its text and fits the width.
// Each flow starts the built app on its own empty profile with fake agents and a stand-in for gh. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { flow } from './harness.mjs';

flow('the rail stays put while the panel beside it scrolls, and a redraw keeps the panel scrolled', {}, async (app) => {
  await app.evaluate("for (let i = 1; i <= 12; i++) await window.ide.call('memo:add', 'Memo number ' + i + ' with enough words to take two lines in a narrow sidebar'); return 1;");
  await app.click('[data-action="ins-tab"][data-v="memo"]');
  await app.until("document.querySelectorAll('#chat-ins .pk').length === 12", 'twelve memos');
  await app.size(1100, 420);
  const look = () => app.evaluate("const b = document.querySelector('#chat-ins .ins-body'), r = document.querySelector('#chat-ins').getBoundingClientRect(); return { tabs: document.querySelector('#ins-rail-tabs').getBoundingClientRect().top, panel: r.top, top: b.scrollTop, room: b.scrollHeight - b.clientHeight };");
  const before = await look();
  assert.ok(before.room > 0, 'the memos overflow the sidebar');
  await app.evaluate("const b = document.querySelector('#chat-ins .ins-body'); b.scrollTop = b.scrollHeight; return 1;");
  const after = await look();
  assert.ok(after.top > 0);
  assert.deepEqual([after.tabs, after.panel], [before.tabs, before.panel]);
  // A state push draws the tab again: the list stays where it was scrolled to.
  await app.evaluate("await window.ide.call('memo:add', 'One more'); return 1;");
  await app.until("document.querySelectorAll('#chat-ins .pk').length === 13", 'the new memo');
  assert.ok((await look()).top > 0);
});

// In the page: presses the left sidebar's button, then holds the motions it starts (the panel's slide and fade, and the
// column's change, T-0402) and steps them from start to end, the window's frames aside: at each step the sidebar's
// width, the main column's width, where its panel is and where the icons are, the button and the gear at its foot and
// a rail button (T-0248: the rail stays, open or folded). No motion: only the end.
const FOLD = `const left = (q) => document.querySelector(q)?.getBoundingClientRect().left ?? null;
  const frames = [];
  const take = () => frames.push({ w: document.querySelector('.sidebar').getBoundingClientRect().width, main: document.querySelector('.content').getBoundingClientRect().width, panel: left('.side-panel'), toggle: left('#side-toggle'), gear: left('.side-foot [data-action="open-settings"]'), glyph: left('#side-tabs [data-v="done"]') });
  document.querySelector('#side-toggle').click();
  const moves = document.getAnimations().filter((a) => ['grid-template-columns', 'translate'].includes(a.transitionProperty));
  for (const a of moves) a.pause();
  for (let i = 0; moves.length && i <= 10; i++) { for (const a of moves) a.currentTime = a.effect.getComputedTiming().endTime * i / 10; take(); }
  for (const a of moves) a.finish();
  take();
  return frames;`;

flow('the left sidebar folds to its rail and opens again around its icons, which stay where they are (T-0239)', {}, async (app) => {
  await app.size(1400, 860);
  await app.until("!document.querySelector('#win').classList.contains('rz-still')", 'the window done resizing');
  // The sidebar's width moves only on a screen that allows motion (a CI runner may ask for less).
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await app.until("!document.querySelector('#win').classList.contains('side-min') && !!document.querySelector('.side-foot [data-action=\"open-settings\"]')", 'the left sidebar open');
  const still = (frames, key, what) => {
    const xs = frames.map((f) => f[key]).filter((x) => x != null);
    assert.ok(xs.length >= 3, `${what}: seen in ${xs.length} steps`);
    assert.ok(Math.max(...xs) - Math.min(...xs) < 0.5, `${what} moves: ${xs.join(', ')}`);
    return xs[0];
  };
  // The panel slides, and its column and the main column move with it frame by frame, with no jump at the end (T-0402).
  const moving = (frames, what) => {
    assert.ok(new Set(frames.map((f) => Math.round(f.panel))).size >= 3, `${what}: the panel does not slide (${frames.map((f) => f.panel).join(', ')})`);
    const mains = frames.map((f) => f.main), first = mains[0], last = mains.at(-1), mid = mains[5];
    assert.ok(Math.abs(first - last) > 50, `${what}: the main column keeps its width (${mains.join(', ')})`);
    assert.ok(Math.min(Math.abs(mid - first), Math.abs(mid - last)) > 5, `${what}: the main column is not between its widths halfway (${mains.join(', ')})`);
    for (const k of ['w', 'main']) {
      const xs = frames.map((f) => f[k]), sign = Math.sign(xs.at(-1) - xs[0]);
      assert.ok(xs.every((x, i) => !i || sign * (x - xs[i - 1]) >= -0.5), `${what}: ${k} goes back and forth (${xs.join(', ')})`);
      assert.ok(new Set(xs.map((x) => Math.round(x))).size >= 5, `${what}: ${k} moves in steps, not frame by frame (${xs.join(', ')})`);
      assert.ok(Math.abs(xs.at(-1) - xs.at(-2)) < 0.5 && Math.abs(xs.at(-1) - xs.at(-3)) < Math.abs(xs.at(-1) - xs[0]) / 3, `${what}: ${k} jumps at the end (${xs.join(', ')})`);
    }
  };

  const fold = await app.evaluate(FOLD);
  moving(fold, 'folding');
  assert.ok(await app.evaluate("return document.querySelector('#win').classList.contains('side-min')"), 'a rail');
  const toggle = still(fold, 'toggle', 'the sidebar button while it folds');
  const gear = still(fold, 'gear', 'the gear while it folds');
  const glyph = still(fold, 'glyph', 'a rail glyph while it folds');
  // The button and the gear stand on one line open or as a rail (T-0235): opening, they stay on the rail's.
  const open = await app.evaluate(FOLD);
  moving(open, 'opening');
  assert.equal(still(open, 'toggle', 'the sidebar button while it opens'), toggle);
  assert.equal(still(open, 'gear', 'the gear while it opens'), gear);

  // Without motion the sidebar changes at once, to the same places.
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const now = (await app.evaluate(FOLD)).at(-1);
  assert.deepEqual([now.toggle, now.gear, now.glyph], [toggle, gear, glyph]);
  assert.ok(Math.abs(now.main - fold.at(-1).main) < 0.5, `without motion the main column takes its width at once (${now.main}, ${fold.at(-1).main})`);
});

// The rail's ringed button, and how far a section's heading is below the panel's top.
const AT = `const box = document.querySelector('#side'), on = document.querySelector('#side-tabs [aria-current]')?.dataset.v ?? null;
  const at = (sec) => document.querySelector('#side [data-sec="' + sec + '"]').getBoundingClientRect().top - box.getBoundingClientRect().top;`;

flow('the left rail lists every section in its state colour, jumps to one and opens the panel (T-0248); the panel shows only sections with something in them (T-0388)', { settings: { maxWorkers: 1 } }, async (app) => {
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await app.size(1300, 460);
  await app.say('@fake task - Update the changelog\n@@fake permission npm install left-pad\n@fake task - Second\n@fake task - Third\n@fake task - Fourth');
  await app.until("document.querySelector('#side-tabs [data-v=\"dec\"] .n.ask')?.textContent === '1' && document.querySelectorAll('#side .q-row').length === 3", 'the decision counted in orange on the rail, three tasks in the queue');
  const rail = JSON.parse(await app.evaluate(`return JSON.stringify([...document.querySelectorAll('#side-tabs .rail-btn')].map((b) => ({ v: b.dataset.v, zero: b.classList.contains('zero'), off: b.getAttribute('aria-disabled') === 'true', glyph: b.querySelector('.ic').className, label: b.getAttribute('aria-label'), tip: b.dataset.tip ?? b.dataset.tipCard })));`));
  assert.deepEqual(rail.map((b) => b.v), ['bots', 'dec', 'loop', 'run', 'pr', 'merge', 'queue', 'err', 'done', 'arch']);
  assert.equal(rail.filter((b) => !b.label || !b.tip).length, 0, 'every button is named and has a tooltip');
  const by = Object.fromEntries(rail.map((b) => [b.v, b]));
  assert.match(by.dec.glyph, /k-ask/);
  assert.match(by.run.glyph, /k-run/);
  assert.ok(!by.run.zero && by.err.zero && by.pr.zero && by.bots.zero, JSON.stringify(rail));
  assert.equal(by.run.tip, 'rail:run', 'Running shows the card of its first task');
  // An empty section is not drawn, heading and all; its button stays, dimmed and inert. The bots keep their line, for
  // New bot, and Today its row, which opens its view (T-0444).
  assert.deepEqual(rail.filter((b) => b.off).map((b) => b.v), ['loop', 'pr', 'merge', 'err', 'arch']);
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#side [data-sec]')].map((x) => x.dataset.sec);"), ['bots', 'dec', 'run', 'queue', 'done']);
  assert.deepEqual(await app.evaluate("return [document.querySelectorAll('#side .sec-n').length, !!document.querySelector('#side-sec-bots h4 [data-action=\"bot-new\"]'), document.querySelectorAll('#side .side-sec').length];"), [0, true, 5]);
  // The chat is open, which no button of the rail opens: none is ringed (T-0646).
  assert.equal(await app.evaluate(`${AT} return on;`), null);

  // A button scrolls the panel to its section and is not ringed for it, nor is another once it is scrolled back up.
  assert.ok(await app.evaluate("const b = document.querySelector('#side'); return b.scrollHeight > b.clientHeight;"), 'the panel scrolls at this height');
  await app.click('#side-tabs [data-v="queue"]');
  await app.until(`${AT} return Math.abs(at('queue')) < 2 || box.scrollTop + box.clientHeight >= box.scrollHeight - 2;`, 'the panel at its queue');
  assert.equal(await app.evaluate(`${AT} box.scrollTop = 0; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return on;`), null);
  // A dimmed button goes nowhere: the panel stays where it is.
  const top = await app.evaluate("return document.querySelector('#side').scrollTop;");
  await app.click('#side-tabs [data-v="err"]');
  assert.deepEqual(await app.evaluate(`${AT} return [on, box.scrollTop, document.querySelector('#win').classList.contains('side-min')];`), [null, top, false]);

  // Folded, the rail stays; a button opens the panel on its section.
  await app.click('#side-toggle');
  await app.until("document.querySelector('#win').classList.contains('side-min')", 'the panel put away');
  assert.equal(await app.evaluate("return getComputedStyle(document.querySelector('.side-panel')).visibility;"), 'hidden');
  await app.click('#side-tabs [data-v="arch"]');
  assert.ok(await app.evaluate("return document.querySelector('#win').classList.contains('side-min');"), 'a dimmed button leaves the panel away');
  await app.click('#side-tabs [data-v="queue"]');
  await app.until(`${AT} return !document.querySelector('#win').classList.contains('side-min') && (box.scrollTop > 0 || box.scrollHeight <= box.clientHeight + 2);`, 'the panel open, scrolled to the queue');
  // The same button again puts the panel away; another one opens it on its own section (T-0256).
  await app.click('#side-tabs [data-v="queue"]');
  await app.until("document.querySelector('#win').classList.contains('side-min')", 'the panel put away by the same button');
  await app.click('#side-tabs [data-v="dec"]');
  await app.until("!document.querySelector('#win').classList.contains('side-min')", 'the panel open on the decisions');
  await app.evaluate('window.__jump = Date.now(); return 1;');
  await app.click('#side-tabs [data-v="run"]');
  assert.equal(await app.evaluate("return document.querySelector('#win').classList.contains('side-min');"), false, 'another button: the panel stays open');
  // For 100 ms (motion reduced) a scroll counts as the jump's own, not the user's (jumpTo).
  await app.until('Date.now() - window.__jump > 100', 'the jump over');
  // The user scrolls away: the button brings its section back rather than closing the panel (T-0646).
  await app.evaluate("const b = document.querySelector('#side'); const moved = new Promise((r) => b.addEventListener('scroll', () => setTimeout(r), { once: true })); b.scrollTop = b.scrollTop > 40 ? 0 : b.scrollHeight; await moved; return 1;");
  await app.click('#side-tabs [data-v="run"]');
  await app.until(`${AT} return !document.querySelector('#win').classList.contains('side-min') && (Math.abs(at('run')) < 2 || box.scrollTop + box.clientHeight >= box.scrollHeight - 2);`, 'the panel back on the running Workers');

  // Sections come and go one by one: the others keep their elements. The decision answered, its section goes; the tasks
  // done, Running and the queue go and Today counts them.
  await app.evaluate("window.e2eBots = document.querySelector('#side-sec-bots'); return 1;");
  await app.until("!!document.querySelector('#chat-tray .dec [data-action=\"answer\"][data-val=\"allow\"]')?.offsetParent", 'the Allow button in the tray');
  await app.click('#chat-tray .dec [data-action="answer"][data-val="allow"]');
  await app.until(`return !document.querySelector('#side [data-sec="dec"]') && document.querySelector('#side-tabs [data-v="dec"]').getAttribute('aria-disabled') === 'true';`, 'the decisions gone');
  // The record names the command, not the question every command asks (T-0646), with the answer and its task (T-0694).
  await app.until("[...document.querySelectorAll('#chat-thread .said .tl-body')].some((x) => [...x.children].map((c) => c.textContent).join('|') === '$ npm install left-pad|Allow|Update the changelog')", 'the command in the record');
  await app.until("return [...document.querySelectorAll('#side [data-sec]')].map((x) => x.dataset.sec).join() === 'bots,done' && document.querySelector('#side-sec-done .badge')?.textContent === '4';", 'only the bots and Today with four done today');
  assert.equal(await app.evaluate("return document.querySelector('#side-sec-bots') === window.e2eBots;"), true, 'the bots section is the same element');
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#side-tabs .rail-btn[aria-disabled]')].map((b) => b.dataset.v);"), ['dec', 'loop', 'run', 'pr', 'merge', 'queue', 'err', 'arch']);
});

flow('the sidebar is one column at any width: the selected memo opens in place, and a draft keeps its text and caret', {}, async (app) => {
  await app.evaluate("await window.ide.call('memo:add', 'Release notes go out on Thursdays'); await window.ide.call('memo:add', 'Prefer pnpm in new repositories'); return 1;");
  await app.click('[data-action="ins-tab"][data-v="memo"]');
  await app.until("document.querySelectorAll('#chat-ins .pk').length === 2", 'both memos');
  // The sidebar's width from its handle's keys: Home is the narrowest, End the widest.
  await app.size(1600);
  const handle = async (code, vk) => { await app.evaluate("document.querySelector('#rz-ins').focus(); return 1;"); await app.key(code, code, vk); };
  const insW = "parseFloat(document.querySelector('#win').style.getPropertyValue('--inspector-w'))";
  const where = () => app.evaluate(`const ta = document.querySelector('#chat-ins textarea[data-keep^="memo-"]:not(#memo-new)'); return {
    detail: !!document.querySelector('#chat-ins .ins-detail'),
    rows: [...document.querySelectorAll('#chat-ins .pk > .li')].filter((r) => r.offsetParent).length,
    open: !!document.querySelector('#chat-ins .ins-list .pk.sel > .pk-c > .memo'),
    card: Math.round(document.querySelector('#chat-ins .pk-c > .memo').getBoundingClientRect().width),
    value: ta?.value, focus: !!ta && document.activeElement === ta, caret: ta?.selectionStart };`);
  // At the widest sidebar a click on a memo selects it in place: no detail pane, no list rows.
  await handle('End', 35);
  await app.until(`${insW} > 640`, 'the widest sidebar');
  await app.click('#chat-ins .pk-c > .memo[data-action="pick"]');
  await app.until("!!document.querySelector('#chat-ins .pk.sel')", 'the memo selected');
  let w = await where();
  assert.deepEqual([w.detail, w.rows, w.open], [false, 0, true]);
  // The cards take the sidebar's width.
  const wide = w.card;
  await handle('Home', 36);
  await app.until(`${insW} === 320`, 'the narrowest sidebar');
  assert.ok(wide - (await where()).card > 250, `card ${wide} → ${(await where()).card}`);
  // Edit it, type, and narrow the window so the sidebar gives way, then widen it again: the field keeps its text,
  // the focus and the caret.
  await handle('End', 35);
  await app.until(`${insW} > 640`, 'the widest sidebar again');
  await app.click('#chat-ins .pk.sel [data-action="memo-edit"]');
  await app.until("document.activeElement?.matches('#chat-ins .pk.sel textarea')", 'the edit field');
  await app.evaluate("const ta = document.activeElement; ta.value = 'Draft that must survive'; ta.setSelectionRange(5, 5); return 1;");
  await app.size(1100);
  await app.until(`${insW} < 640`, 'the sidebar giving way');
  w = await where();
  assert.deepEqual([w.value, w.focus, w.caret], ['Draft that must survive', true, 5]);
  await app.size(1600);
  await app.until(`${insW} > 640`, 'the sidebar wide again');
  w = await where();
  assert.deepEqual([w.value, w.focus, w.caret], ['Draft that must survive', true, 5]);
  // Selecting the other memo leaves the draft open, not lost.
  await app.click('#chat-ins .pk:not(.sel) .memo[data-action="pick"]');
  await app.until("!document.querySelector('#chat-ins .pk.sel textarea')", 'the other memo selected');
  assert.equal((await where()).value, 'Draft that must survive');
  // The decision tray: a click selects a decision in place, and ↓ on it selects the next one, which takes the focus.
  await app.say('@fake task - Install one\n@@fake permission npm install a\n@@fake result Installed.\n@fake task - Pick one\n@@fake ask Which side? | Left | Right\n@@fake result Picked.');
  await app.click('[data-action="ins-tab"][data-v="inbox"]');
  await app.until("document.querySelectorAll('#chat-tray [data-dec]').length === 2", 'two decisions');
  await app.click('#chat-tray .dec[data-dec] .who');
  await app.until("!!document.querySelector('#chat-tray .ins-list .pk.sel [data-dec]')", 'the clicked decision selected in place');
  const first = await app.evaluate("const c = document.querySelector('#chat-tray .pk.sel [data-dec]'); c.focus(); return c.dataset.dec;");
  await app.key('ArrowDown', 'ArrowDown', 40);
  const after = await app.evaluate("const c = document.querySelector('#chat-tray .pk.sel [data-dec]'); return { id: c?.dataset.dec, focus: document.activeElement === c, detail: !!document.querySelector('#chat-ins .ins-detail') };");
  assert.notEqual(after.id, first);
  assert.deepEqual([after.focus, after.detail], [true, false]);
});

flow('a memo keeps its lines: Shift+Enter is a new line, Enter adds it, and Enter saves an edit', {}, async (app) => {
  await app.click('[data-action="ins-tab"][data-v="memo"]');
  await app.until("!!document.querySelector('#memo-new')", 'the memo box');
  assert.equal(await app.evaluate("return document.querySelector('#memo-new').tagName;"), 'TEXTAREA');
  await app.evaluate("const ta = document.querySelector('#memo-new'); ta.focus(); ta.value = 'Release checklist\\n- bump the version\\n- tag it'; return 1;");
  // Shift+Enter leaves the text in the box; Enter adds the memo with all of its lines.
  await app.key('Enter', 'Enter', 13, 8);
  assert.equal(await app.evaluate("return document.querySelectorAll('#chat-ins [data-memo]').length;"), 0);
  await app.key('Enter', 'Enter', 13);
  await app.until("document.querySelectorAll('#chat-ins [data-memo]').length === 1", 'the memo');
  assert.equal(await app.evaluate("return document.querySelector('#chat-ins [data-memo] p').innerText;"), 'Release checklist\n- bump the version\n- tag it');
  assert.equal(await app.evaluate("return document.querySelector('#memo-new').value;"), '');
  // Editing (the memo is selected first: nothing is by default): Shift+Enter stays in the field, Enter saves the lines.
  await app.click('#chat-ins .memo[data-action="pick"]');
  await app.until("!!document.querySelector('#chat-ins [data-action=\"memo-edit\"]')", 'the memo selected');
  await app.click('#chat-ins [data-action="memo-edit"]');
  await app.until("document.activeElement?.matches('#chat-ins textarea[data-keep^=\"memo-\"]:not(#memo-new)')", 'the edit field');
  await app.evaluate("const ta = document.activeElement; ta.value = 'Release checklist\\n- tag it'; return 1;");
  await app.key('Enter', 'Enter', 13, 8);
  assert.ok(await app.evaluate("return !!document.querySelector('#chat-ins textarea:not(#memo-new)');"));
  await app.key('Enter', 'Enter', 13);
  await app.until("!document.querySelector('#chat-ins textarea:not(#memo-new)')", 'the edit saved');
  await app.until("document.querySelector('#chat-ins [data-memo] p')?.innerText === 'Release checklist\\n- tag it'", 'the saved lines');
});

flow('a state update that changes nothing in a panel leaves the panel as it is', {}, async (app) => {
  await app.say('@fake task - Something to list\n@@fake result Done.');
  await app.until("!!document.querySelector('#chat-ins .res')", 'the result card');
  // Mark the elements now on screen. A redraw would replace them with new ones without the mark.
  const mark = "for (const id of ['side', 'chat-ins']) document.getElementById(id).firstElementChild.dataset.kept = '1'; return 1;";
  const kept = "['side', 'chat-ins'].map((id) => document.getElementById(id).firstElementChild?.dataset.kept === '1')";
  await app.evaluate(mark);
  // A state update with nothing new for these panels: the launch checks are run again, which pushes the state.
  // eslint-disable-next-line no-restricted-syntax -- checks that nothing is drawn again: a while for a draw that must not come.
  await app.evaluate("await window.ide.call('preflight:run'); await new Promise((r) => setTimeout(r, 500)); return 1;");
  assert.deepEqual(await app.evaluate(kept), [true, true]);
  // Something new for both: it is patched in, and the elements around it stay (T-0395).
  await app.say('@fake task - One more\n@@fake result Done too.');
  await app.until("document.querySelectorAll('#chat-ins .res').length === 2", 'the second result card');
  assert.deepEqual(await app.evaluate(kept), [true, true]);
  // After the user does something, the next draw puts back what was changed by hand, even with the same HTML.
  await app.evaluate(mark);
  // eslint-disable-next-line no-restricted-syntax -- checks that a draw is not skipped: a while for any draw to land, as there is no event for "none came".
  await app.evaluate("document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true })); await window.ide.call('preflight:run'); await new Promise((r) => setTimeout(r, 500)); return 1;");
  assert.deepEqual(await app.evaluate(kept), [false, false]);
});

flow('a Korean syllable being composed in a sidebar field is not split when the sidebar is drawn again', {}, async (app) => {
  await app.click('#ins-rail [data-action="ins-tab"][data-v="memo"]');
  await app.until("!!document.getElementById('memo-new')", 'the new memo field');
  // The field is the one the composition starts in: a draw before that may still replace the field first focused.
  await app.evaluate("window.__field = null; window.__ends = 0; document.addEventListener('compositionstart', (e) => { window.__field = e.target; }, true); document.addEventListener('compositionend', () => window.__ends++, true); document.getElementById('memo-new').focus(); return 1;");
  // A key first, so the draws that follow are real ones (skipSameHtml lets them through after user input).
  await app.key('ShiftLeft', 'Shift', 16);
  await app.cdp('Input.imeSetComposition', { text: 'ㅎ', selectionStart: 1, selectionEnd: 1 });
  await app.cdp('Input.imeSetComposition', { text: '하', selectionStart: 1, selectionEnd: 1 });
  await app.until("window.__field?.id === 'memo-new' && window.__field.isConnected", 'the syllable being composed in the new memo field', 20_000, "'in: ' + (window.__field?.outerHTML.slice(0, 120) ?? 'nothing') + ', focus: ' + document.activeElement?.id");
  // The sidebar has something new to draw while the syllable is half built.
  await app.say('@fake task - Something to list\n@@fake result Done.');
  await app.until("return (await window.ide.call('state')).results.length > 0", 'the result');
  // eslint-disable-next-line no-restricted-syntax -- checks that nothing ends the composition: there is no event to wait for, only a while without one.
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(await app.evaluate('window.__ends'), 0, 'the composition went on');
  assert.equal(await app.evaluate("document.getElementById('memo-new') === window.__field"), true, 'the field was not replaced mid-syllable');
  await app.cdp('Input.imeSetComposition', { text: '한', selectionStart: 1, selectionEnd: 1 });
  await app.cdp('Input.insertText', { text: '한' });
  assert.equal(await app.evaluate("document.getElementById('memo-new').value"), '한');
  // The draw that waited for the syllable happens once it is done: it patches the panel, so the field is the same
  // element (its undo history with it) and the text stays (T-0395).
  await app.until("document.getElementById('memo-new') === window.__field && window.__field.isConnected", 'the held draw');
  assert.equal(await app.evaluate("document.getElementById('memo-new').value"), '한');
  assert.equal(await app.evaluate("document.activeElement?.id"), 'memo-new');
});

flow('the right sidebar\'s rail: every item one press away, in groups, with the panel put away or open', {}, async (app) => {
  await app.say('@fake task - Update the changelog\n@@fake permission npm install left-pad');
  await app.until("!!document.querySelector('#chat-tray .dec')", 'a decision waiting');
  // Seven items, one button each, in three groups; icon-only buttons named by their label and tip. No menu, segment
  // or overflow on the rail or in a panel (T-0229).
  const rail = JSON.parse(await app.evaluate(`const r = document.querySelector('#ins-rail');
    return JSON.stringify({ items: [...r.querySelectorAll('#ins-rail-tabs > *')].map((x) => x.matches('[role="tab"]') ? x.dataset.v : '|'),
      named: [...r.querySelectorAll('[role="tab"]')].every((b) => b.getAttribute('aria-label')?.startsWith(b.dataset.tip) && !b.innerText.replace(/[0-9]/g, '').trim()),
      menus: r.querySelectorAll('[aria-haspopup], .seg').length, badge: document.querySelector('#ins-tab-inbox .count')?.textContent,
      foot: r.lastElementChild.id, stripToggle: !!document.querySelector('#ins-toggle').getClientRects().length });`));
  assert.deepEqual(rail, { items: ['inbox', '|', 'memo', 'mark', 'files', '|', 'script'], named: true, menus: 0, foot: 'rail-toggle', stripToggle: false });
  // At the window's right edge, past the panel; the chosen item has the ring.
  await app.until("!document.querySelector('#win').getAnimations({ subtree: true }).some((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)", 'the columns settled');
  const edges = "const r = document.querySelector('#ins-rail').getBoundingClientRect(), p = document.querySelector('#chat-ins').getBoundingClientRect(); return JSON.stringify({ edge: Math.round(innerWidth - r.right), gap: Math.round(r.left - p.right), ring: getComputedStyle(document.querySelector('#ins-rail [aria-selected=\"true\"]')).boxShadow !== 'none' });";
  assert.deepEqual(JSON.parse(await app.evaluate(edges)), { edge: 8, gap: 8, ring: true });
  // Each item is one of its own: the memos have no segments over them.
  await app.click('#ins-tab-script');
  await app.until("document.querySelector('#ins-panel')?.getAttribute('aria-labelledby') === 'ins-tab-script'", 'the scripts');
  await app.click('#ins-tab-memo');
  await app.until("!!document.querySelector('#memo-new')", 'the memos');
  assert.equal(await app.evaluate("document.querySelectorAll('#chat-ins .seg').length"), 0);
  // Put away from the rail's foot, the rail stays with no ring; the bell counts the results that came since, not the
  // decision (T-0644), and opening the inbox shows them and ends the count; an item opens the panel again on itself.
  await app.click('#rail-toggle');
  await app.until("document.querySelector('#win').classList.contains('ins-min')", 'the panel put away');
  await app.until("getComputedStyle(document.querySelector('#ins-rail [aria-selected=\"true\"]')).boxShadow === 'none'", 'no ring with the panel put away');
  assert.equal(await app.evaluate("const r = document.querySelector('#ins-rail').getBoundingClientRect(); return Math.round(innerWidth - r.right) + ' ' + document.querySelector('#ins-tab-inbox .count')?.textContent"), '8 undefined');
  await app.click('#chat-tray .dec [data-val="allow"]');
  await app.until("document.querySelector('#ins-tab-inbox .count')?.textContent === '1'", 'the new result counted');
  assert.match(await app.evaluate("return document.querySelector('#ins-tab-inbox').getAttribute('aria-label');"), / 1$/);
  await app.click('#ins-tab-inbox');
  await app.until("document.querySelectorAll('#chat-ins .res').length === 1 && !document.querySelector('#ins-tab-inbox .count')", 'the result shown and no count');
  await app.click('#ins-tab-files');
  await app.until("!document.querySelector('#win').classList.contains('ins-min') && document.querySelector('#ins-panel')?.getAttribute('aria-labelledby') === 'ins-tab-files'", 'the panel open on Files');
  // The open item's button again puts the panel away; another item's switches with the panel open (T-0256). Files takes
  // two quick presses as a double press (T-0874), so each one here comes after that time.
  const apart = async () => { const at = await app.evaluate('return performance.now();'); await app.until(`performance.now() > ${at + 600}`, 'the time of a double press over'); };
  await apart();
  await app.click('#ins-tab-files');
  await app.until("document.querySelector('#win').classList.contains('ins-min')", 'the panel put away by its open item');
  await apart();
  await app.click('#ins-tab-files');
  await app.until("!document.querySelector('#win').classList.contains('ins-min')", 'the panel open again on Files');
  await app.click('#ins-tab-memo');
  await app.until("!document.querySelector('#win').classList.contains('ins-min') && document.querySelector('#ins-panel')?.getAttribute('aria-labelledby') === 'ins-tab-memo'", 'another item: open, on the memos');
  // Other views have no rail: the strip's button is the right sidebar's there.
  await app.click('#views button[data-v="worker"]');
  await app.until("!document.querySelector('#ins-rail').getClientRects().length && !!document.querySelector('#ins-toggle').getClientRects().length", 'the strip\'s button in the Worker view');
});

flow('step rows grow with the text, link rows take a click 24px high, and a narrow decision card gives its title a line', { repos: ['billing'], settings: { fontSize: 20 } }, async (app) => {
  await app.size(1200, 760);
  await app.say(['Hello', '@fake task - First task with a rather long title that goes on', '@@fake steps Read the code | Write the change | Run the tests | Open the PR', '@@fake step 2',
    '@@fake permission Bash: npm test', '@fake task - Second', '@@fake result Done.', '@@fake link https://example.com/notes'].join('\n'));
  await app.until("document.querySelectorAll('#chat-tray .dec').length === 1 && !!document.querySelector('#side .stp .s') && !!document.querySelector('#chat-thread .rsec-links a')", 'a decision, a step list and a result');
  // The largest text: a step's row is as high as its text, and the list is as high as its rows.
  const steps = JSON.parse(await app.evaluate(`const stp = document.querySelector('#side .stp');
    return JSON.stringify({ n: Number(getComputedStyle(stp).getPropertyValue('--n')), box: stp.getBoundingClientRect().height,
      rows: [...stp.querySelectorAll('.s')].map((s) => [s.getBoundingClientRect().height, s.querySelector('em').getBoundingClientRect().height]) });`));
  assert.ok(steps.rows.length >= 2);
  for (const [row, text] of steps.rows) assert.ok(row >= text - 0.5 && row > 20, `a row of ${row}px for a text of ${text}px`);
  assert.ok(Math.abs(steps.box - steps.n * steps.rows[0][0]) < 1, 'the list is as high as the rows it shows');
  const more = JSON.parse(await app.evaluate("const m = document.querySelector('#side .stp-more'); return JSON.stringify(m ? [m.getBoundingClientRect().height, parseFloat(getComputedStyle(m).fontSize)] : null);"));
  if (more) assert.ok(more[0] >= more[1] * 1.2, 'the "more" line holds its text');
  // The placeholders are short and stay on one line.
  assert.equal(await app.evaluate("document.querySelector('#chat-input').placeholder"), 'Ask the Dispatcher');
  assert.equal(await app.evaluate("getComputedStyle(document.querySelector('#chat-input'), '::placeholder').whiteSpace"), 'nowrap');
  // At the usual size a link row is one text line high, and the click is taken 11px above and below its middle.
  await app.evaluate("document.documentElement.style.setProperty('--ui-font-size', '13px'); return 1;");
  // The decision tray is a popup over the end of the thread (T-0330): folded to its head, the thread keeps room for
  // it, a ResizeObserver a frame late: measure once it caught up.
  await app.until("document.querySelector('#chat-tray').classList.contains('open')", 'the tray open');
  await app.click('#chat-tray [data-tray-fold]');
  await app.until(`const tray = document.querySelector('#chat-tray'), form = document.querySelector('#chat-form');
    return tray.classList.contains('fold') && !tray.getAnimations().length
      && Math.abs(parseFloat(getComputedStyle(document.querySelector('#chat-thread')).paddingBottom) - (form.getBoundingClientRect().bottom - tray.getBoundingClientRect().top) - 38) <= 2;`, 'the tray folded and settled, and the thread clear of it');
  const hits = await app.evaluate(`const out = [];
    for (const el of document.querySelectorAll('#chat-thread .rsec-links a, #chat-thread .linkbtn')) {
      if (!el.getBoundingClientRect().width) continue;
      // In the middle of the thread's part above the composer and the decision tray over it.
      const th = el.closest('.thread'), top = th.getBoundingClientRect().top, form = document.querySelector('#chat-tray.open')?.getBoundingClientRect().top ?? document.querySelector('#chat-form').getBoundingClientRect().top;
      th.scrollTop += el.getBoundingClientRect().top - (top + form) / 2;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const hit = (y) => { const t = document.elementFromPoint(cx, y); return !!t && (t === el || el.contains(t)); };
      out.push((el.dataset.action || 'link') + ' ' + Math.round(r.height) + ' ' + (hit(cy - 11) && hit(cy + 11)) + (hit(cy - 11) && hit(cy + 11) ? '' : ' [' + [cy - 11, cy + 11].map((y) => { const x = document.elementFromPoint(cx, y); return x ? x.tagName + '.' + String(x.className).split(' ')[0] : '-'; }) + ' y' + Math.round(r.top) + ' form' + Math.round(form) + ' top' + Math.round(top) + ' st' + th.scrollTop + '/' + (th.scrollHeight - th.clientHeight) + ']'));
    }
    return out.join(', ');`);
  assert.ok(hits.length > 0 && !hits.includes('false'), hits);
  assert.match(hits, / 1[0-9] true/, 'a link row lower than 24px was measured');
  await app.click('#chat-tray [data-tray-fold]');
  await app.until("!document.querySelector('#chat-tray').classList.contains('fold')", 'the tray open again');
  // The source line of a decision card in the tray over the composer: with room, the kind, the age and the title share a line.
  const src = "const s = document.querySelector('#chat-tray .dec .src'); const top = (q) => s.querySelector(q).getBoundingClientRect().top; return JSON.stringify([top('.who') - top('.dkind'), s.querySelector('.who').getBoundingClientRect().width, s.getBoundingClientRect().width]);";
  let [down, who, line] = JSON.parse(await app.evaluate(src));
  assert.ok(Math.abs(down) < 8 && who < line * 0.9, `one line when there is room (${down}, ${who} of ${line})`);
  // A narrow card (a Worker pair's composer) gives the title the line under the kind and the age.
  await app.evaluate("document.querySelector('#chat-tray .dec').style.width = '260px'; return 1;");
  await app.until("document.querySelector('#chat-tray .dec .src').getBoundingClientRect().width < 280", 'a narrow card');
  [down, who, line] = JSON.parse(await app.evaluate(src));
  assert.ok(down > 10 && who > line * 0.9, `the title has its own line (${down}, ${who} of ${line})`);
});

flow('a repository, a memory file, the add form or a waiting task picked in a list opens a folded right sidebar, and an open one stays (T-0369)', { repos: ['demo'] }, async (app) => {
  const folded = "document.querySelector('#win').classList.contains('ins-min')";
  await app.click('#views button[data-v="repo"]');
  await app.until("!!document.querySelector('#repo-main [data-action=\"repo-select\"]')", 'the repository list');
  await app.click('#ins-toggle');
  await app.until(folded, 'the right sidebar folded');
  await app.click('#repo-main [data-action="repo-select"]');
  await app.until(`!(${folded}) && !!document.querySelector('#repo-ins').offsetParent`, 'the right sidebar open on the repository');
  await app.click('#repo-main [data-action="repo-select"]');
  assert.equal(await app.evaluate(folded), false, 'a second pick keeps it open');
  await app.click('#ins-toggle');
  await app.until(folded, 'folded again');
  await app.click('#repo-main [data-action="repo-add-open"]');
  await app.until(`!(${folded}) && document.activeElement?.id === 'repo-add-url'`, 'open on the add form, its field focused');

  await app.click('#views button[data-v="memory"]');
  await app.until("!!document.querySelector('#mem-list [data-action=\"mem-select\"]')", 'the memory files');
  await app.click('#ins-toggle');
  await app.until(folded, 'folded in Memory');
  await app.click('#mem-list [data-action="mem-select"]');
  await app.until(`!(${folded}) && !!document.querySelector('#mem-ins').offsetParent`, 'the right sidebar open on the memory file');
  // In a narrow window the right sidebar is a closed drawer: a pick opens it over the list.
  await app.size(900, 800);
  await app.until("document.querySelector('#win').classList.contains('ins-over') && " + folded, 'the closed drawer');
  await app.click('#mem-list [data-action="mem-select"]');
  // A drawer is fixed, so it has no offsetParent: it shows when it is visible and has a width.
  await app.until(`!(${folded}) && getComputedStyle(document.querySelector('#mem-ins')).visibility === 'visible' && document.querySelector('#mem-ins').getBoundingClientRect().width > 0`, 'the drawer open on the memory file');
});

// A folded right sidebar keeps its width just past the window's right edge: a jump that scrolled to a card in it slid
// the whole window sideways and left an empty strip on the right (T-0560).
const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();
const seedTask = (id, more) => ({ id, title: `${id} title`, prompt: `Do ${id}.`, kind: 'code', repo: 'demo', workerId: 'W-01', status: 'done', branch: null, prUrl: null, prState: null, summary: 'Did it.', files: [], createdAt: ago(30), updatedAt: ago(20), finishedAt: ago(20), reviewSyncedAt: null, seenCommentIds: [], afterTaskId: null, ...more });
const CHIPS_STATE = JSON.stringify({
  version: 1, counters: { task: 3, worker: 1 },
  workers: [{ id: 'W-01', title: 'T-0001 title', model: 'opus', accountId: null, sessionId: null, cwd: os.tmpdir(), repo: 'demo', status: 'idle', statusText: '', contextTokens: 0, taskIds: ['T-0001', 'T-0003'], createdAt: ago(60), lastActiveAt: ago(5), knowledge: '' }],
  tasks: [
    // Paused, so the task after it waits on it by id: its queue line has the chip, in the sidebar and on the board.
    seedTask('T-0001', { status: 'paused', finishedAt: null }),
    seedTask('T-0002', { workerId: null, status: 'blocked', afterTaskId: 'T-0001', finishedAt: null, summary: null }),
    seedTask('T-0003'),
  ],
  autoAnswers: [{ id: 'AA-1', workerId: 'W-01', question: 'Run the tests?', answer: 'Yes', basis: 'rule', createdAt: ago(10), corrected: null, cleared: false }],
  chat: [
    { id: 'c1', ts: ago(12), kind: 'event', text: 'T-0003 finished' },
    { id: 'c2', ts: ago(10), kind: 'auto', text: 'Run the tests? Yes', ref: 'AA-1' },
  ],
});

flow('a task chip or an auto-approval row pressed with the right sidebar folded leaves the window where it is (T-0560)', { repos: ['demo'], files: { 'data/state.json': CHIPS_STATE } }, async (app) => {
  // Instant scrolls, so a slide would show at once.
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await app.size(1440, 900);
  await app.until("!!document.querySelector('#chat-thread [data-action=\"task-ref\"]')", 'the chip in the chat');
  await app.click('#ins-toggle');
  await app.until("document.querySelector('#win').classList.contains('ins-min') && !document.querySelector('#win').classList.contains('ins-over')", 'the right sidebar folded beside the main area');
  const still = async (where) => assert.deepEqual(await app.evaluate("return [document.body.scrollLeft, document.documentElement.scrollLeft, Math.round(document.querySelector('#win').getBoundingClientRect().left)];"), [0, 0, 0], where);
  const toWorker = "document.querySelector('#views [aria-selected=true]')?.dataset.v === 'worker'";
  const press = async (where, sel, done) => {
    await app.until(`[...document.querySelectorAll('${sel}')].some((e) => e.getClientRects().length)`, `the chip ${where}`);
    await app.evaluate(`document.querySelector('[data-probe]')?.removeAttribute('data-probe'); [...document.querySelectorAll('${sel}')].filter((e) => e.getClientRects().length).at(-1).setAttribute('data-probe', ''); return 1;`);
    await app.click('[data-probe]');
    await app.until(done, `the jump from ${where}`);
    await still(where);
  };

  await press('in the chat', '#chat-thread [data-action="task-ref"]', toWorker);
  await app.click('#views button[data-v="chat"]');
  await press('on an auto-approval row', '#chat-thread [data-action="aa-select"]', "document.getElementById('aa-AA-1')?.classList.contains('sel')");
  await app.click('#side-sec-done');
  await press('in Today', '#today-main [data-action="task-ref"]', toWorker);
  await app.click('#views button[data-v="board"]');
  await press('on the board', '#board-main [data-action="task-ref"]', toWorker);
  await app.click('#views button[data-v="chat"]');
  await press('in the sidebar\'s queue line', '#side .q-row [data-action="task-ref"]', toWorker);
  // Still folded: the jumps did not open it.
  assert.equal(await app.evaluate("document.querySelector('#win').classList.contains('ins-min')"), true);
});

const LONG_STATE = JSON.stringify({
  version: 1, counters: { task: 5, worker: 1 },
  workers: [{ id: 'W-01', title: 'T-0001 title', model: 'opus', accountId: null, sessionId: null, cwd: os.tmpdir(), repo: 'demo', status: 'idle', statusText: '', contextTokens: 0, taskIds: ['T-0001'], createdAt: ago(60), lastActiveAt: ago(5), knowledge: '' }],
  tasks: [
    seedTask('T-0001', { title: 'One path after a merge for GitHub and for local repositories alike', status: 'paused', finishedAt: null }),
    seedTask('T-0002', { repo: 'a-repository-with-a-long-name', workerId: null, status: 'blocked', afterTaskId: 'T-0001', finishedAt: null, summary: null }),
    seedTask('T-0003', { repo: 'a-repository-with-a-long-name', workerId: null, status: 'blocked', afterTaskId: 'T-0001', held: true, finishedAt: null, summary: null }),
    seedTask('T-0004', { status: 'pr_open', prUrl: 'https://github.com/o/r/pull/572', prState: 'OPEN' }),
    seedTask('T-0005', { repo: 'a-repository-with-a-long-name', workerId: null, status: 'blocked', afterTaskId: 'T-0004', finishedAt: null, summary: null }),
  ],
});

for (const language of ['en', 'ko']) flow(`a waiting row shows the task or PR it starts after at the sidebar's default and least width, in ${language} (T-0664)`, { settings: { language }, files: { 'data/state.json': LONG_STATE } }, async (app) => {
  await app.size(1440, 900);
  await app.until("document.querySelectorAll('#side .q-row .tref').length === 2 && !!document.querySelector('#side .q-row .ref-pr')", 'the waiting rows with their chips and the PR number');
  for (const w of [236, 200]) {
    await app.evaluate(`document.querySelector('#win').style.setProperty('--sidebar-w', '${w}px'); return 1;`);
    // The whole chip or number inside its line, the repository given way to it, and the line as high as its text.
    await app.until(`return document.querySelector('#side .q-row').getBoundingClientRect().width < ${w} && [...document.querySelectorAll('#side .q-row small')].every((el) => {
      const s = el.getBoundingClientRect(), c = el.querySelector('.tref, .ref-pr').getBoundingClientRect(), lead = el.querySelector('.ref-lead').getBoundingClientRect();
      return c.width > 0 && c.left >= s.left - 0.5 && c.right <= s.right + 0.5 && c.top < s.bottom && c.bottom > s.top && lead.top >= s.bottom - 0.5 && s.height < 20;
    })`, `the task id or PR number in full on every waiting row at ${w}px`);
  }
  // With room for both, the repository is back on the line.
  await app.evaluate("document.querySelector('#win').style.setProperty('--sidebar-w', '480px'); return 1;");
  await app.until("return (() => { const el = document.querySelector('#side .q-row .ref-pr').closest('small'); return Math.abs(el.querySelector('.ref-lead').getBoundingClientRect().top - el.getBoundingClientRect().top) < 2; })()", 'the repository beside the PR number at 480px');
  // On the board the title is cut inside its card.
  await app.click('#views button[data-v="board"]');
  await app.until(`return (() => { const t = [...document.querySelectorAll('#board-main .bcard .tref-t')]; return t.length === 2 && t.every((e) => e.getBoundingClientRect().right <= e.closest('.bcard').getBoundingClientRect().right); })()`, 'the titles inside their cards');
});

// UI audit T-0384, items L1-L12 and H1-H20 (T-0396). Sample controls are put on the page with the app's own classes,
// over everything, so each is measured as the stylesheet draws it: in the real screens some only show in a dock, a
// dialog or a theme editor.
const FIXTURE = (html) => `document.getElementById('fx')?.remove();
  const d = document.createElement('div');
  d.id = 'fx';
  d.style.cssText = 'position: fixed; left: 0; top: 0; z-index: 2147483647; display: grid; grid-template-columns: repeat(8, 96px); grid-auto-rows: 72px; place-items: center; background: var(--bg-canvas)';
  d.innerHTML = ${JSON.stringify(html)};
  document.body.append(d);
  return 1;`;

flow('the view tabs turn into icons whenever their names do not fit the strip, and a narrow pane puts its tabs on a line of their own (T-0396)', {}, async (app) => {
  // Every tab inside the row and on one line, as icons with tooltips or with their names.
  await app.evaluate(`window.__tabs = () => {
    const v = document.querySelector('#views'), r = v.getBoundingClientRect(), bs = [...v.querySelectorAll(':scope > button')];
    const top = bs[0].getBoundingClientRect().top;
    const out = bs.filter((b) => { const x = b.getBoundingClientRect(); return x.right > r.right + 0.5 || Math.abs(x.top - top) > 0.5; }).map((b) => b.dataset.v);
    return { icons: v.classList.contains('icons'), out, tips: bs.every((b) => !!b.dataset.tip) };
  }; return 1;`);
  for (const w of [960, 1000, 1050, 1280]) {
    await app.size(w, 800);
    await app.until('!__tabs().out.length', `every view tab in sight at ${w}px`);
    const got = JSON.parse(await app.evaluate('return JSON.stringify(__tabs());'));
    if (got.icons) assert.ok(got.tips, `icons at ${w}px say their names on hover`);
  }
  // With the sidebar folded the strip has room: the names come back (how wide they are depends on the machine's fonts,
  // so a fixed width with the sidebar open is not a sure fit).
  await app.click('#side-toggle');
  await app.until('!__tabs().out.length && !__tabs().icons', 'the names back with the sidebar folded');
  await app.click('#side-toggle');
  // Away on, with the strip's chips folded (its first step, T-0470): the cup and its count, no word. Folded here, in
  // the same call, so the check does not hang on whether this window's fonts leave room.
  await app.size(1050, 800);
  const away = JSON.parse(await app.evaluate(`const b = document.querySelector('#away-btn'); const bar = b.parentElement, had = bar.classList.contains('fold-chips'); bar.classList.add('fold-chips'); b.classList.add('on'); const n = b.querySelector('.n'); n.hidden = false; n.textContent = '3';
    const lg = parseFloat(getComputedStyle(b).getPropertyValue('--control-lg'));
    const out = { square: Math.abs(b.getBoundingClientRect().width - lg) < 0.5, label: getComputedStyle(b.querySelector('.al')).display, n: getComputedStyle(n).position };
    b.classList.remove('on'); n.hidden = true; bar.classList.toggle('fold-chips', had); return JSON.stringify(out);`));
  assert.deepEqual(away, { square: true, label: 'none', n: 'absolute' });
  // Two Worker panes at the narrowest window that shows two: ⋯ and close stay inside the header.
  await app.evaluate(FIXTURE(`<div class="content panes" style="grid-column: 1 / -1; width: 520px; height: 64px"><div class="wk-session"><div class="shead">
    <span class="st"><b>W-01 A task with a long title</b><small>repo · agent/t-0001</small></span><div class="seg seg-lg ws-tabs" role="tablist"><button>Chat</button><button>Changes</button><button>Summary</button></div>
    <div class="osplit"><button class="osplit-main"><span class="ebadge">VS</span><span class="osplit-l">Open</span></button><button class="osplit-more">v</button></div>
    <button class="btn btn-icon btn-lg" id="fx-more">⋯</button><button class="btn btn-icon btn-lg pclose" id="fx-close">x</button></div></div><div class="wk-session"></div></div>`));
  const head = JSON.parse(await app.evaluate(`const h = document.querySelector('#fx .shead').getBoundingClientRect(), box = (q) => document.querySelector(q).getBoundingClientRect();
    return JSON.stringify({ more: box('#fx-more').right <= h.right + 0.5, close: box('#fx-close').right <= h.right + 0.5, tabsBelow: box('#fx .ws-tabs').top > box('#fx-close').bottom - 0.5 });`));
  assert.deepEqual(head, { more: true, close: true, tabsBelow: true });
});

// UI audit T-0468, H1 and M2 (T-0470): the strip folds in steps by the room it has, so nothing on it is clipped or runs
// into what follows, at any width and on every frame of the sidebar folding.
const at = (mins) => new Date(Date.now() + mins * 60_000).toISOString();
const usageAcc = (id, used) => ({ id, label: `Team ${id}`, kind: 'token', plan: 'team', provider: 'claude', tokenEnc: '', planLabel: null, windowMins: null, usageSource: 'probe', limitedUntil: null, lastAssignedAt: null, lastError: null, usageBackoffUntil: null, usageUpdatedAt: at(-2), fiveHour: { utilization: used, resetsAt: at(70) }, sevenDay: { utilization: 41, resetsAt: at(4500) }, paused: false, pausedUntil: null });
const STRIP = `window.__strip = () => {
  const bar = document.querySelector('.toolbar'), end = bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingRight);
  const kids = [...bar.children].filter((e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility !== 'hidden');
  const v = document.querySelector('#views'), u = document.querySelector('#usage');
  const bad = [];
  if ([...v.children].some((b) => b.getBoundingClientRect().right > v.getBoundingClientRect().right + 0.5)) bad.push('tabs clipped');
  if (u.scrollWidth > u.clientWidth + 0.5) bad.push('rings clipped');
  if (kids.some((e) => e.getBoundingClientRect().right > end + 0.5)) bad.push('past the end');
  for (let i = 0; i + 1 < kids.length; i++) if (kids[i].getBoundingClientRect().right > kids[i + 1].getBoundingClientRect().left + 0.5) bad.push(kids[i].id + ' over ' + kids[i + 1].id);
  const shown = (q) => [...u.querySelectorAll(q)].filter((e) => e.getClientRects().length).map((e) => e.textContent);
  return { bad, steps: ['fold-chips', 'fold-rings', 'fold-start'].filter((c) => bar.classList.contains(c)).concat(v.classList.contains('icons') ? ['icons'] : []), rings: shown('.uacct').length, count: shown('.ucount').join() };
}; return 1;`;

flow('the top strip folds in steps by the room it has, with nothing clipped or overlapping, and unfolds when the room comes back (T-0470)', { settings: { language: 'ko', accounts: [usageAcc('a', 93), usageAcc('b', 30), usageAcc('c', 20), usageAcc('d', 10)] } }, async (app) => {
  await app.until("document.querySelectorAll('#usage .uacct').length === 4 && !document.querySelector('#usage-warn').hidden", 'four rings and the warning chip');
  await app.evaluate(STRIP);
  const look = () => app.evaluate('return JSON.stringify(__strip());').then(JSON.parse);
  for (const w of [960, 1000, 1110, 1150, 1240, 1440]) {
    await app.size(w, 800);
    await app.until('!__strip().bad.length', `nothing clipped or overlapping on the strip at ${w}px`);
  }
  // Wide, nothing folds.
  assert.deepEqual((await look()).steps, [], 'nothing folded at 1440px');
  // Narrow, the rings after the first two go into the count, and the tabs are icons that say their names.
  await app.size(1000, 800);
  await app.until("__strip().steps.includes('fold-rings') && !__strip().bad.length", 'the rings folded at 1000px');
  const folded = await look();
  assert.deepEqual([folded.rings, folded.count], [2, '+2']);
  assert.ok(await app.evaluate("return [...document.querySelectorAll('#views > button')].every((b) => !document.querySelector('#views').classList.contains('icons') || !!b.dataset.tip);"), 'icon tabs say their names');
  // And back.
  await app.size(1440, 800);
  await app.until("!__strip().steps.length && __strip().rings === 4", 'all unfolded at 1440px');
  // Folding and opening the sidebar: no frame where the tabs on their way run into the palette button or a chip.
  await app.size(1280, 800);
  await app.until('!__strip().bad.length', 'the strip at 1280px');
  for (const k of ['folding', 'opening']) {
    const worst = await app.evaluate(`document.querySelector('#side-toggle').click(); const seen = new Set(); const t0 = performance.now();
      const slow = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--dur-slow')) || 0;
      while (performance.now() - t0 < slow * 2 + 200) { await new Promise((r) => requestAnimationFrame(r)); for (const b of __strip().bad) seen.add(b); }
      return [...seen].join(', ');`);
    assert.equal(worst, '', `every frame of the sidebar ${k}`);
  }
  // The board keeps the tabs where the open sidebar had them; the last step still takes them to the strip's start.
  await app.click('#views [data-v="board"]');
  await app.size(1000, 800);
  await app.until('!__strip().bad.length', 'nothing clipped on the board at 1000px');
});

flow('with two accounts on and one off, the folded rings keep the count of the one off (T-0470)', { settings: { language: 'ko', accounts: [usageAcc('a', 93), usageAcc('b', 30), { ...usageAcc('c', 10), paused: true }] } }, async (app) => {
  await app.until("document.querySelectorAll('#usage .uacct').length === 2", 'two rings');
  await app.evaluate(STRIP);
  for (const w of [1000, 1440]) {
    await app.size(w, 800);
    await app.until("!__strip().bad.length && __strip().rings === 2 && __strip().count === '+1'", `two rings and +1 at ${w}px`);
  }
});

flow('small controls take a click 24px across, chips and badges hold large text, and menus and dialogs fit the window (T-0396)', { settings: { fontSize: 20 } }, async (app) => {
  await app.size(1280, 800);
  const ctl = (k, ax, html) => `<div data-k="${k}" data-ax="${ax}" style="position: relative; width: 72px; height: 48px; display: grid; place-items: center">${html}</div>`;
  await app.evaluate(FIXTURE([
    ctl('H1 terminal tab close', 'xy', '<button class="btn btn-icon btn-mark btn-ghost tm-close" data-m></button>'),
    ctl('H2 shell pick', 'xy', '<button class="tm-ib tm-pick" data-m></button>'),
    ctl('H3 terminal header button', 'xy', '<button class="btn btn-icon btn-ghost tm-ib" data-m></button>'),
    ctl('H4 dock hide', 'xy', '<button class="dock-ib" data-m></button>'),
    ctl('H5 trigger chip x', 'xy', '<button class="btn btn-icon btn-mark btn-ghost achip-x" data-m></button>'),
    ctl('H6 shell ask', 'y', '<button class="sh-ask" data-m>Ask</button>'),
    ctl('H7 side model', 'y', '<button class="dd-btn dd-sm sq-pick" data-m>Opus</button>'),
    ctl('H8 bookmark', 'xy', '<div style="position: relative; width: 40px; height: 24px"><button class="mcorner" data-m></button></div>'),
    ctl('H9 bots header', 'xy', '<span class="bot-hacts"><button class="btn btn-icon btn-ghost row-act" data-m></button></span>'),
    ctl('H9 bots fold', 'xy', '<span class="bot-hacts"><button class="btn btn-icon btn-ghost disc" data-m></button></span>'),
    ctl('H10 swatch', 'xy', '<button class="te-sw" data-m></button>'),
    ctl('H12 colour bar', 'y', '<div class="cp-bar" style="width: 60px" data-m></div>'),
    ctl('H13 retry', 'y', '<button class="cpop-retry" data-m>Retry</button>'),
    ctl('H14 risk badge', 'y', '<div class="dec" style="padding: 0; background: none; box-shadow: none"><button class="pill pb-badge" data-m>Risk</button></div>'),
    ctl('H15 seen box', 'xy', '<label class="xck-w"><input type="checkbox" class="xck" data-m></label>'),
    ctl('H16 thumbnail', 'y', '<span class="fchip"><button class="fthumb" data-m></button></span>'),
    ctl('H17 more lines', 'y', '<button class="btn btn-sm btn-ghost o-more" data-m>+3 lines</button>'),
    ctl('H17 fold', 'y', '<div style="display: flex"><button class="sh-fold" data-m>Fold</button></div>'),
    ctl('H18 bot trigger', 'y', '<button class="bh-trig" data-m><span class="achip">Daily</span></button>'),
    ctl('H19 sidebar handle', 'x12', '<div class="rz" style="height: 40px" data-m></div>'),
    ctl('H19 dock handle', 'y12', '<div style="position: relative; width: 72px; height: 24px"><div class="edge-rz h" data-m></div></div>'),
    ctl('H19 tray handle', 'y12', '<div style="width: 60px"><div class="dtray-grab" data-m></div></div>'),
  ].join('')));
  // The click lands on the control 11px (5.5px for a 12px handle) either side of its middle.
  const missed = await app.evaluate(`const out = [];
    for (const c of document.querySelectorAll('#fx [data-k]')) {
      const el = c.querySelector('[data-m]'), r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const d = c.dataset.ax.endsWith('12') ? 5.5 : 11;
      const at = (x, y) => { const t = document.elementFromPoint(x, y); return !!t && (t === el || el.contains(t) || t === el.closest('label')); };
      const ok = (c.dataset.ax.includes('x') ? at(cx - d, cy) && at(cx + d, cy) : true) && (c.dataset.ax.includes('y') ? at(cx, cy - d) && at(cx, cy + d) : true);
      if (!ok) out.push(c.dataset.k + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    }
    return out.join(', ');`);
  assert.equal(missed, '', 'controls with a click area under 24px');
  // At 20px text: chips grow with their text and the counts stay inside their 16px badges (L4, L5).
  await app.evaluate(FIXTURE(['<button class="dock-tab">Terminal</button>', '<button class="tm-tab"><span>pwsh</span></button>', '<button class="tm-tb">Clear</button>',
    '<span class="fchip">notes.md</span>', '<span class="achip">Daily</span>', '<span class="prchip">#12</span>', '<span class="rep-l"><a>PR</a></span>',
    '<button class="cpop-retry">Retry</button>', '<button class="script-run">Run</button>',
    '<button class="tbtn" style="position: relative"><span class="n">12</span></button>', '<span class="bnd-n">12</span>', '<span class="df-h"><span class="st">M</span></span>',
    '<span class="awaybtn"><span class="n">12</span></span>', '<span class="side-rail"><span class="rail-btn"><span class="n">12</span></span></span>'].join('')));
  const spill = await app.evaluate(`const out = [];
    for (const el of document.querySelectorAll('#fx > *')) {
      // A box at least as tall as its text's glyphs (1.2 times the font size), whatever line height it sets.
      const t = el.querySelector('.n, .st') ?? el, glyph = parseFloat(getComputedStyle(t).fontSize);
      if (t.getBoundingClientRect().height + 0.5 < glyph * 1.2) out.push(t.className + ' ' + Math.round(t.getBoundingClientRect().height) + ' < ' + Math.round(glyph * 1.2));
    }
    return out.join(', ');`);
  assert.equal(spill, '', 'text taller than its box');
  // A menu with a long warning stays inside a narrow window; a dialog's body scrolls (L9, L10).
  await app.size(900, 800);
  await app.evaluate(FIXTURE(`<div class="menu" id="fx-menu" style="position: fixed; left: 8px; top: 8px"><div class="menu-warn">${'A warning that goes on for a long time '.repeat(6)}</div></div>
    <div class="dlg" id="fx-dlg" style="height: 200px"><div class="pp-hd">Title</div><div class="pp-bd"><div style="height: 600px"></div></div></div>`));
  const fit = JSON.parse(await app.evaluate(`const m = document.querySelector('#fx-menu').getBoundingClientRect(), b = document.querySelector('#fx-dlg .pp-bd');
    return JSON.stringify({ menu: m.right <= innerWidth && m.width <= 360.5, body: getComputedStyle(b).overflowY });`));
  assert.deepEqual(fit, { menu: true, body: 'auto' });
  await app.evaluate("document.getElementById('fx').remove(); return 1;");
});

flow('a PR pill keeps its green in a result row, and the answer row of a card in a tray reaches both its edges (T-0652)', {}, async (app) => {
  await app.size(1280, 800);
  await app.evaluate(FIXTURE(`<div class="res" style="grid-column: 1 / 4"><span class="body"><span class="res-t"><b>Task</b></span><span><span class="pill" data-tone="pr-open">Open</span></span></span></div><span class="pill" data-tone="pr-open" id="fx-pill">Open</span>
    <div class="dtray" style="position: static; grid-column: 1 / 6; width: 400px"><div class="dec" id="fx-dec"><div class="btns perm" id="fx-row"><button class="btn">Deny</button></div></div></div>`));
  const got = JSON.parse(await app.evaluate(`const color = (q) => getComputedStyle(document.querySelector(q)).color, c = document.querySelector('#fx-dec'), pad = parseFloat(getComputedStyle(c).paddingLeft), edge = parseFloat(getComputedStyle(document.querySelector('#fx-row')).marginLeft);
    const card = c.getBoundingClientRect(), row = document.querySelector('#fx-row').getBoundingClientRect();
    return JSON.stringify({ pill: color('#fx .res .pill') === color('#fx-pill'), left: Math.round(row.left - card.left - pad - edge - c.clientLeft), even: Math.abs((row.left - card.left) - (card.right - row.right)) < 1 });`));
  assert.deepEqual(got, { pill: true, left: 0, even: true });
});

// An svg of only a `<use>` with no size rule is 300×150, and grew the script form's folder button (T-0418): on each
// view and each tab of the right sidebar, no icon in a button is larger than 24px.
flow('no icon in a button grows past 24px on any view or right sidebar tab (T-0418)', { repos: ['demo'] }, async (app) => {
  await app.say('@fake task - Write the release notes\n@@fake result Wrote the release notes.');
  await app.until("window.ide.call('state').then((s) => s.tasks.some((x) => x.status === 'done'))", 'the task done');
  const big = `return [...document.querySelectorAll('button svg, [role="button"] svg')].filter((s) => s.getClientRects().length)
    .map((s) => ({ s, r: s.getBoundingClientRect() })).filter(({ r }) => r.width > 24 || r.height > 24)
    .map(({ s, r }) => (s.closest('button, [role="button"]').className || s.closest('button, [role="button"]').id) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));`;
  const seen = {};
  for (const v of ['inbox', 'memo', 'mark', 'files', 'script']) {
    if (await app.evaluate(`return document.querySelector('#ins-tab-${v}').getAttribute('aria-selected') !== 'true' || document.querySelector('#win').classList.contains('ins-min');`))
      await app.click(`#ins-tab-${v}`);
    await app.until(`document.querySelector('#ins-tab-${v}').getAttribute('aria-selected') === 'true' && !document.querySelector('#win').classList.contains('ins-min')`, `the ${v} tab`);
    seen[v] = await app.evaluate(big);
    if (v !== 'script') continue;
    // The new script's folder button is a compact control on the line of its Save button.
    await app.until("!!document.querySelector('#chat-ins .script-f .sh-cwd')", 'the script form');
    const f = await app.evaluate(`const r = (q) => document.querySelector('#chat-ins .script-f ' + q).getBoundingClientRect();
      const c = r('.sh-cwd'), s = r('[data-action="script-save"]'); return { h: c.height <= s.height, mid: Math.abs((c.top + c.bottom) - (s.top + s.bottom)) <= 2 };`);
    assert.deepEqual(f, { h: true, mid: true }, 'the folder button no taller than Save, on its line');
  }
  for (const v of ['worker', 'repo', 'memory', 'board', 'bots', 'monitor']) {
    if (!(await app.evaluate(`return !!document.querySelector('#views [data-v="${v}"]');`))) continue;
    await app.click(`#views [data-v="${v}"]`);
    await app.until(`document.querySelector('#views [data-v="${v}"]').getAttribute('aria-selected') === 'true'`, `the ${v} view`);
    seen[v] = await app.evaluate(big);
  }
  assert.deepEqual(Object.fromEntries(Object.entries(seen).filter(([, l]) => l.length)), {});
});

// Two control sizes by place (T-0433, shared/controlSize): 28 in a row, card or popup, 32 in a pane head, Settings or
// a dialog foot, and a 20 mark inside a field or chip; a dropdown trigger in a row is 28 like its neighbours.
flow('controls come in two sizes by place: 28 in a row or popup, 32 in a head or foot, 20 for a mark (T-0433)', {}, async (app) => {
  const one = (id, html) => `<div><button type="button" id="${id}" ${html}</button></div>`;
  await app.evaluate(FIXTURE([
    one('c-row', 'class="btn btn-icon btn-ghost"><svg><use href="#s-x"/></svg>'),
    one('c-head', 'class="btn btn-icon btn-lg"><svg><use href="#s-x"/></svg>'),
    one('c-mark', 'class="btn btn-icon btn-mark btn-ghost"><svg><use href="#s-x"/></svg>'),
    one('c-sm', 'class="btn btn-sm">Go'),
    one('c-lg', 'class="btn btn-lg">Go'),
    one('c-dd', 'class="dd-btn dd-sm"><span>Opus</span><svg><use href="#s-updown"/></svg>'),
  ].join('')));
  const size = await app.evaluate(`const o = {}; for (const b of document.querySelectorAll('#fx button')) { const r = b.getBoundingClientRect(); o[b.id] = b.id === 'c-sm' || b.id === 'c-lg' || b.id === 'c-dd' ? Math.round(r.height) : Math.round(r.width) + 'x' + Math.round(r.height); } return o;`);
  assert.deepEqual(size, { 'c-row': '28x28', 'c-head': '32x32', 'c-mark': '20x20', 'c-sm': 28, 'c-lg': 32, 'c-dd': 28 });
});

flow('every sidebar section keeps 10px under its heading and 20px before the next one (T-0419)', { repos: ['demo'] }, async (app) => {
  await app.say('@fake task - hold=1 Write the release notes');
  await app.until("window.ide.call('state').then((s) => s.tasks.some((x) => x.held))", 'the task held');
  await app.say('@fake task - Keep going\n@@fake steps Find | Fix\n@@fake step 1\n@@fake silent');
  await app.until("[...document.querySelectorAll('#side .side-sec')].filter((s) => s.getClientRects().length && s.querySelector('h4 + *')).length >= 2", 'Running and Queue with rows');
  const m = await app.evaluate(`const secs = [...document.querySelectorAll('#side .side-sec')].filter((s) => s.getClientRects().length);
    const head = secs.filter((s) => s.querySelector('h4 + *')).map((s) => { const h = s.querySelector('h4'); return s.dataset.sec + ' ' + Math.round(h.nextElementSibling.getBoundingClientRect().top - h.getBoundingClientRect().top - h.getBoundingClientRect().height + parseFloat(getComputedStyle(h).paddingBottom)); });
    const between = secs.slice(1).map((s, i) => Math.round(s.getBoundingClientRect().top - secs[i].getBoundingClientRect().bottom));
    return { head, between };`);
  for (const x of m.head) assert.equal(x.split(' ')[1], '10', 'heading text to first card: ' + x);
  for (const x of m.between) assert.equal(x, 20, 'section to next heading');
});

flow('a sidebar heading\'s buttons stay whole at the top of the scroll area, and the resource chip\'s figures sit in its middle (T-0436)', {}, async (app) => {
  await app.until("document.querySelector('#side h4 [data-action=\"bot-new\"]') && !document.getElementById('res-btn').hidden && document.querySelector('#res-btn b')?.textContent", 'New bot and the chip');
  const m = await app.evaluate(`const box = (q) => document.querySelector(q).getBoundingClientRect();
    const scroll = box('.side-scroll'), panel = box('.side-panel'), head = box('#side .side-sec h4');
    const cut = [...document.querySelectorAll('#side .side-sec h4 button')].filter((b) => b.getClientRects().length && b.getBoundingClientRect().top < scroll.top).map((b) => b.dataset.action);
    const chip = box('#res-btn'), rin = box('#res-btn .rin');
    return { cut, head: Math.round(head.top - panel.top), above: rin.top - chip.top, below: chip.bottom - rin.bottom };`);
  assert.deepEqual(m.cut, [], 'heading buttons above the scroll area\'s edge');
  assert.equal(m.head, 10, 'the first heading where it was');
  assert.ok(Math.abs(m.above - m.below) <= 0.5, `the chip's figures in its middle: ${m.above} above, ${m.below} below`);
});

flow('capture_app_screen: a picture of the window and what it shows, changing nothing (T-0511)', {}, async (app) => {
  await app.size(1100, 700);
  await app.evaluate("localStorage.setItem('oma.insW', '333'); localStorage.setItem('oma.quick.recent', '[\"typed\"]'); return 1;");
  await app.evaluate("await window.ide.call('e2e:window', { show: true }); return 1;");
  const text = await app.evaluate("return await window.ide.call('e2e:capture');");
  const [head, ...json] = text.split('\n');
  const state = JSON.parse(json.join('\n'));
  assert.equal(state.ui.view, 'chat');
  assert.equal(state.ui.theme, 'dark');
  assert.equal(state.ui.page.w, 1100);
  assert.equal(state.ui.stored['oma.insW'], 333);
  assert.ok(!text.includes('typed'), 'only layout keys are reported');
  for (const id of ['sidebar', 'side-rail', 'content:chat', 'chat-ins']) assert.ok(state.ui.regions.some((r) => r.id === id && r.w > 0), `${id} is measured`);
  const file = /^Picture: (.+\.png) \(/.exec(head)?.[1];
  assert.ok(file && fs.statSync(file).size > 1000, `a PNG was saved: ${head}`);
  assert.equal(await app.evaluate("return document.querySelector('#views button[aria-selected=\"true\"]')?.dataset.v;"), 'chat');
});

flow('a composer fits its text again when the text size changes, on screen or not (T-0644)', {}, async (app) => {
  await app.until("!!document.querySelector('#chat-input')?.getClientRects().length", 'the composer');
  await app.evaluate("document.querySelector('#chat-input').focus(); return 1;");
  await app.cdp('Input.insertText', { text: 'one\ntwo\nthree\nfour' });
  const fit = "const i = document.querySelector('#chat-input'); return { h: i.clientHeight, need: i.scrollHeight };";
  const small = await app.evaluate(fit);
  const size = (n) => app.evaluate(`await window.ide.call('settings:save', { fontSize: ${n} }); return 1;`);
  await size(20);
  await app.until(`const i = document.querySelector('#chat-input'); return i.clientHeight > ${small.h} && i.scrollHeight <= i.clientHeight;`, 'all four lines at the larger size', undefined, fit);
  // Changed while another view is open: it fits once it is back.
  await app.click('#views button[data-v="worker"]');
  await size(13);
  await app.until("getComputedStyle(document.documentElement).getPropertyValue('--ui-font-size').trim() === '13px'", 'the size back');
  await app.click('#views button[data-v="chat"]');
  await app.until(`return document.querySelector('#chat-input').clientHeight === ${small.h};`, 'the height it had', undefined, fit);
});
