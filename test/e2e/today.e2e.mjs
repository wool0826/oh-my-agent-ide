// End-to-end flows: the Today view (T-0444; cards since T-0514), the sidebar's Today row and the day's digest in the
// main area. Fake agents write the summaries and each task's change (main/today.ts fakeAnswer); `e2e:todayFail` makes the next passes fail and `e2e:todayAsked` lists
// the topics each pass was asked for. Each flow starts the built app on its own profile. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import os from 'node:os';
import { flow } from './harness.mjs';

const pad = (n) => String(n).padStart(2, '0');
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const now = new Date();
// Minutes ago, but never before midnight: the flow's "today" tasks stay on today.
// `min` minutes ago, squeezed into the part of today already gone when that is under an hour (just after midnight),
// so every fixture time is today, in the past, distinct and in order at any hour.
const span = Math.min(60 * 60_000, now.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime());
const today = (min) => new Date(now.getTime() - (min / 60) * span).toISOString();
const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
const PR = 'https://github.com/o/demo/pull/462';
const MOD = process.platform === 'darwin' ? 4 : 2;

const task = (id, more) => ({ id, title: `${id} title`, prompt: `Do ${id}.`, kind: 'code', repo: 'demo', workerId: 'W-01', status: 'done', branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: today(30), updatedAt: today(20), finishedAt: today(20), reviewSyncedAt: null, seenCommentIds: [], afterTaskId: null, ...more });
const STATE = () => JSON.stringify({
  version: 1, counters: { task: 4, worker: 1 },
  workers: [{ id: 'W-01', title: 'T-0003 title', model: 'opus', accountId: null, sessionId: null, cwd: os.tmpdir(), repo: 'demo', status: 'idle', statusText: '', contextTokens: 0, taskIds: ['T-0001', 'T-0002', 'T-0003'], createdAt: yesterday.toISOString(), lastActiveAt: today(5), knowledge: '' }],
  tasks: [
    task('T-0001', { topic: 'Mascot', summary: 'Drew the mascot.', createdAt: yesterday.toISOString(), updatedAt: yesterday.toISOString(), finishedAt: yesterday.toISOString() }),
    task('T-0002', { topic: 'CI removal', summary: 'Removed the workflows. Then more.', prUrl: PR, prState: 'MERGED', mergedAt: today(15), finishedAt: today(20) }),
    // No label of its own: it follows T-0002 and takes its topic.
    task('T-0003', { parentId: 'T-0002', summary: 'Fixed the e2e flows.', finishedAt: today(10), updatedAt: today(10), changedFiles: ['src/ci/run.ts', 'test/ci.test.ts', 'docs/CI.md'] }),
    // Another repository's task with no code and no result: a tile of its own, never summarized.
    task('T-0004', { topic: 'Notes', kind: 'other', repo: 'other', finishedAt: today(40), updatedAt: today(40) }),
  ],
  // A summary written before T-0003 ran (stale), and a junk entry the reader drops.
  today: { [key(now)]: { 't:ci removal': { sig: 'old', text: 'Old summary.', at: today(25) } }, junk: 5 },
});

const SEC = '#today-main .tdy-card[data-topic="t:ci removal"]';
const text = (sel) => `(document.querySelector('${sel}')?.textContent ?? '').replace(/\\s+/g, ' ').trim()`;
const asked = () => "return window.ide.call('e2e:todayAsked').then((a) => JSON.stringify(a));";

flow('Today: the sidebar row opens the digest; results stand in until a summary is written, and only changed topics are asked again', { repos: ['demo'], files: { get 'data/state.json'() { return STATE(); } } }, async (app) => {
  // The Today row is where History was, with the count of tasks done today.
  await app.until("document.querySelector('#side-sec-done .badge')?.textContent === '3'", 'the Today row with 3 done');
  assert.equal(await app.evaluate("!!document.getElementById('side-sec-history')"), false);
  assert.equal(await app.evaluate(text('#side-sec-done .t')), 'Today');

  // The first pass fails: the tasks' results stay, with links to their Workers and PR.
  await app.evaluate("await window.ide.call('e2e:todayFail', 1); return 1;");
  await app.click('#side-sec-done');
  await app.until("document.getElementById('win').classList.contains('today-on') && !!document.querySelector('" + SEC + "')", 'the Today view with its topic');
  assert.equal(await app.evaluate("document.querySelector('#side-sec-done').getAttribute('aria-current')"), 'page');
  // With no summary, the card is its task rows: state, what (the title until a change is written), main files, links.
  assert.equal(await app.evaluate(`return document.querySelectorAll('${SEC} .tdy-note').length;`), 0);
  assert.deepEqual(await app.evaluate(`return [...document.querySelectorAll('${SEC} .tdy-task')].map((r) => [r.dataset.id, r.dataset.st, r.querySelector('.tdy-what b').textContent, r.querySelector('.tdy-files')?.textContent ?? '']);`),
    [['T-0003', 'done', 'T-0003 title', 'ci/run.ts'], ['T-0002', 'merged', 'T-0002 title', '']]);
  assert.deepEqual(await app.evaluate(`return [...document.querySelectorAll('${SEC} :is(.tdy-ref, .tref)')].map((a) => [a.textContent, a.dataset.action, a.dataset.id ?? a.dataset.href]);`),
    [['T-0003', 'task-ref', 'T-0003'], ['T-0002', 'task-ref', 'T-0002'], ['#462', 'open-url', PR]]);
  assert.equal(await app.evaluate(`return document.querySelector('${SEC} h3 .tdy-c[data-st="merged"]').getAttribute('aria-label');`), 'Merged 1');
  // The counts by repository: All, then one tile each.
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#today-main .tdy-tile')].map((b) => [b.querySelector('b').textContent, b.getAttribute('aria-pressed'), [...b.querySelectorAll('.tdy-c')].map((c) => c.getAttribute('aria-label')).join()]);"),
    [['All', 'true', 'Merged 1,No code 1'], ['demo', 'false', 'Merged 1'], ['other', 'false', 'No code 1']]);
  await app.until("window.ide.call('e2e:todayAsked').then((a) => a.length === 1 && !document.querySelector('#today-main .tdy-busy'))", 'the failed pass ended');
  // A failed pass is not sent again by itself; the refresh button asks again.
  await app.until(`!!document.querySelector('#today-main .tdy-foot [data-action="today-refresh"]') && !document.querySelector('${SEC} .tdy-note')`, 'the rows and the refresh button');
  const btn = await app.evaluate("const b = document.querySelector('#today-main [data-action=\"today-refresh\"]'); return [b.getAttribute('aria-label'), b.dataset.tip];");
  assert.deepEqual(btn, ['Summarize again', 'Summarize again']);
  await app.click('#today-main [data-action="today-refresh"]');
  await app.until(`${text(`${SEC} .tdy-note`)} === 'Summary of CI removal: T-0002, T-0003.'`, 'the written summary');
  assert.deepEqual(JSON.parse(await app.evaluate(asked())), [['CI removal'], ['CI removal']]);
  // The same pass wrote each task's change: its area tag and what.
  await app.until(`${text(`${SEC} .tdy-task[data-id="T-0003"] .tdy-what b`)} === 'Update ci removal'`, 'the change written');
  // Its area is the card's name: no tag that only repeats it.
  assert.equal(await app.evaluate(`return document.querySelectorAll('${SEC} .tdy-area').length;`), 0);

  // A tile shows that repository's cards only; pressed again, all of them.
  await app.click('#today-main .tdy-tile[data-v="other"]');
  await app.until("[...document.querySelectorAll('#today-main .tdy-card')].map((c) => c.dataset.topic).join() === 't:notes'", 'only the other repository');
  await app.click('#today-main .tdy-tile[data-v="other"]');
  await app.until("document.querySelectorAll('#today-main .tdy-card').length === 2", 'every repository again');
  // By area: a card per repository and area, named by the area.
  await app.click('#today-main [data-action="today-group"][data-v="area"]');
  await app.until(`${text('#today-main .tdy-card[data-topic="a:demo|ci removal"] .tdy-name')} === 'CI removal'`, 'the cards by area');
  await app.click('#today-main [data-action="today-group"][data-v="topic"]');
  await app.until(`!!document.querySelector('${SEC}')`, 'the cards by topic again');
  assert.match(await app.evaluate(text('#today-main .tdy-at')), /^\d{1,2}:\d\d [AP]M$/);

  // From another view, Ctrl/Cmd+8 comes back to Today.
  await app.key('Digit1', '1', 49, MOD);
  await app.until("!document.getElementById('win').classList.contains('today-on')", 'the chat view');
  await app.key('Digit8', '8', 56, MOD);
  await app.until("document.getElementById('win').classList.contains('today-on')", 'Today from Ctrl/Cmd+8');

  // A new task on the topic: once it is done, that topic alone is asked again, with no click.
  await app.say('@fake task - topic=CI_removal Tidy up\n@@fake result Tidied.');
  await app.until(`/^Summary of CI removal: T-0002, T-0003, T-0005\\.$/.test(${text(`${SEC} .tdy-note`)})`, 'the summary written again with the new task', 30_000);
  assert.deepEqual(JSON.parse(await app.evaluate(asked())), [['CI removal'], ['CI removal'], ['CI removal']]);
  assert.equal(await app.evaluate("document.querySelectorAll('#today-main .tdy-card').length"), 2);

  // The previous day: its own topics and summary; next comes back.
  assert.equal(await app.evaluate("document.querySelector('#today-main [data-action=\"today-day\"][data-v=\"next\"]').disabled"), true);
  await app.click('#today-main [data-action="today-day"][data-v="prev"]');
  await app.until(`document.querySelector('#today-main .tdy-doc')?.dataset.day === '${key(yesterday)}' && !!document.querySelector('#today-main .tdy-card[data-topic="t:mascot"]')`, 'yesterday with its Mascot topic');
  await app.until(`${text('#today-main .tdy-card[data-topic="t:mascot"] .tdy-note')} === 'Summary of Mascot: T-0001.'`, 'yesterday summarized');
  assert.equal(await app.evaluate("document.querySelector('#today-main [data-action=\"today-day\"][data-v=\"prev\"]').disabled"), true);
  await app.click('#today-main [data-action="today-day"][data-v="next"]');
  await app.until(`document.querySelector('#today-main .tdy-doc')?.dataset.day === '${key(now)}'`, 'back on today');

  // The cards fill the width: two columns at 1280, one when narrow, where nothing scrolls sideways.
  const columns = "new Set([...document.querySelectorAll('#today-main .tdy-card')].map((c) => Math.round(c.getBoundingClientRect().left))).size";
  await app.size(1280);
  await app.until(`return ${columns} === 2;`, 'two columns at 1280px');
  await app.size(900);
  await app.until(`return ${columns} === 1;`, 'one column at 900px');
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

flow('Today: summaries that could not be read say so at the foot, and Try again reads them', { repos: ['demo'], files: { get 'data/state.json'() { return STATE(); } } }, async (app) => {
  await app.until("document.querySelector('#side-sec-done .badge')?.textContent === '3'", 'the Today row');
  await app.evaluate("await window.ide.call('e2e:todayFailRead', 1); return 1;");
  await app.click('#side-sec-done');
  // The read failed: the rows stand in, nothing is summarized, and the foot says so with why on its tooltip.
  await app.until("!!document.querySelector('#today-main .tdy-foot .tdy-err')", 'the failure at the foot');
  assert.equal(await app.evaluate(text('#today-main .tdy-foot .tdy-err')), 'Summaries not read');
  assert.match(await app.evaluate("document.querySelector('#today-main .tdy-err').dataset.tip"), /could not be read/);
  assert.equal(await app.evaluate(`return document.querySelectorAll('${SEC} .tdy-task').length;`), 2);
  assert.deepEqual(JSON.parse(await app.evaluate(asked())), []);
  const btn = await app.evaluate("const b = document.querySelector('#today-main .tdy-foot [data-action=\"today-retry\"]'); return [b.getAttribute('aria-label'), b.dataset.tip, document.querySelectorAll('#today-main [data-action=\"today-refresh\"]').length];");
  assert.deepEqual(btn, ['Try again', 'Try again', 0]);
  // Narrow: the line and its button fit.
  await app.size(900);
  await app.until("const s = document.querySelector('#today-main .tdy-scroll'); return !!s && s.scrollWidth <= s.clientWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth;", 'no sideways scroll at 900px');
  // Try again: the read answers, the failure goes, and the stale topic is summarized.
  await app.click('#today-main [data-action="today-retry"]');
  await app.until(`${text(`${SEC} .tdy-note`)} === 'Summary of CI removal: T-0002, T-0003.'`, 'the written summary');
  assert.equal(await app.evaluate("document.querySelectorAll('#today-main .tdy-err, #today-main [data-action=\"today-retry\"]').length"), 0);
});
