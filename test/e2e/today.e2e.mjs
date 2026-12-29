// End-to-end flows: the Today view (T-0444; cards since T-0514), the sidebar's Today row and the day's digest in the
// main area. Fake agents write the summaries and each task's change (main/today.ts fakeAnswer); `e2e:todayFail` makes the next passes fail and `e2e:todayAsked` lists
// the topics each pass was asked for. Each flow starts the built app on its own profile. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import os from 'node:os';
import { flow } from './harness.mjs';

const pad = (n) => String(n).padStart(2, '0');
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// The clock of the fixtures, read again for each launch (setNow): read once for the file, a run that passes midnight
// starts the later flows with yesterday's tasks.
let now, span, yesterday;
// `min` minutes ago, squeezed into the part of today already gone when that is under an hour (just after midnight),
// so every fixture time is today, in the past, distinct and in order at any hour.
const today = (min) => new Date(now.getTime() - (min / 60) * span).toISOString();
function setNow() {
  now = new Date();
  span = Math.min(60 * 60_000, now.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime());
  yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
}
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

flow('Today: the sidebar row opens the digest; results stand in until a summary is written, and only changed topics are asked again', { repos: ['demo'], files: { get 'data/state.json'() { setNow(); return STATE(); } } }, async (app) => {
  // The Today row is where History was, with the count of tasks done today.
  await app.until("document.querySelector('#side-sec-done .badge')?.textContent === '3'", 'the Today row with 3 done');
  assert.equal(await app.evaluate("!!document.getElementById('side-sec-history')"), false);
  assert.equal(await app.evaluate(text('#side-sec-done .t')), 'Today');

  // The first pass fails: the tasks' results stay, with links to their Workers and PR.
  await app.evaluate("await window.ide.call('e2e:todayFail', 1); return 1;");
  await app.click('#side-sec-done');
  await app.until("document.getElementById('win').classList.contains('today-on') && !!document.querySelector('" + SEC + "')", 'the Today view with its topic');
  assert.equal(await app.evaluate("document.querySelector('#side-sec-done').getAttribute('aria-current')"), 'page');
  // On the rail too, and there on no other button (T-0646).
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#side-tabs [aria-current]')].map((b) => [b.dataset.v, b.getAttribute('aria-current')]);"), [['done', 'page']]);
  // With no summary, the card is its task rows: state, what (the title until a change is written), main files, links.
  assert.equal(await app.evaluate(`return document.querySelectorAll('${SEC} .tdy-note').length;`), 0);
  assert.deepEqual(await app.evaluate(`return [...document.querySelectorAll('${SEC} .tdy-task')].map((r) => [r.dataset.id, r.dataset.st, r.querySelector('.tdy-what b').textContent, r.querySelector('.tdy-files')?.textContent ?? '']);`),
    [['T-0003', 'done', 'T-0003 title', 'ci/run.ts'], ['T-0002', 'merged', 'T-0002 title', '']]);
  assert.deepEqual(await app.evaluate(`return [...document.querySelectorAll('${SEC} :is(.tdy-ref, .tref)')].map((a) => [a.textContent, a.dataset.action, a.dataset.id ?? a.dataset.href]);`),
    [['T-0003', 'task-ref', 'T-0003'], ['T-0002', 'task-ref', 'T-0002'], ['PR #462', 'open-url', PR]]);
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
  // Topic / area is one Tab stop, on its choice; an arrow moves the choice, and the focus with it (T-0638).
  const group = "const all = [...document.querySelectorAll('#today-main [data-action=\"today-group\"]')]; return JSON.stringify([all.filter((b) => b.tabIndex === 0).map((b) => b.dataset.v), all.filter((b) => b.getAttribute('aria-checked') === 'true').map((b) => b.dataset.v), document.activeElement?.dataset.v ?? null]);";
  await app.evaluate("document.querySelector('#today-main [data-action=\"today-group\"][data-v=\"topic\"]').focus(); return 1;");
  assert.equal(await app.evaluate(group), '[["topic"],["topic"],"topic"]');
  await app.key('ArrowRight', 'ArrowRight', 39);
  await app.until(`return (() => { ${group} })() === '[["area"],["area"],"area"]'`, 'the arrow chose by area and kept the focus');
  await app.key('ArrowLeft', 'ArrowLeft', 37);
  await app.until(`return (() => { ${group} })() === '[["topic"],["topic"],"topic"]'`, 'the arrow back to by topic');
  // By area: a card per repository and area, named by the area.
  await app.click('#today-main [data-action="today-group"][data-v="area"]');
  await app.until(`${text('#today-main .tdy-card[data-topic="a:demo|ci removal"] .tdy-name')} === 'CI removal'`, 'the cards by area');
  await app.click('#today-main [data-action="today-group"][data-v="topic"]');
  await app.until(`!!document.querySelector('${SEC}')`, 'the cards by topic again');
  assert.match(await app.evaluate(text('#today-main .tdy-at')), /^\d\d:\d\d$/);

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
  // Another day's title is its date, as the day picker has it.
  assert.equal(await app.evaluate("return document.querySelector('#today-main .vhead').firstElementChild.textContent.trim() === document.querySelector('#today-main .tdy-dd').textContent.trim();"), true);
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

// Open PRs and failed tasks (T-0649): five repositories, so the tiles need two rows in a narrow window.
const MIXED = () => JSON.stringify({
  version: 1, counters: { task: 6, worker: 1 },
  workers: [{ id: 'W-01', title: 'T-0001 title', model: 'opus', accountId: null, sessionId: null, cwd: os.tmpdir(), repo: 'demo', status: 'idle', statusText: '', contextTokens: 0, taskIds: ['T-0001', 'T-0002', 'T-0003', 'T-0004', 'T-0005', 'T-0006'], createdAt: yesterday.toISOString(), lastActiveAt: today(5), knowledge: '' }],
  tasks: [
    task('T-0001', { topic: 'Login', prUrl: PR, prState: 'MERGED', mergedAt: today(15) }),
    task('T-0002', { topic: 'Login', status: 'pr_open', prUrl: `${PR}0`, prState: 'OPEN' }),
    task('T-0003', { topic: 'Login', status: 'failed' }),
    task('T-0004', { repo: 'two' }),
    task('T-0005', { repo: 'three', status: 'failed' }),
    task('T-0006', { repo: 'four', kind: 'other' }),
  ],
});

flow('Today: open PRs and failed tasks are counted, a card of one task says its name once, and the cards and tiles line up (T-0649)', { files: { get 'data/state.json'() { setNow(); return MIXED(); } } }, async (app) => {
  await app.click('#side-sec-done');
  const card = '#today-main .tdy-card[data-topic="t:login"]';
  await app.until(`!!document.querySelector('${card}')`, 'the Login card');
  const counts = (sel) => `[...document.querySelectorAll('${sel} .tdy-c')].map((c) => c.getAttribute('aria-label'))`;
  assert.deepEqual(await app.evaluate(counts(`${card} h3`)), ['Merged 1', 'In review 1', 'Failed 1']);
  assert.deepEqual(await app.evaluate(counts('#today-main .tdy-tile[data-v=""]')), ['Merged 1', 'In review 1', 'Failed 2', 'No code 1']);
  assert.deepEqual(await app.evaluate(`const s = document.querySelector('${card} .tdy-task[data-id="T-0002"] .tdy-st'); return [s.dataset.st, s.getAttribute('aria-label'), s.querySelector('use').getAttribute('href')];`), ['review', 'In review', '#g-pr']);
  // A task with no topic names its card; its row does not say it again.
  assert.deepEqual(await app.evaluate("const c = document.querySelector('#today-main .tdy-task[data-id=\"T-0004\"]').closest('.tdy-card'); return [c.querySelector('.tdy-name').textContent, c.querySelectorAll('.tdy-what b').length, !!c.querySelector('.tref, .tdy-links')];"), ['T-0004 title', 0, true]);
  // The cards begin and end where the head's title and buttons do, and tiles in two rows are shared evenly.
  await app.size(760);
  await app.until("const h = document.querySelector('#today-main .vhead'), c = document.querySelector('#today-main .tdy-cards').getBoundingClientRect(); return Math.abs(h.firstElementChild.getBoundingClientRect().left - c.left) < 1 && Math.abs(h.lastElementChild.getBoundingClientRect().right - c.right) < 1;", "the cards on the head's line");
  await app.until("const rows = {}; for (const b of document.querySelectorAll('#today-main .tdy-tile')) { const y = Math.round(b.getBoundingClientRect().top); rows[y] = (rows[y] ?? 0) + 1; } return Object.values(rows).join() === '3,2';", 'five tiles as three and two');
  assert.equal(await app.evaluate("const s = document.querySelector('#today-main .tdy-scroll'); return s.scrollWidth <= s.clientWidth;"), true, 'no sideways scroll');
});

flow('Today: an empty day says so, with no refresh button', { repos: ['demo'] }, async (app) => {
  await app.click('#side-sec-done');
  await app.until(`${text('#today-main .empty-view')} === 'No work on this day'`, 'the empty day');
  assert.equal(await app.evaluate("document.querySelectorAll('#today-main [data-action=\"today-refresh\"]').length"), 0);
});

flow('Today: summaries that could not be read say so at the foot, and Try again reads them', { repos: ['demo'], files: { get 'data/state.json'() { setNow(); return STATE(); } } }, async (app) => {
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

// The rows with a card waiting (T-0581): a merged task, a mock-up whose pick card (two questions) waits, and three
// tasks the flow starts, each stopped at a card.
const ROWS = () => JSON.stringify({
  version: 1, counters: { task: 3, worker: 1 },
  workers: [{ id: 'W-01', title: 'T-0003 title', model: 'opus', accountId: null, sessionId: null, cwd: os.tmpdir(), repo: 'demo', status: 'idle', statusText: '', contextTokens: 0, taskIds: ['T-0002', 'T-0003'], createdAt: yesterday.toISOString(), lastActiveAt: today(5), knowledge: '' }],
  tasks: [
    task('T-0002', { topic: 'CI removal', summary: 'Removed the workflows.', prUrl: PR, prState: 'MERGED', mergedAt: today(15) }),
    task('T-0003', { topic: 'Mock-up', kind: 'other', summary: 'Drew two options.', finishedAt: today(10), updatedAt: today(10) }),
  ],
  decisions: [{
    id: 'D-1', source: 'dispatcher', workerId: null, taskId: null, mockupTask: 'T-0003', title: 'Audit', detail: '', code: null, options: [], questionKey: null,
    status: 'pending', answer: null, createdAt: today(3), answeredAt: null, userOnly: true, step: 0,
    parts: [{ key: 'L3', question: 'Gap', options: [{ label: 'A' }, { label: 'B' }], answer: null }, { key: 'L4', question: 'Text', options: [{ label: 'X' }, { label: 'Y' }], answer: null }],
  }],
});
const UNF = (id) => `#today-main [data-action="today-unfold"][data-id="${id}"]`;
const IN = (id) => `#tdy-in-${id}`;
const ROW = (id) => `#today-main :is(.tdy-run[data-task="${id}"], .tdy-task[data-id="${id}"])`;

flow('Today: a row with a card waiting has an answer button that unfolds the card under it; answered there or elsewhere, the card folds and the answer stays as a chip (T-0581)', { repos: ['demo'], files: { get 'data/state.json'() { setNow(); return ROWS(); } } }, async (app) => {
  await app.say(['@fake task - Split or not', '@@fake ask Split the PR in two? | Split | Keep as one', '@@fake wait 60000',
    '@fake task - Clean the build', '@@fake pspermission Remove-Item -Recurse -Force build', '@@fake wait 60000',
    '@fake task - Install the deps', '@@fake plan WHAT: install the deps\\nHOW: one command\\nOUTPUT: a lockfile\\n\\n## Steps\\n### 1. Install\\n- Files: package.json\\n- Change: one dep', '@@fake wait 60000'].join('\n'));
  await app.click('#side-sec-done');
  await app.until(`document.querySelectorAll('#today-main [data-action="today-unfold"]').length === 4`, 'an answer button on each of the four rows');
  const state = await app.state();
  const idOf = (title) => state.tasks.find((x) => x.title === title).id;
  const [split, clean, deps] = [idOf('Split or not'), idOf('Clean the build'), idOf('Install the deps')];
  const cardOf = async (taskId) => (await app.state()).decisions.find((d) => d.taskId === taskId);
  const open = (id) => `document.querySelector('${UNF(id)}')?.getAttribute('aria-expanded') === 'true' && !!document.querySelector('${IN(id)} .dec')`;
  const chip = (id) => `(document.querySelector('${ROW(id)} .tdy-ans')?.getAttribute('aria-label') ?? '')`;

  // Folded: an icon-only button with its name, the row in the state of one that waits, no card.
  assert.deepEqual(await app.evaluate(`const b = document.querySelector('${UNF(split)}'); return [b.getAttribute('aria-label'), b.dataset.tip, b.getAttribute('aria-expanded'), b.textContent.trim(), document.querySelectorAll('#today-main .tdy-card-in').length];`), ['Answer', 'Answer', 'false', '', 0]);
  assert.match(await app.evaluate(text(ROW(split))), /Needs your decision/);
  assert.equal(await app.evaluate(`document.querySelector('${ROW('T-0003')} .tdy-st')?.dataset.st`), 'ask', 'the mock-up waits for its pick');

  // By the keyboard: Enter on the button unfolds the inbox's card, the focus stays, and Tab goes into the card.
  await app.evaluate(`document.querySelector('${UNF(split)}').focus(); return 1;`);
  for (const type of ['keyDown', 'keyUp']) await app.cdp('Input.dispatchKeyEvent', { type, code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
  await app.until(open(split), 'the card under the row');
  const q = await cardOf(split);
  assert.deepEqual(await app.evaluate(`const b = document.querySelector('${UNF(split)}'); return [b.getAttribute('aria-controls'), document.activeElement === b, !!document.querySelector('${IN(split)} #tdec-${q.id}[role="group"]')];`), [`tdy-in-${split}`, true, true]);
  await app.until(`(document.querySelector('${IN(split)} .dage')?.textContent.trim() ?? '') !== ''`, 'how long the card has waited, drawn with the card');
  await app.key('Tab', 'Tab', 9);
  await app.until(`!!document.activeElement?.closest('${IN(split)}')`, 'the focus in the card');

  // A half-made answer: typed text and the focus are kept while the board changes, and the card stays open.
  await app.until(`!!document.querySelector('${IN(split)} .reply:not([hidden]) textarea')`, 'the reply field');
  await app.evaluate(`const a = document.querySelector('${IN(split)} .reply textarea'); a.focus(); a.value = 'Half an answer'; a.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  await app.say('@fake task - One more\n@@fake wait 60000');
  // Every slot is taken, so it waits in the queue: a change of the board all the same.
  await app.until(`document.getElementById('side').innerText.includes('One more')`, 'the board changed: one more task');
  assert.deepEqual(await app.evaluate(`const a = document.querySelector('${IN(split)} .reply textarea'); return [a.value, document.activeElement === a, ${open(split)}];`), ['Half an answer', true, true]);

  // Narrow, with cards open under a running row and a card's row: nothing scrolls sideways.
  await app.click(UNF('T-0003'));
  await app.until(open('T-0003'), 'the pick card under the mock-up row');
  await app.size(900);
  await app.until("const s = document.querySelector('#today-main .tdy-scroll'); return !!s && s.scrollWidth <= s.clientWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth;", 'no sideways scroll at 900px');
  await app.size(1440);

  // Two options: once answered, the card folds, the row goes on and keeps the answer; the focus is on the row.
  await app.click(`${IN(split)} [data-action="answer"][data-val="Split"]`);
  // With words on the card the press marks the option, and the field's button sends both (T-0682).
  await app.until(`document.querySelector('${IN(split)} [data-val="Split"]')?.getAttribute('aria-pressed') === 'true'`, 'the option marked for the words');
  await app.click(`${IN(split)} [data-action="answer-custom"]`);
  await app.until(`!document.querySelector('${IN(split)}') && !document.querySelector('${UNF(split)}') && ${chip(split)} === 'Answered: Split “Half an answer”'`, 'the card gone, the answer on the row');
  assert.doesNotMatch(await app.evaluate(text(ROW(split))), /Needs your decision/);
  assert.equal(await app.evaluate(`document.activeElement === document.querySelector('${ROW(split)}')`), true, 'the focus on the row the card was under');
  assert.match(await app.workerLog(state.tasks.find((x) => x.id === split).workerId), /Answer: Split/);

  // Several questions: each is answered in the card, in words too (T-0629), then sent; the row shows every answer.
  const pick = (v) => `${IN('T-0003')} [data-action="dec-pick"][data-val="${v}"]`;
  await app.click(pick('A'));
  await app.until(`!!document.querySelector('${pick('X')}')`, 'the second question');
  assert.equal(await app.evaluate(open('T-0003')), true);
  await app.click(`${IN('T-0003')} [data-action="dec-part"][data-v="go:0"]`);
  await app.until(`!!document.querySelector('${pick('A')}')`, 'the first question again');
  await app.press(`${IN('T-0003')} textarea[data-q="0"]`);
  await app.cdp('Input.insertText', { text: 'Six' });
  await app.key('Enter', 'Enter', 13);
  await app.until(`!!document.querySelector('${pick('X')}') && !!document.activeElement?.closest('${IN('T-0003')} button')`, 'the second question, the focus still in the card');
  assert.equal(await app.evaluate(`document.querySelector('${IN('T-0003')} textarea[data-q="1"]').value`), '', 'its own field is empty');
  // The last pick by the keyboard: its button goes, and the focus is on the card's send button, not back on the row.
  await app.evaluate(`document.querySelector('${pick('X')}').focus(); return 1;`);
  for (const type of ['keyDown', 'keyUp']) await app.cdp('Input.dispatchKeyEvent', { type, code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
  await app.until(`!!document.querySelector('${IN('T-0003')} [data-action="dec-send"]')`, 'the summary with its send button');
  assert.equal(await app.evaluate(`document.activeElement === document.querySelector('${IN('T-0003')} [data-action="dec-send"]')`), true, 'the focus on the send button of the card still open');
  await app.click(`${IN('T-0003')} [data-action="dec-send"]`);
  await app.until(`!document.querySelector('${UNF('T-0003')}') && ${chip('T-0003')} === 'Answered: A “Six” · X'`, 'both answers on the mock-up row');
  assert.equal(await app.evaluate(`document.querySelector('${ROW('T-0003')} .tdy-st')?.dataset.st`), 'doc');

  // A permission: the risk and the red allow button as in the inbox; allowed from the row.
  await app.click(UNF(clean));
  await app.until(open(clean), 'the command card under its row');
  assert.deepEqual(await app.evaluate(`const c = document.querySelector('${IN(clean)}'); return [c.querySelector('.risks .pill')?.dataset.tone, c.querySelector('.risks .pill')?.textContent.trim(), c.querySelector('[data-action="answer"][data-val="allow"]').classList.contains('btn-danger'), c.querySelector('.cmd code').textContent.trim()];`), ['danger', 'Deletes', true, '$ Remove-Item -Recurse -Force build']);
  await app.click(`${IN(clean)} [data-action="answer"][data-val="allow"]`);
  await app.until(`!document.querySelector('${UNF(clean)}') && ${chip(clean)} === 'Answered: Allow once'`, 'the command allowed, on its row');

  // Answered elsewhere (the inbox, the phone) while its card is open here: the card folds and the row follows.
  await app.click(UNF(deps));
  await app.until(open(deps), 'the last card');
  const p = await cardOf(deps);
  // A plan: its whole text opens and folds in the card under the row, and the focus stays on that button.
  const whole = `${IN(deps)} [data-action="plan-toggle"]`;
  assert.equal(await app.evaluate(`document.querySelector('${whole}').getAttribute('aria-expanded')`), 'false');
  await app.click(whole);
  await app.until(`const b = document.querySelector('${whole}'); return b?.getAttribute('aria-expanded') === 'true' && document.activeElement === b && !!document.getElementById(b.getAttribute('aria-controls'))?.closest('${IN(deps)}');`, 'the plan text open under the row, the focus on its button');
  await app.evaluate(`await window.ide.call('decision:answer', ${JSON.stringify(p.id)}, 'deny'); return 1;`);
  await app.until(`!document.querySelector('${IN(deps)}') && !document.querySelector('${UNF(deps)}') && ${chip(deps)} === 'Answered: Deny'`, 'the answer given elsewhere, on the row');
  assert.equal(await app.evaluate("document.querySelectorAll('#today-main .tdy-card-in, #today-main [data-action=\"today-unfold\"]').length"), 0);
});

// A loop over yesterday and today (T-0770): one task of it yesterday, two today (one picked after it was over), one of the user's own.
const LOOPS = () => JSON.stringify({
  version: 1, counters: { task: 5, worker: 1 },
  workers: [{ id: 'W-01', title: 'T-0001 title', model: 'opus', accountId: null, sessionId: null, cwd: os.tmpdir(), repo: 'demo', status: 'idle', statusText: '', contextTokens: 0, taskIds: ['T-0001', 'T-0002', 'T-0003', 'T-0004', 'T-0005'], createdAt: yesterday.toISOString(), lastActiveAt: today(5), knowledge: '' }],
  tasks: [
    task('T-0001', { summary: 'Done 1.', topic: 'Viewer', loop: { id: 'l-1', round: 1 }, createdAt: yesterday.toISOString(), updatedAt: yesterday.toISOString(), finishedAt: yesterday.toISOString() }),
    task('T-0002', { summary: 'Done 2.', topic: 'Viewer', loop: { id: 'l-1', round: 2 }, prUrl: PR, prState: 'MERGED', mergedAt: today(15) }),
    task('T-0003', { summary: 'Done 3.', topic: 'Viewer', loopPick: { id: 'l-1', round: 2 } }),
    task('T-0004', { summary: 'Done 4.', topic: 'Viewer' }),
    task('T-0005', { summary: 'Done 5.', topic: 'Viewer', kind: 'other', createdAt: new Date(yesterday.getTime() - 86_400_000).toISOString(), updatedAt: new Date(yesterday.getTime() - 86_400_000).toISOString(), finishedAt: new Date(yesterday.getTime() - 86_400_000).toISOString() }),
  ],
  automations: [{
    id: 'l-1', title: 'Improve demo', prompt: 'Look', trigger: { kind: 'round' }, enabled: true, lastRunAt: null, nextRunAt: null, createdAt: yesterday.toISOString(),
    loop: { repo: 'demo', steps: ['Look'], limits: { rounds: 2 }, state: 'ended', why: 'rounds', step: 0, turn: 'done', tries: 0, endedAt: today(12), cards: [], rounds: [
      { n: 1, startedAt: yesterday.toISOString(), endedAt: yesterday.toISOString() },
      { n: 2, startedAt: today(50), endedAt: today(12), rejected: [{ title: 'Dark reader', why: 'Not asked for' }], skipped: [{ title: 'Export', why: 'No time' }] },
    ] },
  }],
});

flow('Today: a loop has its own card above the topics, folded and open; a round of another day leads there, and a day without a loop has none (T-0770)', { repos: ['demo'], files: { get 'data/state.json'() { setNow(); return LOOPS(); } } }, async (app) => {
  const CARD = '#today-main .tdl-card[data-loop="l-1"]';
  const HEAD = `${CARD} [data-action="today-loop"]`;
  const rows = (sel) => app.evaluate(`return [...document.querySelectorAll('${sel} .tdy-task[data-id]')].map((r) => r.dataset.id).sort();`);
  await app.click('#side-sec-done');
  await app.until(`!!document.querySelector('${CARD}')`, 'the loop\'s card');
  // Folded: the day's part, what came of it and what was not done; the topic has the user's own task only.
  assert.equal(await app.evaluate(`document.querySelector('${HEAD}').getAttribute('aria-expanded')`), 'false');
  const head = await app.evaluate(text(HEAD));
  for (const part of [/Improve demo/, /2 .*3/, /Rejected 1/, /Skipped 1/]) assert.match(head, part);
  assert.deepEqual(await rows('#today-main .tdl'), []);
  assert.deepEqual(await rows('#today-main .tdy-cards'), ['T-0004']);
  assert.equal(await app.evaluate("const a = document.querySelector('#today-main .tdl'), b = document.querySelector('#today-main .tdy-cards'); return a.getBoundingClientRect().bottom <= b.getBoundingClientRect().top;"), true, 'above the topics');
  await app.until(`${text(`${CARD} .tdy-note`)} === 'Summary of Improve demo: T-0003, T-0002.' && ${text('#today-main .tdy-card[data-topic="t:viewer"] .tdy-note')} === 'Summary of Viewer: T-0004.'`, 'a summary each');

  // Open: the round of the day with its tasks and notes, the picked one marked, and the other day's round.
  await app.press(HEAD);
  await app.until(`!!document.querySelector('${CARD} .tdl-round[data-key="r2"]')`, 'the rounds');
  assert.deepEqual(await rows(`${CARD} .tdl-round[data-key="r2"]`), ['T-0002', 'T-0003']);
  assert.deepEqual(await app.evaluate(`return [...document.querySelectorAll('${CARD} .tdl-picked')].map((p) => p.closest('.tdy-task').dataset.id);`), ['T-0003']);
  assert.equal(await app.evaluate(`document.querySelectorAll('${CARD} .tdl-no').length`), 2);
  assert.equal(await app.evaluate(`document.activeElement === document.querySelector('${HEAD}')`), true, 'the focus stays on the head');
  await app.size(900);
  await app.until("const s = document.querySelector('#today-main .tdy-scroll'); return !!s && s.scrollWidth <= s.clientWidth;", 'no sideways scroll at 900px');

  // Round 1 is yesterday's: its row goes there, the card still open.
  await app.click(`${CARD} .tdl-round[data-key="r1"] [data-action="today-loop-day"]`);
  await app.until(`document.querySelector('#today-main .tdy-doc')?.dataset.day === '${key(yesterday)}' && !!document.querySelector('${CARD} .tdy-task[data-id="T-0001"]')`, 'yesterday with round 1');
  await app.click(HEAD);
  await app.until(`!document.querySelector('${CARD} .tdl-rounds')`, 'folded again');
  // The day before it has no loop, and no section for one.
  await app.click('#today-main [data-action="today-day"][data-v="prev"]');
  await app.until("!!document.querySelector('#today-main .tdy-card[data-topic=\"t:viewer\"]') && !document.querySelector('#today-main .tdl')", 'a day without a loop');
  // Yesterday's loop has no summary of its own, and none was asked for.
  assert.deepEqual(JSON.parse(await app.evaluate(asked())).flat().filter((n) => n === 'Improve demo').length, 1);
});
