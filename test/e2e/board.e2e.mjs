// End-to-end flows: the task board (14A), the fifth view: its columns, its keys, and the queue and rerun actions on it.
// Each flow starts the built app on its own empty profile with fake agents and a stand-in for gh. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import { flow } from './harness.mjs';

const MOD = process.platform === 'darwin' ? 4 : 2;
const count = (col) => `document.querySelectorAll('#board-main .bcol[data-col="${col}"] .bcard').length`;
const focused = "(document.activeElement?.closest('#board-main .bcard')?.dataset.key ?? '')";

flow('the board shows each task in its column, the arrows move between cards and Enter opens one', { settings: { maxWorkers: 1 } }, async (app) => {
  await app.say('@fake task - Write the release notes\n@@fake result Wrote the release notes.');
  await app.until("window.ide.call('state').then((s) => s.tasks.some((x) => x.status === 'done'))", 'the first task done');
  // The permission holds the only slot, so the next two wait in the queue.
  await app.say('@fake task - Install the deps\n@@fake permission npm install\n@@fake result Installed.\n@fake task - Fix the login\n@@fake result Fixed.\n@fake task - Bump electron\n@@fake result Bumped.');
  await app.until("window.ide.call('state').then((s) => s.tasks.filter((x) => x.status === 'queued').length === 2)", 'two tasks queued');
  // The board opens on its first card, so the decision has to be in the window first.
  await app.until("!!document.querySelector('#chat-tray .dec')", 'the permission card');

  await app.key('Digit6', '6', 54, MOD);
  await app.until("!document.getElementById('board-main').hidden && document.querySelector('#views [data-v=\"board\"]').getAttribute('aria-selected') === 'true'", 'the board on Ctrl/Cmd+6');
  // The board has no right sidebar, and the left one is a rail while it is on.
  await app.until("document.querySelector('#win').classList.contains('side-min') && document.querySelector('#win').classList.contains('board-on')", 'the rail beside the board');
  await app.until(`${count('ask')} === 1 && ${count('wait')} === 2 && ${count('run')} === 0 && ${count('done')} === 1`, 'one decision, two queued, none at work, one done');
  // A task is in one column (T-0352): the Worker whose decision waits is in "Needs your decision" only, and the tabs stay
  // where the open sidebar had them though the board made it a rail.
  assert.equal(await app.evaluate("return document.querySelector('#win').classList.contains('tabs-keep');"), true);
  // The waiting column is the queue in its order: the task queued first is on top.
  const titles = await app.evaluate("return [...document.querySelectorAll('#board-main .bcol[data-col=\"wait\"] .bmain b')].map((b) => b.textContent);");
  assert.deepEqual(titles, ['Fix the login', 'Bump electron']);

  // The first card has the focus and the ring; right goes to the next column with cards, down within it.
  await app.until(`${focused}.startsWith('ask:')`, 'the focus on the decision card');
  await app.key('ArrowRight', 'ArrowRight', 39);
  await app.until(`${focused}.startsWith('wait:')`, 'the focus on the first queued card');
  await app.key('ArrowDown', 'ArrowDown', 40);
  await app.until(`(document.activeElement?.textContent ?? '').includes('Bump electron') && !!document.activeElement.closest('.bcard.sel')`, 'the second queued card focused and selected');
  // P pins it, as on the sidebar's queue row: it goes to the top of the line.
  await app.key('KeyP', 'p', 80);
  await app.until("[...document.querySelectorAll('#board-main .bcol[data-col=\"wait\"] .bmain b')].map((b) => b.textContent).join() === 'Bump electron,Fix the login'", 'the pinned card on top');
  await app.until("window.ide.call('state').then((s) => s.tasks.find((x) => x.title === 'Bump electron')?.queuePinned === true)", 'the task pinned');

  // Enter on the done card opens its Worker.
  await app.evaluate("document.querySelector('#board-main .bcol[data-col=\"done\"] .bmain').focus(); return 1;");
  // A real Enter, with its character, as a key press clicks the focused button.
  await app.cdp('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await app.cdp('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13 });
  await app.until("document.querySelector('#views [data-v=\"worker\"]').getAttribute('aria-selected') === 'true'", 'the Worker view');
  await app.until("!document.querySelector('#win').classList.contains('side-min')", 'the left sidebar back as it was');
});

flow('a done card runs its task again at the back of the queue', { settings: { maxWorkers: 1 } }, async (app) => {
  await app.say('@fake task - Write the release notes\n@@fake result Wrote the release notes.');
  await app.until("window.ide.call('state').then((s) => s.tasks.some((x) => x.status === 'done'))", 'the first task done');
  await app.say('@fake task - Install the deps\n@@fake permission npm install\n@@fake result Installed.\n@fake task - Fix the login\n@@fake result Fixed.');
  await app.until("window.ide.call('state').then((s) => s.tasks.some((x) => x.status === 'queued'))", 'a task queued');
  await app.click('#views [data-v="board"]');
  await app.until(`${count('done')} === 1`, 'the done card');
  await app.hover('#board-main .bcol[data-col="done"] .bcard');
  await app.click('#board-main .bcol[data-col="done"] [data-action="res-rerun"]');
  await app.until(`${count('wait')} === 2`, 'the rerun queued');
  const last = await app.evaluate("return [...document.querySelectorAll('#board-main .bcol[data-col=\"wait\"] .bmain b')].at(-1)?.textContent;");
  assert.equal(last, 'Write the release notes');
  // Edit and run again goes to the Dispatcher's composer, on the chat.
  await app.click('#board-main .bcol[data-col="done"] [data-action="res-menu"]');
  await app.until("!document.querySelector('#ctxmenu').hidden", 'the result menu');
  await app.click('#ctxmenu [data-action="res-rerun-edit"]');
  await app.until("document.querySelector('#views [data-v=\"chat\"]').getAttribute('aria-selected') === 'true' && !document.querySelector('#chat-reply').hidden", 'the chat with the rerun chip');
});

flow('a running card has the menu of its Worker, by the right button and Shift+F10 (T-0653)', { settings: { maxWorkers: 1 } }, async (app) => {
  await app.say('@fake task - Port the parser\n@@fake wait 20000\n@@fake result Ported.');
  await app.click('#views [data-v="board"]');
  const card = '#board-main .bcard[data-ctx="worker"]';
  await app.until(`!!document.querySelector('${card} .bmain')`, 'the running card');
  const rows = "[...document.querySelectorAll('#ctxmenu:not([hidden]) .menu-item')].map((b) => b.dataset.action).join()";
  const menu = `${rows}.startsWith('open-with,open-with,open-with,open-worker,open-beside')`;
  await app.evaluate(`const e = document.querySelector('${card} .bmain'), r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 10 })); return 1;`);
  await app.until(menu, "the Worker's menu", undefined, rows);
  await app.key('Escape', 'Escape', 27);
  await app.evaluate(`document.querySelector('${card} .bmain').focus(); return 1;`);
  await app.key('F10', 'F10', 121, 8);
  await app.until(menu, 'the same menu from the keyboard', undefined, rows);
});

flow('a card and a sidebar Worker row keep their size while the pointer comes and goes (T-0401)', { settings: { maxWorkers: 1 } }, async (app) => {
  await app.say('@fake task - Write the release notes\n@@fake result Wrote the release notes.');
  await app.until("window.ide.call('state').then((s) => s.tasks.some((x) => x.status === 'done'))", 'the task done');
  // The permission holds the only slot, so the next one waits in the queue: a Worker row and a queue row.
  await app.say('@fake task - Install the deps\n@@fake permission npm install\n@@fake result Installed.\n@fake task - Fix the login\n@@fake result Fixed.');
  await app.until("window.ide.call('state').then((s) => s.tasks.some((x) => x.status === 'queued'))", 'a task queued');

  // The sidebar's rows with buttons (a Worker's Stop and Open, a queued task's menu) show them on hover in their own height.
  const rows = "#side .row:has(> .row-acts > *)";
  await app.until(`document.querySelectorAll(${JSON.stringify(rows)}).length >= 2`, 'sidebar rows with buttons');
  await app.evaluate('document.activeElement?.blur(); return 1;');
  const n = await app.evaluate(`return document.querySelectorAll(${JSON.stringify(rows)}).length;`);
  for (let i = 0; i < n; i++) {
    const row = `document.querySelectorAll(${JSON.stringify(rows)})[${i}]`;
    await app.hover('#views');
    const out = await app.evaluate(`return ${row}.getBoundingClientRect().height;`);
    const p = await app.evaluate(`const r = ${row}.getBoundingClientRect(); return { x: r.left + r.width / 3, y: r.top + r.height / 2 };`);
    await app.hover(p);
    assert.equal(await app.evaluate(`return getComputedStyle(${row}.querySelector('.row-acts')).display;`), 'flex', `row ${i}: its buttons show on hover`);
    assert.equal(await app.evaluate(`return ${row}.getBoundingClientRect().height;`), out, `row ${i}: the sidebar row keeps its height on hover`);
  }

  await app.click('#views [data-v="board"]');
  // The view change sets the window's columns in one step, so the cards are not measured mid-stretch (T-0404).
  assert.equal(await app.evaluate("return document.getAnimations().filter((a) => a.transitionProperty === 'grid-template-columns').length;"), 0, 'the columns change at once with the view');
  await app.until(`${count('done')} === 1`, 'the done card');
  const card = '#board-main .bcol[data-col="done"] .bcard';
  await app.evaluate('document.activeElement?.blur(); return 1;');
  // Titles of every length: one whose line just fits would wrap if the buttons took their room only on hover.
  // Each one is also checked to stay clear of the buttons while they show.
  const sizes = `const c = document.querySelector('${card}'); const b = c.querySelector('.bmain > b'); const was = b.textContent; const out = [];
    const acts = c.querySelector('.bacts'); const shown = getComputedStyle(acts).display !== 'none';
    for (let n = 8; n <= 120; n += 2) {
      b.textContent = 'Write the release notes for the next version of the app'.repeat(3).slice(0, n);
      const r = c.getBoundingClientRect(); out.push(r.width + 'x' + r.height);
      // The buttons sit in the meta row (T-0472): neither the title nor the meta text runs under them.
      const a = acts.getBoundingClientRect();
      if (shown) for (const el of [b, c.querySelector('.bm')]) { const g = document.createRange(); g.selectNodeContents(el); for (const t of g.getClientRects()) if (t.right > a.left && t.left < a.right && t.bottom > a.top && t.top < a.bottom) out.push((el.className || 'title') + ' under the buttons at ' + n); }
    }
    b.textContent = was;
    return out;`;
  await app.hover('#board-main .bcol[data-col="ask"] .bcol-h');
  const out = await app.evaluate(sizes);
  await app.hover(card);
  assert.equal(await app.evaluate(`return getComputedStyle(document.querySelector('${card} .bacts')).display;`), 'flex', 'the card buttons show on hover');
  assert.deepEqual(await app.evaluate(sizes), out, 'each title length keeps the card size on hover');
  await app.hover('#board-main .bcol[data-col="ask"] .bcol-h');
  assert.deepEqual(await app.evaluate(sizes), out, 'and after the pointer leaves');
  // The keyboard shows the buttons too.
  await app.evaluate(`document.querySelector('${card} .bmain').focus(); return 1;`);
  assert.deepEqual(await app.evaluate(sizes), out, 'and while the card has the focus');
});

flow('a narrow window shows one column under its tabs, and the arrows on the tabs choose another', { settings: { maxWorkers: 1 } }, async (app) => {
  await app.say('@fake task - Write the release notes\n@@fake result Wrote the release notes.');
  await app.until("window.ide.call('state').then((s) => s.tasks.some((x) => x.status === 'done'))", 'the first task done');
  await app.size(860, 640);
  await app.click('#views [data-v="board"]');
  const shown = "[...document.querySelectorAll('#board-main .bcol')].filter((c) => getComputedStyle(c).display !== 'none').map((c) => c.dataset.col).join()";
  // The first column with cards is the one shown.
  await app.until(`${shown} === 'done'`, 'only the done column');
  await app.evaluate("document.querySelector('#board-main .board-tabs [aria-selected=\"true\"]').focus(); return 1;");
  await app.key('ArrowLeft', 'ArrowLeft', 37);
  await app.until(`${shown} === 'pr' && document.activeElement?.dataset.v === 'pr' && document.activeElement.getAttribute('aria-selected') === 'true'`, 'the PR column, its tab focused');
  await app.key('Home', 'Home', 36);
  await app.until(`${shown} === 'ask' && document.activeElement?.dataset.v === 'ask'`, 'the first column on Home');
  assert.equal(await app.evaluate('return document.documentElement.scrollWidth <= window.innerWidth;'), true);
});

flow('a running card shows its steps as the sidebar does, and an update elsewhere keeps the cards that did not change', { settings: { maxWorkers: 1 } }, async (app) => {
  await app.say('@fake task - Port the parser\n@@fake steps Read the code | Change it | Report\n@@fake step 1\n@@fake wait 20000\n@@fake result Ported.');
  await app.until("window.ide.call('state').then((s) => s.tasks.some((x) => x.title === 'Port the parser' && x.steps?.filter((st) => st.doneAt).length === 1))", 'the task at its second step');
  await app.click('#views [data-v="board"]');
  const run = '#board-main .bcol[data-col="run"] .bcard';
  await app.until(`!!document.querySelector('${run} .stp.run .s.cur') && document.querySelector('${run} .stp .s.cur em').textContent === 'Change it'`, 'the run card draws the Stepper on its current step');
  // The card and its column are marked; a task queued behind it changes another column only.
  await app.evaluate(`document.querySelector('${run}').dataset.mark = '1'; document.querySelector('#board-main .bcol[data-col="wait"] .bcards').dataset.mark = '1'; return 1;`);
  await app.say('@fake task - Bump electron\n@@fake result Bumped.');
  await app.until(`${count('wait')} === 1`, 'the queued card');
  assert.equal(await app.evaluate(`return document.querySelector('${run}')?.dataset.mark ?? '';`), '1', 'the run card kept its element');
  assert.equal(await app.evaluate(`return document.querySelector('#board-main .bcol[data-col="wait"] .bcards')?.dataset.mark ?? '';`), '1', 'the column kept its element');
});
