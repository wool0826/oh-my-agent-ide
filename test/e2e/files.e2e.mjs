// End-to-end flow for the right sidebar's Files tab (item 8 of T-0215, decision 321): every file the Workers reported
// on FILE: lines, newest first in a group a task that folds (T-0260), with a search, opening, and a dimmed row for a file that is gone. Run with
// `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { flow } from './harness.mjs';

const ROWS = '#chat-ins .frow';
const names = (app) => app.evaluate(`[...document.querySelectorAll('${ROWS} .m b')].map((b) => b.textContent)`);

flow('the Files tab lists the files Workers reported by task, folds and searches them, and opens one', {}, async (app) => {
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

  // Files is a button of its own on the rail (T-0229), named by its tip.
  assert.equal(await app.evaluate("document.querySelector('#ins-rail #ins-tab-files').dataset.tip"), 'Files');

  await app.click('#ins-tab-files');
  await app.until(`document.querySelectorAll('${ROWS}').length === 4`, 'four files in the tab');
  // Newest task first, a heading a task with its Worker, day, pill and count; the count on top is of every file.
  assert.deepEqual(await names(app), ['notes.md', 'tab-after.png', 'old-report.md', 'plan.md']);
  const heads = () => app.evaluate("[...document.querySelectorAll('#chat-ins .tg-h')].map((h) => [h.querySelector('b').textContent.replace(/^T-[0-9]+ /, ''), h.querySelector('.m small').textContent.replace(/^W-[0-9]+ /, 'W '), h.querySelector('.pill').textContent, h.querySelector('.n').textContent, h.getAttribute('aria-expanded')])");
  assert.deepEqual(await heads(), [['Polish the tab', 'W · Today', 'Done', '2', 'true'], ['Write the plan', 'W · Today', 'Done', '2', 'true']]);
  assert.equal(await app.evaluate("document.querySelector('#files-count').textContent"), '4');
  assert.equal(await app.evaluate("document.querySelector('#chat-ins .seg')"), null);
  assert.match(await app.evaluate(`document.querySelector('${ROWS} .m > span').textContent`), /^\d{1,2}:\d\d( [AP]M)?$/);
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

  // A heading folds its task's files and opens them again.
  await app.click('#chat-ins .tg-h');
  await app.until(`document.querySelectorAll('${ROWS}').length === 2`, 'the first task folded');
  assert.deepEqual((await heads()).map((h) => h[4]), ['false', 'true']);
  assert.deepEqual(await names(app), ['old-report.md', 'plan.md']);
  await app.click('#chat-ins .tg-h');
  await app.until(`document.querySelectorAll('${ROWS}').length === 4`, 'the first task open again');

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
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#ctxmenu .menu-item span')].map((s) => s.textContent)"), ['Open', 'Open in viewer', await app.evaluate("document.querySelector('#chat-ins .frow .f-act').getAttribute('aria-label')"), 'Copy path', 'Go to the result']);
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
  await app.until("!document.querySelector('#chat-ins').getAnimations().length", 'the drawer opened');
  const m = await app.evaluate(`const ins = document.querySelector('#chat-ins'), row = document.querySelector('${ROWS}'), b = row.querySelector('.m b');
    return { scroll: ins.scrollWidth <= ins.clientWidth + 1, row: row.getBoundingClientRect().right <= ins.getBoundingClientRect().right + 1, tabs: [...document.querySelectorAll('#ins-rail [role="tab"]')].every((t) => t.getBoundingClientRect().right <= innerWidth && t.getBoundingClientRect().left >= ins.getBoundingClientRect().right) };`);
  assert.deepEqual(m, { scroll: true, row: true, tabs: true });
});

flow('a file name in the Files tab is cut by the sidebar\'s width, in its middle, and keeps its extension', {}, async (app) => {
  const dir = path.join(app.home, 'out');
  fs.mkdirSync(dir);
  const name = 'KakaoTalk_20261126_attachment_button_wrap_v2.png';
  const file = path.join(dir, name);
  fs.writeFileSync(file, 'x');
  await app.say(['@fake task - A file with a long name', '@@fake result Done.', `@@fake file ${file}`].join('\n'));
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  await app.size(1600);
  await app.click('#ins-tab-files');
  await app.until(`document.querySelectorAll('${ROWS}').length === 1`, 'the file in the tab');
  const handle = async (code, vk) => { await app.evaluate("document.querySelector('#rz-ins').focus(); return 1;"); await app.key(code, code, vk); };
  const insW = "parseFloat(document.querySelector('#win').style.getPropertyValue('--inspector-w'))";
  // How much of the name shows, whether its start is cut, and whether its end and extension show whole.
  const look = () => app.evaluate(`const b = document.querySelector('${ROWS} .m b'), h = b.querySelector('.nh'), t = b.querySelector('.nt');
    return { text: b.textContent, tip: b.closest('.frow').dataset.tip.endsWith(b.textContent), shown: Math.round(h.clientWidth), cut: h.scrollWidth > h.clientWidth,
      end: t.textContent, endWhole: t.scrollWidth <= t.clientWidth && t.getBoundingClientRect().right <= b.getBoundingClientRect().right + 0.5 };`);
  await handle('Home', 36);
  await app.until(`${insW} === 320`, 'the narrowest sidebar');
  const narrow = await look();
  assert.deepEqual({ ...narrow, shown: 0 }, { text: name, tip: true, shown: 0, cut: true, end: 'rap_v2.png', endWhole: true });
  // A wider sidebar shows more of the same name, up to all of it.
  await handle('End', 35);
  await app.until(`${insW} > 640`, 'the widest sidebar');
  await app.until(`const h = document.querySelector('${ROWS} .nh'); return h.scrollWidth <= h.clientWidth;`, 'the whole name in the wide sidebar');
  const wide = await look();
  assert.ok(wide.shown > narrow.shown + 100, `the name shows ${narrow.shown}px narrow and ${wide.shown}px wide`);
  assert.deepEqual([wide.cut, wide.endWhole], [false, true]);
});
