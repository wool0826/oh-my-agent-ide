// End-to-end flows for chat events (T-0140; option C of item 4 in T-0261, T-0266): every event is a line on the chat's
// rail with what came of it, a start a merge set off under it. What needs the user stays a row. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import { flow } from './harness.mjs';

const T0 = Date.now() - 10 * 60_000;
const at = (s) => new Date(T0 + s * 1000).toISOString();
const ev = (id, s, e, kind = 'event', text = `${e.k} line`) => ({ id, ts: at(s), kind, text, ...(e.task ? { ref: e.task } : {}), ev: e });
const LONG = 'Stepper fix 2: keep the plan, keep done marks, say what follow-ups do, and write progress as sentences';

/** The mock-up's burst after a short exchange: a merge and the start it caused, four more, a failure and a usage limit. */
const STATE = JSON.stringify({
  version: 2, counters: { worker: 17, task: 140 }, tasks: [], sealed: { chat: 0, tasks: 0 },
  chat: [
    { id: 'u1', ts: at(-20), kind: 'user', text: 'Merge #203' },
    { id: 'd1', ts: at(-19), kind: 'dispatcher', text: 'Queued the merge.' },
    ev('m', 0, { k: 'merged', task: 'T-0136', worker: 'W-05', title: LONG, pr: 203 }, 'event', `${LONG}: PR merged, branch cleaned up`),
    ev('s', 1, { k: 'started', task: 'T-0140', worker: 'W-17', title: 'Fix empty turns after a usage limit', dep: 'T-0136' }),
    ev('c', 12, { k: 'ci', task: 'T-0135', worker: 'W-09', title: 'Show decision cards as one line', n: 1, max: 3 }),
    ev('r', 21, { k: 'review', task: 'T-0134', worker: 'W-12', title: 'Swap the memo icon', n: 2 }),
    ev('y', 29, { k: 'memory', title: 'PR titles and bodies in English' }),
    ev('i', 33, { k: 'stalled', task: 'T-0138', worker: 'W-11', title: 'Tidy the cost in the Worker header', n: 12 }),
    ev('f', 46, { k: 'failed', task: 'T-0133', worker: 'W-08', title: 'Update the visual baselines' }, 'error', 'W-08 could not finish "Update the visual baselines". Timed out.'),
    ev('l', 54, { k: 'limitPaused', note: '23:40' }, 'event', 'Every account is at its usage limit. This goes out when it resets at 23:40.'),
  ],
}, null, 2);

const BLK = '#chat-thread .evblk';
const ROW = `${BLK} .tr4 > .evln`;
const line = (sel) => `[...document.querySelectorAll('${sel}')].map((x) => x.innerText.split(/\\s+/).join(' ').trim())`;

flow('every event is a line on the rail with what came of it; failures and limits stay rows; Events only hides the rest', {
  files: { 'data/state.json': STATE },
}, async (app) => {
  await app.until(`!!document.querySelector('${ROW}')`, 'the rail');
  assert.equal(await app.evaluate(`document.querySelectorAll('${BLK} .c-act').length`), 0, 'no chip');
  // One line per event that does not need the user, in the thread's order; the start the merge set off hangs under it.
  assert.deepEqual(JSON.parse(await app.evaluate(`return JSON.stringify([...document.querySelectorAll('${ROW}')].map((r) => r.dataset.ev));`)), ['merged', 'ci', 'review', 'memory', 'stalled']);
  const merged = `${ROW}[data-ev="merged"]`;
  assert.match(await app.evaluate(`${line(`${merged} .l1`)}[0]`), /^PR merged #203 Stepper fix 2/);
  assert.deepEqual(JSON.parse(await app.evaluate(`return JSON.stringify(${line(`${merged} .l2:not(.then)`)});`)), ['T-0136 · W-05']);
  assert.match(await app.evaluate(`${line(`${merged} .l2.then`)}[0]`), /^Started T-0140 Fix empty turns after a usage limit · W-17 · after T-0136$/);
  assert.match(await app.evaluate(`${line(`${ROW}[data-ev="ci"]`)}[0]`), /^\d\d:\d\d CI fixing T-0135 Show decision cards as one line attempt 1\/3$/);
  assert.match(await app.evaluate(`${line(`${ROW}[data-ev="review"] .l2`)}[0]`), /^2 comments$/);
  // A long title is cut to one line with an ellipsis; the whole sentence is its tooltip.
  const cut = JSON.parse(await app.evaluate(`const t = document.querySelector('${merged} .l1 .rt'); return JSON.stringify([getComputedStyle(t).textOverflow, t.scrollWidth > t.clientWidth, t.dataset.tip]);`));
  assert.deepEqual(cut, ['ellipsis', true, `${LONG}: PR merged, branch cleaned up`]);
  // Under the rail: the failure and the usage limit, as rows.
  const pinned = JSON.parse(await app.evaluate(`return JSON.stringify([...document.querySelectorAll('${BLK} .evs.pin .evrow')].map((r) => [r.dataset.ev, r.innerText.split(/\\s+/).join(' ').trim()]));`));
  assert.deepEqual(pinned.map((p) => p[0]), ['failed', 'limitPaused']);
  assert.match(pinned[0][1], /^T-0133 Update the visual baselines W-08 Failed \d\d:\d\d$/);
  assert.match(pinned[1][1], /^All accounts Until 23:40 \d\d:\d\d$/);
  assert.equal(await app.evaluate("document.querySelectorAll('#chat-thread .evrow').length"), 2, 'no other row in the thread');
  assert.equal(await app.evaluate("!!document.querySelector('#ins-tab-events')"), false, 'no Events item on the sidebar');

  // Events only: the words step aside, the events stay; again, and they are back.
  const btn = '#chat-evbtn';
  assert.deepEqual(JSON.parse(await app.evaluate(`const b = document.querySelector('${btn}'); return JSON.stringify([b.getAttribute('aria-pressed'), b.getAttribute('aria-label')]);`)), ['false', 'Events only']);
  await app.click(btn);
  await app.until(`document.querySelector('${btn}').getAttribute('aria-pressed') === 'true' && !document.querySelector('#chat-thread [data-msg="u1"]') && !!document.querySelector('${ROW}')`, 'only the events');
  assert.equal(await app.evaluate(`document.querySelectorAll('${BLK} .evs.pin .evrow').length`), 2);
  await app.click(btn);
  await app.until(`document.querySelector('${btn}').getAttribute('aria-pressed') === 'false' && !!document.querySelector('#chat-thread [data-msg="u1"]')`, 'the words back');

  // A narrow window: nothing runs out sideways.
  await app.size(900, 760);
  await app.until(`const th = document.querySelector('#chat-thread'), b = document.querySelector('${BLK}').getBoundingClientRect(), r = th.getBoundingClientRect();
    return th.scrollWidth <= th.clientWidth && b.right <= r.right && b.left >= r.left;`, 'the block inside the thread at 900px');
});

flow('a few events are lines too, with the caused one under its cause', {
  files: {
    'data/state.json': JSON.stringify({
      version: 2, counters: { worker: 2, task: 2 }, tasks: [], sealed: { chat: 0, tasks: 0 },
      chat: [
        { id: 'u1', ts: at(-5), kind: 'user', text: 'Hello' },
        ev('a', 0, { k: 'merged', task: 'T-0001', title: 'First', pr: 1 }),
        ev('b', 1, { k: 'started', task: 'T-0002', worker: 'W-02', title: 'Second', dep: 'T-0001' }),
        { id: 'u2', ts: at(5), kind: 'user', text: 'Thanks' },
      ],
    }),
  },
}, async (app) => {
  await app.until(`!!document.querySelector('${ROW}')`, 'the rail');
  assert.deepEqual(JSON.parse(await app.evaluate(`return JSON.stringify([...document.querySelectorAll('${ROW}')].map((r) => r.dataset.ev));`)), ['merged']);
  assert.equal(await app.evaluate(`document.querySelectorAll('${ROW} .l2.then').length`), 1);
  assert.equal(await app.evaluate("document.querySelectorAll('#chat-thread .evrow').length"), 0);
  await app.click('#chat-evbtn');
  await app.until(`!!document.querySelector('${ROW}') && !document.querySelector('#chat-thread [data-msg="u2"]')`, 'only the events');
});

flow('Events only with no event says so', {
  files: { 'data/state.json': JSON.stringify({ version: 2, counters: { worker: 0, task: 0 }, tasks: [], sealed: { chat: 0, tasks: 0 }, chat: [{ id: 'u1', ts: at(0), kind: 'user', text: 'Hello' }] }) },
}, async (app) => {
  await app.until("!!document.querySelector('#chat-thread [data-msg=\"u1\"]')", 'the message');
  await app.click('#chat-evbtn');
  await app.until("document.querySelector('#chat-thread .empty-view')?.innerText.trim() === 'No events'", 'the empty state');
});
