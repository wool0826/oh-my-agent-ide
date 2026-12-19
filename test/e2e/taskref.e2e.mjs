// End-to-end flows for task ids in the app's text (T-0487): a known id is a chip with a card (title, state, Worker,
// repository) and a press that goes to the task; a status line gives the title after it. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import os from 'node:os';
import { flow } from './harness.mjs';

const NOW = new Date().toISOString();
const TITLE = 'Dispatcher tool: amend the brief of a task already given to a Worker';
const task = (id, more) => ({ id, title: `${id} title`, prompt: '', kind: 'code', repo: 'demo', workerId: null, status: 'queued', branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: NOW, updatedAt: NOW, finishedAt: null, reviewSyncedAt: null, seenCommentIds: [], afterTaskId: null, ...more });
const STATE = JSON.stringify({
  version: 2, counters: { worker: 1, task: 483 }, sealed: { chat: 0, tasks: 0 },
  workers: [{ id: 'W-01', title: TITLE, model: 'opus', accountId: null, sessionId: null, cwd: os.tmpdir(), repo: 'demo', status: 'idle', statusText: '', contextTokens: 0, taskIds: ['T-0482'], createdAt: NOW, lastActiveAt: NOW, knowledge: '' }],
  tasks: [
    task('T-0482', { title: TITLE, workerId: 'W-01', status: 'running', prompt: '@fake wait 60000' }),
    task('T-0483', { status: 'blocked', afterTaskId: 'T-0482' }),
  ],
  chat: [
    { id: 'u1', ts: NOW, kind: 'user', text: 'What is T-0482?' },
    { id: 'd1', ts: NOW, kind: 'dispatcher', text: 'T-0482 runs. Not `T-0482`, not https://x.test/T-0482, not T-0999.\n\n```\nT-0482\n```' },
  ],
});

const BUB = '#chat-thread .bub.ai';
const CARD = "[document.querySelector('#tip')].find((t) => t.classList.contains('card') && t.classList.contains('on') && !t.hidden)";

flow('a task id is a chip: its card says the task, a press goes to it, a status line gives its title (T-0487)', { repos: ['demo'], files: { 'data/state.json': STATE } }, async (app) => {
  // The queue row names the task it waits for with its title, cut to one line; inside the row's button it is no
  // second stop for the keys.
  const ROW = '#side .q-row[data-id="T-0483"] small';
  await app.until(`!!document.querySelector('${ROW} .tref[data-id="T-0482"]')`, 'the chip in the queue row');
  assert.deepEqual(await app.evaluate(`const s = document.querySelector('${ROW}'); const c = s.querySelector('.tref'); return [c.textContent, c.hasAttribute('tabindex'), s.querySelector('.tref-w > .tref-t').textContent, getComputedStyle(s.querySelector('.tref-t')).textOverflow];`),
    ['T-0482', false, TITLE, 'ellipsis']);

  // Chat: an id in prose is a chip; in a code span, a code block or a URL it stays text, and an unknown one too.
  await app.until(`!!document.querySelector('${BUB} .tref')`, 'the chip in the Dispatcher message');
  assert.deepEqual(await app.evaluate(`return [...document.querySelectorAll('${BUB} .tref')].map((c) => [c.textContent, c.getAttribute('role'), c.tabIndex]);`), [['T-0482', 'button', 0]]);
  assert.equal(await app.evaluate(`document.querySelector('${BUB} code').textContent`), 'T-0482');
  assert.match(await app.evaluate(`document.querySelector('${BUB}').textContent`), /T-0999/);
  // The user's own message gets the chip too.
  await app.until("!!document.querySelector('#chat-thread .bub.me .tref[data-id=\"T-0482\"]')", 'the chip in the user message');

  // Resting on it shows its card: the id, the Worker, the title, the state and the repository.
  await app.hover(`${BUB} .tref`);
  await app.until(`!!${CARD}?.querySelector('.tref-h')`, 'the task card');
  assert.deepEqual(await app.evaluate(`const c = ${CARD}; return [c.querySelector('.rc-h b').textContent, c.querySelector('.rc-h span').textContent, c.querySelector('.rc-t').textContent, c.querySelector('.pill').textContent, c.querySelector('.rc-chip').textContent];`),
    ['T-0482', 'W-01', TITLE, 'In progress', 'demo']);

  // The keys: Enter on the focused chip goes to the task's Worker and flashes its card.
  await app.evaluate(`document.querySelector('${BUB} .tref').focus(); return 1;`);
  await app.key('Enter', 'Enter', 13);
  await app.until("document.querySelector('main.view:not([hidden])')?.dataset.view === 'worker' && document.querySelector('#wk-ins .ins-h b')?.textContent === 'W-01'", 'the Worker of T-0482');
  await app.until("!!document.querySelector('#wk-ins .group.flash')", 'the card flashed');

  // A press on the queue row's chip opens the waiting task's own card; its lines name T-0482 as chips, the title once.
  await app.click('#side .q-row[data-id="T-0483"] .row-main');
  await app.until("!!document.querySelector('#wk-ins .qcard[data-task=\"T-0483\"]')", 'the waiting card of T-0483');
  assert.deepEqual(await app.evaluate("const q = document.querySelector('#wk-ins .qcard .q-sum'); return [q.querySelectorAll('.tref').length > 1, q.querySelectorAll('.tref-t').length, q.querySelector('dd').textContent.includes(" + JSON.stringify(TITLE.slice(0, 20)) + ')];'),
    [true, 0, true]);
  await app.click('#wk-ins .qcard .q-sum .tref');
  await app.until("document.querySelector('#wk-ins .ins-h b')?.textContent === 'W-01'", 'the chip went to T-0482');

  // At 900px the row's title is cut inside the row and the window does not scroll sideways.
  await app.size(900);
  await app.until(`const s = document.querySelector('${ROW}'), r = s?.closest('.q-row').getBoundingClientRect(), c = s?.querySelector('.tref').getBoundingClientRect(); return !!c && c.right <= r.right && document.documentElement.scrollWidth <= document.documentElement.clientWidth;`, 'the queue row inside its width at 900px');
});
