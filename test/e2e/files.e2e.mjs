// End-to-end flow for the right sidebar's Files tab (item 8 of T-0215, decision 321): every file the Workers reported
// on FILE: lines, newest first in groups, with a search, opening, and a dimmed row for a file that is gone. Run with
// `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { flow } from './harness.mjs';

const ROWS = '#chat-ins .frow';
const names = (app) => app.evaluate(`[...document.querySelectorAll('${ROWS} .m b')].map((b) => b.textContent)`);

flow('the Files tab lists the files Workers reported, groups and searches them, and opens one', {}, async (app) => {
  const dir = path.join(app.home, 'out');
  fs.mkdirSync(dir);
  const plan = path.join(dir, 'plan.md'), notes = path.join(dir, 'notes.md'), shot = path.join(dir, 'tab-after.png'), gone = path.join(dir, 'old-report.md');
  fs.writeFileSync(plan, 'plan');
  fs.writeFileSync(notes, 'notes');
  fs.writeFileSync(gone, 'removed after the report');
  fs.writeFileSync(shot, Buffer.from((await app.capture()).result.data, 'base64'));

  await app.say(['@fake task - Write the plan', '@@fake result Wrote it.', `@@fake file ${plan}`, `@@fake file ${gone}`].join('\n'));
  await app.until("window.ide.call('state').then((s) => s.tasks.filter((t) => t.status === 'done').length === 1)", 'the first task done');
  fs.rmSync(gone);
  await app.say(['@fake task - Polish the tab', '@@fake result Polished it.', `@@fake file ${notes}`, `@@fake file ${shot}`].join('\n'));
  await app.until("window.ide.call('state').then((s) => s.tasks.filter((t) => t.status === 'done').length === 2)", 'the second task done');

  // The tabs not chosen show only their icon; all six fit in the sidebar.
  const tabs = await app.evaluate(`[...document.querySelectorAll('#chat-ins .ins-tabs [role="tab"]')].map((b) => ({ v: b.dataset.v, label: b.querySelector('.tl').getBoundingClientRect().width > 2, tip: b.dataset.tip, fits: b.scrollWidth <= b.clientWidth + 1 }))`);
  assert.deepEqual(tabs.map((x) => x.v), ['inbox', 'memo', 'mark', 'files', 'auto', 'script']);
  assert.deepEqual(tabs.map((x) => x.label), [true, false, false, false, false, false]);
  assert.deepEqual(tabs.map((x) => x.tip), ['Inbox', 'Memos', 'Bookmarks', 'Files', 'Automations', 'Scripts']);

  await app.click('#ins-tab-files');
  await app.until(`document.querySelectorAll('${ROWS}').length === 4`, 'four files in the tab');
  // Newest task first, under today's heading; the count is of every file.
  assert.deepEqual(await names(app), ['notes.md', 'tab-after.png', 'old-report.md', 'plan.md']);
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#chat-ins .sect .ins-h b')].map((b) => b.textContent)"), ['Today']);
  assert.equal(await app.evaluate("document.querySelector('#files-count').textContent"), '4');
  assert.match(await app.evaluate(`document.querySelector('${ROWS} .m span').textContent`), /^T-\d+ · W-\d+ · \d{1,2}:\d\d( [AP]M)?$/);
  // The file that is not on disk is dimmed, says so and does not open.
  await app.until(`document.querySelector('${ROWS}.gone')?.dataset.path.endsWith('old-report.md')`, 'the missing file dimmed');
  assert.equal(await app.evaluate(`document.querySelector('${ROWS}.gone .pill').textContent`), 'Missing');
  assert.equal(await app.evaluate(`document.querySelector('${ROWS}.gone').hasAttribute('data-action')`), false);

  // A file opens in its app; an image opens in the viewer.
  await app.click(`${ROWS}[data-path$="plan.md"]`);
  await app.until("return (async () => (await window.ide.call('e2e:opened')).some(([c, p]) => c === 'open:path' && p.endsWith('plan.md')))();", 'the plan opened');
  await app.click(`${ROWS}[data-path$="tab-after.png"]`);
  await app.until("!!document.querySelector('#dlg:not([hidden]) .shot-view')", 'the image in the viewer');
  await app.key('Escape', 'Escape', 27);
  await app.until("document.querySelector('#dlg').hidden", 'the viewer closed');

  // Grouped by Worker, then by task: the row leaves out what its heading says.
  await app.click('#chat-ins [data-action="files-by"][data-v="worker"]');
  await app.until("document.querySelectorAll('#chat-ins .sect').length === 2", 'a group a Worker');
  assert.match(await app.evaluate(`document.querySelector('${ROWS} .m span').textContent`), /^T-\d+ · \d{1,2}:\d\d( [AP]M)?$/);
  await app.click('#chat-ins [data-action="files-by"][data-v="task"]');
  await app.until("[...document.querySelectorAll('#chat-ins .sect .ins-h b')].map((b) => b.textContent.replace(/^T-\\d+ /, '')).join('|') === 'Polish the tab|Write the plan'", 'a group a task, by title');

  // The search keeps the files whose name or task holds every word, and keeps its focus while the list redraws.
  await app.evaluate("document.querySelector('#files-q').focus(); return 1;");
  await app.until("document.activeElement?.id === 'files-q'", 'the search focused');
  await app.cdp('Input.insertText', { text: 'plan' });
  await app.until(`document.querySelectorAll('${ROWS}').length === 2`, 'the plan task\'s files');
  assert.deepEqual(await names(app), ['old-report.md', 'plan.md']);
  assert.equal(await app.evaluate("document.activeElement.id"), 'files-q');
  await app.cdp('Input.insertText', { text: ' zzz' });
  await app.until("document.querySelector('#chat-ins .allclear')?.textContent === 'Nothing found'", 'nothing found');

  // The row's menu goes to the task's result in the chat.
  await app.evaluate("const q = document.querySelector('#files-q'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true }));");
  await app.until(`document.querySelectorAll('${ROWS}').length === 4`, 'every file again');
  await app.evaluate(`const r = document.querySelector('${ROWS}[data-path$="notes.md"]').getBoundingClientRect(); document.querySelector('${ROWS}[data-path$="notes.md"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 10 }))`);
  await app.until("!document.querySelector('#ctxmenu').hidden", 'the row\'s menu');
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#ctxmenu .menu-item span')].map((s) => s.textContent)"), ['Open', await app.evaluate("document.querySelector('#chat-ins .frow .f-act').getAttribute('aria-label')"), 'Copy path', 'Go to the result']);
  const taskId = await app.evaluate(`document.querySelector('${ROWS}[data-path$="notes.md"]').dataset.task`);
  await app.click('#ctxmenu [data-action="file-result"]');
  await app.until(`const th = document.querySelector('#chat-thread'), c = th.querySelector('.attach[data-task="${taskId}"]'); if (!c) return false; const a = c.getBoundingClientRect(), b = th.getBoundingClientRect(); return a.bottom > b.top && a.top < b.bottom;`, 'the task result in view in the chat');
});

flow('the Files tab fits a narrow sidebar without a sideways scroll', {}, async (app) => {
  const dir = path.join(app.home, 'out');
  fs.mkdirSync(dir);
  const long = path.join(dir, `${'a-very-long-file-name-'.repeat(6)}report.md`);
  fs.writeFileSync(long, 'x');
  await app.say(['@fake task - A file with a long name', '@@fake result Done.', `@@fake file ${long}`].join('\n'));
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  await app.size(900);
  await app.click('#ins-tab-files');
  await app.until(`document.querySelectorAll('${ROWS}').length === 1`, 'the file in the tab');
  const m = await app.evaluate(`const ins = document.querySelector('#chat-ins'), row = document.querySelector('${ROWS}'), b = row.querySelector('.m b');
    return { scroll: ins.scrollWidth <= ins.clientWidth + 1, row: row.getBoundingClientRect().right <= ins.getBoundingClientRect().right + 1, tabs: [...document.querySelectorAll('#chat-ins .ins-tabs [role="tab"]')].every((t) => t.getBoundingClientRect().right <= ins.getBoundingClientRect().right + 1) };`);
  assert.deepEqual(m, { scroll: true, row: true, tabs: true });
});
