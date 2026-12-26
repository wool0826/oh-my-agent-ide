// End-to-end flows: The palette and the quick message box: finding a task or something said, and sending from anywhere.
// Each flow starts the built app on its own empty profile with fake agents and a stand-in for gh. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { flow } from './harness.mjs';

flow('the palette finds a finished task, and coming back shows what happened', {}, async (app) => {
  await app.say('@fake task - Tidy the changelog\n@@fake result Tidied the changelog.');
  await app.until("!!document.querySelector('#chat-ins .res')", 'the result card');
  await app.click('#cmdk-btn');
  await app.evaluate("const q = document.querySelector('#cmdk-q'); q.value = 'changelog'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  // The Worker carries the task's title too; the task's own row starts with its id.
  const rows = await app.evaluate("[...document.querySelectorAll('.cmdk-it')].map((el) => el.innerText)");
  const at = rows.findIndex((text) => /^T-0001 Tidy the changelog/.test(text));
  assert.notEqual(at, -1, `no task row in: ${rows.join(' | ')}`);
  await app.click(`#cmdk-${at}`);
  await app.until("!document.querySelector('#wk-session').hidden && document.querySelector('[data-action=\"ws-tab\"][aria-selected=\"true\"]')?.dataset.v === 'chat'", "the task's Worker on its conversation");
  // Away for an hour, then back.
  await app.evaluate("localStorage.setItem('oma.lastSeen', new Date(Date.now() - 3600e3).toISOString()); document.querySelector('button[data-v=\"chat\"]').click(); window.dispatchEvent(new Event('focus')); return 1;");
  await app.until("!!document.querySelector('#sec-away')", '"While you were away"');
  assert.match(await app.evaluate("document.querySelector('#sec-away').innerText"), /1 finished[\s\S]*Tidy the changelog/);
  // Other updates draw the inbox again: the card does not play its entrance again, and its focused row keeps the keyboard.
  await app.evaluate("document.querySelector('#sec-away .away-row').focus(); return 1;");
  const still = "[document.querySelector('#sec-away').classList.contains('arrive'), document.getAnimations().filter((a) => a.effect?.target?.closest?.('#sec-away')).length]";
  // Checked the moment the card is drawn anew, while an entrance would still be running.
  assert.deepEqual(await app.evaluate(`document.querySelector('#sec-away').dataset.old = '1'; document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true })); await window.ide.call('preflight:run');
    for (let i = 0; i < 100 && document.querySelector('#sec-away')?.dataset.old; i++) await new Promise((r) => requestAnimationFrame(r));
    return ${still};`), [false, 0]);
  assert.equal(await app.evaluate("document.activeElement?.dataset?.focus?.startsWith('away:') ?? false"), true);
  await app.say('@fake say Something else happened.');
  await app.until("document.querySelector('#chat-thread').innerText.includes('Something else happened')", 'the new message');
  assert.deepEqual(await app.evaluate(still), [false, 0]);
});

// Loads the window again as after an hour away, and counts how often it notes that the user looked (once, at its start).
const HOUR_AWAY = `(() => {
  if (window.top !== window) return;
  localStorage.setItem('oma.lastSeen', new Date(Date.now() - 3600e3).toISOString());
  window.__looked = 0;
  const set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) { if (k === 'oma.lastSeen') window.__looked++; return set.call(this, k, v); };
})();`;

for (const pushed of [false, true]) {
  flow(`"While you were away" comes once when the window loads, with ${pushed ? 'a pushed state' : 'the state it asked for'} first`, { repos: [] }, async (app) => {
    await app.say('@fake task - Overnight job\n@@fake result Finished overnight.');
    await app.until("!!document.querySelector('#chat-ins .res')", 'the result card');
    if (pushed) await app.evaluate("await window.ide.call('e2e:pushFirst'); return 1;");
    await app.cdp('Page.enable');
    await app.cdp('Page.addScriptToEvaluateOnNewDocument', { source: HOUR_AWAY });
    await app.cdp('Page.reload');
    await app.until("window.__looked !== undefined && !!document.querySelector('#ins-tab-inbox') && document.querySelector('#chat-thread').innerText.includes('Overnight job')", 'the window loaded again', 30_000);
    await app.until("!!document.querySelector('#sec-away')", '"While you were away"');
    assert.match(await app.evaluate("document.querySelector('#sec-away').innerText"), /1 finished[\s\S]*Overnight job/);
    // States that come later are not a start.
    await app.say('@fake say Something else happened.');
    await app.until("document.querySelector('#chat-thread').innerText.includes('Something else happened')", 'the new message');
    assert.equal(await app.evaluate('return window.__looked;'), 1);
  });
}

flow('the palette goes to Today, and switches the theme and Away mode', {}, async (app) => {
  const pick = async (words) => {
    await app.click('#cmdk-btn');
    await app.evaluate(`const q = document.querySelector('#cmdk-q'); q.value = ${JSON.stringify(words)}; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
    const rows = await app.evaluate("[...document.querySelectorAll('.cmdk-it')].map((el) => el.innerText.replace(/\\s+/g, ' ').trim())");
    const at = rows.findIndex((text) => text.startsWith(words));
    assert.notEqual(at, -1, `no ${words} row in: ${rows.join(' | ')}`);
    await app.click(`#cmdk-${at}`);
    await app.until("document.getElementById('cmdk').hidden", 'the palette closed');
  };
  await pick('Today');
  await app.until("document.getElementById('win').classList.contains('today-on')", 'the Today view');
  assert.equal(await app.evaluate('document.documentElement.dataset.theme'), 'dark');
  await pick('Theme: Light');
  await app.until("document.documentElement.dataset.theme === 'light'", 'the light theme');
  await pick('Theme: Dark');
  await app.until("document.documentElement.dataset.theme === 'dark'", 'the dark theme again');
  await pick('Turn on Away mode');
  // The window's own state, which the palette reads, not only the main process's.
  await app.until("document.getElementById('away-btn').classList.contains('on')", 'Away mode on');
  await pick('Turn off Away mode');
  await app.until("!document.getElementById('away-btn').classList.contains('on')", 'Away mode off');
});

flow('the palette shows why a message matched, with its time whole, and a failed task by its own icon (T-0649)', {}, async (app) => {
  await app.say('@fake task - Lantern check\n@@fake fail It broke');
  // The window's own state, which the palette reads once when it opens, not only the main process's.
  await app.until("[...document.querySelectorAll('#side .row')].some((x) => x.textContent.includes('Lantern check') && x.querySelector('use[href=\"#g-err\"]'))", 'the failed task in the sidebar');
  await app.say(`${'Some words that come before it. '.repeat(3)}The lantern colour goes in the settings, and every screen that shows it follows.`);
  await app.click('#cmdk-btn');
  assert.equal(await app.evaluate("document.querySelector('#cmdk-q').getAttribute('aria-label')"), 'Search');
  await app.evaluate("const q = document.querySelector('#cmdk-q'); q.value = 'lantern'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  const said = "[...document.querySelectorAll('.cmdk-it')].find((x) => x.querySelector('b').textContent.includes('lantern colour'))";
  await app.until(`!!${said}`, 'the message among the results');
  const row = await app.evaluate(`const r = ${said}, s = r.querySelector('small'); return [r.querySelector('b').textContent.indexOf('lantern'), s.scrollWidth <= s.clientWidth];`);
  assert.ok(row[0] > 0 && row[0] <= 17, `the word found is near the start: ${row[0]}`);
  assert.equal(row[1], true, 'the place and time are whole');
  assert.equal(await app.evaluate("[...document.querySelectorAll('.cmdk-it')].find((x) => /^T-\\d+ Lantern check/.test(x.querySelector('b').textContent)).querySelector('use').getAttribute('href')"), '#g-err');
});

flow('the palette finds something said and shows the chat from that message', {}, async (app) => {
  await app.say('Please remember the pineapple rule\n@fake say Noted: no pineapple on Fridays.');
  // The user's own bubble holds the words of the answer too (its @fake line): the wait is for the Dispatcher's message.
  const answered = (words) => `const s = await window.ide.call('state'); return s.chat.some((c) => c.kind === 'dispatcher' && c.text.includes(${JSON.stringify(words)}))`;
  await app.until(answered('no pineapple on Fridays'), "the Dispatcher's answer");
  // Enough later messages that the first is not what the chat opens on.
  for (let i = 0; i < 3; i++) await app.say(`Filler ${i}\n@fake say Filler answer ${i}.`);
  // Every answer in and the turn over, so no message is still being written when the chat jumps to one.
  await app.until(`${answered('Filler answer 2.')} && !s.dispatcher.busy;`, 'the later answers, with the Dispatcher at rest');
  // The blink is for a screen that allows motion (a CI runner may ask for less).
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  // Ctrl+F opens the palette to find something said.
  await app.evaluate("document.querySelector('#chat-input').focus(); return 1;");
  await app.key('KeyF', 'f', 70, 2);
  await app.until("document.activeElement?.id === 'cmdk-q'", 'the palette opened by Ctrl+F');
  await app.evaluate("const q = document.querySelector('#cmdk-q'); q.value = 'pineapple fridays'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  // The row is picked by its words and clicked in the same look, so it cannot be another row drawn in its place.
  await app.until("const el = [...document.querySelectorAll('.cmdk-it')].find((x) => x.innerText.includes('no pineapple on Fridays')); el?.click(); return !!el;", 'the message among the results', 20_000, "[...document.querySelectorAll('.cmdk-it')].map((x) => x.innerText.replace(/\\s+/g, ' ')).join(' / ')");
  // Every match is marked; the one in the message found is current, ringed, pulsing and in the middle of the thread.
  const read = `const th = document.querySelector('#chat-thread'), cur = th.querySelector('mark.find.cur'), r = cur?.getBoundingClientRect(), tr = th.getBoundingClientRect();
    return cur && JSON.stringify({ marks: th.querySelectorAll('mark.find').length, cur: cur.textContent, inBub: cur.closest('.bub')?.innerText ?? '',
      pulse: cur.getAnimations().some((a) => a.animationName === 'hit-pulse'), middle: Math.abs((r.top + r.bottom) / 2 - (tr.top + tr.bottom) / 2) < tr.height / 3 || th.scrollTop === 0,
      count: document.querySelector('.findbar:not(.tm-find) .cnt')?.textContent, ticks: document.querySelectorAll('.find-ticks i').length, on: document.querySelectorAll('.find-ticks i.on').length });`;
  const first = JSON.parse(await app.until(read, 'the matches marked in the chat'));
  assert.match(first.inBub, /no pineapple on Fridays/);
  assert.equal(first.cur.toLowerCase(), 'pineapple');
  assert.equal(first.pulse, true);
  assert.equal(first.middle, true);
  assert.equal(first.count, `1 / ${first.marks}`);
  assert.deepEqual([first.ticks, first.on], [first.marks, 1]);
  // The thread now starts at that message: what was said before it is above, not shown.
  // It stays so after the top's watch has had its frames: the page before loads only once the user scrolls up.
  assert.equal(await app.evaluate("for (let i = 0; i < 5; i++) await new Promise((r) => requestAnimationFrame(r)); return document.querySelector('#chat-thread').innerText.includes('Please remember the pineapple rule');"), false);
  // The bar's buttons are icons with names; Next moves the current match on.
  const names = await app.evaluate("[...document.querySelectorAll('.findbar:not(.tm-find) button')].map((b) => [b.getAttribute('aria-label'), b.dataset.tip, b.innerText.trim()].join('|'))");
  assert.deepEqual(names, ['Previous match|Previous match|', 'Next match|Next match|', 'Close search|Close search|']);
  await app.click('.findbar:not(.tm-find) [data-action="find-next"]');
  const next = JSON.parse(await app.until(read, 'the next match'));
  assert.deepEqual([next.count, next.cur], [`2 / ${first.marks}`, 'Fridays']);
  // A new message draws the thread again, and may show what was said before: the current match stays the same word.
  await app.say('@fake say Another word.');
  await app.until("document.querySelector('#chat-thread').innerText.includes('Another word.')", 'the new message');
  const after = JSON.parse(await app.until(read, 'the marks after a redraw'));
  assert.equal(after.cur, 'Fridays');
  assert.match(after.inBub, /^Noted: no pineapple on Fridays/);
  // Escape closes the search and takes the marks off.
  await app.evaluate("document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return 1;");
  await app.until("!document.querySelector('#chat-thread mark.find') && !document.querySelector('.findbar:not(.tm-find)') && !document.querySelector('.find-ticks')", 'the search closed');
  // The wheel turned up at the top: what was said before the message found loads.
  await app.evaluate("const th = document.querySelector('#chat-thread'); th.scrollTop = 0; th.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 })); return 1;");
  await app.until("document.querySelector('#chat-thread').innerText.includes('Please remember the pineapple rule')", 'the earlier messages loaded once the user scrolled up');
});

/** A Worker's conversation of 1000 lines, a torn one at 420; the only walrus is on line 450, pages before the last. */
function longLog() {
  const lines = [];
  for (let i = 0; i < 1000; i++) {
    const ts = new Date(Date.now() - (1000 - i) * 60_000).toISOString();
    const text = i === 450 ? 'The walrus parser keeps blank lines.' : `Line ${i} of the work.`;
    lines.push(i === 420 ? '{"ts":"torn' : JSON.stringify({ ts, from: i % 2 ? 'worker' : 'dispatcher', text }));
  }
  return `${lines.join('\n')}\n`;
}
const ONE_WORKER = JSON.stringify({
  version: 1, counters: { worker: 1, task: 0 }, tasks: [],
  workers: [{ id: 'W-01', title: 'Parse the logs', model: 'opus', accountId: null, sessionId: null, cwd: os.tmpdir(), repo: null, status: 'idle', statusText: '', contextTokens: 0, taskIds: [], createdAt: new Date(Date.now() - 2e6).toISOString(), lastActiveAt: new Date().toISOString(), knowledge: '' }],
});

flow("a hit in a Worker's conversation opens it at that line, loading the pages before the last", {
  files: { 'data/state.json': ONE_WORKER, 'data/workers/W-01.jsonl': longLog() },
}, async (app) => {
  await app.click('#cmdk-btn');
  await app.evaluate("const q = document.querySelector('#cmdk-q'); q.value = 'walrus parser'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  await app.until("const el = [...document.querySelectorAll('.cmdk-it')].find((x) => x.innerText.includes('walrus parser')); el?.click(); return !!el;", 'the Worker line among the results');
  // The line found is drawn with its number, its match current and in the middle of the thread.
  const read = `const th = document.querySelector('#ws-thread'), cur = th.querySelector('mark.find.cur'), r = cur?.getBoundingClientRect(), tr = th.getBoundingClientRect();
    return cur && JSON.stringify({ msg: cur.closest('[data-msg]')?.dataset.msg, text: cur.closest('.bub')?.innerText ?? '', tab: document.querySelector('[data-action="ws-tab"][aria-selected="true"]')?.dataset.v,
      middle: Math.abs((r.top + r.bottom) / 2 - (tr.top + tr.bottom) / 2) < tr.height / 3, count: document.querySelector('.findbar:not(.tm-find) .cnt')?.textContent });`;
  // Both words are marked in that line: "walrus" current, "parser" the second of two.
  const hit = JSON.parse(await app.until(read, 'the match marked in the Worker line'));
  assert.deepEqual([hit.msg, hit.tab, hit.middle, hit.count], ['log:450', 'chat', true, '1 / 2']);
  assert.match(hit.text, /^The walrus parser keeps blank lines\./);
  // Its page is in, the one before it waits until the user scrolls up.
  const shown = "const t = document.querySelector('#ws-thread').innerText; return [t.includes('Line 401 of the work.'), t.includes('Line 399 of the work.')];";
  assert.deepEqual(await app.evaluate(`for (let i = 0; i < 5; i++) await new Promise((r) => requestAnimationFrame(r)); ${shown}`), [true, false]);
});

flow('the quick message box completes a repository name, sends to the Dispatcher and remembers the line', { repos: ['billing', 'docs'] }, async (app) => {
  const box = await app.openQuick();
  const type = (v) => box.evaluate(`const q = document.getElementById('q'); q.focus(); q.value = ${JSON.stringify(v)}; q.setSelectionRange(q.value.length, q.value.length); q.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  const key = (k) => box.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true, cancelable: true })); return document.getElementById('q').value;`);
  await type('update the guide in @do');
  assert.equal(await box.evaluate("document.getElementById('hint').hidden ? '' : document.getElementById('hint').textContent"), '@docs');
  assert.equal(await key('Tab'), 'update the guide in @docs ');
  await type('update the guide in @docs\n@fake say Guide noted.'.split('\n')[0]);
  await box.evaluate("document.getElementById('f').requestSubmit(); return 1;");
  await box.until("document.getElementById('f').classList.contains('sent')", 'the box saying it was sent');
  // The line is in the chat, as if typed there.
  await app.until("document.querySelector('#chat-thread').innerText.includes('update the guide in @docs')", 'the line in the chat');
  // Opened again: empty, and Up brings the line back.
  const again = await app.openQuick();
  await again.evaluate("window.dispatchEvent(new Event('focus')); return 1;");
  assert.equal(await again.evaluate("document.getElementById('q').value"), '');
  assert.equal(await again.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true })); return document.getElementById('q').value;"), 'update the guide in @docs');
});

flow('what is typed in the quick message box, and a dropped file, are there when it is opened again, also after a send that failed (T-0631)', {}, async (app) => {
  const file = path.join(app.dir, 'notes.txt');
  fs.writeFileSync(file, 'notes');
  let box = await app.openQuick();
  const at = await box.evaluate("const r = document.getElementById('q').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };");
  for (const type of ['dragEnter', 'dragOver', 'drop']) await box.cdp('Input.dispatchDragEvent', { type, ...at, data: { items: [], files: [file], dragOperationsMask: 1 } });
  await box.until("!document.getElementById('files').hidden", 'the dropped file');
  await box.evaluate("const q = document.getElementById('q'); q.value = 'Half a message'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  const held = "return [document.getElementById('q').value, document.getElementById('files').hidden ? '' : document.getElementById('files').textContent];";
  // Another window comes to the front, which hides the box; then it is opened again.
  const again = async () => {
    await box.evaluate("await window.ide.call('quick:close'); return 1;");
    box = await app.openQuick();
    await box.evaluate("window.dispatchEvent(new Event('focus')); return 1;");
  };
  await again();
  assert.deepEqual(await box.evaluate(held), ['Half a message', '1 files']);

  // The send fails and the box is opened again while it still says so: the text comes back.
  await app.evaluate("await window.ide.call('e2e:failNext', 'quick:send', 1); return 1;");
  await box.evaluate("document.getElementById('f').requestSubmit(); return 1;");
  await box.until("document.getElementById('f').classList.contains('failed')", 'the box saying it failed');
  await box.evaluate("window.dispatchEvent(new Event('focus')); return 1;");
  await box.until("!document.getElementById('f').classList.contains('failed')", 'the error gone');
  assert.deepEqual(await box.evaluate(held), ['Half a message', '1 files']);

  // Sent: the next message starts empty.
  await box.evaluate("document.getElementById('f').requestSubmit(); return 1;");
  await box.until("document.getElementById('f').classList.contains('sent')", 'the box saying it was sent');
  await again();
  assert.deepEqual(await box.evaluate(held), ['', '']);
});

const TWO_WORKERS = JSON.stringify({ ...JSON.parse(ONE_WORKER), counters: { worker: 2, task: 0 }, workers: [...JSON.parse(ONE_WORKER).workers, { ...JSON.parse(ONE_WORKER).workers[0], id: 'W-02', title: 'Tidy the docs' }] });
/** Lets what the window started finish: a few round trips to main and a few frames. */
const settle = (app) => app.evaluate("for (let i = 0; i < 3; i++) await window.ide.call('state'); for (let i = 0; i < 10; i++) await new Promise((r) => requestAnimationFrame(r)); return 1;");
const toasted = (words) => `[...document.querySelectorAll('#toasts .toast')].some((x) => x.innerText.includes(${JSON.stringify(words)}))`;

flow("a Worker hit the user leaves for another Worker stops there: no toast and no way back (T-0323)", {
  files: { 'data/state.json': TWO_WORKERS, 'data/workers/W-01.jsonl': longLog(), 'data/workers/W-02.jsonl': `${JSON.stringify({ ts: new Date().toISOString(), from: 'worker', text: 'The docs are tidy.' })}\n` },
}, async (app) => {
  await app.click('#cmdk-btn');
  await app.evaluate("const q = document.querySelector('#cmdk-q'); q.value = 'walrus parser'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  const hit = "[...document.querySelectorAll('.cmdk-it')].find((x) => x.innerText.includes('walrus parser'))";
  await app.until(`!!${hit}`, 'the Worker line among the results');
  // The hit and the other Worker in one go: the jump's pages are still to come when W-02 opens.
  await app.evaluate(`${hit}.click(); document.querySelector('#wk-list [data-action="select-worker"][data-id="W-02"]').click(); return 1;`);
  await app.until("document.querySelector('#ws-thread').innerText.includes('The docs are tidy.')", "W-02's conversation");
  await settle(app);
  const seen = await app.evaluate(`return { docs: document.querySelector('#ws-thread').innerText.includes('The docs are tidy.'), walrus: document.querySelector('#ws-thread').innerText.includes('walrus'), find: !!document.querySelector('.findbar:not(.tm-find)'), gone: ${toasted('Not found')} };`);
  assert.deepEqual(seen, { docs: true, walrus: false, find: false, gone: false });
});

const said = (n, text = `message ${n}`) => ({ id: `c${n}`, ts: new Date(Date.UTC(2026, 9, 1) + n * 1000).toISOString(), kind: n % 2 ? 'dispatcher' : 'user', text });
// More chat than the state's snapshot holds (400), with one old message to look for.
const LONG_CHAT = JSON.stringify({ version: 1, counters: { worker: 0, task: 0 }, tasks: [], chat: Array.from({ length: 1000 },(_x, i) => said(i, i === 7 ? 'The lighthouse rule: lamps on at dusk.' : `message ${i}`)) });

flow('a chat hit whose message does not come says so, and one the user leaves is dropped quietly (T-0323)', { files: { 'data/state.json': LONG_CHAT } }, async (app) => {
  const find = async () => {
    await app.click('#cmdk-btn');
    await app.evaluate("const q = document.querySelector('#cmdk-q'); q.value = 'lighthouse rule'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
    await app.until("!![...document.querySelectorAll('.cmdk-it')].find((x) => x.innerText.includes('lighthouse'))", 'the old message among the results');
  };
  const hit = "[...document.querySelectorAll('.cmdk-it')].find((x) => x.innerText.includes('lighthouse')).click()";
  // The older pages do not come: the toast says the message is not found.
  await app.evaluate("await window.ide.call('e2e:failNext', 'chat:page'); return 1;");
  await find();
  await app.evaluate(`${hit}; return 1;`);
  await app.until(toasted('Not found'), 'the not-found toast');
  await app.evaluate("document.querySelectorAll('#toasts .toast').forEach((x) => x.remove()); return 1;");
  // Left for the memory view while the pages come: nothing is said, and the view stays.
  await find();
  await app.evaluate(`${hit}; document.querySelector('button[data-v="memory"]').click(); return 1;`);
  await settle(app);
  const seen = await app.evaluate(`return { memory: document.querySelector('button[data-v="memory"]').getAttribute('aria-selected'), find: !!document.querySelector('.findbar:not(.tm-find)'), gone: ${toasted('Not found')} };`);
  assert.deepEqual(seen, { memory: 'true', find: false, gone: false });
});
