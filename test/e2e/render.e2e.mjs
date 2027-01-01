// End-to-end flows: the window draws only what changed (decision 216).
import assert from 'node:assert/strict';
import { flow } from './harness.mjs';

const mine = (text) => `[...document.querySelectorAll('#chat-thread .bub.me')].find((b) => b.textContent.includes(${JSON.stringify(text)}))`;
const answered = (text) => `return [...document.querySelectorAll('#chat-thread .bub')].some((b) => b.textContent.includes(${JSON.stringify(text)})) && !(await window.ide.call('state')).dispatcher.busy;`;

flow('a chat message keeps the elements of the messages before it, until the user does something in the thread', {}, async (app) => {
  await app.until("!!document.querySelector('#ins-tab-inbox')", 'the app ready');
  await app.say('First message\n@fake say First answered.');
  await app.until(answered('First answered.'), 'the first answer, the Dispatcher idle');
  await app.evaluate(`window.__first = ${mine('First message')}; return !!window.__first;`);

  await app.say('Second message\n@fake say Second answered.');
  await app.until(answered('Second answered.'), 'the second answer, the Dispatcher idle');
  assert.equal(await app.evaluate(`return ${mine('First message')} === window.__first;`), true, 'the first message is the same element');

  // A handler may change the thread's elements by hand: after a click in a message the next draw patches that message
  // back to its markup and keeps its element (F6 of T-0384).
  await app.click('#chat-thread .bub.me');
  await app.evaluate("window.__first.classList.add('by-hand'); return 1;");
  await app.say('Third message\n@fake say Third answered.');
  await app.until(answered('Third answered.'), 'the third answer, the Dispatcher idle');
  assert.equal(await app.evaluate('return window.__first.isConnected;'), true, 'the first message keeps its element');
  assert.equal(await app.evaluate("return window.__first.classList.contains('by-hand');"), false, 'what was changed by hand is put right');
  assert.ok(await app.evaluate(`return !!${mine('First message')};`), 'and still shown');
});

flow('text typed into the composer leaves the other panels as they are; a key anywhere else draws them all at the next update', {}, async (app) => {
  await app.until("!!document.querySelector('#ins-tab-inbox')", 'the app ready');
  // A panel written again loses the mark: a write of the same HTML goes through only after the user acted.
  const kept = "document.getElementById('chat-ins').firstElementChild?.dataset.kept === '1'";
  await app.evaluate("document.getElementById('chat-ins').firstElementChild.dataset.kept = '1'; return 1;");
  await app.evaluate("const i = document.getElementById('chat-input'); i.dispatchEvent(new InputEvent('input', { bubbles: true })); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 1;");
  await app.say('Typed message\n@fake say Typed answered.');
  await app.until(answered('Typed answered.'), 'the answer, the Dispatcher idle');
  assert.equal(await app.evaluate(kept), true, 'the right sidebar kept its elements');

  await app.evaluate("document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true })); return 1;");
  await app.say('Another message\n@fake say Another answered.');
  await app.until(answered('Another answered.'), 'the second answer, the Dispatcher idle');
  assert.equal(await app.evaluate(kept), false, 'the right sidebar written again');
});

// The audit's measure (T-0384): elements taken out of the DOM while a Worker calls its tools. Each call changes its
// status, which every panel reading Workers draws again; a patch changes only that text, so nothing is replaced.
const watchRemoved = (ids) => `window.__rm = {}; window.__obs?.forEach((o) => o.disconnect()); window.__obs = [];
  for (const id of ${JSON.stringify(ids)}) {
    const el = document.getElementById(id);
    window.__rm[id] = 0;
    const o = new MutationObserver((ms) => { for (const m of ms) for (const n of m.removedNodes) if (n.nodeType === 1) window.__rm[id]++; });
    o.observe(el, { childList: true, subtree: true });
    window.__obs.push(o);
  }
  return 1;`;
const statusHas = (text) => `window.ide.call('state').then((s) => s.workers.some((w) => (w.statusText ?? '').includes(${JSON.stringify(text)})))`;

flow('a running Worker\'s tool calls replace no element in the sidebar, the rail, the Worker list, its inspector and its thread', { settings: { maxWorkers: 1 } }, async (app) => {
  const calls = (tag) => Array.from({ length: 10 }, (_, i) => `@@fake tool Bash ${tag}-${i}\n@@fake wait 250`).join('\n');
  await app.say(`@fake task - Measure redraws\n@@fake steps Read | Change | Report\n@@fake step 1\n@@fake wait 3000\n${calls('first')}\n@@fake wait 4000\n${calls('second')}\n@@fake wait 30000\n@@fake result Measured.`);
  await app.until("window.ide.call('state').then((s) => s.tasks.some((x) => x.title === 'Measure redraws' && x.steps?.filter((st) => st.doneAt).length === 1))", 'the task at its second step');
  await app.click('#views [data-v="worker"]');
  await app.until("!!document.querySelector('#wk-list .wrow')", 'the Worker list');
  await app.evaluate(watchRemoved(['side', 'side-tabs', 'wk-list', 'wk-ins']));
  await app.until(statusHas('first-9'), 'the first ten tool calls');
  const listed = await app.evaluate('return window.__rm;');
  assert.deepEqual(listed, { side: 0, 'side-tabs': 0, 'wk-list': 0, 'wk-ins': 0 }, 'elements replaced while the Worker ran');

  await app.click('#wk-list .wrow .li-main');
  // With its messages: until they are read the thread says so in a line above the status, which then goes.
  await app.until("!!document.querySelector('#ws-thread .typing') && !!document.querySelector('#ws-thread [data-msg]')", 'the session with its messages and its status line');
  await app.evaluate("window.__typing = document.querySelector('#ws-thread .typing'); return 1;");
  await app.evaluate(watchRemoved(['ws-thread']));
  await app.until(statusHas('second-9'), 'the second ten tool calls');
  await app.until("(document.querySelector('#ws-thread .typing')?.textContent ?? '').includes('second-9')", 'the status line at the last call');
  assert.deepEqual(await app.evaluate('return window.__rm;'), { 'ws-thread': 0 }, 'thread elements replaced while the Worker ran');
  assert.equal(await app.evaluate("return document.querySelector('#ws-thread .typing') === window.__typing;"), true, 'the status line kept its element, and its dots their beat');
  // However long, it is one line inside the thread (T-0644).
  assert.deepEqual(await app.evaluate(`const line = document.querySelector('#ws-thread .typing'), what = line.querySelector('.what'), was = line.offsetHeight;
    what.textContent = 'a-long-command '.repeat(60);
    return { inside: line.getBoundingClientRect().right <= document.querySelector('#ws-thread').getBoundingClientRect().right, cut: what.scrollWidth > what.clientWidth, sameHeight: line.offsetHeight === was };`), { inside: true, cut: true, sameHeight: true });
});
