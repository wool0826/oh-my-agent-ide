// End-to-end flows for the Memory view. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { flow, waitFor } from './harness.mjs';

/** Types at the end of the memory editor, as a person does. */
const typeAtEnd = async (app, text) => {
  await app.evaluate("const e = document.getElementById('mem-edit'); e.focus(); e.setSelectionRange(e.value.length, e.value.length); return 1;");
  await app.cdp('Input.insertText', { text });
};

const notes = [
  '# app repository',
  '',
  '- Run `npm ci` before the e2e suite. _(2026-11-20, source: T-0190 W-02 lesson)_',
  '- Uses pnpm. _(2026-11-21, source: T-0191 W-03 decision:1a2b3c4d)_',
  '- Windows CI needs `shell: bash` for scripts. _(2026-11-29, source: T-0196 W-02 lesson)_',
  '',
].join('\n');

flow('saved lessons go into a skill PR: picked lessons, a cleaned name, one Worker task (T-0200)', {
  repos: ['app'],
  files: { 'memory/repos/app.md': notes },
}, async (app) => {
  await app.click('#views button[data-v="memory"]');
  await app.until("!!document.querySelector('#mem-list [data-id=\"repos/app.md\"]')", 'the repository notes in the list');
  await app.click('#mem-list [data-id="repos/app.md"]');
  await app.until("!!document.querySelector('#mem-ins [data-action=\"mem-skill\"]')", 'the skill button beside the CLAUDE.md one');
  const btn = await app.evaluate("const b = document.querySelector('[data-action=\"mem-skill\"]'); return { label: b.getAttribute('aria-label'), tip: b.dataset.tip, text: b.textContent.trim() };");
  assert.deepEqual(btn, { label: 'PR to a skill', tip: 'PR to a skill', text: '' });

  await app.click('[data-action="mem-skill"]');
  await app.until("document.querySelectorAll('#dlg .skill .xck').length === 2", 'the two lessons, not the decision line');
  assert.equal(await app.evaluate("document.activeElement.id"), 'skill-name');
  assert.equal(await app.evaluate("document.getElementById('skill-name').value"), 'app-lessons');
  assert.equal(await app.evaluate("[...document.querySelectorAll('#dlg .xck')].every((c) => c.checked)"), true);

  // The name is cleaned as it is typed; with nothing left, or no lesson picked, the PR cannot be asked for.
  const type = (v) => app.evaluate(`const i = document.getElementById('skill-name'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); return document.querySelector('#dlg .skp').textContent;`);
  const goOff = () => app.evaluate("document.querySelector('[data-action=\"skill-go\"]').disabled");
  assert.equal(await type('교훈'), '.claude/skills/…/SKILL.md');
  assert.equal(await goOff(), true);
  assert.equal(await type('CI Lessons!'), '.claude/skills/ci-lessons/SKILL.md');
  assert.equal(await goOff(), false);
  assert.equal(await app.evaluate("document.activeElement.id"), 'skill-name');
  const tick = (i) => app.evaluate(`const c = document.querySelectorAll('#dlg .xck')[${i}]; c.click(); return c.checked;`);
  await tick(0); await tick(1);
  assert.equal(await goOff(), true);
  await tick(1);

  // Nothing runs off the dialog at a narrow width.
  await app.size(860, 640);
  assert.equal(await app.evaluate("const d = document.querySelector('#dlg .skill'); return d.scrollWidth <= d.clientWidth + 1;"), true);

  await app.click('[data-action="skill-go"]');
  await app.until("document.getElementById('dlg').hidden", 'the dialog closed');
  await app.until("return (await window.ide.call('state')).tasks.some((x) => x.title === 'Add lessons to app skill ci-lessons');", 'one task for the skill PR');
  const prompt = await app.evaluate("return (await window.ide.call('state')).tasks.find((x) => x.title === 'Add lessons to app skill ci-lessons').prompt;");
  assert.match(prompt, /adds the skill below as `\.claude\/skills\/ci-lessons\/SKILL\.md`/);
  assert.match(prompt, /\nname: ci-lessons\n/);
  assert.match(prompt, /- Windows CI needs `shell: bash` for scripts\. _\(T-0196, 2026-11-29\)_/);
  assert.ok(!prompt.includes('npm ci'), 'the cleared lesson stays out');
  assert.ok(!prompt.includes('pnpm'), 'the decision line stays out');

  // Esc closes it without a task.
  await app.click('[data-action="mem-skill"]');
  await app.until("!document.getElementById('dlg').hidden && !!document.querySelector('#dlg .skill')", 'the dialog again');
  // A picked lesson edited meanwhile, in the topic file it went to: the request fails, nothing else goes in, and the dialog stays.
  assert.equal(await app.evaluate("const f = 'repos/app/tests.md'; const text = await window.ide.call('memory:read', f); await window.ide.call('memory:write', f, text.replace('npm ci', 'npm install')); return text.includes('npm ci');"), true);
  await app.click('[data-action="skill-go"]');
  await app.until("[...document.querySelectorAll('.toast')].some((x) => x.textContent.includes('A picked lesson changed'))", 'the error');
  assert.equal(await app.evaluate("document.activeElement.dataset.action"), 'skill-go');
  await app.evaluate("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return 1;");
  await app.until("document.getElementById('dlg').hidden", 'closed with Esc');
  assert.equal(await app.evaluate("return (await window.ide.call('state')).tasks.filter((x) => x.title.startsWith('Add lessons')).length;"), 1);
});

flow('an edit not saved yet stays through a search, a hit of the same file and the keyboard on the hits (T-0323)', {
  files: { 'memory/repos/app.md': '# app\n\n- original line\n', 'memory/repos/web.md': '# web\n\n- original web line\n' },
}, async (app) => {
  await app.click('#views button[data-v="memory"]');
  await app.until("!!document.querySelector('#mem-list [data-id=\"repos/app.md\"]')", 'the notes in the list');
  await app.click('#mem-list [data-id="repos/app.md"]');
  await app.until("document.getElementById('mem-edit')?.value.includes('original line')", 'the file in the editor');
  await app.evaluate("const e = document.getElementById('mem-edit'); e.focus(); e.setSelectionRange(e.value.length, e.value.length); return 1;");
  await app.cdp('Input.insertText', { text: 'UNSAVED' });
  await app.until("document.getElementById('mem-edit').value.endsWith('UNSAVED')", 'the typed text');

  // A search draws the list again: the editor stays the same element, with its text and caret.
  await app.evaluate("document.getElementById('mem-edit').__kept = 1; const q = document.getElementById('mem-q'); q.value = 'original'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  await app.until("document.querySelectorAll('#mem-list .hit').length === 2", 'the hits of both files');
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#mem-list .hit .hl')].map((b) => b.textContent)"), ['original', 'original'], 'the word looked for is marked');
  assert.deepEqual(await app.evaluate("const e = document.getElementById('mem-edit'); return { same: e.__kept === 1, kept: e.value.endsWith('UNSAVED'), caret: e.selectionStart === e.value.length };"), { same: true, kept: true, caret: true });

  // The hit of the open file does not read the file over the edit.
  // Its read would land before two more round trips to the main process.
  await app.click('#mem-list .hit[data-id="repos/app.md"]');
  await app.evaluate("await window.ide.call('memory:read', 'repos/app.md'); await window.ide.call('memory:read', 'repos/app.md'); return 1;");
  assert.deepEqual(await app.evaluate("const e = document.getElementById('mem-edit'); return { same: e.__kept === 1, kept: e.value.endsWith('UNSAVED') };"), { same: true, kept: true });

  // Saved, the file is no longer edited: picking it again reads what a Worker wrote to it since.
  await app.click('#mem-ins [data-action="mem-save"]');
  await app.until("[...document.querySelectorAll('#toasts .toast')].some((x) => x.textContent.includes('Memory saved.'))", 'the saved toast');
  await waitFor(() => fs.readFileSync(path.join(app.home, 'memory', 'repos', 'app.md'), 'utf8').endsWith('UNSAVED'), 'the saved file');
  fs.writeFileSync(path.join(app.home, 'memory', 'repos', 'app.md'), '# app\n\n- written by a Worker\n');
  await app.click('#mem-list .hit[data-id="repos/app.md"]');
  await app.until("document.getElementById('mem-edit').value.includes('written by a Worker')", 'the file read again');

  // The hits are one Tab stop (the arrows move among them, UI audit C8), each a button, and Enter opens its file.
  const hit = await app.evaluate("const hs = [...document.querySelectorAll('#mem-list .hit')]; return { stops: hs.filter((h) => h.tabIndex === 0).length, role: hs.find((h) => h.dataset.id === 'repos/web.md').getAttribute('role') };");
  assert.deepEqual(hit, { stops: 1, role: 'button' });
  await app.evaluate("document.querySelector('#mem-list .hit[data-id=\"repos/web.md\"]').focus(); return 1;");
  await app.key('Enter', 'Enter', 13);
  await app.until("document.getElementById('mem-edit')?.value.includes('original web line')", 'the other file opened with Enter');
});

flow('Tidy on the preferences puts a shorter file in the editor, to undo or to save (T-0393)', {
  files: {
    'memory/preferences.md': ['# Preferences and principles', '', ...Array.from({ length: 40 }, (_, i) => `- Rule number ${i} about how the user likes their work done, kept for the tidy. _(2026-12-01)_`), ''].join('\n'),
    'memory/decisions/2026-12.md': '# Decisions 2026-12\n\n- Dispatcher: Which CI? → GitHub Actions _(2026-12-01)_\n',
  },
}, async (app) => {
  const file = path.join(app.home, 'memory', 'preferences.md');
  const original = fs.readFileSync(file, 'utf8');
  await app.click('#views button[data-v="memory"]');
  await app.until("!!document.querySelector('#mem-list [data-id=\"decisions/2026-12.md\"]')", 'the decisions file in the list');
  // Only the files in the Dispatcher's digest have Tidy.
  await app.click('#mem-list [data-id="decisions/2026-12.md"]');
  await app.until("document.getElementById('mem-edit')?.value.includes('GitHub Actions')", 'the decisions file in the editor');
  assert.equal(await app.evaluate("!!document.querySelector('[data-action=\"mem-tidy\"]')"), false);

  await app.click('#mem-list [data-id="preferences.md"]');
  await app.until("document.getElementById('mem-edit')?.value.includes('Rule number 39') && !document.querySelector('[data-action=\"mem-tidy\"]').disabled", 'the preferences in the editor, Tidy on');
  const btn = await app.evaluate("const b = document.querySelector('[data-action=\"mem-tidy\"]'); return { label: b.getAttribute('aria-label'), tip: b.dataset.tip, text: b.textContent.trim() };");
  assert.deepEqual(btn, { label: 'Tidy', tip: 'Tidy', text: '' });

  // The shorter file goes into the editor, not to disk; Undo puts the text back.
  await app.click('[data-action="mem-tidy"]');
  await app.until("!!document.querySelector('[data-action=\"mem-untidy\"]')", 'the tidy in the editor');
  const tidied = await app.evaluate("return document.getElementById('mem-edit').value;");
  assert.ok(tidied.length < original.length && tidied.startsWith('# Preferences and principles') && tidied.includes('Rule number 39') && !tidied.includes('Rule number 0 '), 'the newest entries, shorter');
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  await app.click('[data-action="mem-untidy"]');
  await app.until("document.getElementById('mem-edit').value.includes('Rule number 0 ') && !document.querySelector('[data-action=\"mem-untidy\"]')", 'the text before the tidy');

  // Tidy again, then Save: the file holds what the editor showed.
  await app.click('[data-action="mem-tidy"]');
  await app.until("!!document.querySelector('[data-action=\"mem-untidy\"]')", 'the tidy again');
  await app.click('#mem-ins [data-action="mem-save"]');
  await waitFor(() => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') === tidied, 'the tidied file saved');
  await app.until("!document.querySelector('[data-action=\"mem-untidy\"]')", 'no undo after the save');
});

flow('a "Remember this?" card shows the saved entry like it, and Replace puts the new one in its place (T-0393)', {
  files: {
    'memory/preferences.md': '# Preferences and principles\n\n- Write reports in Korean. _(2026-11-20)_\n- Merge a PR only after every CI check is green. _(2026-11-25)_\n',
  },
}, async (app) => {
  const file = path.join(app.home, 'memory', 'preferences.md');
  await app.evaluate("await window.ide.call('e2e:suggest', 'Merge a PR once its CI checks are green and the review is done.'); return 1;");
  await app.until("!!document.querySelector('.dec.sug .sug-near')", 'the card with the saved entry');
  const card = await app.evaluate("const c = document.querySelector('.dec.sug'); return { near: c.querySelector('.sug-near span').textContent, btns: [...c.querySelectorAll('.btns button')].map((b) => b.dataset.action) };");
  assert.deepEqual(card, { near: 'Merge a PR only after every CI check is green.', btns: ['sug-dismiss', 'sug-edit', 'sug-replace', 'sug-save'] });

  await app.click('.dec.sug [data-action="sug-replace"]');
  await waitFor(() => fs.readFileSync(file, 'utf8').includes('the review is done'), 'the new entry saved');
  // The rule on reports went to its topic at the start (T-0670); the one on merging is always read.
  const entries = (f) => fs.readFileSync(f, 'utf8').split(/\r?\n/).filter((l) => l.startsWith('- '));
  const reports = path.join(app.home, 'memory', 'preferences', 'reports.md');
  assert.deepEqual(entries(reports), ['- Write reports in Korean. _(2026-11-20)_']);
  const lines = entries(file);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^- Merge a PR once its CI checks are green and the review is done\. _\(\d{4}-\d{2}-\d{2}, source: e2e\)_$/);
  assert.ok(!fs.readFileSync(file, 'utf8').includes('only after every CI check'), 'the old entry taken out');

  // A card that repeats a saved entry adds nothing, and one with nothing like it shows no saved entry.
  await app.evaluate("await window.ide.call('e2e:suggest', 'Write the reports in Korean'); return 1;");
  const second = "[...document.querySelectorAll('.dec.sug')].find((c) => c.querySelector('.q')?.textContent === 'Write the reports in Korean')";
  await app.until(`!!${second}`, 'the second card');
  assert.deepEqual(await app.evaluate(`const c = ${second}; return { cards: document.querySelectorAll('.dec.sug').length, near: !!c.querySelector('.sug-near') };`), { cards: 1, near: false });
  await app.evaluate(`${second}.querySelector('[data-action="sug-save"]').click(); return 1;`);
  await app.until(`!${second}`, 'the card answered');
  assert.deepEqual([entries(file).length, entries(reports).length], [1, 1]);
});

flow('memory files from before topics: every entry is a row away, with Tidy, the PR buttons and an edit on a topic file (T-0670)', {
  repos: ['app'],
  files: {
    'memory/preferences.md': '# Preferences and principles\n\n- At most three Workers. _(2026-11-01)_\n- Buttons show an icon only. _(2026-11-02)_\n',
    'memory/repos/app.md': ['# app repository', '', '- The parser is frozen. _(2026-11-03)_', ...Array.from({ length: 40 }, (_, i) => `- Flow number ${i} of the e2e tests needs a port and a profile of its own, whatever runs beside it. _(2026-11-04, source: T-0190 W-02 lesson)_`), ''].join('\n'),
  },
}, async (app) => {
  const open = async (rel, has) => {
    await app.until(`!!document.querySelector('#mem-list [data-id="${rel}"]')`, `${rel} in the list`);
    await app.click(`#mem-list [data-id="${rel}"]`);
    await app.until(`document.getElementById('mem-edit')?.value.includes(${JSON.stringify(has)})`, `${rel} in the editor`);
  };
  await app.click('#views button[data-v="memory"]');
  await open('preferences/ui.md', 'Buttons show an icon only.');
  const rows = await app.evaluate("return [...document.querySelectorAll('#mem-list [data-id]')].map((x) => x.dataset.id);");
  assert.deepEqual(rows.slice(0, 2), ['preferences.md', 'preferences/ui.md']);
  assert.ok(!rows.some((x) => x.includes('.moved')), 'the hidden list is no row');
  await open('repos/app.md', 'The parser is frozen.');
  assert.ok(!(await app.evaluate("return document.getElementById('mem-edit').value;")).includes('Flow number'));

  // A topic file has the repository's buttons; the skill PR reads its lessons.
  await open('repos/app/tests.md', 'Flow number 39 ');
  assert.deepEqual(await app.evaluate("return ['mem-skill', 'mem-tidy'].map((a) => !!document.querySelector(`#mem-ins [data-action=\"${a}\"]`));"), [true, true]);
  await app.click('[data-action="mem-skill"]');
  await app.until("document.querySelectorAll('#dlg .skill .xck').length === 40", 'the lessons in the topic file');
  await app.key('Escape', 'Escape', 27);
  await app.until("document.getElementById('dlg').hidden", 'the dialog closed');

  // Tidy keeps the line the index shows.
  await app.click('[data-action="mem-tidy"]');
  await app.until("!!document.querySelector('[data-action=\"mem-untidy\"]')", 'the tidy in the editor');
  assert.match(await app.evaluate("return document.getElementById('mem-edit').value;"), /^# app: tests\n> Unit, e2e and browser checks\./);
  await app.click('#mem-ins [data-action="mem-save"]');
  const file = path.join(app.home, 'memory', 'repos', 'app', 'tests.md');
  await waitFor(() => !fs.readFileSync(file, 'utf8').includes('Flow number 0 '), 'the tidied topic file saved');

  // Nothing runs off at a narrow width.
  await app.size(900, 700);
  assert.equal(await app.evaluate("return ['mem-list', 'mem-ins'].every((id) => { const e = document.getElementById(id); return e.scrollWidth <= e.clientWidth + 1; });"), true);
});

flow('a memory file that could not be saved says why and keeps the edit, to save again (T-0607)', { files: { 'memory/repos/app.md': '# app\n\n- original line\n' } }, async (app) => {
  const file = path.join(app.home, 'memory', 'repos', 'app.md');
  await app.click('#views button[data-v="memory"]');
  await app.until("!!document.querySelector('#mem-list [data-id=\"repos/app.md\"]')", 'the file in the list');
  await app.click('#mem-list [data-id="repos/app.md"]');
  await app.until("document.getElementById('mem-edit')?.value.includes('original line')", 'the file in the editor');
  await typeAtEnd(app, '- An hour of notes\n');
  await app.evaluate("await window.ide.call('e2e:failNext', 'memory:write', 1); return 1;");
  await app.click('#mem-ins [data-action="mem-save"]');
  await app.until("[...document.querySelectorAll('#toasts .toast')].some((x) => x.textContent.includes('memory:write failed'))", 'the error');
  assert.equal(await app.evaluate("return [...document.querySelectorAll('#toasts .toast')].some((x) => x.textContent.includes('Memory saved.'));"), false);
  // Still an edit: picking the file again does not read over it, and Save writes it.
  await app.click('#mem-list [data-id="repos/app.md"]');
  await app.evaluate("await window.ide.call('memory:read', 'repos/app.md'); await window.ide.call('memory:read', 'repos/app.md'); return 1;");
  assert.ok((await app.evaluate("return document.getElementById('mem-edit').value;")).endsWith('- An hour of notes\n'));
  await app.click('#mem-ins [data-action="mem-save"]');
  await waitFor(() => fs.readFileSync(file, 'utf8').includes('An hour of notes'), 'the edit on disk');
});


flow('an entry saved to the open file meanwhile is shown when the view comes back, and a save in the middle of an edit keeps it (T-0607)', {
  files: { 'memory/preferences.md': '# Preferences and principles\n\n- Old rule _(2026-12-01)_\n' },
}, async (app) => {
  const file = path.join(app.home, 'memory', 'preferences.md');
  const onDisk = () => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const editor = "document.getElementById('mem-edit')";
  // The app adds an entry the user agreed to, in the chat.
  const agree = async (text) => {
    await app.click('#views button[data-v="chat"]');
    await app.evaluate(`await window.ide.call('e2e:suggest', ${JSON.stringify(text)}); return 1;`);
    await app.until("!!document.querySelector('.dec.sug [data-action=\"sug-save\"]')", 'the suggestion');
    await app.click('.dec.sug [data-action="sug-save"]');
    await waitFor(() => onDisk().includes(text), 'the entry on disk');
    await app.until("!document.querySelector('.dec.sug')", 'the card answered');
    await app.click('#views button[data-v="memory"]');
  };
  await app.click('#views button[data-v="memory"]');
  await app.until("!!document.querySelector('#mem-list [data-id=\"preferences.md\"]')", 'the file in the list');
  await app.click('#mem-list [data-id="preferences.md"]');
  await app.until(`${editor}?.value.includes('Old rule')`, 'the file in the editor');

  await agree('Always write release notes in Korean');
  await app.until(`${editor}.value.includes('release notes in Korean')`, 'the new entry in the editor');

  // In the middle of an edit: the edit stays, and the save writes both.
  await typeAtEnd(app, '- My own line\n');
  await agree('Name branches after their task');
  assert.deepEqual(await app.evaluate(`return { mine: ${editor}.value.includes('My own line'), added: ${editor}.value.includes('Name branches') };`), { mine: true, added: false });
  await app.click('#mem-ins [data-action="mem-save"]');
  await waitFor(() => onDisk().includes('My own line'), 'the edit on disk');
  for (const x of ['Old rule', 'release notes in Korean', 'Name branches after their task', 'My own line']) assert.equal(onDisk().split(x).length, 2, `"${x}" once in the file`);
  await app.until(`${editor}.value === ${JSON.stringify(onDisk())}`, 'the editor showing what was written');
});

const editor = "document.getElementById('mem-edit')";
const memToast = (words) => `[...document.querySelectorAll('#toasts .toast')].some((x) => x.textContent.includes(${JSON.stringify(words)}))`;
/** Opens a memory file from the list and waits for `has` in its editor. */
const openFile = async (app, id, has) => {
  await app.until(`!!document.querySelector('#mem-list [data-id="${id}"]')`, `${id} in the list`);
  await app.click(`#mem-list [data-id="${id}"]`);
  await app.until(`${editor}?.dataset.id === ${JSON.stringify(id)} && !${editor}.readOnly && ${editor}.value.includes(${JSON.stringify(has)})`, `"${has}" in the editor of ${id}`);
};
const TWO_FILES = { files: { 'memory/repos/app.md': '# app\n\n- original line\n', 'memory/repos/web.md': '# web\n\n- web line\n' } };

flow('an edit not saved yet is there again after another memory file was opened, and nothing is written until Save (T-0631)', TWO_FILES, async (app) => {
  const file = path.join(app.home, 'memory', 'repos', 'app.md');
  const original = fs.readFileSync(file, 'utf8');
  await app.click('#views button[data-v="memory"]');
  await openFile(app, 'repos/app.md', 'original line');
  await typeAtEnd(app, '- Half a thought');
  await openFile(app, 'repos/web.md', 'web line');
  assert.equal(await app.evaluate(`return ${editor}.value;`), '# web\n\n- web line\n');
  await openFile(app, 'repos/app.md', 'Half a thought');
  assert.equal(await app.evaluate(`return ${editor}.value;`), '# app\n\n- original line\n- Half a thought');
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  assert.equal(await app.evaluate(`return ${memToast('changed meanwhile')};`), false);

  // Still an edit: picking the open file again does not read over it.
  await app.click('#mem-list [data-id="repos/app.md"]');
  await app.evaluate("await window.ide.call('memory:read', 'repos/app.md'); await window.ide.call('memory:read', 'repos/app.md'); return 1;");
  assert.equal(await app.evaluate(`return ${editor}.value;`), '# app\n\n- original line\n- Half a thought');
  // Saved, it is one no longer: the file as it is on disk comes back, not the draft.
  await app.click('#mem-ins [data-action="mem-save"]');
  await app.until(memToast('Memory saved.'), 'the saved toast');
  assert.match(fs.readFileSync(file, 'utf8'), /- original line\r?\n- Half a thought/);
  await openFile(app, 'repos/web.md', 'web line');
  fs.writeFileSync(file, '# app\n\n- written by a Worker\n');
  await openFile(app, 'repos/app.md', 'written by a Worker');
  assert.equal(await app.evaluate(`return ${editor}.value;`), '# app\n\n- written by a Worker\n');
});

flow('a kept edit of a memory file that changed meanwhile comes back with the change, said in a toast, and Save writes both (T-0631)', TWO_FILES, async (app) => {
  const file = path.join(app.home, 'memory', 'repos', 'app.md');
  const changed = '# app\n\n- original line\n- learned by a Worker\n';
  await app.click('#views button[data-v="memory"]');
  await openFile(app, 'repos/app.md', 'original line');
  await typeAtEnd(app, '- My own line\n');
  await openFile(app, 'repos/web.md', 'web line');
  fs.writeFileSync(file, changed);
  await openFile(app, 'repos/app.md', 'My own line');
  assert.match(await app.evaluate(`return ${editor}.value;`), /- learned by a Worker\n/);
  await app.until(memToast('File changed meanwhile'), 'the toast saying the file changed');
  assert.equal(fs.readFileSync(file, 'utf8'), changed);
  await app.click('#mem-ins [data-action="mem-save"]');
  await waitFor(() => fs.readFileSync(file, 'utf8').includes('My own line'), 'the edit on disk');
  for (const x of ['original line', 'learned by a Worker', 'My own line']) assert.equal(fs.readFileSync(file, 'utf8').split(x).length, 2, `"${x}" once in the file`);

  // Changed while the edit was open: the save says it put both together.
  await typeAtEnd(app, '- One more\n');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') + '- learned later\n');
  await app.click('#mem-ins [data-action="mem-save"]');
  await app.until(memToast('Memory saved with the changes made meanwhile'), 'the save saying what came with it');
  for (const x of ['One more', 'learned later']) assert.ok(fs.readFileSync(file, 'utf8').includes(x), x);
});

flow('a kept edit of a memory file emptied meanwhile says that Save writes over the file (T-0631)', TWO_FILES, async (app) => {
  await app.click('#views button[data-v="memory"]');
  await openFile(app, 'repos/app.md', 'original line');
  await typeAtEnd(app, '- My own line\n');
  await openFile(app, 'repos/web.md', 'web line');
  fs.writeFileSync(path.join(app.home, 'memory', 'repos', 'app.md'), '');
  await openFile(app, 'repos/app.md', 'My own line');
  await app.until(memToast("Save writes the editor's text over it"), 'the toast saying what Save does');
  assert.equal(await app.evaluate(`return ${memToast('its changes are in the editor')};`), false);
});

flow('a kept edit is shown also when its file cannot be read, and one saved on the way out is not kept (T-0631)', TWO_FILES, async (app) => {
  const file = path.join(app.home, 'memory', 'repos', 'app.md');
  await app.click('#views button[data-v="memory"]');
  await openFile(app, 'repos/app.md', 'original line');
  await typeAtEnd(app, '- Half a thought\n');
  await openFile(app, 'repos/web.md', 'web line');
  await app.evaluate("await window.ide.call('e2e:failNext', 'memory:read', 1); return 1;");
  await openFile(app, 'repos/app.md', 'Half a thought');
  await app.until(memToast('memory:read failed'), 'the read error');

  // Save, and another file at once: the answer to the save finds the editor gone.
  await app.evaluate("document.querySelector('#mem-ins [data-action=\"mem-save\"]').click(); document.querySelector('#mem-list [data-id=\"repos/web.md\"]').click(); return 1;");
  await app.until(memToast('Memory saved.'), 'the saved toast');
  assert.match(fs.readFileSync(file, 'utf8'), /- original line\r?\n- Half a thought/);
  fs.writeFileSync(file, '# app\n\n- written by a Worker\n');
  await openFile(app, 'repos/app.md', 'written by a Worker');
  assert.equal(await app.evaluate(`return ${editor}.value;`), '# app\n\n- written by a Worker\n');
});

flow('the open memory file fills the panel with its buttons at the foot, and one that was not read says so (T-0651)', TWO_FILES, async (app) => {
  await app.click('#views button[data-v="memory"]');
  await openFile(app, 'repos/app.md', 'original line');
  for (const [w, h] of [[1280, 820], [900, 560]]) {
    await app.size(w, h);
    const gap = await app.evaluate("const b = (s) => document.querySelector(s).getBoundingClientRect(); return { foot: b('#mem-ins').bottom - b('#mem-ins .ins-act').bottom, between: b('#mem-ins .ins-act').top - b('#mem-edit').bottom, over: document.querySelector('#mem-ins').scrollHeight - document.querySelector('#mem-ins').clientHeight };");
    assert.ok(gap.foot >= 0 && gap.foot <= 32 && gap.between >= 0 && gap.between <= 32 && gap.over <= 1, `${w}x${h}: ${JSON.stringify(gap)}`);
  }
  // Not read: the editor says so in place of an empty file, and there is nothing to save.
  await app.evaluate("await window.ide.call('e2e:failNext', 'memory:read', 1); return 1;");
  await app.click('#mem-list [data-id="repos/web.md"]');
  await app.until(`${editor}?.dataset.id === 'repos/web.md' && ${editor}.placeholder === 'Memory could not be read'`, 'the editor saying the file was not read');
  assert.deepEqual(await app.evaluate(`return [${editor}.readOnly, document.querySelector('#mem-ins [data-action="mem-save"]').disabled];`), [true, true]);
  await openFile(app, 'repos/app.md', 'original line');
  await openFile(app, 'repos/web.md', 'web line');
  assert.equal(await app.evaluate("return document.querySelector('#mem-ins [data-action=\"mem-save\"]').disabled;"), false);
});

flow('a memory list that was not read says so and is not called empty (T-0651)', TWO_FILES, async (app) => {
  await app.evaluate("await window.ide.call('e2e:failNext', 'memory:list', 1); return 1;");
  await app.click('#views button[data-v="memory"]');
  await app.until("document.querySelector('#mem-list').textContent.includes('Memory could not be read')", 'the list saying it was not read');
  assert.equal(await app.evaluate("return document.querySelector('#mem-list').textContent.includes('Memory is empty');"), false);
});
