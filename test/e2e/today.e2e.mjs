// End-to-end flows: the Today view (T-0444), the sidebar's Today row and the day's digest in the main area. Fake agents
// write the summaries (main/today.ts fakeAnswer); `e2e:todayFail` makes the next passes fail and `e2e:todayAsked` lists
// the topics each pass was asked for. Each flow starts the built app on its own profile. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import os from 'node:os';
import { flow } from './harness.mjs';

const pad = (n) => String(n).padStart(2, '0');
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const now = new Date();
// Minutes ago, but never before midnight: the flow's "today" tasks stay on today.
const today = (min) => new Date(Math.max(now.getTime() - min * 60_000, new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 1).getTime())).toISOString();
const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
const PR = 'https://github.com/o/demo/pull/462';

const task = (id, more) => ({ id, title: `${id} title`, prompt: `Do ${id}.`, kind: 'code', repo: 'demo', workerId: 'W-01', status: 'done', branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: today(30), updatedAt: today(20), finishedAt: today(20), reviewSyncedAt: null, seenCommentIds: [], afterTaskId: null, ...more });
const STATE = () => JSON.stringify({
  version: 1, counters: { task: 3, worker: 1 },
  workers: [{ id: 'W-01', title: 'T-0003 title', model: 'opus', accountId: null, sessionId: null, cwd: os.tmpdir(), repo: 'demo', status: 'idle', statusText: '', contextTokens: 0, taskIds: ['T-0001', 'T-0002', 'T-0003'], createdAt: yesterday.toISOString(), lastActiveAt: today(5), knowledge: '' }],
  tasks: [
    task('T-0001', { topic: 'Mascot', summary: 'Drew the mascot.', createdAt: yesterday.toISOString(), updatedAt: yesterday.toISOString(), finishedAt: yesterday.toISOString() }),
    task('T-0002', { topic: 'CI removal', summary: 'Removed the workflows. Then more.', prUrl: PR, prState: 'MERGED', mergedAt: today(15), finishedAt: today(20) }),
    // No label of its own: it follows T-0002 and takes its topic.
    task('T-0003', { parentId: 'T-0002', summary: 'Fixed the e2e flows.', finishedAt: today(10), updatedAt: today(10) }),
  ],
  // A summary written before T-0003 ran (stale), and a junk entry the reader drops.
  today: { [key(now)]: { 't:ci removal': { sig: 'old', text: 'Old summary.', at: today(25) } }, junk: 5 },
});

const SEC = '#today-main .tdy-sec[data-topic="t:ci removal"]';
const text = (sel) => `(document.querySelector('${sel}')?.textContent ?? '').replace(/\\s+/g, ' ').trim()`;
const asked = () => "return window.ide.call('e2e:todayAsked').then((a) => JSON.stringify(a));";

flow('Today: the sidebar row opens the digest; results stand in until a summary is written, and only changed topics are asked again', { repos: ['demo'], files: { get 'data/state.json'() { return STATE(); } } }, async (app) => {
  // The Today row is where History was, with the count of tasks done today.
  await app.until("document.querySelector('#side-sec-done .badge')?.textContent === '2'", 'the Today row with 2 done');
  assert.equal(await app.evaluate("!!document.getElementById('side-sec-history')"), false);
  assert.equal(await app.evaluate(text('#side-sec-done .t')), 'Today');

  // The first pass fails: the tasks' results stay, with links to their Workers and PR.
  await app.evaluate("await window.ide.call('e2e:todayFail', 1); return 1;");
  await app.click('#side-sec-done');
  await app.until("document.getElementById('win').classList.contains('today-on') && !!document.querySelector('" + SEC + "')", 'the Today view with its topic');
  assert.equal(await app.evaluate("document.querySelector('#side-sec-done').getAttribute('aria-current')"), 'page');
  assert.equal(await app.evaluate(text(`${SEC} p.raw`)), 'Removed the workflows. T-0002 #462 Fixed the e2e flows. T-0003');
  assert.deepEqual(await app.evaluate(`return [...document.querySelectorAll('${SEC} :is(.tdy-ref, .tref)')].map((a) => [a.textContent, a.dataset.action, a.dataset.id ?? a.dataset.href]);`),
    [['T-0002', 'task-ref', 'T-0002'], ['#462', 'open-url', PR], ['T-0003', 'task-ref', 'T-0003']]);
  assert.match(await app.evaluate(text(`${SEC} h3 small`)), /^2 tasks · 1 PR$/);
  assert.match(await app.evaluate(text('#today-main .tdy-foot small')), /^2 done · 1 PR merged$/);
  await app.until("window.ide.call('e2e:todayAsked').then((a) => a.length === 1 && !document.querySelector('#today-main .tdy-busy'))", 'the failed pass ended');
  // A failed pass is not sent again by itself; the refresh button asks again.
  await app.until(`!!document.querySelector('#today-main .tdy-foot [data-action="today-refresh"]') && !!document.querySelector('${SEC} p.raw')`, 'the results and the refresh button');
  const btn = await app.evaluate("const b = document.querySelector('#today-main [data-action=\"today-refresh\"]'); return [b.getAttribute('aria-label'), b.dataset.tip];");
  assert.deepEqual(btn, ['Summarize again', 'Summarize again']);
  await app.click('#today-main [data-action="today-refresh"]');
  await app.until(`${text(`${SEC} p`)} === 'Summary of CI removal: T-0002, T-0003.' && !document.querySelector('${SEC} p.raw')`, 'the written summary');
  assert.deepEqual(JSON.parse(await app.evaluate(asked())), [['CI removal'], ['CI removal']]);
  assert.match(await app.evaluate(text('#today-main .tdy-at')), /^\d{1,2}:\d\d [AP]M$/);

  // A new task on the topic: once it is done, that topic alone is asked again, with no click.
  await app.say('@fake task - topic=CI_removal Tidy up\n@@fake result Tidied.');
  await app.until(`/^Summary of CI removal: T-0002, T-0003, T-0004\\.$/.test(${text(`${SEC} p`)})`, 'the summary written again with the new task', 30_000);
  assert.deepEqual(JSON.parse(await app.evaluate(asked())), [['CI removal'], ['CI removal'], ['CI removal']]);
  assert.equal(await app.evaluate("document.querySelectorAll('#today-main .tdy-sec').length"), 1);

  // The previous day: its own topics and summary; next comes back.
  assert.equal(await app.evaluate("document.querySelector('#today-main [data-action=\"today-day\"][data-v=\"next\"]').disabled"), true);
  await app.click('#today-main [data-action="today-day"][data-v="prev"]');
  await app.until(`document.querySelector('#today-main .tdy-doc')?.dataset.day === '${key(yesterday)}' && !!document.querySelector('#today-main .tdy-sec[data-topic="t:mascot"]')`, 'yesterday with its Mascot topic');
  await app.until(`${text('#today-main .tdy-sec[data-topic="t:mascot"] p')} === 'Summary of Mascot: T-0001.'`, 'yesterday summarized');
  assert.equal(await app.evaluate("document.querySelector('#today-main [data-action=\"today-day\"][data-v=\"prev\"]').disabled"), true);
  await app.click('#today-main [data-action="today-day"][data-v="next"]');
  await app.until(`document.querySelector('#today-main .tdy-doc')?.dataset.day === '${key(now)}'`, 'back on today');

  // Narrow: nothing scrolls sideways.
  await app.size(900);
  await app.until("const s = document.querySelector('#today-main .tdy-scroll'); return !!s && s.scrollWidth <= s.clientWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth;", 'no sideways scroll at 900px');

  // A task id's chip goes to the task: with no result card in the chat, its Worker (T-0487).
  await app.click(`${SEC} .tref[data-id="T-0003"]`);
  await app.until("!document.getElementById('win').classList.contains('today-on') && document.querySelector('main.view:not([hidden])')?.dataset.view === 'worker'", 'the Worker view');
});

flow('Today: an empty day says so, with no refresh button', { repos: ['demo'] }, async (app) => {
  await app.click('#side-sec-done');
  await app.until(`${text('#today-main .empty-view')} === 'No work on this day'`, 'the empty day');
  assert.equal(await app.evaluate("document.querySelectorAll('#today-main [data-action=\"today-refresh\"]').length"), 0);
});
