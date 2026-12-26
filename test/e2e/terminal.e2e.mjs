// End-to-end flows: Shell runs: the side terminal, lines run with !, saved scripts, the dock and the side question.
// Each flow starts the built app on its own empty profile with fake agents and a stand-in for gh. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { flow, waitFor } from './harness.mjs';

flow('a saved script shows its command, runs only from its Run button into the chat, and is edited and deleted', {}, async (app) => {
  await app.click('[data-action="ins-tab"][data-v="script"]');
  await app.until("!!document.querySelector('#chat-ins [data-keep=\"script-name-new\"]')", 'the new script form');
  // Saving does not run it: nothing is in the chat until Run.
  await app.evaluate("document.querySelector('#chat-ins [data-keep=\"script-name-new\"]').value = 'Say hello'; const c = document.querySelector('#chat-ins [data-keep=\"script-cmd-new\"]'); c.value = 'echo first-line\\necho saved-script-ok'; c.focus(); return 1;");
  await app.key('Enter', 'Enter', 13);
  await app.until("document.querySelectorAll('#chat-ins .memo.script').length === 1", 'the saved script');
  assert.equal(await app.evaluate("return document.querySelector('#chat-ins .memo.script .script-cmd').innerText;"), 'echo first-line\necho saved-script-ok');
  assert.equal(await app.evaluate("return document.querySelectorAll('#chat-thread .sh-run').length;"), 0);
  assert.equal(await app.evaluate("return document.querySelector('#chat-ins [data-keep=\"script-name-new\"]').value;"), '');
  // Run: its block in the chat, named, with both lines' output.
  await app.click('#chat-ins .memo.script [data-action="script-run"]');
  await app.until("!!document.querySelector('#chat-thread .sh-run:not(.live)')", 'the run ended');
  const block = await app.evaluate("const b = document.querySelector('#chat-thread .sh-run'); return { name: b.querySelector('.sh-name')?.innerText, out: b.querySelector('.sh-out')?.innerText, code: b.querySelector('header code').innerText };");
  assert.equal(block.name, 'Say hello');
  assert.match(block.out, /first-line[\s\S]*saved-script-ok/);
  assert.match(block.code, /^echo first-line \+1 line$/);
  // Edit: the form holds what is saved; Enter in the name saves the change.
  await app.click('#chat-ins .memo.script [data-action="script-edit"]');
  await app.until("document.activeElement?.matches('#chat-ins [data-keep^=\"script-name-\"]:not([data-keep=\"script-name-new\"])')", 'the edit form');
  await app.evaluate("const n = document.activeElement; n.value = 'Say hi'; return 1;");
  await app.key('Enter', 'Enter', 13);
  await app.until("document.querySelector('#chat-ins .memo.script.open p')?.innerText === 'Say hi'", 'the renamed script');
  // Delete asks first.
  await app.click('#chat-ins .memo.script [data-action="script-remove"]');
  assert.equal(await app.evaluate("return document.querySelectorAll('#chat-ins .memo.script').length;"), 1);
  await app.click('#chat-ins .memo.script [data-action="script-remove"]');
  await app.until("!document.querySelector('#chat-ins .memo.script')", 'the script deleted');
});

flow('copy buttons write a saved script, a run with its output and a code block, and show a tick for a while', {}, async (app) => {
  await app.evaluate("window.__copied = []; navigator.clipboard.writeText = async (t) => { window.__copied.push(t); }; return 1;");
  await app.click('[data-action="ins-tab"][data-v="script"]');
  await app.until("!!document.querySelector('#chat-ins [data-keep=\"script-name-new\"]')", 'the new script form');
  await app.evaluate("document.querySelector('#chat-ins [data-keep=\"script-name-new\"]').value = 'Say hello'; document.querySelector('#chat-ins [data-keep=\"script-cmd-new\"]').value = 'echo hello\\necho again'; return 1;");
  await app.click('#chat-ins [data-action="script-save"][data-id="new"]');
  await app.until("document.querySelectorAll('#chat-ins .memo.script').length === 1", 'the saved script');
  // The script: its whole command, then a tick on an icon-only button that says so.
  await app.evaluate("document.querySelector('#chat-ins .memo.script [data-action=\"script-copy\"]').click(); return 1;");
  await app.until("window.__copied.length === 1", 'the script copied');
  assert.equal(await app.evaluate('return window.__copied[0];'), 'echo hello\necho again');
  await app.until("document.querySelector('#chat-ins [data-action=\"script-copy\"]')?.matches('.copied')", 'the copied tick');
  const btn = await app.evaluate("const b = document.querySelector('#chat-ins [data-action=\"script-copy\"]'); return { use: b.querySelector('use').getAttribute('href'), label: b.getAttribute('aria-label'), text: b.innerText.trim() };");
  assert.equal(btn.use, '#s-tick');
  assert.equal(btn.label, 'Copied');
  assert.equal(btn.text, '');
  await app.until("!document.querySelector('#chat-ins [data-action=\"script-copy\"]').matches('.copied') && document.querySelector('#chat-ins [data-action=\"script-copy\"] use').getAttribute('href') === '#s-copy'", 'the copy icon back');
  // A finished run: its command and its output.
  await app.click('#chat-ins .memo.script [data-action="script-run"]');
  await app.until("!!document.querySelector('#chat-thread .sh-run:not(.live) [data-action=\"shell-copy\"]')", 'the finished run');
  await app.click('#chat-thread .sh-run [data-action="shell-copy"]');
  await app.until("window.__copied.length === 2", 'the run copied');
  assert.match(await app.evaluate('return window.__copied[1];'), /^\$ echo hello[\s\S]*hello[\s\S]*again/);
  // A code block in a reply: only its code.
  await app.say('@fake say Check: ```sh gh pr checks 212 --watch```');
  await app.until("!!document.querySelector('#chat-thread .code [data-action=\"code-copy\"]')", 'the code block bar');
  await app.evaluate("document.querySelector('#chat-thread .code [data-action=\"code-copy\"]').click(); return 1;");
  await app.until("window.__copied.length === 3", 'the code copied');
  assert.equal(await app.evaluate('return window.__copied[2].trim();'), 'gh pr checks 212 --watch');
  // Refused by the clipboard: the code is selected instead.
  await app.evaluate("navigator.clipboard.writeText = () => Promise.reject(new Error('denied')); document.execCommand = () => false; document.querySelector('#chat-thread .code [data-action=\"code-copy\"]').click(); return 1;");
  await app.until("String(getSelection()).trim() === 'gh pr checks 212 --watch'", 'the code selected');
  // A block with no language has no bar, only its copy button over the code (T-0472, audit L5).
  await app.say('@fake say Plain: ``` echo bare```');
  const bare = "document.querySelector('#chat-thread .code.bare')";
  await app.until(`!!${bare}`, 'the block with no language');
  assert.deepEqual(await app.evaluate(`return [!!${bare}.querySelector('.code-h'), getComputedStyle(${bare}.querySelector('.code-copy')).position];`), [false, 'absolute']);
  await app.evaluate(`${bare}.querySelector('[data-action="code-copy"]').click(); return 1;`);
  await app.until("String(getSelection()).trim() === 'echo bare'", 'the bare code selected');
});

// The line mode: the real terminal turned off (as when node-pty does not load).
flow('the side terminal runs lines apart from the chat in the dock under it, recalls them with the up arrow, folds stderr and clears', { env: { OMA_PTY: '0' } }, async (app) => {
  // Ctrl+` opens it with its input focused, in the dock between the chat and the composer.
  await app.key('Backquote', '`', 192, 2);
  await app.until("!document.querySelector('#tm').hidden && document.activeElement?.id === 'tm-input'", 'the open terminal');
  assert.equal(await app.evaluate("return document.querySelector('#dock-tab-tm').getAttribute('aria-selected');"), 'true');
  // In use, the dock gets a grey edge and its input no accent line under it (T-0169).
  const edges = await app.evaluate(`const dock = document.querySelector('#dock'), c = document.querySelector('#tm .tm-c');
    const on = { dock: getComputedStyle(dock).boxShadow, line: getComputedStyle(c).boxShadow };
    document.querySelector('#chat-input').focus();
    const off = { dock: getComputedStyle(dock).boxShadow, line: getComputedStyle(c).boxShadow };
    document.querySelector('#tm-input').focus();
    return { on, off };`);
  assert.notEqual(edges.on.dock, edges.off.dock, `the dock's edge shows the focus: ${JSON.stringify(edges)}`);
  assert.equal(edges.on.line, edges.off.line, `no line under the input on focus: ${JSON.stringify(edges)}`);
  assert.ok(!edges.on.line.includes('-2px'),`no accent line under the input: ${edges.on.line}`);
  // The dock covers nothing: the chat ends above it, and it ends above the composer (once it has come up, T-0310).
  await app.until("!document.querySelector('#dock').getAnimations().length", 'the dock up');
  const layout = await app.evaluate("const r = (s) => document.querySelector(s).getBoundingClientRect(); return { chat: r('#chat-thread').bottom, top: r('#dock').top, bottom: r('#dock').bottom, composer: r('#chat-form').top };");
  assert.ok(layout.chat <= layout.top + 0.5, `the chat ends above the dock: ${JSON.stringify(layout)}`);
  assert.ok(layout.bottom <= layout.composer, `the dock ends above the composer: ${JSON.stringify(layout)}`);
  // "in <folder>" is one run of text (no gap before the words after the folder).
  assert.equal(await app.evaluate("return document.querySelectorAll('#tm-cwd > .sh-cwd-t').length;"), 1);
  await app.evaluate("document.querySelector('#tm-input').value = 'echo side-terminal-ok'; return 1;");
  await app.key('Enter', 'Enter', 13);
  // A real shell starts and ends each line: the wait is for the finished run, as long as a slow runner takes, and a
  // failure shows what the terminal holds.
  const TM = "(document.querySelector('#tm')?.innerText ?? 'no terminal').slice(-1500)";
  await app.until("[...document.querySelectorAll('#tm-thread .tm-run:not(.live) .tm-out')].some((o) => o.innerText.includes('side-terminal-ok'))", 'the finished run with its output in the terminal', 60_000, TM);
  // Not in the chat.
  assert.equal(await app.evaluate("return document.querySelectorAll('#chat-thread .sh-run').length;"), 0);
  assert.equal(await app.evaluate("return document.querySelector('#tm-input').value;"), '');
  // ↑ brings the line back.
  await app.key('ArrowUp', 'ArrowUp', 38);
  assert.equal(await app.evaluate("return document.querySelector('#tm-input').value;"), 'echo side-terminal-ok');
  // stderr in the danger colour, folded to its first line; "+2 lines" opens the rest.
  await app.evaluate(`document.querySelector('#tm-input').value = ${JSON.stringify(`node -e "console.error('bad one');console.error('bad two');console.error('bad three')"`)}; return 1;`);
  await app.key('Enter', 'Enter', 13);
  const errRun = "[...document.querySelectorAll('#tm-thread .tm-run:not(.live)')].find((r) => r.innerText.includes('bad one'))";
  await app.until(`!!${errRun}`, 'the finished run that wrote to stderr', 60_000, TM);
  await app.until(`!!${errRun}?.querySelector('.o-more')`, 'its stderr folded', 5000, TM);
  assert.deepEqual(await app.evaluate(`const r = ${errRun}; return [r.querySelector('.o-err').textContent, r.querySelector('.o-more').textContent];`), ['bad one', '+2 lines']);
  await app.evaluate(`${errRun}.querySelector('.o-more').click(); return 1;`);
  await app.until(`${errRun}?.querySelector('.o-err')?.textContent === 'bad one\\nbad two\\nbad three'`, 'the stderr opened');
  assert.equal(await app.evaluate(`return ${errRun}.querySelector('.o-more').textContent;`), 'Show less');
  // Clear empties it; Esc puts the dock away and the chat input has the focus.
  await app.click('[data-action="tm-clear"]');
  await app.until("!document.querySelector('#tm-thread .tm-run')", 'the cleared terminal');
  await app.key('Escape', 'Escape', 27);
  await app.until("document.querySelector('#dock').hidden && document.activeElement?.id === 'chat-input'", 'the dock put away');
  assert.equal(await app.evaluate("return document.querySelector('#chat-thread').parentElement.classList.contains('dock-open');"), false);
});

flow('the terminal\'s folder menu shows each repository by its whole name, its path after it cut from the start and in full on hover (T-0447)', { repos: ['oh-my-agent-ide', 'demo'], env: { OMA_PTY: '0' } }, async (app) => {
  // A narrow window: the menu is too narrow for the profile's long paths.
  await app.size(900, 800);
  await app.key('Backquote', '`', 192, 2);
  await app.until("!document.querySelector('#tm').hidden", 'the open terminal');
  await app.click('#tm-cwd');
  await app.until("!!document.querySelector('.pop .menu-item[data-v=\"oh-my-agent-ide\"]')", 'the folder menu');
  const rows = await app.evaluate(`return [...document.querySelectorAll('.pop .menu-item[data-v]:not([data-v=""])')].map((b) => {
    const name = b.querySelector('span'), sub = b.querySelector('small'), box = sub.getBoundingClientRect();
    // Where the path's last letter is drawn: inside its box, so its end shows while its start is cut.
    const text = sub.firstChild, range = document.createRange();
    range.setStart(text, text.length - 1); range.setEnd(text, text.length);
    const end = range.getBoundingClientRect();
    return { v: b.dataset.v, name: name.textContent, whole: name.scrollWidth <= name.clientWidth, cut: sub.scrollWidth > sub.clientWidth, endShows: end.left >= box.left && end.right <= box.right + 0.5, path: sub.textContent, tip: b.dataset.tip, clip: 'tipClip' in b.dataset };
  });`);
  assert.equal(rows.length, 2, JSON.stringify(rows));
  for (const r of rows) {
    assert.equal(r.name, r.v, JSON.stringify(r));
    assert.ok(r.whole, `the name is not cut: ${JSON.stringify(r)}`);
    assert.ok(r.path.endsWith(path.join('repos', r.v)), JSON.stringify(r));
    assert.equal(r.tip, r.path, JSON.stringify(r));
    assert.ok(r.cut && r.endShows, `a long path loses its start, not its end: ${JSON.stringify(r)}`);
    assert.ok(r.clip, `the tooltip shows only while the path is cut: ${JSON.stringify(r)}`);
  }
  await app.key('Escape', 'Escape', 27);
  await app.until("!document.querySelector('.pop')", 'the menu closed');
});

flow('a side question is asked and answered in its own panel, and reaches the Dispatcher only when sent over', {}, async (app) => {
  const before = await app.state();
  // Ctrl+J from the chat opens the panel with its input focused.
  await app.evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ', key: 'j', ctrlKey: true, bubbles: true, cancelable: true })); return 1;");
  await app.until("!document.querySelector('#sq').hidden && document.activeElement?.id === 'sq-input'", 'the side question panel, focused');
  await app.evaluate("const i = document.querySelector('#sq-input'); i.value = 'What is 2 + 2?\\n@fake tokens 2000\\n@fake say It is 4.'; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#sq-form').requestSubmit(); return 1;");
  await app.until("document.querySelector('#sq-thread .bub.wk')?.innerText.includes('It is 4.')", 'the answer in the panel');
  await app.until("document.querySelector('#sq-ctx').innerText.includes('2K')", 'its own context meter');
  // The Dispatcher heard nothing: its chat and its context are as they were.
  const after = await app.state();
  assert.equal(after.chat.length, before.chat.length);
  assert.equal(after.dispatcher.contextTokens, before.dispatcher.contextTokens);
  assert.equal(await app.evaluate("document.querySelector('#chat-thread').innerText.includes('It is 4.')"), false);
  // "Send to the Dispatcher": the answer as a quote chip on the main composer; the panel goes behind its button.
  await app.click('#sq [data-action="sq-to-dispatcher"]');
  await app.until("!document.querySelector('#chat-reply').hidden && document.querySelector('#sq').hidden", 'the chip, and the panel minimised');
  const chip = await app.evaluate("const c = document.querySelector('#chat-reply'); return { who: c.querySelector('b').textContent, quote: c.querySelector('span').textContent, count: document.querySelector('#chat-sq i')?.textContent ?? '' };");
  assert.deepEqual(chip, { who: 'From a side question', quote: 'It is 4.', count: '2' });
  // Close forgets the thread. In a narrow window the header's chip gives way, so Close is whole and clear of the hide button.
  await app.click('#chat-sq');
  await app.size(507, 427);
  await app.until("!document.querySelector('#dock').hidden && !!document.querySelector('#dock [data-action=\"sq-close\"]')?.offsetParent", 'the side question open in the narrow window');
  assert.deepEqual(await app.evaluate(`const c = document.querySelector('#dock [data-action="sq-close"]').getBoundingClientRect(), h = document.querySelector('#dock-hide').getBoundingClientRect(), d = document.querySelector('#dock .dock-h');
    return { clear: c.right <= h.left, fits: d.scrollWidth <= d.clientWidth };`), { clear: true, fits: true });
  await app.size(1320, 860);
  await app.click('#dock [data-action="sq-close"]');
  await app.until("document.querySelector('#dock').hidden && !document.querySelector('#chat-sq i')", 'the thread forgotten');
});

flow('the dock holds the terminal and the side question as tabs, is resized from its top edge and keeps its height', {}, async (app) => {
  await app.size(1400, 900);
  await app.click('#chat-sq');
  await app.until("!document.querySelector('#sq').hidden && document.querySelector('#tm').hidden", 'the side question tab');
  // One dock: the terminal is the other tab, never a second panel; ← → move between the tabs.
  await app.evaluate("document.querySelector('#dock-tab-sq').focus(); return 1;");
  await app.key('ArrowLeft', 'ArrowLeft', 37);
  await app.until("!document.querySelector('#tm').hidden && document.querySelector('#sq').hidden && document.activeElement?.id === 'dock-tab-tm'", 'the terminal tab');
  // Home and End too, as in every tab list (T-0638).
  await app.key('End', 'End', 35);
  await app.until("!document.querySelector('#sq').hidden && document.activeElement?.id === 'dock-tab-sq'", 'End goes to the last tab');
  await app.key('Home', 'Home', 36);
  await app.until("!document.querySelector('#tm').hidden && document.activeElement?.id === 'dock-tab-tm'", 'Home goes back to the first');
  assert.equal(await app.evaluate("return [document.querySelector('#chat-tm').getAttribute('aria-pressed'), document.querySelector('#chat-sq').getAttribute('aria-pressed')].join();"), 'true,false');
  const h = () => app.evaluate("return document.querySelector('#dock').offsetHeight;");
  const h0 = await h();
  // ↑ ↓ on the top edge's handle, Shift by four steps; the value is said.
  await app.evaluate("document.querySelector('#dock-rz').focus(); return 1;");
  await app.key('ArrowUp', 'ArrowUp', 38, 8);
  await app.key('ArrowDown', 'ArrowDown', 40);
  assert.equal(await h(), h0 + 64 - 16);
  assert.equal(await app.evaluate("return document.querySelector('#dock-rz').getAttribute('aria-valuenow');"), String(h0 + 48));
  // Dragging the capsule up makes it taller; the capsule is marked while it moves, and the chat gets shorter.
  const chat0 = await app.evaluate("return document.querySelector('#chat-thread').offsetHeight;");
  await app.until("!document.querySelector('#dock').getAnimations({ subtree: true }).length", 'the dock still');
  const top = await app.evaluate("const r = document.querySelector('#dock-rz').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 3 };");
  await app.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: top.x, y: top.y, button: 'left', buttons: 1, clickCount: 1 });
  await app.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: top.x, y: top.y - 40, button: 'left', buttons: 1 });
  assert.equal(await app.evaluate("return document.querySelector('#dock-rz').classList.contains('active');"), true);
  await app.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: top.x, y: top.y - 40, button: 'left', buttons: 0, clickCount: 1 });
  assert.equal(await h(), h0 + 88);
  assert.equal(await app.evaluate("return document.querySelector('#chat-thread').offsetHeight;"), chat0 - 40);
  assert.equal(await app.evaluate("localStorage.getItem('oma.dockH')"), String(h0 + 88));
  // Put away and opened again, it keeps its height; a double-click goes back to the first one.
  await app.click('#dock-hide');
  await app.until("document.querySelector('#dock').hidden", 'the dock put away');
  await app.click('#chat-tm');
  await app.until("!document.querySelector('#dock').hidden", 'the dock again');
  assert.equal(await h(), h0 + 88);
  await app.evaluate("document.querySelector('#dock-rz').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); return 1;");
  assert.equal(await h(), h0);
});

flow('the dock comes up from the composer, swaps its tabs with a rise and sinks back when put away; with less motion all of it is at once (T-0310)', { env: { OMA_PTY: '0' } }, async (app) => {
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  // Each step and what it shows are read in one go: the motions are shorter than a round trip to the window.
  const look = `const d = document.querySelector('#dock'), names = (el) => el.getAnimations().map((a) => a.animationName ?? a.transitionProperty);
    return { hidden: d.hidden, closing: d.classList.contains('closing'), inert: d.inert, open: d.parentElement.classList.contains('dock-open'),
      dock: names(d), tm: document.querySelector('#tm').hidden, sq: document.querySelector('#sq').hidden, sqMove: names(document.querySelector('#sq')),
      focus: document.activeElement?.id };`;
  const step = (js) => app.evaluate(`${js}; ${look}`);
  const ctrl = (code, key) => `document.dispatchEvent(new KeyboardEvent('keydown', { code: '${code}', key: '${key}', ctrlKey: true, bubbles: true, cancelable: true }))`;
  const opened = await step(ctrl('Backquote', '`'));
  assert.deepEqual([opened.hidden, opened.tm, opened.dock.includes('dock-in')], [false, false, true], `the terminal comes up: ${JSON.stringify(opened)}`);
  // The other tab: its panel rises in; the dock itself stays still.
  const swapped = await step("document.querySelector('#dock-tab-sq').click()");
  assert.deepEqual([swapped.tm, swapped.sq, swapped.sqMove.includes('rise-in')], [true, false, true], `the side question rises in: ${JSON.stringify(swapped)}`);
  await app.until("!document.querySelector('#dock').getAnimations({ subtree: true }).length", 'the dock settled');
  // Put away from inside: the chat input has the keys at once while the dock sinks with its panel, out of reach; then it goes.
  const sinking = await step(`document.querySelector('#sq-input').focus(); ${ctrl('KeyJ', 'j')}`);
  assert.deepEqual({ hidden: sinking.hidden, closing: sinking.closing, inert: sinking.inert, open: sinking.open, sq: sinking.sq, focus: sinking.focus },
    { hidden: false, closing: true, inert: true, open: true, sq: false, focus: 'chat-input' }, `the dock sinks: ${JSON.stringify(sinking)}`);
  await app.until("document.querySelector('#dock').hidden && document.querySelector('#sq').hidden && !document.querySelector('#dock').inert && !document.querySelector('#chat-thread').parentElement.classList.contains('dock-open')", 'the dock gone');
  // Opened again while it sinks: it comes up again at once and stays.
  const again = await step(`document.querySelector('#chat-tm').click(); document.querySelector('#dock-hide').click(); ${ctrl('Backquote', '`')}`);
  assert.deepEqual([again.hidden, again.closing, again.inert, again.tm, again.sq, again.dock.includes('dock-in')], [false, false, false, false, true, true], `up again: ${JSON.stringify(again)}`);
  await app.until("!document.querySelector('#dock').getAnimations().length", 'the dock settled again');
  assert.equal(await app.evaluate("return document.querySelector('#dock').hidden || document.querySelector('#tm').hidden;"), false);
  // Less motion: it goes and comes at once, with nothing moving.
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const still = await step("document.querySelector('#dock-hide').click()");
  assert.deepEqual([still.hidden, still.closing, still.tm, still.open], [true, false, true, false], `gone at once: ${JSON.stringify(still)}`);
  const back = await step("document.querySelector('#chat-sq').click()");
  assert.deepEqual([back.hidden, back.sq, back.dock], [false, false, []], `back at once: ${JSON.stringify(back)}`);
});

flow('a line run with ! shows its output in the chat; with the reply chip off, the Dispatcher gets it with its next turn', {}, async (app) => {
  const typeIn = (value) => app.evaluate(`const i = document.querySelector('#chat-input'); i.focus(); i.value = ${JSON.stringify(value)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  const shellMode = () => app.evaluate("document.querySelector('#chat-form').classList.contains('shell')");
  // "!" first: shell mode, and the "!" leaves the text. Esc goes back to a message.
  await typeIn('!');
  assert.equal(await shellMode(), true);
  assert.equal(await app.evaluate("document.querySelector('#chat-input').value"), '');
  await app.evaluate("document.querySelector('#chat-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return 1;");
  assert.equal(await shellMode(), false);

  await typeIn('!node -e "console.log(41 + 1)"');
  assert.equal(await shellMode(), true);
  // A plain line keeps the neutral command line with its warn ring; one that is hard to undo turns it red and says so.
  const risky = () => app.evaluate("return [document.querySelector('#chat-form').classList.contains('risky'), !document.querySelector('#chat-shbar .sh-risk').hidden].join();");
  assert.equal(await risky(), 'false,false');
  await typeIn('git push --force origin main');
  assert.equal(await risky(), 'true,true');
  await typeIn('node -e "console.log(41 + 1)"');
  assert.equal(await risky(), 'false,false');
  // The chip on the bar: on by default; off, the result waits for the next message, and the setting is saved.
  assert.equal(await app.evaluate("document.querySelector('#chat-shbar .sh-ask').getAttribute('aria-pressed')"), 'true');
  await app.click('#chat-shbar .sh-ask');
  assert.equal(await app.evaluate("document.querySelector('#chat-shbar .sh-ask').getAttribute('aria-pressed')"), 'false');
  await app.until("return (await window.ide.call('state')).settings.shellAsk === false;", 'the setting saved');
  await app.evaluate("document.querySelector('#chat-form').requestSubmit(); return 1;");
  await app.until("document.querySelector('#chat-thread .sh-run')?.innerText.includes('Exit 0')", 'the run block with Exit 0');
  const block = await app.evaluate("const b = document.querySelector('#chat-thread .sh-run'); return { cmd: b.querySelector('code').textContent, out: b.querySelector('.sh-out')?.textContent ?? '', dlv: b.querySelector('.sh-dlv').className, said: b.querySelector('.sh-dlv').textContent };");
  assert.equal(block.cmd, 'node -e "console.log(41 + 1)"');
  assert.match(block.out, /42/);
  assert.match(block.dlv, /wait/, 'waits for the Dispatcher');
  assert.equal(block.said, "Waiting for the Dispatcher's turn");
  assert.equal(await shellMode(), false, 'a run leaves shell mode');

  // No turn of its own: it goes with the next message.
  await app.say('What did it print?\n@fake echo [Shell run]');
  await app.until("[...document.querySelectorAll('#chat-thread .bub.ai')].some((b) => b.innerText.includes('[Shell run] The user ran'))", 'the run in what the Dispatcher received');
  await app.until("!!document.querySelector('#chat-thread .sh-run .sh-dlv.ok')", '"The Dispatcher has it"');
  const said = await app.evaluate("[...document.querySelectorAll('#chat-thread .bub.ai')].map((b) => b.innerText).join('\\n')");
  // The bubble draws the command's backticks as code.
  assert.match(said, /\[Shell run\] The user ran node -e "console\.log\(41 \+ 1\)" in the IDE home: exit 0/);
});

flow('a line run with ! shows its stderr in the danger colour, folded to its first line', {}, async (app) => {
  await app.evaluate(`const i = document.querySelector('#chat-input'); i.focus(); i.value = ${JSON.stringify(`!node -e "console.log('fine');console.error('bad one');console.error('bad two')"`)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  await app.evaluate("document.querySelector('#chat-form').requestSubmit(); return 1;");
  await app.until("!!document.querySelector('#chat-thread .sh-run:not(.live) .o-more')", 'the run with its stderr folded');
  const out = await app.evaluate("const b = document.querySelector('#chat-thread .sh-run'); return { err: b.querySelector('.o-err').textContent, more: b.querySelector('.o-more').textContent, plain: [...b.querySelectorAll('.o-seg:not(.o-err)')].map((x) => x.textContent).join('|'), red: getComputedStyle(b.querySelector('.o-err')).color !== getComputedStyle(b.querySelector('.sh-out')).color };");
  assert.deepEqual(out, { err: 'bad one', more: '+1 line', plain: 'fine', red: true });
  await app.click('#chat-thread .sh-run .o-more');
  await app.until("document.querySelector('#chat-thread .sh-run .o-err')?.textContent === 'bad one\\nbad two'", 'the stderr opened');
  assert.equal(await app.evaluate("document.querySelector('#chat-thread .sh-run .o-more').getAttribute('aria-expanded')"), 'true');
});

flow('a line run with ! hands its result to the Dispatcher, which replies without being asked', {}, async (app) => {
  const line = `!node -e "console.log('@fake echo handed you')"`;
  await app.evaluate(`const i = document.querySelector('#chat-input'); i.focus(); i.value = ${JSON.stringify(line)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  assert.equal(await app.evaluate("document.querySelector('#chat-shbar .sh-ask').getAttribute('aria-pressed')"), 'true');
  await app.evaluate("document.querySelector('#chat-form').requestSubmit(); return 1;");
  // The Dispatcher's turn starts by itself, with the run's result and what to do with it.
  await app.until("[...document.querySelectorAll('#chat-thread .bub.ai')].some((b) => b.innerText.includes('handed you its result'))", "the Dispatcher's turn for the run");
  await app.until("!!document.querySelector('#chat-thread .sh-run .sh-dlv.ok')", '"The Dispatcher has it"');
  const st = await app.state();
  assert.equal(st.chat.filter((c) => c.kind === 'user').length, 0, 'the user typed nothing');
  assert.equal(st.chat.find((c) => c.kind === 'shell')?.shell?.ask, true);
  // One turn, not more: the Dispatcher cannot run "!" itself, so nothing starts another.
  // eslint-disable-next-line no-restricted-syntax -- checks that no second turn starts: a while for one that must not come.
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(await app.evaluate("document.querySelectorAll('#chat-thread .bub.ai').length"), 1);
});

// A "!" run where a Worker works (T-0314, T-0320): its result also goes to that Worker, as Settings shellRelay says
// and as picked on the chip. W-01 has finished its task, so it has none open: it is never woken for a result.
const relaySetup = async (app) => {
  await app.say('@fake task demo Build the docs\n@@fake result Done.');
  const updates = "(await window.ide.call('e2e:updates'))";
  await app.until(`const s = await window.ide.call('state'); return s.workers.some((w) => w.id === 'W-01' && w.status === 'idle') && s.tasks.some((x) => x.status !== 'running') && !s.dispatcher.busy && ${updates}.length === 0;`, 'W-01 done and the Dispatcher idle');
  return { updates };
};
/** Types a "!" line, picks its place on the bar's folder menu ('demo' or 'wt:W-01') and runs it. `menu` reads the open menu. */
const runIn = async (app, place, cmd, menu = async () => {}) => {
  await app.evaluate(`const i = document.querySelector('#chat-input'); i.focus(); i.value = ${JSON.stringify(`!${cmd}`)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  await app.click('#chat-shbar .sh-cwd');
  await app.until(`!!document.querySelector('.menu.pop .menu-item[data-v="${place}"]')`, 'the folder menu');
  await menu();
  await app.click(`.menu.pop .menu-item[data-v="${place}"]`);
  await app.until(`document.querySelector('#chat-shbar .sh-cwd')?.innerText.includes('${place === 'demo' ? 'demo' : 'W-01 · demo'}')`, `the run in ${place}`);
  await app.evaluate("document.querySelector('#chat-form').requestSubmit(); return 1;");
};
/** A command that ends only once the test says so: the chip can be changed while it runs. */
const waiting = (tag, print = 'built ok') => {
  const flag = path.join(os.tmpdir(), `oma-relay-${process.pid}-${Date.now()}-${tag}`).replace(/\\/g, '/');
  return { flag, cmd: `node -e "setInterval(()=>{if(require('fs').existsSync('${flag}'))process.exit(console.log('${print}'))},50)"` };
};
const shellRuns = "(await window.ide.call('state')).chat.filter((c) => c.kind === 'shell').map((c) => c.shell)";
const shellRun = `${shellRuns}[0]`;
const relayLogs = "(await ide.call('worker:log', 'W-01')).items.filter((it) => it.shell)";

flow('a ! run in a Worker\'s worktree passes its result on to that Worker; one with no task open gets it with its next message', { repos: ['demo'], settings: { shellAsk: false } }, async (app) => {
  const { updates } = await relaySetup(app);
  const { flag, cmd } = waiting('wt');
  // The folder menu offers W-01's worktree after the repositories.
  await runIn(app, 'wt:W-01', cmd, async () => {
    assert.deepEqual(await app.evaluate("return { heads: [...document.querySelectorAll('.menu.pop .menu-h')].map((h) => h.textContent), items: [...document.querySelectorAll('.menu.pop .menu-item')].map((i) => i.dataset.v) };"), { heads: ['Worker worktrees'], items: ['', 'demo', 'wt:W-01'] });
  });
  // Failed runs only (the default): the chip says W-01 gets it if it fails.
  await app.until("document.querySelector('#chat-thread .sh-run.live .sh-to')?.innerText.includes('W-01')", 'the chip: W-01');
  assert.match(await app.evaluate("return document.querySelector('#chat-thread .sh-run .sh-to').innerText;"), /If it fails[\s\S]*W-01 · Build the docs/);
  const started = await app.evaluate(`return ${shellRun};`);
  assert.equal(started.worktree, 'W-01');
  assert.equal(started.onFail, true);
  assert.equal(await app.evaluate("return document.querySelector('#chat-thread .sh-run .sh-in').textContent;"), 'in W-01 · demo');
  // The menu: W-01 (no task open: its next message), then the Dispatcher only and none. Picking it sends it whatever the end.
  await app.click('#chat-thread .sh-run.live .sh-to');
  await app.until("document.querySelectorAll('.menu.pop .menu-item').length === 3", 'the receiver menu');
  assert.match(await app.evaluate("return document.querySelector('.menu.pop .menu-item[data-v=\"W-01\"]').innerText;"), /next message/);
  await app.click('.menu.pop .menu-item[data-v="W-01"]');
  await app.until(`const r = ${shellRun}; return r?.to === 'W-01' && !r.onFail;`, 'W-01 picked');
  await app.until("document.querySelector('#chat-thread .sh-run.live .sh-to')?.innerText.includes('On finish')", 'the chip: on finish');
  const before = (await app.state()).tasks.find((x) => x.workerId === 'W-01').status;

  fs.writeFileSync(flag, '');
  await app.until("!!document.querySelector('#chat-thread .sh-run:not(.live) .sh-relay.later')", 'the run ended, kept for W-01', 60_000);
  assert.equal(await app.evaluate("return document.querySelector('#chat-thread .sh-run .sh-relay').innerText.trim();"), "With W-01's next message");
  await app.until(`return ${updates}.some((u) => u.startsWith("[Shell run] The user ran") && u.includes("W-01's worktree of demo") && u.includes('passed on to W-01, for when it next gets a message'));`, "the Dispatcher's update");
  // W-01 is not woken for it: no turn, its task not reopened, and nothing goes back to the Dispatcher.
  const st = await app.state();
  assert.equal(st.workers.find((w) => w.id === 'W-01').status, 'idle');
  assert.equal(st.tasks.find((x) => x.workerId === 'W-01').status, before);
  const log = (await app.evaluate(`return ${relayLogs};`))[0];
  assert.equal(log.shell.cmd, cmd);
  assert.equal(log.shell.worktree, 'W-01');
  assert.match(log.text, /^\[Shell result\] [\s\S]*It ran in your worktree \([^)]+\)( on branch \S+)?\./);
  assert.match(log.text, /in W-01's worktree of demo: exit 0/);
  // Its button opens W-01, where the item shows the command, the place, the exit code and the output's end.
  await app.click('#chat-thread .sh-run footer [data-action="open-worker"][data-id="W-01"]');
  await app.until("document.querySelector('#ws-thread .ws-relay')?.innerText.includes('built ok')", "the result in W-01's conversation");
  const item = await app.evaluate("const b = document.querySelector('#ws-thread .ws-relay'); return { code: b.querySelector('header code').textContent, pill: b.querySelector('.pill').textContent, in: b.querySelector('.sh-in').textContent };");
  assert.deepEqual(item, { code: cmd, pill: 'Exit 0', in: 'in W-01 · demo' });
  // Its next message carries the result before it.
  await app.evaluate("await window.ide.call('worker:send', 'W-01', 'Go on.\\n@fake echo [Shell result]', []); return 1;");
  await app.until("return (await window.ide.call('worker:log', 'W-01')).items.some((it) => !it.shell && it.text.startsWith('[Shell result] The Dispatcher passed on') && !it.text.includes('@fake'));", 'W-01 got the result with the message');
});

flow('a ! run in the main checkout tells the Worker it picked that it did not run in its worktree; an archived one is gone; "Don\'t send" sends nothing', { repos: ['demo'], settings: { shellAsk: false } }, async (app) => {
  const { updates } = await relaySetup(app);
  // In the main checkout, a Worker with no task open is never picked by itself.
  const a = waiting('main', 'main ok');
  await runIn(app, 'demo', a.cmd);
  await app.until("document.querySelector('#chat-thread .sh-run.live .sh-to')?.innerText.includes('Dispatcher only')", 'the chip: Dispatcher only');
  await app.click('#chat-thread .sh-run.live .sh-to');
  await app.until("!!document.querySelector('.menu.pop .menu-item[data-v=\"W-01\"]')", 'the receiver menu');
  await app.click('.menu.pop .menu-item[data-v="W-01"]');
  await app.until(`return ${shellRun}?.to === 'W-01';`, 'W-01 picked');
  fs.writeFileSync(a.flag, '');
  await app.until("!!document.querySelector('#chat-thread .sh-run:not(.live) .sh-relay.later')", 'the first run ended, kept for W-01', 60_000);
  const log = (await app.evaluate(`return ${relayLogs};`))[0];
  assert.match(log.text, /It ran in the main checkout of demo \([^)]+\)( on branch \S+)?, not in your worktree \([^)]+\)/);
  assert.match(log.text, /in demo: exit 0/);

  // W-01 archived before the run ended: the Dispatcher alone gets it, and the block says so.
  const b = waiting('gone');
  await runIn(app, 'demo', b.cmd);
  await app.until(`return ${shellRuns}[1]?.running === true;`, 'the second run going');
  await app.until("[...document.querySelectorAll('#chat-thread .sh-run.live .sh-to')].length === 1", 'its chip');
  await app.click('#chat-thread .sh-run.live .sh-to');
  await app.until("!!document.querySelector('.menu.pop .menu-item[data-v=\"W-01\"]')", 'the receiver menu');
  await app.click('.menu.pop .menu-item[data-v="W-01"]');
  await app.until(`return ${shellRuns}[1]?.to === 'W-01';`, 'W-01 picked');
  await app.evaluate("return ide.call('worker:archive', 'W-01');");
  await app.until("return (await window.ide.call('state')).workers.find((w) => w.id === 'W-01')?.status === 'archived';", 'W-01 archived');
  fs.writeFileSync(b.flag, '');
  await app.until("!!document.querySelector('#chat-thread .sh-run:not(.live) .sh-relay.gone')", 'the run ended with W-01 gone', 60_000);
  assert.equal(await app.evaluate("return document.querySelector('#chat-thread .sh-run .sh-relay.gone').innerText.trim();"), 'W-01 ended · Dispatcher only');
  assert.deepEqual(await app.evaluate(`return ${shellRuns}[1].relay;`), { worker: 'W-01', state: 'gone' });
  const ups = await app.evaluate(`return ${updates};`);
  assert.equal(ups.filter((u) => u.startsWith('[Shell run]')).length, 2);
  assert.equal(ups.filter((u) => u.includes('passed on to')).length, 1, 'only the first said to have reached W-01');
  assert.equal((await app.evaluate(`return ${relayLogs};`)).length, 1, 'nothing more in W-01\'s log');

  // "Don't send": the run ends with nothing sent, to the Dispatcher either.
  const c = waiting('none');
  await app.evaluate(`const i = document.querySelector('#chat-input'); i.focus(); i.value = ${JSON.stringify(`!${c.cmd}`)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  await app.evaluate("document.querySelector('#chat-form').requestSubmit(); return 1;");
  const live = '#chat-thread .sh-run.live .sh-to';
  await app.until(`document.querySelector('${live}')?.innerText.includes('Dispatcher only')`, 'the third run, to the Dispatcher only');
  await app.click(live);
  await app.until("!!document.querySelector('.menu.pop .menu-item[data-v=\"none\"]')", 'the receiver menu');
  assert.equal(await app.evaluate("return document.querySelectorAll('.menu.pop .menu-item').length;"), 2, 'no archived Worker in the menu');
  await app.click('.menu.pop .menu-item[data-v="none"]');
  await app.until(`return ${shellRuns}[2]?.to === 'none';`, "Don't send kept");
  fs.writeFileSync(c.flag, '');
  await app.until("[...document.querySelectorAll('#chat-thread .sh-run:not(.live) .sh-dlv.off')].some((d) => d.innerText.trim() === 'Not sent')", 'the third run not sent', 60_000);
  assert.equal((await app.evaluate(`return ${updates};`)).filter((u) => u.startsWith('[Shell run]')).length, 2);
});

flow('Settings says when a ! result goes on by itself: failed runs only skips a run that passed, Off keeps it for the Dispatcher', { repos: ['demo'], settings: { shellAsk: false } }, async (app) => {
  await relaySetup(app);
  const ended = (n) => `return ${shellRuns}.length === ${n} && !${shellRuns}[${n - 1}].running && !!${shellRuns}[${n - 1}].relay;`;
  // A run that passes in W-01's worktree: not sent to it.
  await runIn(app, 'wt:W-01', 'node -e "process.exit(0)"');
  await app.until(ended(1), 'the first run ended', 60_000);
  assert.deepEqual(await app.evaluate(`return ${shellRuns}[0].relay;`), { worker: 'W-01', state: 'skipped' });
  await app.until("!!document.querySelector('#chat-thread .sh-run:not(.live) .sh-relay.skipped')", 'the block says it was not sent');
  assert.equal(await app.evaluate("return document.querySelector('#chat-thread .sh-relay.skipped').innerText.trim();"), 'Passed · not sent to W-01');
  // One that fails: W-01 has it for its next message.
  await runIn(app, 'wt:W-01', 'node -e "console.log(\'boom\');process.exit(3)"');
  await app.until(ended(2), 'the second run ended', 60_000);
  assert.deepEqual(await app.evaluate(`return ${shellRuns}[1].relay;`), { worker: 'W-01', state: 'later' });
  assert.equal((await app.evaluate(`return ${relayLogs};`)).length, 1);

  // Settings → Folders & tools: the segmented control, failed runs only by default; Off is saved.
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="workspace"]');
  await app.until("!!document.querySelector('button[data-segc=\"set-shrelay\"][aria-checked=\"true\"]')", 'the setting shown');
  assert.equal(await app.evaluate("return document.querySelector('button[data-segc=\"set-shrelay\"][aria-checked=\"true\"]').dataset.v;"), 'failed');
  await app.click('button[data-segc="set-shrelay"][data-v="off"]');
  await app.until("return (await window.ide.call('state')).settings.shellRelay === 'off';", 'Off saved');
  await app.evaluate("return ide.call('shell:run', 'node -e \"process.exit(4)\"', null, 'W-01');");
  await app.until(`return ${shellRuns}.length === 3 && !${shellRuns}[2].running;`, 'the third run ended', 60_000);
  const third = await app.evaluate(`return ${shellRuns}[2];`);
  assert.equal(third.to, 'dispatcher');
  assert.equal(third.relay, undefined);
  assert.equal((await app.evaluate(`return ${relayLogs};`)).length, 1, 'nothing more for W-01');
});

// The real terminal's shells (main/pty.ts), driven over its channels as the window will: a real shell of the system
// in a pseudo terminal. Each line prints its mark as two pieces joined, so the echo of what was typed never matches.
// Runs in the page: keeps each tab's output, says it was drawn, and reads it without the terminal's codes.
function ptySetup() {
  if (window.__pty) return;
  window.__pty = {};
  // eslint-disable-next-line no-control-regex -- a terminal's codes start with ESC and BEL
  const plain = (s) => s.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?<>=!]*[ -/]*[@-~]/g, '').replace(/\x1b[()][0-9A-Za-z]/g, '').replace(/\x1b[=>78DEHMc]/g, '').replace(/\r/g, '');
  window.__ptyText = (id) => plain(window.__pty[id] ?? '');
  window.ide.onPtyData((id, d) => { window.__pty[id] = (window.__pty[id] ?? '') + d; window.ide.ptySend('drawn', id, d.length); });
}
const PTY_SETUP = `(${ptySetup})(); return 1;`;

flow('the real terminal keeps one shell: a prompt waits for what is typed, cd carries over, Ctrl+C stops a command, the size follows and Stop ends it', {}, async (app) => {
  const win = process.platform === 'win32';
  await app.evaluate(PTY_SETUP);
  const tab = await app.evaluate("return ide.call('pty:open', { cols: 200, rows: 30 });");
  assert.equal(tab.live, true);
  assert.equal(tab.repo, '');
  assert.equal(tab.name, (await app.evaluate("return ide.call('pty:shells');"))[0].name, 'the default shell');
  const id = JSON.stringify(tab.id);
  const type = (line) => app.evaluate(`ide.ptySend('write', ${id}, ${JSON.stringify(line)}); return 1;`);
  const seen = (text, what, ms = 60_000) => app.until(`window.__ptyText(${id}).includes(${JSON.stringify(text)})`, what, ms, `window.__ptyText(${id}).slice(-1500)`);
  // A shell starts as slowly as a runner makes it (PowerShell with its profile).
  await type(win ? "Write-Output ('pty' + '-ok')\r" : "printf 'pty-%s\\n' ok\r");
  await seen('pty-ok', 'the output of the first line');
  // A prompt waits for what is typed next.
  await type(win ? "$a = Read-Host 'name?'; Write-Output ('got-' + $a)\r" : "printf 'na%s' 'me?> '; read -r a; printf 'got-%s\\n' \"$a\"\r");
  await seen(win ? 'name?: ' : 'name?> ', 'the prompt');
  await type('abc\r');
  await seen('got-abc', 'the answer read by the line');
  // cd carries over to the next line.
  const cwd = win ? "Write-Output ('cw' + 'd=' + (Get-Location).Path + '|')\r" : "printf 'cw%s=%s|\\n' d \"$PWD\"\r";
  await type(cwd);
  await seen('|', 'the folder');
  const where = async () => [...(await app.evaluate(`return window.__ptyText(${id});`)).matchAll(/cwd=([^|\n]+)\|/g)].map((m) => m[1].trim());
  await app.until(`/cwd=[^|\\n]+\\|/.test(window.__ptyText(${id}))`, 'the folder printed');
  const [home] = await where();
  await type('cd ..\r');
  await type(cwd);
  await app.until(`(window.__ptyText(${id}).match(/cwd=[^|\\n]+\\|/g) ?? []).length >= 2`, 'the folder printed again', 30_000, `window.__ptyText(${id}).slice(-1500)`);
  const after = (await where())[1];
  assert.equal(after, (win ? path.win32 : path.posix).dirname(home), `cd .. carried over: ${home} → ${after}`);
  // Ctrl+C stops what runs, long before its 30 s.
  await type(win ? "Write-Output ('zz-' + 'started'); Start-Sleep -Seconds 30\r" : "printf 'zz-%s\\n' started; sleep 30\r");
  await seen('zz-started', 'the long command started');
  await type('\x03');
  // Ctrl+C also drops what was typed ahead (on Windows): the next line is typed again until the prompt takes it.
  for (const end = Date.now() + 20_000; ;) {
    await type(win ? "Write-Output ('after' + '-ctrlc')\r" : "printf 'after-%s\\n' ctrlc\r");
    try { await seen('after-ctrlc', 'the next line, once Ctrl+C stopped the long one', 2500); break; } catch (e) { if (Date.now() > end) throw e; }
  }
  // The size follows.
  await app.evaluate(`ide.ptySend('resize', ${id}, 100, 30); return 1;`);
  await type(win ? "Write-Output ('w=' + $Host.UI.RawUI.WindowSize.Width + '|')\r" : "printf 'sz=%s|\\n' \"$(stty size)\"\r");
  await seen(win ? 'w=100|' : 'sz=30 100|', 'the new size');
  // Nothing of it reached the chat.
  assert.equal(await app.evaluate("return document.querySelectorAll('#chat-thread .sh-run').length;"), 0);
  // Stop ends the shell; the tab stays until it is closed.
  await app.evaluate(`return ide.call('pty:kill', ${id});`);
  await app.until(`ide.call('pty:state').then((v) => v.tabs.length === 1 && !v.tabs[0].live)`, 'the stopped tab', 15_000);
  await app.evaluate(`return ide.call('pty:close', ${id});`);
  assert.deepEqual((await app.evaluate("return ide.call('pty:state');")).tabs, []);
});

flow('with the real terminal off, a tab does not open and the terminal keeps its line mode', { env: { OMA_PTY: '0' } }, async (app) => {
  await assert.rejects(app.evaluate("return ide.call('pty:open');"), /could not start a shell/);
  const v = await app.evaluate("return ide.call('pty:state');");
  assert.equal(v.available, false);
  assert.equal(v.reason, undefined, 'turned off on purpose: no warning');
  assert.deepEqual(v.tabs, []);
  // The panel is the line mode's: no tabs, no new tab button, no warning.
  await app.key('Backquote', '`', 192, 2);
  await app.until("!document.querySelector('#tm').hidden && document.activeElement?.id === 'tm-input'", 'the line mode');
  assert.equal(await app.evaluate("return ['#tm-x', '#tm-tabs', '#tm-new', '#tm-off'].every((s) => document.querySelector(s).hidden);"), true);
});

// The user's way in (T-0210): a tab opened with Ctrl+`, a line typed into it, what the shell worked out coming back.
// CI also runs this flow against the packaged app (OMA_E2E_APP), where node-pty loads from app.asar.unpacked.
flow('a new terminal tab runs a typed line: echo hello-$((1+2)) prints hello-3', {}, async (app) => {
  const win = process.platform === 'win32';
  await app.evaluate(PTY_SETUP);
  await app.key('Backquote', '`', 192, 2);
  await app.until("document.activeElement?.closest('#tm-x') && document.querySelectorAll('#tm-tabs .tm-tab').length === 1", 'a shell tab with the keys', 30_000);
  const id = JSON.stringify(await app.evaluate("return document.querySelector('#tm-tabs .tm-tab').dataset.id;"));
  await app.cdp('Input.insertText', { text: win ? 'Write-Output "hello-$(1+2)"' : 'echo hello-$((1+2))' });
  await app.key('Enter', 'Enter', 13);
  await app.until(`window.__ptyText(${id}).includes('hello-3')`, 'hello-3 printed by the shell', 60_000, `return window.__ptyText(${id}).slice(-1500) + ' | ' + JSON.stringify(await ide.call('pty:state'));`);
  assert.equal(await app.evaluate("return !document.querySelector('#tm-tabs .tm-chip.ended');"), true, 'the shell still runs');
});

flow('a terminal just opened has the focus before its shell is there: what is typed waits for the shell, and a user who goes to the chat meanwhile keeps the focus there (T-0661)', {}, async (app) => {
  await app.evaluate(PTY_SETUP);
  // Both before the shell answers: the terminal has the focus as it opens, and the user goes on to the chat.
  assert.equal(await app.evaluate("document.querySelector('#chat-tm').click(); const there = !!document.activeElement?.closest('#tm-x'); document.querySelector('#chat-input').focus(); return there;"), true);
  await app.until("document.querySelectorAll('#tm-tabs .tm-tab').length === 1", 'the first shell tab', 30_000);
  assert.equal(await app.evaluate("return document.activeElement?.id;"), 'chat-input');
  // A second tab, typed into at once.
  const line = process.platform === 'win32' ? 'Write-Output "early-$(1+2)"' : 'echo early-$((1+2))';
  assert.equal(await app.evaluate(`document.querySelector('[data-action="pty-new"]').click(); document.execCommand('insertText', false, ${JSON.stringify(line)}); return document.querySelectorAll('#tm-tabs .tm-tab').length;`), 1);
  await app.until("document.querySelectorAll('#tm-tabs .tm-tab').length === 2 && !!document.activeElement?.closest('#tm-x')", 'the second shell tab with the focus', 30_000);
  const id = JSON.stringify(await app.evaluate("return document.querySelectorAll('#tm-tabs .tm-tab')[1].dataset.id;"));
  await app.key('Enter', 'Enter', 13);
  await app.until(`window.__ptyText(${id}).includes('early-3')`, 'the line typed early, run by the shell', 60_000, `return window.__ptyText(${id}).slice(-1500);`);
  // The folder already chosen, picked again: a third tab, which has the focus, not the folder button.
  await app.click('#tm-cwd');
  await app.until("!!document.querySelector('.menu.pop .menu-item[aria-selected=true]')", 'the folder list');
  await app.click('.menu.pop .menu-item[aria-selected="true"]');
  await app.until("document.querySelectorAll('#tm-tabs .tm-tab').length === 3", 'the third shell tab', 30_000);
  assert.equal(await app.evaluate("return !!document.activeElement?.closest('#tm-x');"), true);
});

// A shell that ends at once (here its start file exits) leaves its tab, with how it ended on the screen and in the
// log, not a screen with only a cursor. zsh reads $ZDOTDIR/.zshenv first; Windows has no such file to point at.
const zdot = process.platform === 'win32' ? '' : fs.mkdtempSync(path.join(os.tmpdir(), 'oma-zdot-'));
if (zdot) fs.writeFileSync(path.join(zdot, '.zshenv'), 'exit 3\n');
flow('a shell that ends at once says so in its tab, which stays to be started again, and the log says why', { env: zdot ? { ZDOTDIR: zdot } : {} }, async (app) => {
  if (!zdot) return;
  await app.evaluate(PTY_SETUP);
  const shells = await app.evaluate("return ide.call('pty:shells');");
  if (!shells.some((s) => s.id === 'zsh')) return;
  const tab = await app.evaluate("return ide.call('pty:open', { shell: 'zsh', cols: 120, rows: 30 });");
  const id = JSON.stringify(tab.id);
  await app.until(`window.__ptyText(${id}).includes('zsh · Exit 3')`, 'the line saying how it ended', 30_000, `window.__ptyText(${id}).slice(-500)`);
  const v = await app.evaluate("return ide.call('pty:state');");
  assert.equal(v.tabs.length, 1);
  assert.equal(v.tabs[0].live, false);
  assert.equal(v.tabs[0].code, 3);
  // What the window keeps drawing after a reload has it too.
  assert.match((await app.evaluate(`return ide.call('pty:attach', ${id});`)).replay, /zsh · Exit 3/);
  await waitFor(() => /WARN pty \S+: zsh ended by itself 3/.test(fs.readFileSync(path.join(app.home, 'data', 'app.log'), 'utf8')), 'the warning in the log');
});

// The side terminal's window side (ui/xterm.ts): keys typed into xterm.js reach the shell, and its output comes back.
flow('the side terminal is a real terminal: a shell tab opens with it and gets every key but the app\'s, tabs switch and close, and exit puts it away', {}, async (app) => {
  const win = process.platform === 'win32';
  await app.size(900, 700);
  await app.evaluate(PTY_SETUP);
  // Ctrl+` opens a tab of the user's shell, with the keys in it, instead of the line input.
  await app.key('Backquote', '`', 192, 2);
  await app.until("document.activeElement?.closest('#tm-x') && document.querySelectorAll('#tm-tabs .tm-tab').length === 1", 'a shell tab with the keys', 30_000);
  assert.equal(await app.evaluate("return document.querySelector('#tm-form').hidden && document.querySelector('#tm-thread').hidden && !document.querySelector('#tm-new').hidden;"), true);
  const first = await app.evaluate("return document.querySelector('#tm-tabs .tm-tab').dataset.id;");
  const text = (id) => `window.__ptyText(${JSON.stringify(id)})`;
  const seen = (id, s, what, ms = 60_000) => app.until(`${text(id)}.includes(${JSON.stringify(s)})`, what, ms, `${text(id)}.slice(-1500)`);
  const typed = async (s) => { await app.cdp('Input.insertText', { text: s }); await app.key('Enter', 'Enter', 13); };
  // A line typed runs, and a prompt waits for the answer typed next.
  await typed(win ? "Write-Output ('ui' + '-ok')" : "printf 'ui-%s\\n' ok");
  await seen(first, 'ui-ok', 'the output of a typed line');
  await typed(win ? "$a = Read-Host 'name?'; Write-Output ('got-' + $a)" : "printf 'na%s' 'me?> '; read -r a; printf 'got-%s\\n' \"$a\"");
  await seen(first, win ? 'name?: ' : 'name?> ', 'the prompt');
  await typed('abc');
  await seen(first, 'got-abc', 'the answer read by the line');
  // Esc and Ctrl+K are the shell's here: the dock stays, the palette stays shut.
  await app.key('Escape', 'Escape', 27);
  await app.key('KeyK', 'k', 75, 2);
  assert.equal(await app.evaluate("return !document.querySelector('#dock').hidden && !!document.activeElement?.closest('#tm-x') && document.querySelector('#cmdk').hidden;"), true);
  // Ctrl+C stops what runs, long before its 30 s.
  await typed(win ? "Write-Output ('zz-' + 'started'); Start-Sleep -Seconds 30" : "printf 'zz-%s\\n' started; sleep 30");
  await seen(first, 'zz-started', 'the long command started');
  await app.key('KeyC', 'c', 67, 2);
  for (const end = Date.now() + 20_000; ;) {
    await typed(win ? "Write-Output ('after' + '-ctrlc')" : "printf 'after-%s\\n' ctrlc");
    try { await seen(first, 'after-ctrlc', 'the next line, once Ctrl+C stopped the long one', 2500); break; } catch (e) { if (Date.now() > end) throw e; }
  }
  // The shell has the panel's size.
  await typed(win ? "Write-Output ('w=' + $Host.UI.RawUI.WindowSize.Width + '|')" : "printf 'sz=%s|\\n' \"$(stty size)\"");
  await app.until(`/(w=|sz=\\d+ )\\d+\\|/.test(${text(first)})`, 'the size printed', 30_000);
  const cols = Number((await app.evaluate(`return ${text(first)};`)).match(/(?:w=|sz=\d+ )(\d+)\|/)[1]);
  const room = await app.evaluate("const r = document.querySelector('#tm-x').getBoundingClientRect(); return r.width;");
  assert.ok(cols > 40 && cols * 5 < room && cols * 12 > room, `${cols} columns in ${room}px`);
  // Right-click copies the selection (the top line, after a clear), and pastes when nothing is selected.
  await typed(win ? 'Clear-Host' : 'clear');
  await typed(win ? "Write-Output ('copy' + '-me')" : "printf 'copy-%s\\n' me");
  await seen(first, 'copy-me', 'the line to copy');
  await app.evaluate("window.__copied = []; navigator.clipboard.writeText = (s) => { window.__copied.push(s); return Promise.resolve(); }; navigator.clipboard.readText = () => Promise.resolve(" + JSON.stringify(win ? "Write-Output ('pas' + 'ted')" : "printf 'pas%s\\n' ted") + "); return 1;");
  const scr = await app.evaluate("const r = document.querySelector('#tm-x .xterm-screen').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width };");
  await app.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: scr.x + 2, y: scr.y + 4, button: 'left', buttons: 1, clickCount: 1 });
  await app.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: scr.x + scr.w - 8, y: scr.y + 4, button: 'left', buttons: 1 });
  await app.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: scr.x + scr.w - 8, y: scr.y + 4, button: 'left', buttons: 0, clickCount: 1 });
  const right = async () => {
    await app.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: scr.x + 20, y: scr.y + 4, button: 'right', buttons: 2, clickCount: 1 });
    await app.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: scr.x + 20, y: scr.y + 4, button: 'right', buttons: 0, clickCount: 1 });
  };
  await right();
  await app.until("window.__copied.length === 1 && window.__copied[0].includes('copy')", 'the top line copied', 10_000, 'window.__copied');
  await right();
  await app.key('Enter', 'Enter', 13);
  await seen(first, 'pasted', 'the pasted line run');
  // + opens another tab, Ctrl+PgUp goes back to the first; the chips say which shows.
  await app.click('#tm-new');
  await app.until("document.querySelectorAll('#tm-tabs .tm-tab').length === 2 && document.activeElement?.closest('#tm-x')", 'the second tab', 30_000);
  const second = await app.evaluate("return document.querySelector('#tm-tabs .tm-tab[aria-selected=\"true\"]').dataset.id;");
  assert.notEqual(second, first);
  await app.key('PageUp', 'PageUp', 33, 2);
  await app.until(`document.querySelector('#tm-tabs .tm-tab[aria-selected="true"]')?.dataset.id === ${JSON.stringify(first)}`, 'the first tab again');
  // The header holds at a narrow window: nothing goes past its edge.
  assert.equal(await app.evaluate("const h = document.querySelector('#dock .dock-h'); return h.scrollWidth <= h.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth;"), true);
  // × closes a tab; its shell ends.
  await app.click(`#tm-tabs .tm-close[data-id="${second}"]`);
  await app.until(`ide.call('pty:state').then((v) => v.tabs.length === 1) && document.querySelectorAll('#tm-tabs .tm-tab').length === 1`, 'the second tab closed', 15_000);
  // A shell ended with an error code stays as a grey chip; exit with 0 takes the last tab, and the dock, away.
  await typed('exit 3');
  await app.until("document.querySelector('#tm-tabs .tm-chip')?.classList.contains('ended')", 'the ended tab', 30_000);
  assert.match(await app.evaluate("return document.querySelector('#tm-tabs .tm-tab').dataset.tip;"), /3/);
  await app.click('#tm-new');
  await app.until("document.querySelectorAll('#tm-tabs .tm-tab').length === 2 && document.activeElement?.closest('#tm-x')", 'a new tab', 30_000);
  await app.click(`#tm-tabs [data-action="pty-close"][data-id="${first}"]`);
  await app.until("document.querySelectorAll('#tm-tabs .tm-tab').length === 1", 'the ended tab closed');
  const third = await app.evaluate("return document.querySelector('#tm-tabs .tm-tab').dataset.id;");
  await seen(third, win ? 'PS ' : '', 'the prompt of the new tab', 60_000);
  await typed('exit');
  await app.until("document.querySelector('#dock').hidden && document.activeElement?.id === 'chat-input'", 'the dock put away, the chat with the keys', 30_000);
  assert.deepEqual((await app.evaluate("return ide.call('pty:state');")).tabs, []);
});

flow('Ctrl+W closes what has the focus: the list of keys, the side question, a terminal tab (asking while its shell runs) and with the last tab the dock, never the window', {}, async (app) => {
  const win = process.platform === 'win32';
  const mod = process.platform === 'darwin' ? 4 : 2;
  const closeKey = () => app.key('KeyW', 'w', 87, mod);
  await app.size(900, 700);
  await app.evaluate(PTY_SETUP);
  // The list of keys names it, and it closes the list as Esc does.
  await app.key('Slash', '/', 191, mod);
  await app.until("document.querySelector('#dlg').dataset.key === 'keys' && !document.querySelector('#dlg').hidden", 'the list of keys');
  assert.match(await app.evaluate("return document.querySelector('#dlg .keys').innerText;"), /Close the focused panel or tab/);
  await closeKey();
  await app.until("document.querySelector('#dlg').hidden", 'the list of keys closed by Ctrl+W');
  // In the composer nothing closes, and the window stays.
  await app.evaluate("document.querySelector('#chat-input').focus(); return 1;");
  await closeKey();
  await app.until("document.activeElement?.id === 'chat-input' && document.querySelector('#dock').hidden && document.querySelector('#chat-thread').offsetParent !== null", 'the chat as it was');
  // The side question goes behind its button, the keys back in the composer.
  await app.key('KeyJ', 'j', 74, mod);
  await app.until("!document.querySelector('#sq').hidden && document.activeElement?.id === 'sq-input'", 'the side question panel, focused');
  await closeKey();
  await app.until("document.querySelector('#dock').hidden && document.activeElement?.id === 'chat-input'", 'the side question put away');
  // Two shell tabs.
  await app.key('Backquote', '`', 192, 2);
  await app.until("document.activeElement?.closest('#tm-x') && document.querySelectorAll('#tm-tabs .tm-tab').length === 1", 'a shell tab with the keys', 30_000);
  const first = await app.evaluate("return document.querySelector('#tm-tabs .tm-tab').dataset.id;");
  await app.click('#tm-new');
  await app.until("document.querySelectorAll('#tm-tabs .tm-tab').length === 2 && document.activeElement?.closest('#tm-x')", 'the second tab', 30_000);
  const second = await app.evaluate("return document.querySelector('#tm-tabs .tm-tab[aria-selected=\"true\"]').dataset.id;");
  assert.notEqual(second, first);
  await app.until(`window.__ptyText(${JSON.stringify(second)}).includes(${JSON.stringify(win ? 'PS ' : '')})`, 'the prompt of the second tab', 60_000);
  await app.cdp('Input.insertText', { text: 'exit 3' });
  await app.key('Enter', 'Enter', 13);
  await app.until(`document.querySelector('#tm-tabs .tm-tab[data-id="${second}"]')?.closest('.tm-chip').classList.contains('ended')`, 'the ended tab', 30_000);
  // An ended tab closes at once; the keys go to the tab left, not to the shell as a deleted word.
  await closeKey();
  await app.until(`document.querySelectorAll('#tm-tabs .tm-tab').length === 1 && document.querySelector('#tm-tabs .tm-tab[aria-selected="true"]')?.dataset.id === ${JSON.stringify(first)} && !!document.activeElement?.closest('#tm-x')`, 'the ended tab closed, the keys in the other one', 15_000);
  // A tab whose shell runs asks first; Cancel keeps it, with the keys in it again.
  await closeKey();
  await app.until("document.querySelector('#dlg [data-action=\"confirm-ok\"]')?.textContent === 'Stop and close'", 'the question before stopping the shell');
  // The key held: its auto-repeat neither answers the question nor reaches the shell.
  for (const type of ['rawKeyDown', 'keyUp']) await app.cdp('Input.dispatchKeyEvent', { type, code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87, modifiers: mod, autoRepeat: type === 'rawKeyDown' });
  assert.equal(await app.evaluate("for (let i = 0; i < 5; i++) await new Promise((r) => requestAnimationFrame(r)); return !document.querySelector('#dlg').hidden && !!document.querySelector('#dlg [data-action=\"confirm-ok\"]');"), true, 'the question still open after the repeat');
  await app.click('#dlg [data-action="confirm-dismiss"]');
  await app.until("document.querySelector('#dlg').hidden && document.querySelectorAll('#tm-tabs .tm-tab').length === 1 && !!document.activeElement?.closest('#tm-x')", 'the tab kept, with the keys');
  // Stop and close: the last tab goes, the dock with it, and the composer has the keys.
  await closeKey();
  await app.until("!!document.querySelector('#dlg [data-action=\"confirm-ok\"]')", 'the question again');
  await app.click('#dlg [data-action="confirm-ok"]');
  await app.until("document.querySelector('#dock').hidden && document.activeElement?.id === 'chat-input'", 'the last tab and the dock gone, the keys in the composer', 15_000);
  assert.deepEqual((await app.evaluate("return ide.call('pty:state');")).tabs, []);
});

flow('the side terminal finds what a shell printed, opens another shell from its menu and starts an ended shell again', {}, async (app) => {
  const win = process.platform === 'win32';
  await app.size(900, 700);
  await app.evaluate(PTY_SETUP);
  await app.key('Backquote', '`', 192, 2);
  await app.until("document.activeElement?.closest('#tm-x') && document.querySelectorAll('#tm-tabs .tm-tab').length === 1", 'a shell tab', 30_000);
  const first = await app.evaluate("return document.querySelector('#tm-tabs .tm-tab').dataset.id;");
  const text = (id) => `window.__ptyText(${JSON.stringify(id)})`;
  const seen = (id, s, what, ms = 60_000) => app.until(`${text(id)}.includes(${JSON.stringify(s)})`, what, ms, `${text(id)}.slice(-1500)`);
  const typed = async (s) => { await app.cdp('Input.insertText', { text: s }); await app.key('Enter', 'Enter', 13); };
  await typed(win ? "1..3 | ForEach-Object { 'needle' + '-' + $_ }" : "for i in 1 2 3; do printf 'needle-%s\n' $i; done");
  await seen(first, 'needle-3', 'the lines to look for');

  // ⌘F on the Mac, Ctrl+Shift+F elsewhere: the search bar over the terminal, with the keys.
  await app.key('KeyF', 'f', 70, process.platform === 'darwin' ? 4 : 10);
  await app.until("!document.querySelector('#tm-find').hidden && document.activeElement?.id === 'tm-q'", 'the search bar with the keys');
  await app.cdp('Input.insertText', { text: 'needle-' });
  const count = "document.querySelector('#tm-cnt').textContent";
  await app.until(`Number(${count}.split('/')[1]) >= 3`, 'every line found', 10_000);
  const at = await app.evaluate(`return ${count};`);
  await app.key('Enter', 'Enter', 13);
  await app.until(`${count} !== ${JSON.stringify(at)}`, 'the next match', 10_000);
  // Esc closes it; the keys are the shell's again and the dock stays.
  await app.key('Escape', 'Escape', 27);
  await app.until("document.querySelector('#tm-find').hidden && !!document.activeElement?.closest('#tm-x') && !document.querySelector('#dock').hidden", 'the search closed, the keys in the shell');

  // Another shell, from the menu by the + button (when there is more than one).
  if (await app.evaluate("return !document.querySelector('#tm-shell').hidden;")) {
    await app.click('#tm-shell');
    await app.until("!document.querySelector('#ctxmenu').hidden && document.querySelectorAll('#ctxmenu .menu-item').length > 1", 'the shells');
    const shell = await app.evaluate("return document.querySelectorAll('#ctxmenu .menu-item')[1].dataset.id;");
    await app.click('#ctxmenu .menu-item:nth-child(2)');
    await app.until("document.querySelectorAll('#tm-tabs .tm-tab').length === 2 && document.querySelector('#ctxmenu').hidden", 'a tab of the shell chosen', 30_000);
    const tabs = (await app.evaluate("return ide.call('pty:state');")).tabs;
    assert.equal(tabs[1].shell, shell);
    await app.click(`#tm-tabs [data-action="pty-close"][data-id="${tabs[1].id}"]`);
    await app.until("document.querySelectorAll('#tm-tabs .tm-tab').length === 1", 'the second tab closed');
    await app.click(`#tm-tabs .tm-tab[data-id="${first}"]`);
  }

  // An ended shell starts again in its own tab.
  await typed('exit 3');
  await app.until("!!document.querySelector('#tm-tabs .tm-chip.ended .tm-re')", 'the ended tab with its restart button', 30_000);
  await app.click(`#tm-tabs .tm-re[data-id="${first}"]`);
  await app.until(`!document.querySelector('#tm-tabs .tm-chip.ended') && document.querySelector('#tm-tabs .tm-tab')?.dataset.id === ${JSON.stringify(first)} && !!document.activeElement?.closest('#tm-x')`, 'the same tab live again, with the keys', 30_000);
  assert.equal((await app.evaluate("return ide.call('pty:state');")).tabs[0].live, true);
  await typed(win ? "Write-Output ('again' + '-ok')" : "printf 'again-%s\n' ok");
  await seen(first, 'again-ok', 'the restarted shell answering');
});

flow('after a reload the side terminal finds its shells again, with what they printed, and goes on', {}, async (app) => {
  const win = process.platform === 'win32';
  await app.evaluate(PTY_SETUP);
  await app.key('Backquote', '`', 192, 2);
  await app.until("document.activeElement?.closest('#tm-x') && document.querySelectorAll('#tm-tabs .tm-tab').length === 1", 'a shell tab', 30_000);
  const id = await app.evaluate("return document.querySelector('#tm-tabs .tm-tab').dataset.id;");
  await app.cdp('Input.insertText', { text: win ? "Write-Output ('before' + '-reload')" : "printf 'before-%s\\n' reload" });
  await app.key('Enter', 'Enter', 13);
  await app.until(`window.__ptyText(${JSON.stringify(id)}).includes('before-reload')`, 'the line before the reload', 60_000);
  await app.cdp('Page.reload');
  await app.until("!window.__pty && !!document.querySelector('#ins-tab-inbox')", 'the window loaded again', 30_000);
  await app.evaluate(PTY_SETUP);
  // The same shell, drawn again from its replay: no new tab.
  await app.key('Backquote', '`', 192, 2);
  await app.until(`document.querySelector('#tm-tabs .tm-tab')?.dataset.id === ${JSON.stringify(id)} && document.activeElement?.closest('#tm-x')`, 'the tab found again', 30_000);
  assert.equal((await app.evaluate("return ide.call('pty:state');")).tabs.length, 1);
  assert.match((await app.evaluate(`return ide.call('pty:attach', ${JSON.stringify(id)});`)).replay, /before-reload/);
  await app.cdp('Input.insertText', { text: win ? "Write-Output ('after' + '-reload')" : "printf 'after-%s\\n' reload" });
  await app.key('Enter', 'Enter', 13);
  await app.until(`window.__ptyText(${JSON.stringify(id)}).includes('after-reload')`, 'the line after the reload', 60_000);
});

flow("the dock's put-away button takes a new language while the dock is open (T-0323)", { env: { OMA_PTY: '0' } }, async (app) => {
  await app.click('#chat-tm');
  await app.until("!document.querySelector('#dock').hidden", 'the dock open');
  const name = "const b = document.querySelector('#dock-hide'); return [b.getAttribute('aria-label'), b.dataset.tip];";
  assert.deepEqual(await app.evaluate(name), ['Put away', 'Put away']);
  await app.evaluate("await window.ide.call('settings:save', { language: 'ko' }); return 1;");
  await app.until("document.querySelector('#dock-hide').getAttribute('aria-label') === '내리기'", 'the button named in Korean');
  assert.deepEqual(await app.evaluate(name), ['내리기', '내리기']);
  assert.equal(await app.evaluate("document.querySelector('#dock').hidden"), false);
});
