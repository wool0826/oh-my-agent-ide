// End-to-end flow for bookmarks (item 5 of T-0215, decision 322): the button beside a Dispatcher bubble, in a result
// card's foot and on a Worker's line (by the B key), the right sidebar's Bookmarks tab grouped by conversation, opening
// one at its message with a ring, the search, removing, and a bookmark whose Worker is gone. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { flow } from './harness.mjs';

const ROWS = '#chat-ins .mrow';
const DISP = "[...document.querySelectorAll('#chat-thread .bline')].find((b) => b.innerText.includes('Noted, all set.'))";
const pressed = (sel) => `document.querySelector(${JSON.stringify(sel)})?.getAttribute('aria-pressed') === 'true'`;

flow('bookmarks: messages are marked from the thread, listed by conversation, opened at the message, searched and removed', {}, async (app) => {
  await app.say('Hello\n@fake say Noted, all set.');
  await app.until(`!!${DISP}`, 'the Dispatcher answer');
  await app.say(['@fake task - Write the plan', '@@fake result Wrote the plan.'].join('\n'));
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  const wid = (await app.state()).workers[0].id;

  // The hover button beside the Dispatcher's bubble, under Reply.
  await app.evaluate(`${DISP}.querySelector('.rbtns [data-action="mark"]').click(); return 1;`);
  await app.until(`${DISP}.querySelector('[data-action="mark"]').getAttribute('aria-pressed') === 'true'`, 'the Dispatcher bubble bookmarked');
  const file = path.join(app.home, 'data', 'bookmarks.jsonl');
  assert.equal(fs.readFileSync(file, 'utf8').trim().split('\n').length, 1);

  // The result card's foot, after its Reply.
  const card = '#chat-thread .attach[data-src^="card:"] .rsec-foot [data-action="mark"]';
  await app.until(`!!document.querySelector(${JSON.stringify(card)})`, 'the result card');
  assert.equal(await app.evaluate(`document.querySelector(${JSON.stringify(card)}).previousElementSibling.dataset.action`), 'reply');
  await app.click(card);
  await app.until(pressed(card), 'the result card bookmarked');

  // B on a line of the Worker's conversation.
  await app.click('#chat-thread .attach[data-src^="card:"] [data-action="open-worker"]');
  await app.until("!!document.querySelector('#ws-thread .bline [data-action=\"mark\"]')", 'the Worker\'s conversation');
  const line = "[...document.querySelectorAll('#ws-thread .bline')].at(-1)";
  await app.evaluate(`const b = ${line}; b.tabIndex = -1; b.focus(); return 1;`);
  await app.key('KeyB', 'b', 66);
  await app.until(`${line}.querySelector('[data-action="mark"]').getAttribute('aria-pressed') === 'true'`, 'B bookmarked the Worker line');
  assert.equal(fs.readFileSync(file, 'utf8').trim().split('\n').length, 3);

  // Bookmarks: a button on the rail between Memos and Files (T-0229); the Dispatcher's group first.
  await app.click('#views button[data-v="chat"]');
  await app.until("!!document.querySelector('#ins-tab-mark')", 'the Bookmarks tab');
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#ins-rail [role=\"tab\"]')].map((b) => b.dataset.v)"), ['tasks', 'results', 'events', 'answers', 'memo', 'mark', 'files', 'prompt', 'script', 'auto']);
  await app.click('#ins-tab-mark');
  await app.until(`document.querySelectorAll('${ROWS}').length === 3`, 'three bookmarks in the tab');
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#chat-ins .sect .ins-h b')].map((b) => b.textContent)"), ['Dispatcher', wid]);
  assert.equal(await app.evaluate(`document.querySelectorAll('${ROWS}.gone').length`), 0);
  assert.match(await app.evaluate(`document.querySelector('${ROWS}').innerText`), /Write the plan: Wrote the plan\.[\s\S]*Result · T-\d+/);

  // A Worker's row opens its conversation at the line, ringed; the next press takes the ring off.
  await app.evaluate("[...document.querySelectorAll('#chat-ins .sect')].at(-1).querySelector('.mrow').click(); return 1;");
  await app.until(`document.querySelector('#ws-thread .bline.target') === ${line}`, 'the Worker line ringed');
  await app.evaluate("document.querySelector('#ws-thread').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return 1;");
  await app.until("!document.querySelector('#ws-thread .target')", 'the ring gone');

  // A Dispatcher row goes back to the chat, at the card or the bubble.
  await app.click('#views button[data-v="chat"]');
  await app.until(`document.querySelectorAll('${ROWS}').length === 3`, 'the tab again');
  await app.click(`${ROWS}[data-action="mark-open"]`);
  await app.until("document.querySelector('#chat-thread .attach.target')?.dataset.task?.startsWith('T-')", 'the result card ringed');
  await app.evaluate(`[...document.querySelectorAll('${ROWS}')][1].click(); return 1;`);
  await app.until(`${DISP}.classList.contains('target') && !document.querySelector('#chat-thread .attach.target')`, 'the Dispatcher bubble ringed');

  // The search keeps what holds every word, and keeps its focus.
  await app.evaluate("document.querySelector('#marks-q').focus(); return 1;");
  await app.cdp('Input.insertText', { text: 'noted' });
  await app.until(`document.querySelectorAll('${ROWS}').length === 1`, 'the Dispatcher bubble found');
  assert.equal(await app.evaluate('document.activeElement.id'), 'marks-q');
  await app.cdp('Input.insertText', { text: ' zzz' });
  await app.until("document.querySelector('#chat-ins .allclear')?.textContent === 'Nothing found'", 'nothing found');
  await app.evaluate("const q = document.querySelector('#marks-q'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true }));");
  await app.until(`document.querySelectorAll('${ROWS}').length === 3`, 'every bookmark again');

  // Removing one in the tab takes it off its message's button too; pressing the button again takes another off.
  await app.evaluate(`[...document.querySelectorAll('${ROWS}')][1].querySelector('[data-action="mark-del"]').click(); return 1;`);
  await app.until(`document.querySelectorAll('${ROWS}').length === 2`, 'one removed');
  await app.until(`${DISP}.querySelector('[data-action="mark"]').getAttribute('aria-pressed') === 'false'`, 'its button off');
  await app.click(card);
  await app.until(`document.querySelectorAll('${ROWS}').length === 1`, 'the card\'s taken off by its button');
  assert.equal(fs.readFileSync(file, 'utf8').trim().split('\n').length, 1);
});

const GONE = JSON.stringify({ id: 'b-gone', at: '2026-11-30T10:00:00.000Z', box: 'worker', workerId: 'W-77', line: { ts: '2026-11-30T09:00:00.000Z', hash: '0badf00d' }, who: 'worker', excerpt: `${'A long line from a Worker that is no longer here, '.repeat(4)}end.` });

flow('bookmarks: one whose Worker is gone stays listed, dimmed, and the tab fits a narrow window', { files: { 'data/bookmarks.jsonl': `${GONE}\n` } }, async (app) => {
  await app.size(900);
  await app.click('#ins-tab-mark');
  await app.until(`document.querySelectorAll('${ROWS}.gone').length === 1`, 'the bookmark dimmed');
  await app.until("!document.querySelector('#chat-ins').getAnimations().length", 'the drawer opened');
  assert.equal(await app.evaluate(`document.querySelector('${ROWS}.gone .pill').textContent`), 'Not found');
  assert.equal(await app.evaluate(`document.querySelector('${ROWS}.gone').hasAttribute('data-action')`), false);
  assert.equal(await app.evaluate("document.querySelector('#chat-ins .sect .ins-h b').textContent"), 'W-77');
  const m = await app.evaluate(`const ins = document.querySelector('#chat-ins'), row = document.querySelector('${ROWS}'), b = row.querySelector('.m b');
    return { scroll: ins.scrollWidth <= ins.clientWidth + 1, row: row.getBoundingClientRect().right <= ins.getBoundingClientRect().right + 1, lines: Math.round(b.getBoundingClientRect().height / parseFloat(getComputedStyle(b).lineHeight)), tabs: [...document.querySelectorAll('#ins-rail [role="tab"]')].every((t) => t.getBoundingClientRect().right <= innerWidth && t.getBoundingClientRect().left >= ins.getBoundingClientRect().right) };`);
  assert.deepEqual(m, { scroll: true, row: true, lines: 2, tabs: true });
});
