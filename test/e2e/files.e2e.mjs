// End-to-end flow for the right sidebar's Files tab (item 8 of T-0215, decision 321): every file the Workers reported
// on FILE: lines, by the day each was made (T-0563) and in a group a task, newest first, as tiles with a preview (T-0300),
// with a search, opening, and a dimmed tile for a file that is gone. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { flow, waitFor } from './harness.mjs';
import { decode } from './png.mjs';

const ROWS = '#chat-ins .ftile';
/** Each day's heading: its name, its count, and whether it is open. */
const days = (app) => app.evaluate(`return ${DAYS};`);
const DAYS = "[...document.querySelectorAll('#chat-ins .fday-b')].map((b) => [b.querySelector('b').textContent, b.querySelector('small').textContent, b.getAttribute('aria-expanded') === 'true' ? 'open' : 'folded'].join(' '))";
const names = (app) => app.evaluate(`[...document.querySelectorAll('${ROWS} .tn b')].map((b) => b.textContent)`);

const manyName = (i) => `f${String(i).padStart(2, '0')}.png`;
/** Twelve pictures of one task, and so many older files that reading when each was made takes a while. */
function manyFiles(home) {
  const at = (min) => new Date(Date.now() - min * 60_000).toISOString();
  const task = (n, files, min) => ({ id: `T-${String(n).padStart(4, '0')}`, title: `Work ${n}`, prompt: 'Do it.', kind: 'code', repo: null, workerId: null, status: 'done', steps: [], branch: null, prUrl: null, prState: null, summary: 'Done.', files, createdAt: at(min), startedAt: at(min), updatedAt: at(min), finishedAt: at(min), reviewSyncedAt: null, seenComments: [], ciNotifiedSha: null });
  const old = Array.from({ length: 300 }, (_, i) => task(i + 1, Array.from({ length: 8 }, (_x, j) => path.join(home, 'gone', `${i}-${j}.md`)), 5000 + i * 60));
  return JSON.stringify({ version: 1, counters: { task: 400, worker: 0 }, tasks: [...old, task(400, Array.from({ length: 12 }, (_, i) => path.join(home, 'out', manyName(i))), 1)], chat: [], workers: [] });
}

flow('the Files tab lists the files Workers reported in a group a task, searches them, and opens one', {}, async (app) => {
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
  // Newest file first, by when each was made (T-0563), a heading a task with no switch of groupings (T-0285). The gone
  // file has no such time: it counts from its task's finish, after every file here was made.
  const order = ['old-report.md', 'plan.md', 'tab-after.png', 'notes.md'];
  await app.until(`[...document.querySelectorAll('${ROWS} .tn b')].map((b) => b.textContent).join() === '${order.join()}'`, 'the files by their creation times');
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#chat-ins .sect .ins-h b')].map((b) => b.textContent.replace(/^T-[0-9]+ /, ''))"), ['Write the plan', 'Polish the tab']);
  assert.deepEqual(await days(app), ['Today 4 open']);
  assert.equal(await app.evaluate("document.querySelector('#chat-ins .seg')"), null);
  assert.match(await app.evaluate(`document.querySelector('${ROWS} .tn > span').textContent`), /^W-\d+ · \S/);
  // The file that is not on disk is dimmed, says so and does not open.
  await app.until(`document.querySelector('${ROWS}.gone')?.dataset.path.endsWith('old-report.md')`, 'the missing file dimmed');
  assert.equal(await app.evaluate(`document.querySelector('${ROWS}.gone .pill').textContent`), 'Missing');
  assert.equal(await app.evaluate(`document.querySelector('${ROWS}.gone').hasAttribute('data-action')`), false);

  // A Markdown report opens in the sidebar's viewer (T-0502), its back button goes to the list; an image opens in the
  // image viewer.
  await app.click(`${ROWS}[data-path$="plan.md"]`);
  await app.until("document.querySelector('#chat-ins .fv .fv-md')?.textContent === 'plan'", 'the plan in the viewer');
  await app.click('#chat-ins .fv [data-fv="back"]');
  await app.until(`document.querySelectorAll('${ROWS}').length === 4`, 'the list again');
  await app.click(`${ROWS}[data-path$="tab-after.png"]`);
  await app.until("!!document.querySelector('#dlg:not([hidden]) .shot-view')", 'the image in the viewer');
  await app.key('Escape', 'Escape', 27);
  await app.until("document.querySelector('#dlg').hidden", 'the viewer closed');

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
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#ctxmenu .menu-item span')].map((s) => s.textContent)"), ['Open', await app.evaluate("document.querySelector('#chat-ins .ftile .f-act[data-action=reveal]').getAttribute('aria-label')"), 'Copy path', 'Go to the result']);
  const taskId = await app.evaluate(`document.querySelector('${ROWS}[data-path$="notes.md"]').dataset.task`);
  await app.click('#ctxmenu [data-action="file-result"]');
  await app.until(`const th = document.querySelector('#chat-thread'), c = th.querySelector('.attach[data-task="${taskId}"]'); if (!c) return false; const a = c.getBoundingClientRect(), b = th.getBoundingClientRect(); return a.bottom > b.top && a.top < b.bottom;`, 'the task result in view in the chat');
});

// The days of the list (T-0563). Made at launch (a getter), not at load. The files of the older tasks are not on disk, so
// they count from their task's finish; the one that is was made now, by a task that finished three days ago.
const noon = (back) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back, 12).toISOString(); };
const made = path.join(os.tmpdir(), `oma-e2e-made-now-${process.pid}.md`);
const gonePaths = (id, n) => Array.from({ length: n }, (_, i) => path.join(os.tmpdir(), 'oma-e2e-gone', id, `${id}-${String(i).padStart(2, '0')}.md`));
const daysState = () => {
  fs.writeFileSync(made, '# made now');
  const done = (id, title, back, files) => ({ id, title, prompt: `Do ${id}.`, kind: 'code', repo: 'demo', workerId: 'W-01', status: 'done', branch: null, prUrl: null, prState: null, summary: 'Did it.', files, createdAt: noon(back + 1), updatedAt: noon(back), finishedAt: noon(back), reviewSyncedAt: null, seenCommentIds: [], afterTaskId: null });
  return JSON.stringify({
    version: 1, counters: { task: 3, worker: 1 },
    workers: [{ id: 'W-01', title: 'Many files', model: 'opus', accountId: null, sessionId: null, cwd: os.tmpdir(), repo: 'demo', status: 'idle', statusText: '', contextTokens: 0, taskIds: ['T-0001', 'T-0002', 'T-0003'], createdAt: noon(9), lastActiveAt: noon(1), knowledge: '' }],
    tasks: [done('T-0001', 'Many files', 5, gonePaths('many', 70)), done('T-0002', 'Two days', 3, [...gonePaths('older', 2), made]), done('T-0003', 'Last night', 1, gonePaths('late', 1))],
    chat: [],
  });
};

flow('the Files tab has a heading a day, older days folded: each opens with its own page, by the keyboard too, and stays so; a search shows the matches in all (T-0563)', { repos: ['demo'], files: { get 'data/state.json'() { return daysState(); } } }, async (app) => {
  const date = (back) => app.evaluate(`const d = new Date(${JSON.stringify(noon(back))}); return d.toLocaleDateString('en', { month: 'short', day: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });`);
  const [d3, d5] = [await date(3), await date(5)];
  const daysAre = (list, what) => app.until(`${DAYS}.join('|') === '${list.join('|')}'`, what, undefined, DAYS);
  const tiles = (n, what) => app.until(`document.querySelectorAll('${ROWS}').length === ${n}`, what);
  await app.size(1440, 900);
  await app.click('#ins-tab-files');
  // The counts are of the whole day, though nothing of a folded one is loaded, and the open days are not cut short by it.
  await daysAre(['Today 1 open', 'Yesterday 1 open', `${d3} 2 folded`, `${d5} 70 folded`], 'four days, two of them folded');
  await tiles(2, 'the files of the open days');
  assert.equal(await app.evaluate("!!document.querySelector('#chat-ins .fdl ~ [data-action=\"page-more\"], #chat-ins .fday-in [data-action=\"page-more\"]')"), false);

  // A task with files of two days is under both, with that day's files.
  const day = (i) => `#chat-ins .fdays:nth-child(${i})`;
  await app.click(`${day(3)} .fday-b`);
  await daysAre(['Today 1 open', 'Yesterday 1 open', `${d3} 2 open`, `${d5} 70 folded`], 'the third day open');
  assert.deepEqual(await app.evaluate(`return ['${day(1)}', '${day(3)}'].map((d) => [document.querySelector(d + ' .fg-id').textContent, document.querySelectorAll(d + ' .ftile').length]);`), [['T-0002', 1], ['T-0002', 2]]);

  // By the keyboard: the heading keeps the focus, and the day has a page of its own.
  await app.evaluate(`document.querySelector('${day(4)} .fday-b').focus(); return 1;`);
  await app.key('Space', ' ', 32);
  await daysAre(['Today 1 open', 'Yesterday 1 open', `${d3} 2 open`, `${d5} 70 open`], 'the last day open');
  await app.until(`document.querySelectorAll('${day(4)} .ftile').length === 60 && document.activeElement === document.querySelector('${day(4)} .fday-b')`, 'its first page, the focus on its heading');
  await app.click(`${day(4)} [data-action="page-more"]`);
  await app.until(`document.querySelectorAll('${day(4)} .ftile').length === 70 && !document.querySelector('${day(4)} [data-action="page-more"]')`, 'the rest of the day');

  // Its heading stays at the top of the list while its files scroll, and is what a press there meets.
  const top = `(() => { const box = document.querySelector('#chat-ins > .ins-body'), b = document.querySelector('${day(4)} .fday-b').getBoundingClientRect(); return b.top - box.getBoundingClientRect().top; })()`;
  await app.evaluate("const box = document.querySelector('#chat-ins > .ins-body'); box.scrollTop = box.scrollHeight; return 1;");
  await app.until(`const at = ${top}; return at >= 0 && at < 20;`, 'the heading at the top', undefined, `return ${top}`);
  assert.equal(await app.evaluate(`const r = document.querySelector('${day(4)} .fday-b').getBoundingClientRect(); return !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2).closest('${day(4)} .fday-b');`), true);

  // Another panel and a change of state later, the days are as they were left.
  await app.click('#ins-tab-memo');
  await app.until("!!document.querySelector('#memo-new')", 'the memos');
  await app.evaluate("return window.ide.call('memo:add', 'A redraw').then(() => 1);");
  await app.click('#ins-tab-files');
  await daysAre(['Today 1 open', 'Yesterday 1 open', `${d3} 2 open`, `${d5} 70 open`], 'the days as they were left');
  // Folded from far down in it, the heading is on screen.
  await app.evaluate("const box = document.querySelector('#chat-ins > .ins-body'); box.scrollTop = box.scrollHeight; return 1;");
  await app.evaluate(`document.querySelector('${day(4)} .fday-b').focus({ preventScroll: true }); return 1;`);
  // Enter presses a button by the text it types.
  for (const type of ['keyDown', 'keyUp']) await app.cdp('Input.dispatchKeyEvent', { type, code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
  await daysAre(['Today 1 open', 'Yesterday 1 open', `${d3} 2 open`, `${d5} 70 folded`], 'the last day folded again');
  assert.ok(await app.evaluate(`const r = document.querySelector('${day(4)} .fday-b').getBoundingClientRect(), box = document.querySelector('#chat-ins > .ins-body').getBoundingClientRect(); return r.top >= box.top && r.bottom <= box.bottom && document.activeElement === document.querySelector('${day(4)} .fday-b');`));

  // A match in a folded day shows, with its day's count of matches; the days are as they were once the search is empty.
  const search = (text) => app.evaluate(`const q = document.querySelector('#files-q'); q.value = ${JSON.stringify(text)}; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  await search('many-07');
  await daysAre([`${d5} 1 open`], 'the day of the match');
  assert.deepEqual(await names(app), ['many-07.md']);
  await search('oma-e2e');
  await daysAre(['Today 1 open', 'Yesterday 1 open', `${d3} 2 open`, `${d5} 70 open`], 'every day with a match');
  await tiles(60, 'one page over all the matches');
  await app.click(`${day(1)} .fday-b`);
  await daysAre(['Today 1 folded', 'Yesterday 1 open', `${d3} 2 open`, `${d5} 70 open`], 'a day folded in the search');
  await tiles(60, 'the page filled from the other days');
  await app.click('#chat-ins .fdl ~ [data-action="page-more"]');
  await tiles(73, 'all the matches');
  await search('');
  await daysAre(['Today 1 open', 'Yesterday 1 open', `${d3} 2 open`, `${d5} 70 folded`], 'the days as before the search');
});

flow('the Files tab keeps the days the user folded or opened across a restart, and only those; a fold in a search is not kept (T-0581)', { own: true, repos: ['demo'], files: { get 'data/state.json'() { return daysState(); } } }, async (app) => {
  const date = (back) => app.evaluate(`const d = new Date(${JSON.stringify(noon(back))}); return d.toLocaleDateString('en', { month: 'short', day: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });`);
  const [d3, d5] = [await date(3), await date(5)];
  const daysAre = (list, what) => app.until(`${DAYS}.join('|') === '${list.join('|')}'`, what, undefined, DAYS);
  const day = (i) => `#chat-ins .fdays:nth-child(${i})`;
  const stored = () => app.evaluate("return localStorage.getItem('oma.fileDays');");
  const key = (back) => { const d = new Date(noon(back)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  await app.size(1440, 900);
  await app.click('#ins-tab-files');
  await daysAre(['Today 1 open', 'Yesterday 1 open', `${d3} 2 folded`, `${d5} 70 folded`], 'the days by the rule');
  assert.equal(await stored(), null, 'nothing is stored until a day is pressed');

  // An older day opened and today folded: only the two pressed are stored, not the days open by the rule.
  await app.click(`${day(3)} .fday-b`);
  await app.click(`${day(1)} .fday-b`);
  await daysAre(['Today 1 folded', 'Yesterday 1 open', `${d3} 2 open`, `${d5} 70 folded`], 'today folded, the third day open');
  const kept = { [key(3)]: true, [key(0)]: false };
  assert.deepEqual(JSON.parse(await stored()), kept);

  // A fold made in a search is of the search: it is not stored.
  const search = (text) => app.evaluate(`const q = document.querySelector('#files-q'); q.value = ${JSON.stringify(text)}; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  await search('oma-e2e');
  await daysAre(['Today 1 open', 'Yesterday 1 open', `${d3} 2 open`, `${d5} 70 open`], 'every day with a match');
  await app.click(`${day(2)} .fday-b`);
  await daysAre(['Today 1 open', 'Yesterday 1 folded', `${d3} 2 open`, `${d5} 70 open`], 'a day folded in the search');
  await search('');
  await daysAre(['Today 1 folded', 'Yesterday 1 open', `${d3} 2 open`, `${d5} 70 folded`], 'the days as before the search');
  assert.deepEqual(JSON.parse(await stored()), kept);

  // After a restart the pressed days are as they were left, the others by the rule. The window writes its storage a
  // moment after the press and the flow ends the app at once, so wait for it on disk.
  const onDisk = (value) => { const d = path.join(app.dir, 'data', 'Local Storage', 'leveldb'); return fs.existsSync(d) && fs.readdirSync(d).some((n) => n.endsWith('.log') && fs.readFileSync(path.join(d, n), 'latin1').replaceAll(String.fromCharCode(0), '').includes(value)); };
  await waitFor(() => onDisk(JSON.stringify(kept)), 'the pressed days were never saved');
  await app.restart();
  await app.size(1440, 900);
  await app.click('#ins-tab-files');
  await daysAre(['Today 1 folded', 'Yesterday 1 open', `${d3} 2 open`, `${d5} 70 folded`], 'the days kept across the restart');

  // A stored value that cannot be read: the rule again.
  await app.evaluate("localStorage.setItem('oma.fileDays', '{broken'); return 1;");
  await waitFor(() => onDisk('{broken'), 'the broken value was never saved');
  await app.restart();
  await app.size(1440, 900);
  await app.click('#ins-tab-files');
  await daysAre(['Today 1 open', 'Yesterday 1 open', `${d3} 2 folded`, `${d5} 70 folded`], 'the rule, for a broken value');
});

flow('the viewer keeps a width of its own, so a task opened after it has the panel width (T-0504)', {}, async (app) => {
  const plan = path.join(app.home, 'plan.md');
  fs.writeFileSync(plan, '# plan');
  await app.size(1920, 900);
  await app.say(['@fake task - Write the plan', '@@fake result Wrote it.', `@@fake file ${plan}`].join('\n'));
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  const insW = "parseFloat(document.querySelector('#win').style.getPropertyValue('--inspector-w'))";
  await app.click('#ins-tab-files');
  await app.until(`!!document.querySelector('${ROWS}[data-path$="plan.md"]')`, 'the report on its tile');
  await app.click(`${ROWS}[data-path$="plan.md"]`);
  await app.until(`!!document.querySelector('#chat-ins .fv .fv-md') && ${insW} === 560`, 'the viewer at its width');
  // No maximum of its own (T-0563): it goes as wide as the window lets it beside a 480 px main area.
  await app.drag('#rz-ins', -900, { ready: `${insW} === 1100` });
  await app.until("document.querySelector('main[data-view=\"chat\"]').getBoundingClientRect().width === 480", 'the main area at its narrowest');
  await app.click('#chat-ins .fv [data-fv="back"]');
  await app.until(`!document.querySelector('#chat-ins .fv') && ${insW} === 344`, 'the list at the panel width');
  await app.key('Digit6', '6', 54, process.platform === 'darwin' ? 4 : 2);
  await app.click('#board-main [data-action="open-worker"]');
  await app.until(`!document.querySelector('main[data-view="worker"]').hidden && ${insW} === 344`, 'the task with the panel width');
});

flow('the viewer header opens its Outline and More menus by the mouse and Enter, and keeps the file name readable (T-0630)', {}, async (app) => {
  const names = ['분기별-매출-보고서.md', 'plan.md', 'notes.md'];
  const files = names.map((n) => {
    const f = path.join(app.home, n);
    fs.writeFileSync(f, `# Sales\n\n${'text\n\n'.repeat(80)}## By region\n\ntext\n\n## Next quarter\n\ntext\n`);
    return f;
  });
  // No glide of the sidebar to the viewer's width: it stands still in a hidden window until a frame is drawn.
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await app.size(1320, 860);
  await app.say(['@fake task - Reports', '@@fake result Done.', ...files.map((f) => `@@fake file ${f}`)].join('\n'));
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  await app.click('#ins-tab-files');
  await app.until(`document.querySelectorAll('${ROWS}').length === 3`, 'the reports on their tiles');
  await app.click(`${ROWS}[data-path$="${names[0]}"]`);
  await app.until("!!document.querySelector('#chat-ins .fv .fv-md h2')", 'the report in the viewer');
  await app.until("document.querySelector('#chat-ins').getBoundingClientRect().right < innerWidth", 'the sidebar at its place');

  const shown = "!document.querySelector('#ctxmenu').hidden", closed = "document.querySelector('#ctxmenu').hidden";
  const items = () => app.evaluate("return [...document.querySelectorAll('#ctxmenu .menu-item')].map((b) => b.textContent);");
  const enter = async (sel) => {
    await app.evaluate(`document.querySelector('${sel}').focus(); return 1;`);
    await app.cdp('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await app.cdp('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13 });
  };
  const toc = '#chat-ins .fv-hd [data-fv="toc"]', more = '#chat-ins .fv-hd [data-action="fv-more"]';
  for (const [sel, what, first, count] of [[toc, 'Outline', 'Sales', 3], [more, 'More', 'Zoom in', 6]]) {
    await app.press(sel);
    await app.until(shown, `the ${what} menu by the mouse`);
    const rows = await items();
    assert.deepEqual([rows[0], rows.length], [first, count], `the ${what} menu's rows`);
    await app.press(sel);
    await app.until(closed, `the ${what} menu closed by its button`);
    await enter(sel);
    await app.until(shown, `the ${what} menu by Enter`);
    await app.key('Escape', 'Escape', 27);
    await app.until(`${closed} && document.activeElement === document.querySelector('${sel}')`, `the ${what} menu closed by Escape, the focus on its button`);
  }
  // One menu gives way to the other, and a press elsewhere closes it.
  await app.press(toc);
  await app.until(`${shown} && document.querySelector('#ctxmenu').dataset.for === 'fv-toc'`, 'the Outline menu');
  await app.press(more);
  await app.until(`${shown} && document.querySelector('#ctxmenu').dataset.for === 'fv-more'`, 'the More menu in its place');
  await app.press('#chat-ins .fv-t');
  await app.until(closed, 'the menu closed by a press outside it');
  // What the rows do: a heading is gone to, the zoom changes.
  await app.press(toc);
  await app.until(shown, 'the Outline menu again');
  await app.press('#ctxmenu .menu-item:last-child');
  await app.until(`${closed} && document.querySelector('#chat-ins .fv-main').scrollTop > 0`, 'the heading gone to');
  await app.press(more);
  await app.until(shown, 'the More menu again');
  await app.press('#ctxmenu [data-fv="zoom"][data-d="1"]');
  await app.until(`${closed} && document.querySelector('#chat-ins .fv-pct').textContent !== '100%'`, 'the file zoomed');

  // The name keeps its room among three files' buttons, and the header its buttons on one line.
  const head = () => app.evaluate(`const h = document.querySelector('#chat-ins .fv-hd'), n = h.querySelector('.nm'); return { fv: h.clientWidth, name: n.clientWidth, whole: [...n.children].reduce((w, c) => w + c.scrollWidth, 0), over: h.scrollWidth - h.clientWidth, cut: n.scrollWidth - n.clientWidth };`);
  for (const [w, least] of [[1440, 1], [1320, 1], [1200, 0.9], [1100, 0.6]]) {
    await app.size(w, 900);
    let o = null;
    await waitFor(async () => { o = await head(); return o.name >= Math.floor(o.whole * least) && o.over <= 0 && o.cut <= 0; }, `the name at ${w}`)
      .catch(() => assert.fail(`the name at ${w}: ${JSON.stringify(o)}`));
  }

  // Wide, the outline is a column: its button opens no menu, and closes one that is open.
  await app.size(1920, 900);
  await app.drag('#rz-ins', -400, { ready: "document.querySelector('#chat-ins .fv').clientWidth >= 760" });
  await app.press(more);
  await app.until(shown, 'the More menu in a wide viewer');
  const column = await app.evaluate("return document.querySelector('#chat-ins .fv-main').classList.contains('toc');");
  await app.press(toc);
  await app.until(`${closed} && document.querySelector('#chat-ins .fv-main').classList.contains('toc') !== ${column}`, 'the column switched and the menu closed');
});

flow('the mouse Back button closes the viewer to the list as its back button does, also over an HTML page (T-0517)', {}, async (app) => {
  const files = Array.from({ length: 24 }, (_, i) => {
    const f = path.join(app.home, `r${String(i).padStart(2, '0')}.${i === 0 ? 'html' : 'md'}`);
    fs.writeFileSync(f, i === 0 ? '<!doctype html><body style="height:2000px"><p>page</p><script>parent.postMessage({ ready: 1 }, "*")</script>' : `# report ${i}`);
    return f;
  });
  await app.say(['@fake task - Reports', '@@fake result Done.', ...files.map((f) => `@@fake file ${f}`)].join('\n'));
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  // Another screen first, so a Back that stepped the screen history would show.
  const view = "document.querySelector('main:not([hidden])')?.dataset.view";
  const before = await app.evaluate(`return ${view}`);
  await app.key('Digit6', '6', 54, process.platform === 'darwin' ? 4 : 2);
  await app.until(`return ${view} !== '${before}'`, 'another screen');
  const first = await app.evaluate(`return ${view}`);
  await app.key('Digit1', '1', 49, process.platform === 'darwin' ? 4 : 2);
  await app.until(`return ${view} === '${before}'`, 'the first screen again');
  await app.click('#ins-tab-files');
  await app.until(`document.querySelectorAll('${ROWS}').length === 24`, 'the reports on their tiles');
  const scroller = `(() => { for (let e = document.querySelector('${ROWS}'); e; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 4 && getComputedStyle(e).overflowY !== 'visible') return e; })()`;
  const scrollTop = () => app.evaluate(`return ${scroller}.scrollTop`);
  const open = async (name, ready) => {
    await app.evaluate(`const s = ${scroller}; s.scrollTop = s.scrollHeight; return 1;`);
    await app.until(`return ${scroller}.scrollTop > 0`, 'the list scrolled');
    await app.evaluate('window.__ready = false; return 1;');
    await app.click(`${ROWS}[data-path$="${name}"]`);
    await app.until(ready, `${name} in the viewer`);
  };
  const back = async (sel) => {
    const at = await app.evaluate(`const r = document.querySelector('${sel}').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + Math.min(r.height / 2, 60)) };`);
    await app.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
    await app.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...at, button: 'back', buttons: 8, clickCount: 1 });
    await app.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at, button: 'back', buttons: 0, clickCount: 1 });
  };
  const listAgain = async (what) => {
    await app.until(`!document.querySelector('#chat-ins .fv') && document.querySelectorAll('${ROWS}').length === 24`, `the list again after Back ${what}`);
    assert.equal(await app.evaluate(`return ${view}`), before, `Back ${what} stays on the screen`);
  };
  await app.evaluate("addEventListener('message', (e) => { if (e.data?.ready) window.__ready = true; }); return 1;");
  const md = "document.querySelector('#chat-ins .fv .fv-md')?.textContent.includes('report 1')";
  const html = "!!document.querySelector('#chat-ins .fv .fv-page') && window.__ready";

  // The viewer's own back button, for the list it leaves.
  await open('r01.md', md);
  await app.click('#chat-ins .fv [data-fv="back"]');
  await app.until(`!document.querySelector('#chat-ins .fv') && document.querySelectorAll('${ROWS}').length === 24`, 'the list after the back button');
  const byButton = await scrollTop();

  // Markdown: Back over the text.
  await open('r01.md', md);
  await back('#chat-ins .fv .fv-md');
  await listAgain('over Markdown');
  assert.equal(await scrollTop(), byButton, 'the list as the back button leaves it');

  // HTML: Back over the page's own frame, which the window gets only from the page.
  await open('r00.html', html);
  await back('#chat-ins .fv .fv-page');
  await listAgain('over an HTML page');
  assert.equal(await scrollTop(), byButton, 'the list as the back button leaves it');

  // A viewer in a closed sidebar is not on screen: Back steps the screen history as before, and the viewer stays.
  await open('r01.md', md);
  await app.click('#rail-toggle');
  await app.until("document.querySelector('#win').classList.contains('ins-min')", 'the sidebar closed');
  await back('main:not([hidden])');
  await app.until(`return ${view} === '${first}'`, 'the screen before');
  assert.equal(await app.evaluate("return !!document.querySelector('#chat-ins .fv .fv-md')"), true, 'the viewer kept');
});

flow('a double press on the Files button shows the list from an open file and keeps the panel open; a single press as before (T-0874)', {}, async (app) => {
  const files = Array.from({ length: 24 }, (_, i) => {
    const f = path.join(app.home, `r${String(i).padStart(2, '0')}.md`);
    fs.writeFileSync(f, `# report ${i}`);
    return f;
  });
  await app.say(['@fake task - Reports', '@@fake result Done.', ...files.map((f) => `@@fake file ${f}`)].join('\n'));
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  await app.size(1440, 900);
  const MIN = "document.querySelector('#win').classList.contains('ins-min')";
  const LIST = `!document.querySelector('#chat-ins .fv') && document.querySelectorAll('${ROWS}').length > 0`;
  const FILE = "!!document.querySelector('#chat-ins .fv .fv-md')";
  const FOCUS = "document.activeElement?.id === 'ins-tab-files'";
  const TOP = "document.querySelector('#chat-ins .ins-body').scrollTop";
  const apart = async () => { const at = await app.evaluate('return performance.now();'); await app.until(`performance.now() > ${at + 600}`, 'the time of a double press over'); };
  // Every time the panel is put away is counted, so a flash shows.
  await app.evaluate(`window.__closed = 0; let was = ${MIN}; new MutationObserver(() => { const now = ${MIN}; if (now && !was) window.__closed++; was = now; }).observe(document.querySelector('#win'), { attributes: true, attributeFilter: ['class'] }); return 1;`);
  const closed = () => app.evaluate('return window.__closed;');
  const twice = async () => {
    await apart();
    const at = await app.evaluate("const r = document.querySelector('#ins-tab-files').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };");
    await app.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
    // Sent together, as the two presses of a hand come faster than a slow machine answers each.
    await Promise.all([1, 2].flatMap((clickCount) => ['mousePressed', 'mouseReleased'].map((type) => app.cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount }))));
  };
  const openFile = async () => {
    await app.evaluate("const b = document.querySelector('#chat-ins .ins-body'); b.scrollTop = b.scrollHeight; return 1;");
    await app.click(`${ROWS}[data-path$="r01.md"]`);
    await app.until(FILE, 'the report in the viewer');
  };
  const stays = async (what) => {
    await apart();
    assert.equal(await app.evaluate(`return ${LIST} && !${MIN} && ${TOP} === 0;`), true, `the top of the list, open, ${what}`);
  };

  // From another item: the panel opens on the list.
  await twice();
  await app.until(`${LIST} && !${MIN}`, 'the list');
  await stays('from the inbox');

  // A search the user typed stays.
  await app.evaluate("const q = document.querySelector('#files-q'); q.value = 'r0'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  await app.until(`document.querySelectorAll('${ROWS}').length === 10`, 'the matches');
  await openFile();
  await twice();
  await app.until(LIST, 'the list from an open file');
  await stays('from an open file');
  assert.equal(await app.evaluate("return document.querySelector('#files-q').value;"), 'r0', 'the search kept');
  assert.equal(await app.evaluate(`return ${FOCUS};`), true, 'the focus on the button');

  // On the list already, scrolled down: it stays open and goes to its top.
  await app.evaluate("const q = document.querySelector('#files-q'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  await app.until(`document.querySelectorAll('${ROWS}').length === 24`, 'all the files again');
  const down = () => app.evaluate(`const b = document.querySelector('#chat-ins .ins-body'); b.scrollTop = b.scrollHeight; return b.scrollTop > 0;`);
  assert.equal(await down(), true, 'the list scrolled');
  await twice();
  await stays('from the list');

  // The second press goes down while the close waits and is let go after that: the close waits for it.
  assert.equal(await down(), true, 'the list scrolled again');
  await app.evaluate(`const b = document.querySelector('#ins-tab-files'); b.click();
    document.querySelector('#ins-tab-files').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    const at = performance.now(); const wait = () => { if (performance.now() - at < 260) setTimeout(wait, 20); else document.querySelector('#ins-tab-files').click(); }; wait(); return 1;`);
  await app.until(`${TOP} === 0`, 'the top of the list');
  await stays('after a second press let go late');
  assert.equal(await closed(), 0, 'never put away on the way');

  // Enter, then Space, twice on the focused button.
  for (const [code, key, vk] of [['Enter', 'Enter', 13], ['Space', ' ', 32]]) {
    await openFile();
    await apart();
    await app.evaluate("document.querySelector('#ins-tab-files').focus(); return 1;");
    const text = code === 'Enter' ? '\r' : ' ';
    await Promise.all([1, 2].flatMap(() => ['keyDown', 'keyUp'].map((type) => app.cdp('Input.dispatchKeyEvent', { type, code, key, windowsVirtualKeyCode: vk, ...(type === 'keyDown' ? { text } : {}) }))));
    await app.until(LIST, `the list after ${code} twice`);
    await stays(`after ${code} twice`);
    assert.equal(await app.evaluate(`return ${FOCUS};`), true, 'the focus on the button');
  }
  assert.equal(await closed(), 0, 'never put away by the keyboard either');

  // One press: the panel goes away with the file open, and the next one shows that file again.
  await openFile();
  await apart();
  await app.click('#ins-tab-files');
  await app.until(MIN, 'the panel put away by one press');
  await apart();
  await app.click('#ins-tab-files');
  await app.until(`!${MIN} && ${FILE}`, 'the file as it was left');

  // Slower than the close waits, still a double press: it ends open on the list.
  await apart();
  await app.evaluate(`const press = () => document.querySelector('#ins-tab-files').click(); const win = document.querySelector('#win');
    new MutationObserver((_, o) => { if (${MIN}) { o.disconnect(); press(); } }).observe(win, { attributes: true, attributeFilter: ['class'] }); press(); return 1;`);
  await app.until(`${LIST} && !${MIN}`, 'the list after a slow double press');
  await stays('after a slow double press');

  // The drawer of a narrow window.
  await app.size(900);
  await app.until(MIN, 'the drawer closed');
  await twice();
  await stays('in the drawer');
});

flow('the Files tab fits a narrow sidebar without a sideways scroll',{}, async (app) => {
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
  const m = await app.evaluate(`const ins = document.querySelector('#chat-ins'), row = document.querySelector('${ROWS}'), b = row.querySelector('.tn b');
    return { scroll: ins.scrollWidth <= ins.clientWidth + 1, row: row.getBoundingClientRect().right <= ins.getBoundingClientRect().right + 1, tabs: [...document.querySelectorAll('#ins-rail [role="tab"]')].every((t) => t.getBoundingClientRect().right <= innerWidth && t.getBoundingClientRect().left >= ins.getBoundingClientRect().right) };`);
  assert.deepEqual(m, { scroll: true, row: true, tabs: true });
});

flow('a file name on a Files tab tile is cut in its middle, keeps its extension, and is whole on the card', {}, async (app) => {
  const dir = path.join(app.home, 'out');
  fs.mkdirSync(dir);
  const name = 'KakaoTalk_20261126_attachment_button_wrap_v2.md';
  const file = path.join(dir, name);
  fs.writeFileSync(file, 'x');
  await app.say(['@fake task - A file with a long name', '@@fake result Done.', `@@fake file ${file}`].join('\n'));
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  await app.size(1600);
  await app.click('#ins-tab-files');
  await app.until(`document.querySelectorAll('${ROWS}').length === 1`, 'the file in the tab');
  await app.until("!document.querySelector('#chat-ins').getAnimations().length", 'the drawer opened');
  const look = await app.evaluate(`const b = document.querySelector('${ROWS} .tn b'), h = b.querySelector('.nh'), t = b.querySelector('.nt');
    return { text: b.textContent, card: b.closest('.ftile').dataset.tipCard.endsWith(b.textContent), cut: h.scrollWidth > h.clientWidth,
      end: t.textContent, endWhole: t.scrollWidth <= t.clientWidth && t.getBoundingClientRect().right <= b.getBoundingClientRect().right + 0.5 };`);
  assert.deepEqual(look, { text: name, card: true, cut: true, end: 'rap_v2.md', endWhole: true });
  // The card beside the sidebar says the whole name, the folder and the kind.
  await app.hover(`${ROWS} .tn`);
  await app.until("document.querySelector('#tip.card.on .pi')", 'the file\'s card');
  const card = await app.evaluate(`const tip = document.querySelector('#tip'), n = tip.querySelector('.pi .nm'), ins = document.querySelector('#chat-ins').getBoundingClientRect();
    return { name: n.textContent, whole: n.scrollWidth <= n.clientWidth + 1, folder: tip.querySelector('.pd').textContent.replace(/[\\\\/]$/, '').endsWith('out'), meta: tip.querySelector('.pmeta').textContent, beside: tip.getBoundingClientRect().right <= ins.left };`);
  assert.deepEqual(card, { name, whole: true, folder: true, meta: 'MD · 1 B', beside: true });
});

flow('the Files tab shows a preview a kind of file, made only for the tiles on screen, and moves by the arrows as a grid', {}, async (app) => {
  const dir = path.join(app.home, 'out');
  fs.mkdirSync(dir);
  const f = (n) => path.join(dir, n);
  fs.writeFileSync(f('shot.png'), Buffer.from((await app.capture()).result.data, 'base64'));
  fs.writeFileSync(f('notes.md'), '# Notes\n\n- first\n- second\n');
  fs.writeFileSync(f('runs.csv'), 'flow,fail\n"decision, tray",7\npalette,3\n');
  fs.writeFileSync(f('page.html'), '<!doctype html><title>t</title><body style="margin:0;background:#0a7"><h1 id="h">Hello</h1><script>document.getElementById("h").textContent = "Drawn"; parent.postMessage({ fv: document.getElementById("h").textContent, origin: String(origin) }, "*")</script><img src="https://example.invalid/x.png">');
  fs.writeFileSync(f('trace.zip'), Buffer.from([0x50, 0x4b, 3, 4, 0, 0]));
  fs.writeFileSync(f('data.bin.txt'), Buffer.from([0x50, 0x4b, 3, 4, 0, 0, 0, 0]));
  // Larger than a picture's limit: never opened.
  fs.writeFileSync(f('huge.png'), Buffer.alloc(21 * 1024 * 1024));
  const names = ['shot.png', 'notes.md', 'runs.csv', 'page.html', 'trace.zip', 'data.bin.txt', 'huge.png'];
  await app.say(['@fake task - Every kind of file', '@@fake result Done.', ...names.map((n) => `@@fake file ${f(n)}`)].join('\n'));
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  // Before the tab shows its tiles there is at most the chat card's own picture of the page (T-0689).
  const kept = () => { try { return fs.readdirSync(path.join(app.home, 'data', 'previews')).filter((n) => /^[0-9a-f]{40}\.png$/.test(n)).length; } catch { return 0; } };
  assert.ok(kept() <= 1, `${kept()} pictures before the tab opens`);
  await app.click('#ins-tab-files');
  await app.until(`document.querySelectorAll('${ROWS}').length === 7`, 'seven tiles');
  const tile = (n) => `${ROWS}[data-path$="${n}"]`;
  await app.until(`!document.querySelector('${ROWS} .pv.load')`, 'every preview in');
  // A picture and a page are small pictures kept on disk; text is its first lines; a table its rows.
  await app.until(`const i = document.querySelector('${tile('shot.png')} .pv.pic.image img'); return !!i && i.complete && i.naturalWidth > 0 && i.naturalWidth <= 320 && i.src.startsWith('oma-shot://thumb/');`, 'the picture made small');
  await app.until(`const i = document.querySelector('${tile('page.html')} .pv.pic.page img'); return !!i && i.complete && i.naturalWidth > 0 && i.src.startsWith('oma-shot://thumb/');`, 'the page drawn');
  assert.equal(await app.evaluate(`document.querySelector('${tile('notes.md')} .ftx').textContent`), '# Notes\n\n- first\n- second');
  assert.equal(await app.evaluate(`document.querySelector('${tile('notes.md')} .ftx b').textContent`), '# Notes');
  assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('${tile('runs.csv')} .mt tr')].map((r) => [...r.children].map((c) => c.tagName + ':' + c.textContent))`), [['TH:flow', 'TH:fail'], ['TD:decision, tray', 'TD:7'], ['TD:palette', 'TD:3']]);
  // No preview for the kind: its icon and extension. None for this file (not text, too large): the state, named.
  assert.equal(await app.evaluate(`document.querySelector('${tile('trace.zip')} .pv .ext').textContent`), 'ZIP');
  assert.equal(await app.evaluate(`document.querySelector('${tile('data.bin.txt')} .pv.na').getAttribute('aria-label')`), 'No preview');
  assert.equal(await app.evaluate(`document.querySelector('${tile('huge.png')} .pv.na').getAttribute('aria-label')`), 'No preview');
  // Two tiles' pictures, and the larger one of the page on the chat card.
  await waitFor(() => kept() === 3, 'three pictures kept');
  // The window gets a preview only of a file a task reported.
  fs.writeFileSync(path.join(app.home, 'secret.md'), 'not reported');
  assert.deepEqual(await app.evaluate(`return await window.ide.call('files:preview', ${JSON.stringify(path.join(app.home, 'secret.md'))});`), { state: 'none', size: null });

  // The card of a picture shows it larger, with its kind and size.
  await app.hover(`${tile('shot.png')} .tn`);
  await app.until("const i = document.querySelector('#tip.card.on .fpp.art img'); return !!i && i.complete && i.naturalWidth > 0;", 'the picture on the card');
  assert.match(await app.evaluate("document.querySelector('#tip .pmeta').textContent"), /^PNG · \d/);
  await app.hover({ x: 2, y: 2 });

  // The tiles are one Tab stop; the arrows move as the grid lies.
  const at = () => app.evaluate("document.activeElement?.dataset.path?.split(/[\\\\/]/).pop() ?? null");
  const boxes = await app.evaluate(`[...document.querySelectorAll('${ROWS}')].map((x) => ({ name: x.dataset.path.split(/[\\\\/]/).pop(), left: Math.round(x.getBoundingClientRect().left), top: Math.round(x.getBoundingClientRect().top) }))`);
  const cols = boxes.filter((b) => b.top === boxes[0].top).length;
  assert.ok(cols >= 2 && cols < 7, `the tiles lie in ${cols} columns`);
  await app.evaluate(`document.querySelector('${ROWS}').focus(); return 1;`);
  await app.key('ArrowRight', 'ArrowRight', 39);
  await app.until(`document.activeElement?.dataset.path?.endsWith(${JSON.stringify(boxes[1].name)})`, 'the next tile');
  await app.key('ArrowLeft', 'ArrowLeft', 37);
  await app.key('ArrowDown', 'ArrowDown', 40);
  await app.until(`document.activeElement?.dataset.path?.endsWith(${JSON.stringify(boxes[cols].name)})`, 'the tile below');
  assert.equal(await at(), boxes[cols].name);

  // An HTML report opens in the viewer as a sandboxed page that runs its own scripts in an opaque origin, under a
  // policy that fetches nothing (T-0502, T-0503).
  await app.evaluate("window.__fv = null; addEventListener('message', (e) => { if (e.data && e.data.fv) window.__fv = e.data; })");
  await app.click(tile('page.html'));
  await app.until("document.querySelector('#chat-ins .fv iframe.fv-page')?.getAttribute('sandbox') === 'allow-scripts'", 'the page in the viewer');
  await app.until("window.__fv?.fv === 'Drawn' && window.__fv.origin === 'null'", 'the page script run in an opaque origin');
  assert.match(await app.evaluate("document.querySelector('#chat-ins .fv-page').src"), /^oma-view:\/\/page\/[^?]*page\.html\?v=\d+$/);
});

flow('every tile on screen gets its preview when the list changes its order while they come (T-0878)', { files: { 'data/state.json': (home) => manyFiles(home) } }, async (app) => {
  // Newest first is the other way round than by name, which is the order until the creation times are read.
  const png = Buffer.from((await app.capture()).result.data, 'base64');
  for (let i = 11; i >= 0; i--) { fs.mkdirSync(path.join(app.home, 'out'), { recursive: true }); fs.writeFileSync(path.join(app.home, 'out', manyName(11 - i)), png); const at = Date.now(); await waitFor(() => Date.now() > at + 5, 'a later creation time'); }
  await app.click('#ins-tab-files');
  await app.until(`document.querySelectorAll('${ROWS}').length === 12`, 'the tiles');
  await app.until(`document.querySelector('${ROWS}').dataset.path.endsWith(${JSON.stringify(manyName(11))})`, 'the newest first');
  await app.until(`const box = document.querySelector('#chat-ins .ins-body').getBoundingClientRect(); return [...document.querySelectorAll('${ROWS}')].filter((x) => x.getBoundingClientRect().top < box.bottom).every((x) => x.querySelector('.pv.pic img')?.naturalWidth > 0);`, 'a picture on every tile on screen');
});

flow('tiles scrolled past before their turn are not made, and are when they are back; a turned photo stands upright (T-0878)', {}, async (app) => {
  const dir = path.join(app.home, 'out');
  fs.mkdirSync(dir);
  // Pages that take a while each, so most still wait when the list is scrolled.
  const names = Array.from({ length: 40 }, (_, i) => `p${String(i).padStart(2, '0')}.html`);
  for (const n of names) fs.writeFileSync(path.join(dir, n), '<!doctype html><body style="background:#0a7">');
  // A JPEG 60 wide and 30 high whose Exif says to turn it a quarter: 30 by 60 as seen.
  const jpeg = Buffer.from(await app.evaluate("const c = new OffscreenCanvas(60, 30); c.getContext('2d').fillRect(0, 0, 60, 30); const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg' })).arrayBuffer()); return btoa(String.fromCharCode(...b));"), 'base64');
  const exif = Buffer.from('ffe100224578696600004d4d002a000000080001011200030000000100060000000000000000'.slice(0, 72), 'hex');
  const turned = path.join(dir, 'turned.jpg');
  fs.writeFileSync(turned, Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]));
  await app.say(['@fake task - Many pages', '@@fake result Done.', ...[...names.map((n) => path.join(dir, n)), turned].map((p) => `@@fake file ${p}`)].join('\n'));
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  const url = await app.evaluate(`return (await window.ide.call('files:preview', ${JSON.stringify(turned)}, 'tile')).url;`);
  const png = fs.readFileSync(path.join(app.home, 'data', 'previews', url.split('/').pop()));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [30, 60]);

  await app.click('#ins-tab-files');
  await app.until(`document.querySelectorAll('${ROWS}').length === 41`, 'the tiles');
  await app.until(`!!document.querySelector('${ROWS} .pv.pic.page')`, 'the first pages');
  const to = (end) => app.evaluate(`const b = document.querySelector('#chat-ins .ins-body'); b.scrollTop = ${end ? 'b.scrollHeight' : '0'}; return 1;`);
  // The ones in view, by whether each has its picture; a picture of the window makes the frame that a hidden one skips.
  const drawn = `(() => { const b = document.querySelector('#chat-ins .ins-body').getBoundingClientRect(); return [...document.querySelectorAll('${ROWS}')].filter((x) => { const r = x.getBoundingClientRect(); return r.bottom > b.top && r.top < b.bottom; }).every((x) => x.querySelector('.pv.pic img')?.naturalWidth > 0); })()`;
  await to(true);
  await app.capture();
  await app.until(`return ${drawn};`, 'the last tiles drawn');
  const waiting = await app.evaluate(`document.querySelectorAll('${ROWS} .pv.load').length`);
  assert.ok(waiting > 0, 'the tiles in the middle are not made');
  await app.evaluate(`document.querySelector('${ROWS} .pv.load').scrollIntoView({ block: 'center' })`);
  await app.capture();
  await app.until(`return ${drawn};`, 'the tiles in the middle drawn once in view');
});

flow('an HTML page shows the image files it names beside it, by any path, and no image from outside its folders (T-0564)', {}, async (app) => {
  // Report/T-1/page.html with its pictures in T-1/img, Report/shots and one in the IDE home, outside Report.
  const top = path.join(app.home, 'Report'), dir = path.join(top, 'T-1'), img = path.join(dir, 'img'), shots = path.join(top, 'shots');
  for (const d of [img, shots]) fs.mkdirSync(d, { recursive: true });
  const kinds = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
  const made = await app.evaluate(`const out = {}; for (const [k, t] of Object.entries(${JSON.stringify(kinds)})) { const c = document.createElement('canvas'); c.width = 160; c.height = 90; const g = c.getContext('2d'); g.fillStyle = { png: '#3b82f6', jpg: '#f59e0b', webp: '#10b981' }[k]; g.fillRect(0, 0, 160, 90); out[k] = c.toDataURL(t).split(',')[1]; } return out;`);
  const put = (f, kind) => fs.writeFileSync(f, Buffer.from(made[kind], 'base64'));
  put(path.join(img, 'a.png'), 'png');
  put(path.join(img, 'b.jpg'), 'jpg');
  put(path.join(shots, 'c.webp'), 'webp');
  put(path.join(img, '화면 1.png'), 'png');
  put(path.join(img, 'a#1%.png'), 'jpg');
  put(path.join(img, 'abs.png'), 'webp');
  put(path.join(img, 'url.png'), 'png');
  put(path.join(img, 'bg.png'), 'jpg');
  put(path.join(img, 'x1.png'), 'png');
  put(path.join(app.home, 'outside.png'), 'png');
  fs.writeFileSync(path.join(img, 'g.gif'), Buffer.from('R0lGODlhAQABAIAAAAB/f////yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64'));
  fs.writeFileSync(path.join(img, 'v.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="#8b5cf6"/></svg>');
  fs.writeFileSync(path.join(img, 'notes.txt'), 'not a picture');
  const fileUrl = pathToFileURL(path.join(img, 'url.png')).href;
  const shown = {
    rel: 'img/a.png', dot: './img/b.jpg', up: '../shots/c.webp', korean: 'img/화면 1.png', escaped: 'img/a%231%25.png',
    abs: path.join(img, 'abs.png'), file: fileUrl, gif: 'img/g.gif', svg: 'img/v.svg',
  };
  const refused = { outside: '../../outside.png', text: 'img/notes.txt' };
  const fig = (k, src) => `<figure><img id="${k}" src="${src.replace(/"/g, '&quot;')}" width="160" height="90" alt=""><figcaption>${k}</figcaption></figure>`;
  const page = `<!doctype html><style>body{margin:12px;font:12px sans-serif;display:flex;flex-wrap:wrap;gap:8px}figure{margin:0}img,.bg{display:block;width:160px;height:90px;background:#eee}.bg{background:url('img/bg.png') center/cover}</style>
${Object.entries(shown).map(([k, s]) => fig(k, s)).join('')}<figure><img id="srcset" srcset="img/x1.png 1x, img/x1.png 2x" width="160" height="90" alt=""><figcaption>srcset</figcaption></figure>
<figure><picture><source srcset="img/b.jpg" type="image/jpeg"><img id="picture" src="img/none.png" width="160" height="90" alt=""></picture><figcaption>picture</figcaption></figure>
<figure><div class="bg"></div><figcaption>background</figcaption></figure>${Object.entries(refused).map(([k, s]) => fig(k, s)).join('')}
<script>addEventListener('load', () => { const s = {}; for (const i of document.images) s[i.id] = i.complete && i.naturalWidth > 0; const c = document.createElement('canvas'); const g = c.getContext('2d'); let read = true; try { g.drawImage(document.getElementById('rel'), 0, 0); g.getImageData(0, 0, 1, 1); } catch { read = false; } parent.postMessage({ imgs: s, read }, '*'); });</script>`;
  const file = path.join(dir, 'page.html');
  fs.writeFileSync(file, page);
  await app.size(1600);
  await app.say(['@fake task - Pictures', '@@fake result Done.', `@@fake file ${file}`].join('\n'));
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  await app.evaluate("window.__imgs = null; addEventListener('message', (e) => { if (e.data && e.data.imgs) window.__imgs = e.data; }); return 1;");
  await app.click('#ins-tab-files');
  await app.until(`document.querySelectorAll('${ROWS}').length === 1`, 'the page on its tile');
  await app.click(`${ROWS}[data-path$="page.html"]`);
  await app.until('!!window.__imgs', 'the page told which pictures loaded');
  const out = process.env.OMA_E2E_SHOTS;
  if (out) fs.writeFileSync(path.join(out, 'viewer-images.png'), Buffer.from((await app.capture()).result.data, 'base64'));
  const { imgs, read } = await app.evaluate('return window.__imgs');
  for (const k of [...Object.keys(shown), 'srcset', 'picture']) assert.equal(imgs[k], true, `${k} shows`);
  for (const k of Object.keys(refused)) assert.equal(imgs[k], false, `${k} is refused`);
  // The page's script cannot read a picture's pixels: it is another origin's.
  assert.equal(read, false);
});

flow('a zoomed HTML page is drawn at its own resolution and laid out again, so its text is as sharp as at 100% (T-0516)', {}, async (app) => {
  // Black text on white at a font size; the page tells its name, scale and size on every resize, and at its
  // first frame: its script can run before the frame has a size, and getting the first one is no resize. ref-N is the text
  // at N% of the size, to look at unzoomed.
  const page = (name, px) => `<!doctype html><title>t</title><body style="margin:8px;background:#fff;color:#000;font:700 ${px}px/1.3 sans-serif">${'<p style="margin:0">Sharp text Wg 0123</p>'.repeat(6)}
<script>const tell = () => parent.postMessage({ fvs: [${JSON.stringify(name)}, devicePixelRatio, innerWidth, innerHeight] }, "*"); addEventListener("resize", tell); tell(); requestAnimationFrame(tell);</script>`;
  const levels = [50, 80, 150];
  const files = [['sharp.html', 24], ...levels.map((z) => [`ref-${z}.html`, (24 * z) / 100])].map(([n, px]) => {
    const f = path.join(app.home, n);
    fs.writeFileSync(f, page(n, px));
    return f;
  });
  await app.size(1600);
  await app.say(['@fake task - Pages', '@@fake result Done.', ...files.map((f) => `@@fake file ${f}`)].join('\n'));
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  await app.evaluate("window.__fvs = null; addEventListener('message', (e) => { if (e.data && e.data.fvs) window.__fvs = e.data.fvs; })");
  // The page at the screen's own scale (0), as the frame's page is drawn; the test's page is otherwise set to 1.
  await app.cdp('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 0, mobile: false });
  await app.until('window.innerWidth === 1600', 'the page at 1600 wide');
  await app.click('#ins-tab-files');
  await app.until(`document.querySelectorAll('${ROWS}').length === 4`, 'the pages on their tiles');
  const out = process.env.OMA_E2E_SHOTS;
  const box = "document.querySelector('#chat-ins .fv-pagebox').clientWidth", boxH = "document.querySelector('#chat-ins .fv-pagebox').clientHeight";
  const pct = () => app.evaluate("return Number(document.querySelector('#chat-ins .fv-pct').textContent.replace('%', ''))");

  // Ink pixels that are solid: a scaled bitmap smears its strokes into greys, a page drawn at its zoom keeps them.
  const sharpness = async (shot) => {
    await app.until('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))))', 'a frame drawn');
    const r = await app.evaluate("const r = document.querySelector('#chat-ins .fv-page').getBoundingClientRect(); return { x: r.left, y: r.top, width: Math.min(r.width, 320), height: 90 };");
    const buf = Buffer.from((await app.capture({ clip: { ...r, scale: 1 } })).result.data, 'base64');
    if (out) fs.writeFileSync(path.join(out, shot), buf);
    const { px } = decode(buf);
    let ink = 0, solid = 0;
    for (let i = 0; i < px.length; i += 4) {
      const l = (px[i] + px[i + 1] + px[i + 2]) / 3;
      if (l < 200) { ink++; if (l < 60) solid++; }
    }
    return solid / ink;
  };
  const open = async (name, zoom) => {
    if (await app.evaluate("return !!document.querySelector('#chat-ins .fv')")) {
      await app.click('#chat-ins .fv [data-fv="back"]');
      await app.until(`document.querySelectorAll('${ROWS}').length === 4`, 'the list again');
    }
    await app.evaluate('window.__fvs = null; return 1;');
    await app.click(`${ROWS}[data-path$="${name}"]`);
    await app.until("!!document.querySelector('#chat-ins .fv .fv-page') && !!document.querySelector('#chat-ins .fv-pct')", `${name} in the viewer`);
    for (let now = await pct(), i = 0; now !== zoom && i < 12; now = await pct(), i++) {
      await app.click(`#chat-ins .fv [data-fv="zoom"][data-d="${zoom > now ? 1 : -1}"]`);
      await app.until(`document.querySelector('#chat-ins .fv-pct').textContent !== '${now}%'`, `zoomed from ${now}%`);
    }
    // The page takes the zoom as its scale and lays itself out at the panel's size over it.
    await app.until(`window.__fvs?.[0] === '${name}' && Math.abs(window.__fvs[2] - ${box} * 100 / ${zoom}) <= 2 && Math.abs(window.__fvs[3] - ${boxH} * 100 / ${zoom}) <= 2`, `${name} laid out at ${zoom}%`, 20_000, `JSON.stringify([window.__fvs, ${box}, ${boxH}])`);
    return app.evaluate('return window.__fvs[1]');
  };

  const scale = await open('ref-50.html', 100);
  for (const z of levels) {
    await open(`ref-${z}.html`, 100);
    const ref = await sharpness(`ref-${z}.png`);
    assert.ok(Math.abs((await open('sharp.html', z)) - (scale * z) / 100) < 0.01, `the page at ${z}% drawn at its scale`);
    const s = await sharpness(`zoom-${z}.png`);
    assert.ok(s >= ref * 0.9, `the text at ${z}% as sharp as its size at 100%: ${s.toFixed(3)} of ink solid against ${ref.toFixed(3)}`);
  }
});

flow('a large YAML file keeps a bounded number of elements, is left alone by board updates and still finds its text (T-0558)', {}, async (app) => {
  // About 0.9 MB in 30,000 short lines, put in the viewer in a few slices (all of it: the viewer reads up to 8 MB).
  const n = 30_000;
  const f = path.join(app.home, 'big.yaml');
  fs.writeFileSync(f, `${Array.from({ length: n - 1 }, (_, i) => `  key_${i}: "value ${i}" # note`).join('\n')}\nneedle: last`);
  await app.say(`@fake task - Big YAML\n@@fake result Done.\n@@fake file ${f}`);
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  await app.click('#ins-tab-files');
  await app.until(`!!document.querySelector('${ROWS}[data-path$="big.yaml"]')`, 'the file on its tile');
  await app.click(`${ROWS}[data-path$="big.yaml"]`);
  const box = "document.querySelector('#chat-ins .fv-main')";
  // The chunk on screen is coloured: a chunk in the middle of the scroller holds elements.
  const shownPainted = `(() => { const b = ${box}.getBoundingClientRect(); const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest('.fv-ch'); return !!el && el.children.length > 0; })()`;
  await app.until(`return !!document.querySelector('#chat-ins .fv-doc .fv-ch') && ${shownPainted}`, 'the YAML in the viewer, coloured on screen');
  const count = () => app.evaluate("return document.querySelector('#chat-ins .fv-doc').getElementsByTagName('*').length");
  assert.ok(await count() < 20_000, `elements in the viewer at the top: ${await count()}`);
  await app.until(`[...document.querySelectorAll('#chat-ins .fv-doc .fv-ch')].reduce((k, c) => k + c.textContent.split('\\n').length, 0) === ${n}`, 'every line in the text');
  // Down to the end in steps: each step's screen is coloured, and the elements stay bounded on the way.
  for (let i = 1; i <= 8; i++) {
    await app.evaluate(`const s = ${box}; s.scrollTop = (s.scrollHeight - s.clientHeight) * ${i / 8}; return 1;`);
    await app.until(`return ${shownPainted}`, `the screen coloured at step ${i}`);
    assert.ok(await count() < 20_000, `elements in the viewer at step ${i}: ${await count()}`);
  }
  assert.ok(await app.evaluate("return [...document.querySelectorAll('#chat-ins .fv-ch')].filter((c) => c.children.length).length") <= 16, 'only the chunks near the screen keep their colours');

  // Another task's updates draw the panel again; the file's nodes stay as they are.
  await app.evaluate("window.__art = document.querySelector('#chat-ins .fv-doc'); window.__node = window.__art.lastElementChild.firstChild; return 1;");
  await app.say('@fake task - Busy\n@@fake tool Bash one\n@@fake tool Bash two\n@@fake result Done.');
  await app.until("window.ide.call('state').then((s) => s.tasks.filter((t) => t.status === 'done').length === 2)", 'the second task done');
  assert.equal(await app.evaluate("return document.querySelector('#chat-ins .fv-doc') === window.__art && window.__node.isConnected"), true, 'the file not drawn again');

  // Find reaches a line far from the screen and brings it into view.
  await app.evaluate(`${box}.scrollTop = 0; return 1;`);
  await app.click('#chat-ins .fv [data-fv="find"]');
  await app.until("!!document.querySelector('#fv-q')", 'the find field');
  await app.evaluate("const q = document.querySelector('#fv-q'); q.value = 'needle'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  await app.until("document.querySelector('#chat-ins .fv-find .cnt')?.textContent === '1 / 1'", 'one match');
  await app.until(`return (() => { const r = [...CSS.highlights.get('fv-find-cur')][0]?.getBoundingClientRect(); const b = ${box}.getBoundingClientRect(); return !!r && r.top >= b.top && r.bottom <= b.bottom; })()`, 'the match on screen');
});

flow('a long patch in the viewer colours every chunk with its own lines, past the first one too (T-0558)', {}, async (app) => {
  const n = 3_000;
  const f = path.join(app.home, 'long.diff');
  fs.writeFileSync(f, `diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n@@ -0,0 +1,${n} @@\n${Array.from({ length: n }, (_, i) => `+const line${i} = ${i};`).join('\n')}\n`);
  await app.say(`@fake task - Long diff\n@@fake result Done.\n@@fake file ${f}`);
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  await app.click('#ins-tab-files');
  await app.until(`!!document.querySelector('${ROWS}[data-path$="long.diff"]')`, 'the file on its tile');
  await app.click(`${ROWS}[data-path$="long.diff"]`);
  const box = "document.querySelector('#chat-ins .fv-main')";
  await app.until("!!document.querySelector('#chat-ins .fv-doc .fv-ch .dr')", 'the patch in the viewer, coloured');
  await app.evaluate(`const s = ${box}; s.scrollTop = (s.scrollHeight - s.clientHeight) / 2; return 1;`);
  // Each coloured row in a chunk far from the first shows its own line: the numbers in a row, none blank.
  const rows = `[...document.querySelectorAll('#chat-ins .fv-ch')].filter((c) => Number(c.dataset.c) > 2 && c.querySelector('.dr')).flatMap((c) => [...c.querySelectorAll('.dr:not(.h) .dc')].map((d) => d.textContent))`;
  await app.until(`${rows}.length > 0`, 'a chunk in the middle coloured');
  const seen = await app.evaluate(`return ${rows}`);
  const nums = seen.map((s) => Number(/line(\d+) =/.exec(s)?.[1] ?? NaN));
  assert.ok(nums.every((k, i) => Number.isInteger(k) && (i === 0 || k === nums[i - 1] + 1 || k > nums[i - 1])), `rows show their own lines: ${seen.slice(0, 3).join(' | ')}`);
});

flow('Left and Right open the previous and next file of the list it was opened from, stop at the ends and leave fields alone (T-0558)', {}, async (app) => {
  const kinds = ['md', 'yaml', 'html', 'json'];
  const files = kinds.map((k, i) => {
    const f = path.join(app.home, `step${i}.${k}`);
    fs.writeFileSync(f, k === 'md' ? '# one' : k === 'yaml' ? 'a: 1' : k === 'json' ? '{"a": 1}' : '<!doctype html><body><p>page</p><script>parent.postMessage({ ready: 1 }, "*")</script>');
    return f;
  });
  await app.say(['@fake task - Steps', '@@fake result Done.', ...files.map((f) => `@@fake file ${f}`)].join('\n'));
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  await app.click('#ins-tab-files');
  await app.until(`document.querySelectorAll('${ROWS}').length === 4`, 'the files on their tiles');
  // The order shown, whatever it is.
  const order = await app.evaluate(`return [...document.querySelectorAll('${ROWS}')].map((t) => t.dataset.path.split(/[\\\\/]/).pop())`);
  const shown = "document.querySelector('#chat-ins .fv')?.getAttribute('aria-label')";
  const at = (i, what) => app.until(`${shown} === '${order[i]}'`, `${order[i]} in the viewer ${what}`);
  const press = (key, modifiers = 0) => app.key(key, key, key === 'ArrowLeft' ? 37 : 39, modifiers);
  await app.evaluate("addEventListener('message', (e) => { if (e.data?.ready) window.__ready = true; }); return 1;");

  await app.click(`${ROWS}[data-path$="${order[0]}"]`);
  await at(0, 'opened');
  // At the start Left stays: a wrap to the end and back would not give the second file.
  await press('ArrowLeft');
  await press('ArrowRight');
  await at(1, 'after Left at the start, then Right');
  // Shift selects text: no step.
  await press('ArrowRight', 8);
  await press('ArrowLeft');
  await at(0, 'after Shift+Right, then Left');
  for (let i = 1; i < 4; i++) {
    const html = order[i - 1].endsWith('.html');
    if (html) {
      // From inside the page's frame, which holds the focus (a process of its own, so the key goes to it): the page posts the step.
      await app.until(`!!document.querySelector('#chat-ins .fv-page') && window.__ready`, 'the page loaded');
      const p = await app.evaluate("const r = document.querySelector('#chat-ins .fv-page').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + 40) };");
      await app.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...p, button: 'left', buttons: 1, clickCount: 1 });
      await app.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...p, button: 'left', buttons: 0, clickCount: 1 });
      await app.until("document.activeElement?.matches('#chat-ins .fv-page')", 'the focus in the page');
    }
    if (html) await app.frameKey('oma-view://page/', 'ArrowRight', 'ArrowRight', 39); else await press('ArrowRight');
    await at(i, html ? 'from the page' : `after Right ${i}`);
    if (order[i].endsWith('.html')) await app.evaluate("window.__ready = false; return 1;");
  }
  await app.evaluate(`${"document.querySelector('#chat-ins .fv-main')"}.focus(); return 1;`);
  // At the end Right stays: Left then gives the one before the last.
  await press('ArrowRight');
  await press('ArrowLeft');
  await at(2, 'after Right at the end, then Left');

  // In the find field the arrows move its caret only.
  await press('ArrowRight');
  await at(3, 'again');
  if (!order[3].endsWith('.html')) {
    await app.click('#chat-ins .fv [data-fv="find"]');
    await app.until("document.activeElement?.id === 'fv-q'", 'the find field focused');
    await press('ArrowLeft');
    await app.evaluate("document.querySelector('#chat-ins .fv-main').focus(); return 1;");
    await press('ArrowLeft');
    await at(2, 'after Left in the find field, then Left');
  }

  // Quick steps: the last one asked for is the one shown, whatever read comes back first.
  await app.click(`#chat-ins .fv [data-fv="back"]`);
  await app.until(`document.querySelectorAll('${ROWS}').length === 4`, 'the list again');
  await app.click(`${ROWS}[data-path$="${order[0]}"]`);
  await at(0, 'opened again');
  for (let i = 0; i < 3; i++) await press('ArrowRight');
  await at(3, 'after three quick steps');
  const last = order[3].split('.').pop();
  await app.until(last === 'html' ? "!!document.querySelector('#chat-ins .fv-page')" : `!!document.querySelector('#chat-ins .fv-doc.fv-${last}, #chat-ins .fv-doc.fv-md')?.textContent`, 'the last file read');
  assert.equal(await app.evaluate(`return ${shown}`), order[3], 'still the last file');
});

/** Dates a file's creation `days` back: Windows keeps it apart (PowerShell); macOS moves it back with an older mtime. */
function madeDaysAgo(f, days) {
  const at = new Date(Date.now() - days * 86_400_000);
  if (process.platform === 'win32') execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Item -LiteralPath '${f}').CreationTime = [datetime]::Parse('${at.toISOString()}')`]);
  else fs.utimesSync(f, at, at);
}

flow('Left and Right go on from an open day of the Files tab into a folded one and back (T-0558, T-0563)', {}, async (app) => {
  const now = path.join(app.home, 'today.md'), old = path.join(app.home, 'older.md');
  fs.writeFileSync(now, '# today');
  fs.writeFileSync(old, '# older');
  madeDaysAgo(old, 5);
  await app.say(`@fake task - Two days\n@@fake result Done.\n@@fake file ${now}\n@@fake file ${old}`);
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  await app.click('#ins-tab-files');
  // The older file's day starts folded: its tile is not drawn.
  await app.until(`[...document.querySelectorAll('#chat-ins .fday-b')].map((b) => b.getAttribute('aria-expanded')).join() === 'true,false' && document.querySelectorAll('${ROWS}').length === 1`, 'today open, the older day folded');
  const shown = "document.querySelector('#chat-ins .fv')?.getAttribute('aria-label')";
  const press = (key) => app.key(key, key, key === 'ArrowLeft' ? 37 : 39);
  await app.click(`${ROWS}[data-path$="today.md"]`);
  await app.until(`${shown} === 'today.md'`, 'today.md in the viewer');
  await press('ArrowRight');
  await app.until(`${shown} === 'older.md' && !!document.querySelector('#chat-ins .fv-doc')?.textContent`, 'older.md, of the folded day, in the viewer');
  // The end of the list: Right stays, Left goes back.
  await press('ArrowRight');
  await press('ArrowLeft');
  await app.until(`${shown} === 'today.md'`, 'today.md again after Right at the end, then Left');
});
