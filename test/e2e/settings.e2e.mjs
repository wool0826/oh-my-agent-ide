// End-to-end flows: Settings and what the app keeps: appearance, do-not-disturb, language, usage, repositories, diagnostics and backups.
// Each flow starts the built app on its own empty profile with fake agents and a stand-in for gh. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after } from 'node:test';
import { build } from 'esbuild';
import { flow } from './harness.mjs';
import { startOllamaStub } from './ollama-stub.mjs';

// Hours that hold the moment the flow runs (and pass midnight when they must), and hours that do not.
const hhmm = (h) => `${String((h + 24) % 24).padStart(2, '0')}:00`;
const hour = new Date().getHours();

flow('while do-not-disturb is on, a moon in the sidebar foot says until when and opens the alert settings', { settings: { quietFrom: hhmm(hour - 1), quietTo: hhmm(hour + 2) } }, async (app) => {
  const mark = "const m = document.getElementById('dnd-mark'); return [m.hidden, m.offsetWidth > 0, m.dataset.tip ?? '', m.getAttribute('aria-label') ?? ''];";
  const until = `Do not disturb until ${hhmm(hour + 2)}`;
  assert.deepEqual(await app.evaluate(mark), [false, true, until, until]);
  // Right above the gear, in the foot's column (T-0235).
  assert.deepEqual(await app.evaluate("const g = document.querySelector('.side-foot [data-action=\"open-settings\"]').getBoundingClientRect(), m = document.getElementById('dnd-mark').getBoundingClientRect(); return [m.left === g.left, m.bottom <= g.top, g.top - m.bottom < 8];"), [true, true, true]);
  await app.click('#dnd-mark');
  await app.until("!!document.getElementById('set-qto')", 'the do-not-disturb fields in Settings');
  // Hours that are over: the mark goes when the settings are saved.
  await app.evaluate(`await window.ide.call('settings:save', { quietFrom: '${hhmm(hour + 3)}', quietTo: '${hhmm(hour + 4)}' }); return 1;`);
  await app.until("document.getElementById('dnd-mark').hidden", 'no mark outside the hours');
  await app.evaluate("await window.ide.call('settings:save', { quietFrom: '', quietTo: '' }); return 1;");
  assert.equal(await app.evaluate("document.getElementById('dnd-mark').hidden"), true);
});

flow('an error from the main process is said in the language of the window', { settings: { language: 'ko' } }, async (app) => {
  const fails = (js) => app.evaluate(`try { ${js}; return ''; } catch (e) { return String(e.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); }`);
  assert.equal(await fails("await window.ide.call('auto:add', '  ', { kind: 'merged' })"), '자동화가 할 일을 적어 주세요.');
  assert.equal(await fails("await window.ide.call('auto:add', 'x', { kind: 'daily', time: '99' })"), '시각은 09:00처럼 써 주세요.');
  assert.equal(await fails("await window.ide.call('auto:update', 'gone', 'x', { kind: 'merged' })"), '없는 항목이에요.');
  // Changing one to nothing is refused the same way, and it stays as it was.
  await app.evaluate("await window.ide.call('auto:add', 'Stays', { kind: 'merged' }); return 1;");
  const id = (await app.evaluate("return (await window.ide.call('state')).automations[0]")).id;
  assert.equal(await fails(`await window.ide.call('auto:update', '${id}', ' ', { kind: 'merged' })`), '자동화가 할 일을 적어 주세요.');
  assert.equal((await app.evaluate("return (await window.ide.call('state')).automations[0]")).prompt, 'Stays');
});

const savedTask = { id: 'T-0001', title: 'Kept in the backup', prompt: '', kind: 'other', repo: null, workerId: null, status: 'done', branch: null, prUrl: null, prState: null,
  summary: 'From the backup.', files: [], createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', finishedAt: '2026-11-01T00:00:00Z', reviewSyncedAt: null, seenCommentIds: [] };

flow('an unreadable state file is set aside and the newest backup is put back', {
  files: {
    'data/state.json': '{"tasks":[{"id":"T-00',
    'data/backups/state-2026-11-01.json': JSON.stringify({ counters: { worker: 0, task: 1 }, tasks: [savedTask] }),
    'data/backups/state-2026-11-02.json': 'also broken',
  },
}, async (app) => {
  const s = await app.state();
  assert.deepEqual(s.tasks.map((x) => x.title), ['Kept in the backup']);
  assert.match(await app.evaluate("document.querySelector('#chat-thread').innerText"), /the backup of 2026-11-01 was put back/);
  const data = fs.readdirSync(path.join(app.home, 'data'));
  assert.ok(data.some((n) => /^state-broken-\d+\.json$/.test(n)), `the unreadable file was not kept: ${data.join(', ')}`);
  // Today's copies were made at launch, from the state that was put back: the finished task is in the file for those.
  const backups = path.join(app.home, 'data', 'backups');
  const today = fs.readdirSync(backups).filter((n) => !n.includes('2026-11-0')).sort();
  assert.deepEqual(today.map((n) => n.replace(/\d{4}-\d{2}-\d{2}/, 'DAY')), ['chat-DAY.jsonl', 'state-DAY.json', 'tasks-done-DAY.jsonl']);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(backups, today[1]), 'utf8')).tasks, []);
  assert.deepEqual(fs.readFileSync(path.join(backups, today[2]), 'utf8').trim().split('\n').map((l) => JSON.parse(l).title), ['Kept in the backup']);
});

flow('Settings shows what is missing on this computer and the command that fixes it', {
  settings: { githubHost: 'github.company.com' },
  gh: { signedOut: ['github.company.com'] },
}, async (app) => {
  // The launch check puts a dot on the gear without Settings being opened.
  await app.until("document.querySelector('.side-foot [data-action=\"open-settings\"]').classList.contains('has-issue')", 'the dot on the gear');
  await app.click('[data-action="open-settings"]');
  // The pane that holds the status carries the mark too.
  await app.until("!!document.querySelector('.snav-i[data-id=\"about\"] .dot')", 'the dot on About');
  await app.click('[data-action="pane"][data-id="about"]');
  await app.until("!!document.querySelector('#pre-rows .ssum')", 'the status summary');
  // Closed: one line, with what needs something by name and how many are fine. Fake agents need no account.
  const pills = "[...document.querySelectorAll('#pre-rows .ssum .pill')].map((p) => [p.textContent, p.dataset.tone])";
  assert.deepEqual(await app.evaluate(pills), [['GitHub sign-in', 'danger'], ['OK 4', 'success']]);
  assert.equal(await app.evaluate("document.querySelectorAll('#pre-rows .sitem').length"), 0);
  // Open: what failed first, each row its state icon, its name and a short value; no sentence or command on the row.
  await app.click('#pre-rows .ssum [data-action="status-fold"]');
  await app.until("document.querySelectorAll('#pre-rows .sitem').length === 5", 'the five rows');
  const rows = await app.evaluate("[...document.querySelectorAll('#pre-rows .sitem')].map((r) => [r.querySelector('.sic').getAttribute('aria-label'), r.querySelector('.lbl').textContent, r.querySelector('.v').textContent])");
  assert.deepEqual(rows[0], ['Needed', 'GitHub sign-in: github.company.com', 'Not signed in']);
  assert.deepEqual(rows.slice(1).map((r) => [r[0], r[1]]), [['OK', 'git'], ['OK', 'GitHub CLI (gh)'], ['OK', 'GitHub sign-in: github.com'], ['OK', 'IDE home folder']]);
  assert.equal(await app.evaluate("document.activeElement?.dataset.v"), 'pre', 'the focus stays on the summary disclosure');
  // A row opened: its detail holds the command and the message from gh whole, each with a copy button.
  // Every disclosure and copy control is a real button, so Tab reaches it and Enter or Space presses it.
  assert.deepEqual(await app.evaluate("[...new Set([...document.querySelectorAll('#pre-rows [data-action]')].map((b) => b.tagName + ':' + b.type))]"), ['BUTTON:button']);
  const first = '#pre-rows .sitem [data-action="status-fold"]';
  await app.click(first);
  await app.until("!!document.querySelector('#pre-rows .sdet')", 'the first row open');
  assert.equal(await app.evaluate(`document.querySelector('${first}').getAttribute('aria-expanded')`), 'true');
  const kv = await app.evaluate("[...document.querySelectorAll('#pre-rows .skv dt')].map((d) => [d.textContent, d.nextElementSibling.textContent, d.nextElementSibling.nextElementSibling.getAttribute('aria-label')])");
  assert.deepEqual(kv[0], ['Run', 'gh auth login --hostname github.company.com', 'Copy: Run']);
  assert.equal(kv[1][0], 'Error');
  await app.click('#pre-rows .skv [data-action="status-copy"]');
  await app.until("(document.querySelector('.toast')?.innerText ?? '').includes('Copied')", 'the copied toast');
  // Narrow: nothing runs out of the group sideways.
  await app.size(900);
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#pre-rows .ssum, #pre-rows .sitem, #pre-rows .sdet')].filter((r) => r.scrollWidth > r.clientWidth + 1).map((r) => r.className)"), []);
  assert.equal((await app.state()).preflightFailed, 1);
});

flow('the diagnostics report describes the app and holds no secrets', {
  settings: { githubHost: 'github.company.com', jiraUrl: 'https://company.atlassian.net', jiraEmail: 'me@company.com', jiraTokenEnc: 'raw:c2VjcmV0LXRva2Vu' },
  // The company host is signed out, so its name is in a failed check's own words too.
  gh: { signedOut: ['github.company.com'] },
}, async (app) => {
  await app.say('@fake task - Note for the report\n@@fake result Done.');
  await app.until("!!document.querySelector('#chat-ins .res')", 'the result card');
  const text = await app.evaluate("return await window.ide.call('diag:text');");
  assert.match(text, /^Oh My Agent IDE diagnostics, /);
  assert.match(text, /\[app\][\s\S]*version: \d+\.\d+\.\d+[\s\S]*fake: true/);
  assert.match(text, /\[checks\][\s\S]*ok {3}git/);
  assert.match(text, /FAIL ghAuth \(company host\): You are not logged into any GitHub hosts on <company-github>\./);
  assert.match(text, /tasks: \{"done":1\}/);
  assert.match(text, /jiraUrl set: true/);
  assert.match(text, /\[log\][\s\S]*INFO boot/);
  assert.doesNotMatch(text, /company\.com|atlassian|me@|c2VjcmV0|secret-token/);
  // The button is where it is said to be.
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="about"]');
  assert.equal(await app.evaluate("document.querySelector('[data-action=\"diag-export\"]')?.textContent"), 'Save report…');
});

const pickTheme = async (app, dd, id) => {
  await app.click(`[data-dd="${dd}"]`);
  await app.until(`!!document.querySelector('.menu.pop [data-v="${id}"]')`, `${id} in the theme list`);
  await app.click(`.menu.pop [data-v="${id}"]`);
};
const tokenOf = (t) => `getComputedStyle(document.documentElement).getPropertyValue('--${t}').trim()`;

flow('the appearance follows the setting, at once and after a restart of the page', {}, async (app) => {
  const canvas = () => app.evaluate("getComputedStyle(document.body).backgroundColor + ' | ' + document.documentElement.dataset.theme");
  assert.match(await canvas(), /dark$/);
  const dark = (await canvas()).split(' | ')[0];
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="display"]');
  await pickTheme(app, 'set-theme-dd', 'light');
  await app.until("document.documentElement.dataset.theme === 'light'", 'the light theme on the page');
  const light = (await canvas()).split(' | ')[0];
  assert.notEqual(light, dark);
  // Saved, not only shown.
  await app.until("return (await window.ide.call('state')).settings.theme === 'light';", 'the setting saved');
});

flow('a theme from the list colours the page and the terminal at once, and one under the pointer shows only while the list is open', {}, async (app) => {
  await app.key('Backquote', '`', 192, 2);
  await app.until("!!document.querySelector('#tm-x .xterm-viewport')", 'the terminal drawn', 30_000);
  // The terminal takes the focus once its shell is up; the list opened below has to come after that.
  await app.until("!!document.activeElement?.closest('#tm-x')", 'the terminal focused', 30_000);
  const termBg = "getComputedStyle(document.querySelector('#tm-x .xterm-viewport')).backgroundColor";
  const before = await app.evaluate(`return ${termBg};`);
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="display"]');
  // Pointing at a theme shows it; closing the list puts the chosen one back.
  await app.click('[data-dd="set-theme-dd"]');
  await app.until("!!document.querySelector('.menu.pop [data-v=\"ocean\"]')", 'the theme list');
  await app.hover('.menu.pop [data-v="ocean"]');
  await app.until("document.documentElement.dataset.palette === 'ocean'", 'Ocean shown under the pointer');
  await app.key('Escape', 'Escape', 27);
  await app.until("!document.querySelector('.menu.pop') && !document.documentElement.dataset.palette", 'Dark back when the list closes');
  // Choosing one: its tokens over the dark base, the terminal repainted, the choice saved.
  await pickTheme(app, 'set-theme-dd', 'dark-modern');
  await app.until(`document.documentElement.dataset.palette === 'dark-modern' && ${tokenOf('bg-canvas')} === '#1f1f1f'`, 'Dark Modern on the page');
  assert.equal(await app.evaluate('return document.documentElement.dataset.theme;'), 'dark');
  await app.until(`${termBg} === 'rgb(24, 24, 24)'`, 'the terminal in Dark Modern', 10_000, termBg);
  assert.notEqual(before, 'rgb(24, 24, 24)');
  await app.until("return (await window.ide.call('state')).settings.theme === 'dark-modern';", 'the setting saved');
  assert.match(await app.evaluate("return document.querySelector('[data-dd=\"set-theme-dd\"]').textContent;"), /Dark Modern/);
});

flow('following the system keeps a theme for light and one for dark, and going back keeps the one in effect', { settings: { theme: 'ocean' } }, async (app) => {
  await app.until("document.documentElement.dataset.palette === 'ocean'", 'Ocean from the settings');
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="display"]');
  await app.click('button[data-segc="set-tmode"][data-v="system"]');
  await app.until("!!document.querySelector('[data-dd=\"set-tdark-dd\"]') && !!document.querySelector('[data-dd=\"set-tlight-dd\"]')", 'a theme for each look');
  await app.until("return (await window.ide.call('state')).settings.themeDark === 'ocean';", 'Ocean kept for dark');
  // A light slot offers only light themes, then the import item.
  await app.click('[data-dd="set-tlight-dd"]');
  await app.until("!!document.querySelector('.menu.pop')", 'the light list');
  const offered = await app.evaluate("return [...document.querySelectorAll('.menu.pop [data-v]')].map((e) => e.dataset.v);");
  assert.deepEqual(offered, ['light', 'light-modern', 'hc-light', 'sand', '__import']);
  await app.click('.menu.pop [data-v="sand"]');
  await app.until("return (await window.ide.call('state')).settings.themeLight === 'sand';", 'Sand saved for light');
  const dark = await app.evaluate("return matchMedia('(prefers-color-scheme: dark)').matches;");
  await app.until(`document.documentElement.dataset.palette === '${dark ? 'ocean' : 'sand'}'`, 'the slot of the OS look on the page');
  await app.click('button[data-segc="set-tmode"][data-v="fixed"]');
  await app.until(`return (await window.ide.call('state')).settings.theme === '${dark ? 'ocean' : 'sand'}';`, 'the theme in effect kept');
});

/** Drops a file on the theme editor as the OS would. */
const dropTheme = (app, name, text) => app.evaluate(`const dt = new DataTransfer();
  dt.items.add(new File([${JSON.stringify(text)}], ${JSON.stringify(name)}, { type: 'application/json' }));
  document.querySelector('[data-te-drop]').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  return true;`);
const typeInto = (app, sel, value) => app.evaluate(`const el = document.querySelector(${JSON.stringify(sel)}); el.focus(); el.value = ${JSON.stringify(value)};
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true;`);
const settingsNow = (app) => app.evaluate("return (async () => JSON.stringify((await window.ide.call('state')).settings))();").then(JSON.parse);
const NIGHT = `{
  // a VS Code theme, with comments and trailing commas
  "name": "Night Test",
  "type": "dark",
  "colors": { "editor.background": "#101820", "editor.foreground": "#d0d8e0", "terminal.ansiRed": "#301010", "minimap.background": "#000000", },
  "tokenColors": [{ "scope": "keyword", "settings": { "foreground": "#c792ea" } }],
}`;

flow('a VS Code theme file is imported, checked, fixed, saved, applied, renamed, exported and deleted', {}, async (app) => {
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="display"]');
  await pickTheme(app, 'set-theme-dd', '__import');
  await app.until("!!document.querySelector('#te:not([hidden]) [data-te-drop]') && document.querySelector('.te-rest').hidden", 'the import in place of the Display rows');
  // A file that is not a theme says so and leaves nothing.
  await dropTheme(app, 'package.json', '{"name":"x","version":"1.0.0"}');
  await app.until("/VS Code/.test(document.querySelector('#te .te-err')?.textContent ?? '')", 'the format error');
  // The theme: its name, what was ignored, its colours on the new preview, and a warning for the dark red.
  await dropTheme(app, 'night-color-theme.jsonc', NIGHT);
  await app.until("document.querySelector('#te-name')?.value === 'Night Test'", 'the theme read');
  assert.match(await app.evaluate("return document.querySelector('#te .och.o-ign').textContent;"), /1/);
  assert.match(await app.evaluate("return document.querySelector('#te .te-ba .to .tmini').getAttribute('style');"), /--bg-canvas:#101820/);
  assert.equal(await app.evaluate("return document.querySelector('#te .te-g[data-g=\"terminal\"] [data-tok=\"ansi-red\"]').classList.contains('w');"), true);
  await app.click('#te .te-legend [data-te="fix"]');
  await app.until("!document.querySelector('#te .te-warn') && !!document.querySelector('#te [data-tok=\"ansi-red\"].ed')", 'every text readable, the fix an edit');
  // Saving keeps it; applying puts it on the page and goes back to the list, ringed.
  await app.click('#te [data-te="save"]');
  await app.until("return (async () => (await window.ide.call('state')).settings.customThemes.length === 1)()", 'the theme saved');
  const id = (await settingsNow(app)).customThemes[0].id;
  assert.match(id, /^c-[a-z0-9]+$/);
  await app.click('#te [data-te="apply"]');
  await app.until(`document.documentElement.dataset.palette === '${id}' && ${tokenOf('bg-canvas')} === '#101820' && !document.querySelector('.te-rest').hidden`, 'the theme on the page');
  await app.until(`return (async () => (await window.ide.call('state')).settings.theme === '${id}')()`, 'the theme in effect saved');
  // Settings is drawn again after the save: waited for, not read once.
  await app.until(`!!document.querySelector('#tc-group .tc-row.on[data-id="${id}"]') && /Night Test/.test(document.querySelector('[data-dd="set-theme-dd"]').textContent)`, 'the theme marked in the list and the picker');
  // Renamed in the editor.
  await app.click(`#tc-group [data-te="edit"][data-id="${id}"]`);
  await app.until("document.querySelector('#te-name')?.value === 'Night Test'", 'the editor on the theme');
  await typeInto(app, '#te-name', 'Night Renamed');
  await app.click('#te [data-te="save"]');
  await app.until("return (async () => (await window.ide.call('state')).settings.customThemes[0].name === 'Night Renamed')()", 'the new name saved');
  await app.click('#te [data-te="back"]');
  await app.until(`/Night Renamed/.test(document.querySelector('#tc-group .tc-row[data-id="${id}"]')?.textContent ?? '')`, 'the list showing the new name');
  // Exported as a VS Code theme file.
  await app.click(`#tc-group [data-te="export"][data-id="${id}"]`);
  await app.until("return (async () => (await window.ide.call('e2e:opened')).some(([c, f]) => c === 'theme:export' && f === 'Night-Renamed-color-theme.json'))()", 'the theme file written');
  // Escape takes back only the delete's question (T-0323): Settings stays, the delete button has the focus.
  await app.click(`#tc-group [data-te="del"][data-id="${id}"]`);
  await app.until(`!!document.querySelector('#tc-group [data-te="del-yes"][data-id="${id}"]')`, 'the delete asked');
  await app.key('Escape', 'Escape', 27);
  await app.until(`!document.querySelector('#tc-group [data-te="del-yes"]')`, 'the question gone');
  await app.until(`!!document.getElementById('set-q')?.offsetParent && !!document.activeElement?.matches('[data-te="del"][data-id="${id}"]')`, 'Settings open, the delete button focused');
  // Settings drawn again on its own (as when its rule files arrive late): the delete button keeps the focus.
  await app.evaluate("document.activeElement.dataset.was = '1'; const b = document.createElement('span'); b.dataset.action = 'acc-dismiss'; document.getElementById('sheet').append(b); b.dispatchEvent(new MouseEvent('click', { bubbles: true })); return 1;");
  await app.until(`!document.querySelector('[data-te="del"][data-was]') && !!document.activeElement?.matches('[data-te="del"][data-id="${id}"]')`, 'the delete button focused after Settings is drawn again');
  // Settings closed while it asks: the question does not wait there for the next time, and Escape closes Settings at once (T-0636).
  await app.click(`#tc-group [data-te="del"][data-id="${id}"]`);
  await app.until("!!document.querySelector('#tc-group [data-te=\"del-yes\"]')", 'the delete asked again');
  await app.evaluate("document.querySelector('#sheet [data-action=\"close-settings\"]').click(); return 1;");
  await app.until("document.getElementById('sheet').hidden", 'Settings closed with the question open');
  await app.click('[data-action="open-settings"]');
  await app.until("!!document.getElementById('set-q')?.offsetParent && !document.querySelector('#tc-group [data-te=\"del-yes\"]')", 'Settings again, asking nothing');
  await app.key('Escape', 'Escape', 27);
  await app.until("document.getElementById('sheet').hidden", 'one Escape closed Settings');
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="display"]');
  // Deleted after asking once: the page goes back to Dark.
  await app.click(`#tc-group [data-te="del"][data-id="${id}"]`);
  await app.click(`#tc-group [data-te="del-yes"][data-id="${id}"]`);
  await app.until("return (async () => { const s = (await window.ide.call('state')).settings; return !s.customThemes.length && s.theme === 'dark'; })()", 'the theme gone and Dark in effect');
  await app.until("!document.documentElement.dataset.palette && document.documentElement.dataset.theme === 'dark'", 'Dark on the page');
});

flow('a state from before a save that arrives during it leaves Settings on the saved theme, applied, renamed or picked (T-0898)', {}, async (app) => {
  const stale = () => app.evaluate("await window.ide.call('e2e:pushFirst', 'settings:save'); return 1;");
  const picker = "document.querySelector('[data-dd=\"set-theme-dd\"]').textContent";
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="display"]');
  await app.click('#tc-group [data-te="new"]');
  await app.click('#te [data-te="from"][data-id="ocean"]');
  await typeInto(app, '#te-name', 'Mine');
  await stale();
  await app.click('#te [data-te="apply"]');
  await app.until("return /^c-/.test((await window.ide.call('state')).settings.theme);", 'the theme saved');
  const id = (await settingsNow(app)).theme;
  await app.until(`!!document.querySelector('#tc-group .tc-row.on[data-id="${id}"]') && /Mine/.test(${picker})`, 'the new theme in the list and the picker', 10_000, `document.getElementById('tc-group').textContent + ' | ' + ${picker}`);
  // Renamed, and back to the list.
  await app.click(`#tc-group [data-te="edit"][data-id="${id}"]`);
  await typeInto(app, '#te-name', 'Yours');
  await stale();
  await app.click('#te [data-te="apply"]');
  await app.until(`/Yours/.test(document.querySelector('#tc-group .tc-row.on[data-id="${id}"]')?.textContent ?? '') && /Yours/.test(${picker})`, 'the new name in the list and the picker');
  // The form's own save: a pick from the list.
  await stale();
  await pickTheme(app, 'set-theme-dd', 'sand');
  await app.until(`/Sand/.test(${picker}) && !document.querySelector('#tc-group .tc-row.on')`, 'the picked theme in the picker');
  assert.equal((await settingsNow(app)).theme, 'sand');
});

flow('a custom theme starts from a built-in one, and a colour picked by hand shows at once and resets per token', {}, async (app) => {
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="display"]');
  await app.until("!!document.querySelector('#tc-group .lbl.muted') && !document.querySelector('#tc-group .tc-row')", 'no custom themes yet');
  // Two buttons (T-0651): Import has the file only, New theme what to start from only.
  const start = () => app.evaluate("return [document.querySelector('#te .te-hd h3').textContent, !!document.querySelector('#te [data-te-drop]'), document.querySelectorAll('#te .te-from').length > 1];");
  await app.click('#tc-group [data-te="import"]');
  assert.deepEqual(await start(), ['Import', true, false]);
  await app.click('#te [data-te="back"]');
  await app.click('#tc-group [data-te="new"]');
  assert.deepEqual(await start(), ['New theme', false, true]);
  await app.click('#te [data-te="from"][data-id="ocean"]');
  await app.until("document.querySelector('#te-name')?.value === 'Ocean'", 'a theme started from Ocean');
  const accentOf = "(/--accent:(#[0-9a-f]+)/.exec(document.querySelector('#te .te-ba .to .tmini').getAttribute('style'))?.[1] ?? '')";
  const ocean = await app.evaluate(`return ${accentOf};`);
  // The colour picker: a hex typed, then the hue moved by the keyboard, then the token's own value back.
  await app.click('#te [data-te="color"][data-tok="accent"]');
  await app.until("!!document.querySelector('.cpick .cp-hex')", 'the colour picker');
  await typeInto(app, '.cpick .cp-hex', '#ff00aa');
  await app.until(`${accentOf} === '#ff00aa' && !!document.querySelector('#te [data-tok="accent"].ed')`, 'the typed colour on the preview');
  // A press in the hex field's own menu is not one outside the picker.
  await app.evaluate("const e = document.querySelector('.cpick .cp-hex'), r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 8, clientY: r.top + 8 })); document.querySelector('#ctxmenu [data-v=\"paste\"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return 1;");
  assert.equal(await app.evaluate("return !!document.querySelector('.cpick') && !document.querySelector('#ctxmenu').hidden;"), true);
  await app.key('Escape', 'Escape', 27);
  await app.evaluate("document.querySelector('.cpick [data-cp=\"h\"]').focus(); return true;");
  await app.key('ArrowRight', 'ArrowRight', 39);
  await app.until(`!['#ff00aa', ''].includes(${accentOf})`, 'the hue moved');
  await app.click('.cpick [data-cp="reset"]');
  await app.until(`${accentOf} === '${ocean}' && !document.querySelector('#te [data-tok="accent"].ed')`, "Ocean's accent back");
  await app.key('Escape', 'Escape', 27);
  await app.until("!document.querySelector('.cpick') && !!document.querySelector('#te:not([hidden])')", 'the picker closed, the editor still open');
  // A group's hex field marks what is not a colour; the type changes the base the preview is drawn over.
  await typeInto(app, '#te-hex-surface', 'zzz');
  await app.until("!!document.querySelector('#te .te-hex.bad')", 'the bad hex marked');
  await app.click('#te button[data-segc="te-type"][data-v="light"]');
  await app.until("document.querySelector('#te .te-ba .to .tmini').dataset.theme === 'light'", 'the preview over the light base');
});

flow('the keyboard over Settings: Tab closes an open list, Escape closes one layer at a time, the colour picker keeps Tab inside (T-0323)', {}, async (app) => {
  await app.click('[data-action="open-settings"]');
  await app.until("!!document.getElementById('set-q')?.offsetParent", 'Settings');
  // The theme list open, Tab closes it and goes on to the next control; the arrows no longer reach the list.
  // (Not the font list: it waits on the system's fonts, which a macOS runner may not give.)
  await app.click('[data-action="pane"][data-id="display"]');
  await app.click('[data-dd="set-theme-dd"]');
  await app.until("!!document.querySelector('.menu.pop .menu-item')", 'the theme list');
  await app.key('Tab', 'Tab', 9);
  assert.deepEqual(await app.evaluate("const a = document.activeElement; return { list: !!document.querySelector('.menu.pop'), owner: a?.dataset.dd === 'set-theme-dd', sheet: !!a?.closest('#sheet') };"), { list: false, owner: false, sheet: true });
  await app.key('ArrowUp', 'ArrowUp', 38);
  assert.equal(await app.evaluate("!!document.activeElement?.closest('.menu, .pop')"), false);
  assert.equal(await app.evaluate("return document.documentElement.dataset.palette || '';"), '');

  // The Telegram warning over Settings: Escape closes it and gives the switch the focus; a second one closes Settings.
  await app.click('[data-action="pane"][data-id="integrations"]');
  await app.until("!!document.getElementById('tg-on')", 'the Telegram switch');
  await app.click('#tg-on');
  await app.until("!!document.querySelector('[data-action=\"tg-warn-yes\"]')", 'the warning');
  await app.key('Escape', 'Escape', 27);
  await app.until("!document.querySelector('[data-action=\"tg-warn-yes\"]')", 'the warning closed');
  await app.until("!!document.getElementById('set-q')?.offsetParent && document.activeElement?.id === 'tg-on'", 'Settings open, the Telegram switch focused');

  // The colour picker: Tab goes round its own controls; Escape after a colour picked focuses the swatch drawn again.
  await app.click('[data-action="pane"][data-id="display"]');
  await app.click('#tc-group [data-te="new"]');
  await app.click('#te [data-te="from"][data-id="ocean"]');
  await app.until("document.querySelector('#te-name')?.value === 'Ocean'", 'a theme started from Ocean');
  await app.click('#te [data-te="color"][data-tok="accent"]');
  await app.until("!!document.querySelector('.cpick .cp-hex')", 'the colour picker');
  await app.evaluate("document.querySelector('.cpick [data-cp=\"sv\"]').focus(); return 1;");
  const inside = [];
  for (let i = 0; i < 6; i++) { await app.key('Tab', 'Tab', 9); inside.push(await app.evaluate("!!document.activeElement?.closest('.cpick')")); }
  assert.deepEqual(inside, Array(6).fill(true), 'Tab stays in the picker');
  await typeInto(app, '.cpick .cp-hex', '#ff00aa');
  await app.until("!!document.querySelector('#te [data-tok=\"accent\"].ed')", 'the colour picked');
  await app.key('Escape', 'Escape', 27);
  await app.until("!document.querySelector('.cpick')", 'the picker closed');
  await app.until("!!document.activeElement?.matches('[data-te=\"color\"][data-tok=\"accent\"]')", 'the focus on the swatch');

  // Ctrl/Cmd+W closes the picker as Escape does, and Settings only on the next press (T-0636).
  await app.click('#te [data-te="color"][data-tok="accent"]');
  await app.until("!!document.querySelector('.cpick')", 'the picker again');
  await app.evaluate("document.querySelector('.cpick [data-cp=\"sv\"]').focus(); return 1;");
  const closeKey = () => app.key('KeyW', 'w', 87, process.platform === 'darwin' ? 4 : 2);
  await closeKey();
  await app.until("!document.querySelector('.cpick') && !!document.activeElement?.matches('[data-te=\"color\"][data-tok=\"accent\"]')", 'the picker closed, the focus on the swatch');
  assert.equal(await app.evaluate("!!document.getElementById('set-q')?.offsetParent"), true, 'Settings still open');
  await closeKey();
  await app.until("!document.getElementById('set-q')?.offsetParent", 'Settings closed');

  // Settings closed with the picker open takes the picker with it.
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="display"]');
  await app.until("!!document.querySelector('#te [data-te=\"color\"][data-tok=\"accent\"]')", 'the theme editor again');
  await app.click('#te [data-te="color"][data-tok="accent"]');
  await app.until("!!document.querySelector('.cpick')", 'the picker once more');
  await app.evaluate("document.querySelector('#sheet [data-action=\"close-settings\"]').click(); return 1;");
  await app.until("!document.getElementById('set-q')?.offsetParent", 'Settings closed');
  assert.equal(await app.evaluate("!!document.querySelector('.cpick')"), false, 'no picker left behind');
});

flow('a key-colour theme makes every token from three colours, and flatness takes depth away for all or per part', {}, async (app) => {
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="display"]');
  await app.click('#tc-group [data-te="new"]');
  await app.click('#te [data-te="keys"]');
  await app.until("!!document.querySelector('#te-key-bg') && /3/.test(document.querySelector('#te .och.o-key')?.textContent ?? '')", 'a key-colour theme from the theme in effect');
  const pv = "document.querySelector('#te .te-ba .to .tmini')";
  // A light background makes a light theme; light text on it is unreadable until the text key changes too.
  await typeInto(app, '#te-key-bg', '#f4f1ea');
  await app.until("!!document.querySelector('#te .te-warn')", 'the light text on the light background warned');
  await typeInto(app, '#te-key-fg', '#2b2a27');
  await typeInto(app, '#te-key-accent', 'b5562a');
  await app.until(`${pv}.dataset.theme === 'light' && /--bg-canvas:#f4f1ea/.test(${pv}.getAttribute('style')) && /--accent:#b5562a/.test(${pv}.getAttribute('style'))`, 'the preview made from the keys');
  assert.equal(await app.evaluate("return !document.querySelector('#te .te-warn') && !document.querySelector('#te .och.o-base');"), true);
  // Flatness for all: the parts follow it; one part set on its own says so and goes back to following.
  await typeInto(app, '#te-flat', '100');
  await app.until(`/--shadow-1:none/.test(${pv}.getAttribute('style')) && document.querySelector('#te-p-shadow').value === '100'`, 'no shadow, the parts following');
  await typeInto(app, '#te-p-shadow', '0');
  await app.until(`!/--shadow-1:/.test(${pv}.getAttribute('style')) && !!document.querySelector('#te [data-te="part-auto"][data-p="shadow"]')`, 'the shadow part on its own');
  await app.click('#te [data-te="part-auto"][data-p="shadow"]');
  await app.until(`/--shadow-1:none/.test(${pv}.getAttribute('style')) && !document.querySelector('#te [data-te="part-auto"]')`, 'the shadow part following again');
  // Applied: the page takes it, and the keys and the flatness are kept for the next edit.
  await app.click('#te [data-te="apply"]');
  await app.until(`document.documentElement.dataset.theme === 'light' && ${tokenOf('bg-canvas')} === '#f4f1ea' && ${tokenOf('shadow-1')} === 'none'`, 'the theme on the page');
  const c = (await settingsNow(app)).customThemes[0];
  assert.deepEqual([c.type, c.keys.bg, c.keys.accent, c.flat.all], ['light', '#f4f1ea', '#b5562a', 100]);
  await app.click(`#tc-group [data-te="edit"][data-id="${c.id}"]`);
  await app.until("document.querySelector('#te-key-bg')?.value === '#f4f1ea' && document.querySelector('#te-flat').value === '100'", 'the editor on the saved keys');
});

flow('Settings in a small window zoomed in keeps every row inside its card and does not scroll sideways', {}, async (app) => {
  await app.click('[data-action="open-settings"]');
  // 760×640 at 150% zoom is this much page.
  await app.size(507, 427);
  for (const id of ['accounts', 'ollama', 'models', 'workers', 'permissions', 'workspace', 'general', 'display', 'alerts', 'memory', 'integrations', 'about']) {
    await app.click(`[data-action="pane"][data-id="${id}"]`);
    await app.until(`document.querySelector('[data-action="pane"][data-id="${id}"]').classList.contains('on') && !!document.querySelector('.spanes .srow')`, `the ${id} pane`);
    // Every row and account card is inside the pane's column, and what a row holds is inside the row.
    const r = await app.evaluate(`const p = document.querySelector('.spanes'); const col = p.querySelector('.sinner').getBoundingClientRect();
      const past = (el, b) => { const e = el.getBoundingClientRect(); return e.width > 0 && (e.right > b.right + 1 || e.left < b.left - 1); };
      const out = [...p.querySelectorAll('.srow, .acc-card')].flatMap((row) => [...(past(row, col) ? [row] : []), ...[...row.children].filter((el) => past(el, row.getBoundingClientRect()))]).map((el) => el.className || el.tagName);
      return { sideways: p.scrollWidth - p.clientWidth, out };`);
    assert.deepEqual(r, { sideways: 0, out: [] }, id);
    // The volume slider keeps a length that can be dragged.
    if (id === 'alerts') assert.ok(await app.evaluate("return document.querySelector('.srow.vol .slider-wrap').getBoundingClientRect().width;") >= 120);
  }
  // The nav gave room, and the title stays whole next to Back.
  assert.deepEqual(await app.evaluate("const h = document.querySelector('.stopbar h1'); return [document.querySelector('.snav').offsetWidth, h.scrollWidth <= h.clientWidth && h.offsetWidth > 0];"), [168, true]);
});

flow('do-not-disturb hours are set in Settings and kept as times', {}, async (app) => {
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="alerts"]');
  // Typing marks what is not a time, for the eye and for a screen reader; leaving the field shows what is kept.
  const type = (id, v) => app.evaluate(`const el = document.getElementById(${JSON.stringify(id)}); el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('input', { bubbles: true })); return el.classList.contains('bad') + '/' + el.getAttribute('aria-invalid');`);
  const leave = (id) => app.evaluate(`const el = document.getElementById(${JSON.stringify(id)}); el.dispatchEvent(new Event('change', { bubbles: true })); return el.value + '|' + el.classList.contains('bad') + '/' + el.getAttribute('aria-invalid');`);
  assert.equal(await type('set-qfrom', 'late'), 'true/true');
  assert.equal(await leave('set-qfrom'), '|false/null');
  assert.equal(await type('set-qfrom', '22'), 'false/null');
  assert.equal(await leave('set-qfrom'), '22:00|false/null');
  // One time alone switches nothing on: the empty side is marked, and its placeholder does not read as a time.
  assert.equal(await app.evaluate("const el = document.getElementById('set-qto'); return el.placeholder + '|' + el.getAttribute('aria-invalid');"), '--:--|true');
  // A slip of the hand does not switch the hours off: the time in use comes back.
  assert.equal(await type('set-qfrom', '22:6x'), 'true/true');
  assert.equal(await leave('set-qfrom'), '22:00|false/null');
  assert.equal(await type('set-qto', '7:30'), 'false/null');
  assert.equal(await leave('set-qto'), '07:30|false/null');
  // "Notify when a task ends" is off here: its sound cannot be chosen or tried until the switch is on.
  const dsound = "return [...document.querySelectorAll('[data-needs=set-nres] button')].map((b) => b.disabled).join() + '|' + document.querySelector('[data-needs=set-nres]').classList.contains('off');";
  assert.match(await app.evaluate(dsound), /^true(,true)+\|true$/);
  await app.click('#set-nres');
  assert.match(await app.evaluate(dsound), /^false(,false)+\|false$/);
  const s = await app.until("return (await window.ide.call('state')).settings.quietTo === '07:30' && (await window.ide.call('state'));", 'the hours saved');
  assert.equal(s.settings.quietFrom, '22:00');
  // The harness saves the old `notifications: false`, which turns task-end notifications off too (notifyDoneFrom); the click turns them on.
  assert.equal(s.settings.notifyDone, true);
  assert.equal(s.settings.notifications, false);
});

{
  const at = (mins) => new Date(Date.now() + mins * 60_000).toISOString();
  const win = (utilization, resetsAt) => ({ utilization, resetsAt });
  const acc = (id, label, x) => ({ id, label, kind: 'token', plan: 'team', provider: 'claude', tokenEnc: '', planLabel: null, windowMins: null, usageSource: 'probe', limitedUntil: null, lastAssignedAt: null, lastError: null, usageBackoffUntil: null, usageUpdatedAt: at(-2), ...x });
  const accounts = [
    acc('a', 'Team A', { fiveHour: win(86, at(70)), sevenDay: win(41, at(4500)) }),
    acc('b', 'Team B', { fiveHour: win(42, at(125)), sevenDay: win(100, at(1800)), limitedUntil: at(1800) }),
    acc('c', 'Team C', { fiveHour: win(20, at(200)), sevenDay: win(null, null), lastError: 'Usage lookup failed (500)', usageUpdatedAt: at(-26) }),
  ];
  flow('the usage widget shows rings alone, the warning chip says when a used-up account comes back, and its popover says when it refreshes and refreshes by hand', { settings: { accounts, usageRefreshMins: 15 } }, async (app) => {
    await app.until("document.querySelectorAll('#usage .uacct').length === 3", 'the rings');
    // The toolbar: no figures in words by the rings; the used-up account is red and the chip says when it comes back; a failed read marked.
    assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#usage .uacct')].map((u) => [u.classList.contains('limited'), u.classList.contains('failed')])"),
      [[false, false], [true, false], [false, true]]);
    await app.until("!document.querySelector('#usage-warn').hidden", 'the limit chip');
    // From the time the account was given, not from now: the two can fall on either side of a minute.
    const back = await app.evaluate("const d = new Date(" + JSON.stringify(accounts[1].limitedUntil) + "); return d.toLocaleDateString('en-US', { weekday: 'short' }) + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });");
    // The label names the whole moment and its zone.
    const full = await app.evaluate("return new Intl.DateTimeFormat('en-US', { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'shortOffset' }).format(new Date(" + JSON.stringify(accounts[1].limitedUntil) + "));");
    assert.deepEqual(await app.evaluate("const c = document.querySelector('#usage-warn'); return [c.dataset.tone, c.textContent, c.getAttribute('aria-label')];"),
      ['danger', `Limit · ${back}`, `Usage warning · Team B · Limit · ${full}`]);
    assert.doesNotMatch(await app.evaluate("document.querySelector('#usage').textContent"), /%/);
    // The popover, with the foot: the last round, one of three failed, the interval chosen.
    await app.evaluate("document.querySelector('#usage .uacct').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); return 1;");
    await app.until("!document.querySelector('#usage-pop').hidden && !!document.querySelector('#usage-pop .ufoot')", 'the popover foot');
    // Who failed comes first with its mark, then when; the line is not cut (T-0352).
    assert.match(await app.evaluate("document.querySelector('#usage-pop .uft').textContent"), /^1 of 3 failed·.+$/);
    assert.deepEqual(await app.evaluate("const l = document.querySelector('#usage-pop .uft'); return [!!l.querySelector('.sym'), [...l.children].every((c) => c.scrollWidth <= c.clientWidth)];"), [true, true]);
    // The interval is one chip, 24px high; pressed, the foot is the choices.
    assert.deepEqual(await app.evaluate("const b = document.querySelector('#usage-pop .uevery'); return [b.textContent.trim(), b.getAttribute('aria-label'), b.offsetHeight >= 24];"), ['15 min', 'Refresh usage every: 15 min', true]);
    // The rings are a button that opens the dialog, and each bar is a meter with its value.
    assert.deepEqual(await app.evaluate("const u = document.querySelector('#usage'); return [u.getAttribute('role'), u.getAttribute('aria-expanded'), u.getAttribute('aria-controls')];"), ['button', 'true', 'usage-pop']);
    assert.equal(await app.evaluate("[...document.querySelectorAll('#usage-pop .uw .meter')].every((m) => m.getAttribute('role') === 'meter' && (m.hasAttribute('aria-valuenow') || m.hasAttribute('aria-valuetext')))"), true);
    // Pressed, the chip drops the list of intervals with the one in use ticked and focused; the popover stays open (T-0359).
    const list = "document.querySelector('.menu.pop[role=\"listbox\"]')";
    await app.click('#usage-pop .uevery');
    await app.until(`${list}?.querySelector('[aria-selected="true"]')?.dataset.v === '15'`, 'the interval list with 15 min ticked');
    assert.deepEqual(await app.evaluate(`const l = ${list}, c = document.querySelector('#usage-pop .uevery'); return [c.getAttribute('aria-haspopup'), c.getAttribute('aria-expanded'), l.getAttribute('aria-label'), [...l.querySelectorAll('[role="option"]')].map((o) => o.textContent.trim()).join(), document.activeElement === l.querySelector('[aria-selected="true"]'), !document.querySelector('#usage-pop').hidden];`),
      ['listbox', 'true', 'Refresh usage every', '5 min,15 min,30 min,By hand', true, true]);
    // The whole list is in the window and needs no scroll of its own.
    assert.deepEqual(await app.evaluate(`const l = ${list}, r = l.getBoundingClientRect(); return [r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, l.scrollHeight <= l.clientHeight + 1];`), [true, true]);
    // Escape closes the list alone and the focus is back on the chip; the chip again closes it too.
    await app.key('Escape', 'Escape', 27);
    await app.until(`!${list} && document.activeElement === document.querySelector('#usage-pop .uevery')`, 'the list closed by Escape, the focus on the chip');
    assert.deepEqual(await app.evaluate("const p = document.querySelector('#usage-pop'); return [!p.hidden && p.classList.contains('on'), p.querySelector('.uevery').getAttribute('aria-expanded')];"), [true, 'false']);
    await app.click('#usage-pop .uevery');
    await app.until(`!!${list}`, 'the list open again');
    await app.click('#usage-pop .uevery');
    await app.until(`!${list}`, 'the list closed by its chip');
    // The failed account keeps its figures, dimmed, and the week it has no figure for says so.
    assert.deepEqual(await app.evaluate("const c = document.querySelector('#usage-pop .ua[data-id=\"c\"]'); return [c.classList.contains('old'), !!c.querySelector('time.old'), !!c.querySelector('.meter.none'), c.querySelector('.uw:last-of-type small').textContent];"),
      [true, true, true, 'No figure']);
    // Only by hand: saved, and no next round.
    // With the keys: an arrow on the chip opens the list, the arrows move in it and Enter takes the choice.
    await app.key('ArrowDown', 'ArrowDown', 40);
    await app.until(`document.activeElement === ${list}?.querySelector('[data-v="15"]')`, 'the list opened by an arrow key');
    await app.key('ArrowDown', 'ArrowDown', 40);
    await app.key('ArrowDown', 'ArrowDown', 40);
    await app.until(`document.activeElement === ${list}?.querySelector('[data-v="0"]')`, 'the last interval focused');
    await app.key('Enter', 'Enter', 13);
    await app.until("const s = await window.ide.call('state'); return s.settings.usageRefreshMins === 0 && s.usageClock.nextAt === null;", 'only by hand');
    // The list is gone, the chip reads the choice (drawn again after the state came) and has the focus.
    await app.until(`!${list} && document.querySelector('#usage-pop .uevery').textContent.trim() === 'By hand' && document.activeElement === document.querySelector('#usage-pop .uevery')`, 'the chip with the new interval and the focus');
    assert.equal(await app.evaluate("const p = document.querySelector('#usage-pop'); return !p.hidden && p.classList.contains('on');"), true);
    // A refresh by hand runs a round.
    const before = await app.evaluate("return (await window.ide.call('state')).usageClock.checkedAt;");
    // eslint-disable-next-line no-restricted-syntax -- a round in the same millisecond as the last would leave checkedAt the same, so the wait below could not see it.
    await app.evaluate("await new Promise((r) => setTimeout(r, 20)); document.querySelector('#usage-pop .ubtn').click(); return 1;");
    await app.until(`return (await window.ide.call('state')).usageClock.checkedAt !== ${JSON.stringify(before)};`, 'a new round');
    // A click on refresh leaves the focus in the popover; it still closes as the pointer leaves, by a press outside, and by Escape.
    const shut = "document.querySelector('#usage-pop').hidden || !document.querySelector('#usage-pop').classList.contains('on')";
    const openAndRefresh = async () => {
      await app.until(`return (await window.ide.call('state')).usageClock.running === false;`, 'no round running');
      await app.hover('#usage .uacct');
      await app.until("!document.querySelector('#usage-pop').hidden && document.querySelector('#usage-pop').classList.contains('on')", 'the popover open');
      await app.hover('#usage-pop .ubtn');
      const p = await app.evaluate("const r = document.querySelector('#usage-pop .ubtn').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };");
      await app.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...p, button: 'left', buttons: 1, clickCount: 1 });
      await app.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...p, button: 'left', buttons: 0, clickCount: 1 });
      assert.equal(await app.evaluate("document.activeElement?.closest('#usage-pop') ? 'in' : 'out'"), 'in');
    };
    // Low on the left of the content, away from the popover (it hangs below the rings, on the right).
    const far = await app.evaluate("const r = document.querySelector('.content').getBoundingClientRect(); return { x: Math.round(r.left + 40), y: Math.round(r.bottom - 60) };");
    await app.key('Escape', 'Escape', 27);
    await app.until(`return ${shut};`, 'the popover closed before');
    await openAndRefresh();
    await app.hover(far);
    await app.until(`return ${shut};`, 'the popover closed as the pointer left');
    // The round's answer comes after the pointer left: the popover stays closed.
    await app.until(`return (await window.ide.call('state')).usageClock.running === false;`, 'the round done');
    assert.equal(await app.evaluate(`return ${shut};`), true);
    await openAndRefresh();
    await app.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...far, button: 'left', buttons: 1, clickCount: 1 });
    await app.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...far, button: 'left', buttons: 0, clickCount: 1 });
    // At once, not by the pointer's leave a moment later.
    assert.equal(await app.evaluate(`return ${shut};`), true, 'the popover closed by a press outside');
    await openAndRefresh();
    await app.key('Escape', 'Escape', 27);
    await app.until(`return ${shut};`, 'the popover closed by Escape');
    // A press outside closes the list and the popover together.
    await openAndRefresh();
    await app.click('#usage-pop .uevery');
    await app.until(`!!${list}`, 'the list open before the press outside');
    await app.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...far, button: 'left', buttons: 1, clickCount: 1 });
    await app.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...far, button: 'left', buttons: 0, clickCount: 1 });
    assert.deepEqual(await app.evaluate(`return [!${list}, ${shut}];`), [true, true]);
    // The popover's buttons are reached with the keyboard from the rings, and Escape brings the focus back.
    await app.evaluate("document.querySelector('#usage').focus(); document.querySelector('#usage').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); return 1;");
    assert.equal(await app.evaluate("document.activeElement?.closest('#usage-pop') ? 'in' : 'out'"), 'in');
    // A narrow window keeps the rings alone; in a short one (a small window zoomed in) the popover scrolls, so its foot is reached.
    await app.key('Escape', 'Escape', 27);
    await app.until(`return ${shut};`, 'the popover closed before the narrow window');
    await app.size(900, 427);
    await app.until("getComputedStyle(document.querySelector('#usage-warn .ut')).display === 'none'", 'the chip with its icon alone in a narrow window');
    assert.deepEqual(await app.evaluate("const r = document.querySelector('#usage-warn').getBoundingClientRect(); return [r.width, r.height];"), [32, 32]);
    await app.hover('#usage .uacct');
    await app.until("!document.querySelector('#usage-pop').hidden && document.querySelector('#usage-pop').classList.contains('on')", 'the popover open in the short window');
    assert.deepEqual(await app.evaluate(`const p = document.querySelector('#usage-pop'), b = p.querySelector('.ubtn');
      const inside = p.getBoundingClientRect().bottom <= innerHeight, scrolls = p.scrollHeight > p.clientHeight;
      b.scrollIntoView({ block: 'nearest' });
      return { inside, scrolls, foot: b.getBoundingClientRect().bottom <= innerHeight };`), { inside: true, scrolls: true, foot: true });
  });

  flow('past the warning threshold a chip says the window, its use and when it runs out; it opens the popover, notifies once and follows the settings', { settings: { accounts: [accounts[0], accounts[2]] } }, async (app) => {
    await app.until("document.querySelectorAll('#usage .uacct').length === 2", 'the rings');
    // 86% is under the 90% threshold, but at this pace the window runs out before its reset: the chip ahead of the
    // threshold (T-0579), named as a forecast, with no OS notification.
    await app.until("!document.querySelector('#usage-warn').hidden", 'the chip ahead of the threshold');
    assert.deepEqual(await app.evaluate("const c = document.querySelector('#usage-warn'); return [c.hasAttribute('data-early'), c.dataset.tone, /^5h 86% · /.test(c.textContent), c.getAttribute('aria-label').startsWith('Usage forecast · Team A · 5h 86% · Runs out ')];"), [true, 'warning', true, true]);
    assert.deepEqual(await app.evaluate("return window.ide.call('e2e:usageNotes');"), []);
    const reset = JSON.stringify(accounts[0].fiveHour.resetsAt);
    // A session reports 91%: the chip, in orange, with the forecast (the 5h window began 230 min ago, so 9% more lasts about 23 min).
    await app.evaluate(`await window.ide.call('e2e:usage', 'a', 91, ${reset}); return 1;`);
    await app.until("!document.querySelector('#usage-warn').hidden && !document.querySelector('#usage-warn').hasAttribute('data-early') && document.querySelector('#usage-warn').textContent.startsWith('5h 91%')", 'the warning chip');
    assert.deepEqual(await app.evaluate("const c = document.querySelector('#usage-warn'); return [c.dataset.tone, c.getAttribute('aria-label').startsWith('Usage warning · Team A')];"), ['warning', true]);
    const chip = await app.evaluate("document.querySelector('#usage-warn').textContent");
    // A forecast past midnight names its day ("Fri 00:14"), so the flow passes at any hour.
    assert.match(chip, /^5h 91% · (?:[A-Z][a-z]{2} )?\d\d:\d\d$/);
    const runsOut = await app.evaluate("return new Date(Date.now() + 23 * 60_000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });");
    const mins = (hm) => { const [, h, m] = /(\d+):(\d+)/.exec(hm); return Number(h) * 60 + Number(m); };
    const off = Math.abs(mins(chip.split(' · ')[1]) - mins(runsOut)) % (24 * 60);
    assert.ok(Math.min(off, 24 * 60 - off) <= 2, 'the forecast about 23 min away');
    // One OS notification for the crossing, none for a later reading in the same window.
    assert.deepEqual(await app.evaluate("return window.ide.call('e2e:usageNotes');"), [`Team A 5h 91% · runs out ${chip.split(' · ')[1]}`]);
    await app.evaluate(`await window.ide.call('e2e:usage', 'a', 93, ${reset}); return 1;`);
    await app.until("document.querySelector('#usage-warn').textContent.startsWith('5h 93%')", 'the chip at 93%');
    assert.deepEqual(await app.evaluate("return window.ide.call('e2e:usageNotes');"), [`Team A 5h 91% · runs out ${chip.split(' · ')[1]}`]);
    // A click opens the popover and holds it: the account is marked, its window's note is orange, the forecast follows.
    await app.click('#usage-warn');
    await app.until("!document.querySelector('#usage-pop').hidden && document.querySelector('#usage-pop').classList.contains('on')", 'the popover from the chip');
    assert.deepEqual(await app.evaluate("const a = document.querySelector('#usage-pop .ua[data-id=\"a\"]'), c = document.querySelector('#usage-pop .ua[data-id=\"c\"]'); return [a.classList.contains('warn'), !!a.querySelector('.uw small.warn'), c.classList.contains('warn'), document.querySelector('#usage-warn').getAttribute('aria-expanded')];"),
      [true, true, false, 'true']);
    // The forecast sits under its own window's bar, from the window average (two readings are too close for a pace),
    // and its tooltip names the date and the zone.
    const fc = await app.evaluate("const f = document.querySelector('#usage-pop .ua[data-id=\"a\"] .uw .ufc.warn'); return { text: f.textContent, basis: f.dataset.basis, title: f.dataset.tip, win: f.parentElement.querySelector('.wl').textContent };");
    assert.match(fc.text, /^Runs out (\w{3} )?\d\d:\d\d$/);
    assert.deepEqual([fc.basis, fc.win], ['window', '5h']);
    assert.match(fc.title, /^Window average · \w{3}, \w{3} \d{1,2}, \d{4}, \d\d:\d\d (GMT|UTC)/);
    const far = await app.evaluate("const r = document.querySelector('.content').getBoundingClientRect(); return { x: Math.round(r.left + 40), y: Math.round(r.bottom - 60) };");
    await app.hover('#usage .uacct');
    await app.hover(far);
    await app.until("document.querySelector('#usage-pop').matches(':not(:hover)')", 'the pointer away');
    assert.equal(await app.evaluate("document.querySelector('#usage-pop').hidden || !document.querySelector('#usage-pop').classList.contains('on')"), false, 'held open as the pointer leaves');
    await app.click('#usage-warn');
    await app.until("document.querySelector('#usage-pop').hidden || !document.querySelector('#usage-pop').classList.contains('on')", 'closed by the chip again');
    // Ctrl/Cmd+Shift+U: open with the focus in it, and shut again.
    const mod = process.platform === 'darwin' ? 4 : 2;
    await app.key('KeyU', 'U', 85, mod | 8);
    await app.until("!document.querySelector('#usage-pop').hidden && !!document.activeElement?.closest('#usage-pop')", 'the popover with the focus in it');
    await app.key('KeyU', 'U', 85, mod | 8);
    await app.until("document.querySelector('#usage-pop').hidden || !document.querySelector('#usage-pop').classList.contains('on')", 'closed by the keys again');
    // Settings > Accounts: the group, with 90% chosen; without the forecast the chip keeps the window and its use; at 95% it goes.
    await app.click('[data-action="open-settings"]');
    await app.click('[data-action="pane"][data-id="accounts"]');
    await app.until("!!document.querySelector('[data-segc=\"set-uwarn\"][aria-checked=\"true\"]')", 'the threshold');
    assert.deepEqual(await app.evaluate("[document.querySelector('[data-segc=\"set-uwarn\"][aria-checked=\"true\"]').dataset.v, document.querySelector('#set-ufc').checked, document.querySelector('#set-unoti').checked, document.querySelector('#set-uswitch').checked]"),
      ['90', true, true, false]);
    await app.click('#set-ufc');
    await app.until("document.querySelector('#usage-warn').textContent === '5h 93%'", 'the chip without the forecast');
    await app.click('[data-segc="set-uwarn"][data-v="95"]');
    await app.until("return (await window.ide.call('state')).settings.usageWarnAt === 95 && document.querySelector('#usage-warn').hidden;", 'no chip under 95%');
  });

  // T-0579: under the threshold the chip is there only for an account that runs out before its reset.
  const calm = [
    acc('a', 'Team A', { fiveHour: win(30, at(70)), sevenDay: win(41, at(4500)), paused: false, pausedUntil: null }),
    acc('b', 'Team B', { fiveHour: win(20, at(290)), sevenDay: win(null, null), paused: false, pausedUntil: null }),
  ];
  flow('under the threshold the chip shows only for an account forecast to run out before its reset, and goes with the forecast setting or the account switched off (T-0579)', { settings: { accounts: calm } }, async (app) => {
    await app.until("document.querySelectorAll('#usage .uacct').length === 2", 'the rings');
    // Team A lasts at its pace; Team B's window is ten minutes old, too little for a forecast: no chip.
    assert.equal(await app.evaluate("document.querySelector('#usage-warn').hidden"), true);
    const use = (id, pct, mins) => app.evaluate(`await window.ide.call('e2e:usage', '${id}', ${pct}, ${JSON.stringify(at(mins))}); return 1;`);
    // 60% ten minutes into a window would run out soon, but that is too little to go by: still none.
    await use('b', 60, 290);
    await app.until("return (await window.ide.call('state')).accounts.find((a) => a.id === 'b').fiveHour.utilization === 60;", "Team B's reading");
    assert.equal(await app.evaluate("document.querySelector('#usage-warn').hidden"), true);
    // Team A at 86% with 70 min to its reset: the last 14% go in well under an hour.
    await use('a', 86, 70);
    await app.until("!document.querySelector('#usage-warn').hidden", 'the chip ahead of the threshold');
    assert.deepEqual(await app.evaluate("const c = document.querySelector('#usage-warn'); return [c.hasAttribute('data-early'), /^5h 86% · (?:[A-Z][a-z]{2} )?\\d\\d:\\d\\d$/.test(c.textContent), c.querySelector('use')?.getAttribute('href')];"), [true, true, '#s-alert']);
    // Without the run-out forecast there is nothing to show under the threshold; with it again, the chip is back.
    await app.evaluate("await window.ide.call('settings:save', { usageForecast: false }); return 1;");
    await app.until("document.querySelector('#usage-warn').hidden", 'no chip without the forecast');
    await app.evaluate("await window.ide.call('settings:save', { usageForecast: true }); return 1;");
    await app.until("!document.querySelector('#usage-warn').hidden", 'the chip again');
    // The account switched off: gone at once.
    await app.evaluate("await window.ide.call('account:assign', 'a', 'off'); return 1;");
    await app.until("document.querySelector('#usage-warn').hidden", 'no chip for an account that is off');
    // Settings > Accounts: the hold is off at first, an hour before the run-out; both are saved.
    await app.click('[data-action="open-settings"]');
    await app.click('[data-action="pane"][data-id="accounts"]');
    await app.until("!!document.querySelector('#set-uhold')", 'the hold switch');
    assert.deepEqual(await app.evaluate("[document.querySelector('#set-uhold').checked, [...document.querySelectorAll('[data-segc=\"set-uholdat\"]')].map((b) => b.dataset.v + ':' + b.textContent.trim() + ':' + b.getAttribute('aria-checked'))]"),
      [false, ['30:30 min before:false', '60:1 h before:true', '120:2 h before:false']]);
    await app.click('#set-uhold');
    await app.click('[data-segc="set-uholdat"][data-v="120"]');
    await app.until("return (({ usageHold, usageHoldAt }) => usageHold === true && usageHoldAt === 120)((await window.ide.call('state')).settings);", 'the hold saved');
    // Narrow: the new rows stay inside the sheet.
    await app.size(900, 700);
    await app.until("window.innerWidth === 900", 'the narrow window');
    assert.deepEqual(await app.evaluate("const p = document.querySelector('#set-uhold').closest('.pane'); return [p.scrollWidth > p.clientWidth, document.documentElement.scrollWidth > innerWidth];"), [false, false]);
  });

  const two = [
    acc('a', 'Team A', { fiveHour: win(30, at(70)), sevenDay: win(41, at(4500)), paused: false, pausedUntil: null }),
    acc('b', 'Team B', { fiveHour: win(12, at(125)), sevenDay: win(20, at(1800)), paused: true, pausedUntil: null }),
  ];
  flow('an account is switched off in Settings: its ring leaves the toolbar, and with none on the app warns and turns all on again', { settings: { accounts: two } }, async (app) => {
    // One ring for the account that is on, a count for the one that is off.
    await app.until("document.querySelectorAll('#usage .uacct').length === 1", 'one ring');
    assert.equal(await app.evaluate("document.querySelector('#usage .ucount')?.textContent"), '+1');
    await app.click('[data-action="open-settings"]');
    await app.click('[data-action="pane"][data-id="accounts"]');
    await app.until("document.querySelectorAll('.acc-card').length === 2", 'the account cards');
    assert.deepEqual(await app.evaluate("[...document.querySelectorAll('.acc-card')].map((c) => [c.classList.contains('off'), c.querySelector('[data-segc][aria-checked=\"true\"]').dataset.v, c.querySelector('.acc-state')?.textContent ?? ''])"),
      [[false, 'on', ''], [true, 'off', 'Off']]);
    assert.match(await app.evaluate("document.querySelector('.pane[data-pane=\"accounts\"] .scap small').textContent"), /^On 1 \/ 2$/);
    // The switch is a radio group with a name, reached with the keyboard.
    assert.equal(await app.evaluate("document.querySelector('.acc-card [role=radiogroup]').getAttribute('aria-label')"), 'Team A task assignment');
    // Off for an hour: saved with its end, and shown until when.
    await app.click('.acc-card [data-segc="acc-assign-a"][data-v="hour"]');
    await app.until("const s = await window.ide.call('state'); const a = s.accounts.find((x) => x.id === 'a'); return a.paused && !!a.pausedUntil;", 'Team A off for an hour');
    // Every account off: a warning in the toolbar, on the pane and above the chat's composer; no failure.
    await app.until("!!document.querySelector('#usage .uwarn')", 'the toolbar warning');
    assert.equal(await app.evaluate("document.querySelector('#usage .uwarn').textContent"), 'No account on');
    await app.until("!!document.querySelector('.acc-banner[role=alert]')", 'the banner');
    assert.match(await app.evaluate("document.querySelector('.acc-banner').textContent"), /^No account on · 0 waiting/);
    assert.equal(await app.evaluate("document.querySelector('#chat-off').hidden"), false);
    assert.equal(await app.evaluate("!!document.querySelector('#chat-off button[data-v=\"accounts\"] svg use[href=\"#s-person\"]')"), true);
    // Turn all on: both on, saved, and the rings back.
    await app.click('.acc-banner [data-action="acc-resume-all"]');
    await app.until("const s = await window.ide.call('state'); return s.accounts.every((x) => !x.paused);", 'every account on');
    await app.until("!document.querySelector('.acc-banner') && document.querySelector('#chat-off').hidden", 'the warnings gone');
    await app.until("document.querySelectorAll('#usage .uacct').length === 2 && !document.querySelector('#usage .ucount')", 'both rings');
  });
}

flow('the repository list has columns, the sidebar sums up before a pick, and Settings folds what is fine', { repos: ['demo', 'web'] }, async (app) => {
  // Wide enough for every column (a narrow list drops the path, then the branch).
  await app.size(1440);
  await app.click('button[data-v="repo"]');
  await app.until("document.querySelectorAll('#repo-main .li.repo').length === 2", 'the two repositories');
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#repo-main .li.repo')].map((r) => [r.querySelector('.c-br').textContent, r.querySelector('.c-path').textContent.endsWith('demo') || r.querySelector('.c-path').textContent.endsWith('web')])"), [['main', true], ['main', true]]);
  assert.equal(await app.evaluate("document.querySelector('#repo-main .li-cols').innerText.replace(/\\s+/g, ' ').trim()"), 'Name Default branch Path');
  // Nothing picked: a summary, not an empty sidebar.
  assert.equal(await app.evaluate("document.querySelector('#repo-ins .kv').innerText.replace(/\\s+/g, ' ').trim()"), 'Repositories 2 Running tasks 0 PRs in review 0');
  // A row with a pill keeps its branch and path under the header's: the header and the rows share one grid.
  await app.say('@fake task demo Keep the columns\n@@fake wait 60000');
  await app.until("!!document.querySelector('#repo-main .li.repo .r .pill')", 'the running pill on a repository row');
  const xs = await app.evaluate("const x = (el, c) => Math.round(el.querySelector(c).getBoundingClientRect().left); return [document.querySelector('#repo-main .li-cols'), ...document.querySelectorAll('#repo-main .li.repo')].map((el) => [x(el, '.c-br'), x(el, '.c-path')]);");
  assert.deepEqual(xs.slice(1), [xs[0], xs[0]], `columns at ${JSON.stringify(xs)}`);
  // Settings: every check is fine, so the status is one line; the home folder shows both of its ends.
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="about"]');
  await app.until("!!document.querySelector('#pre-rows .ssum')", 'the status on one line');
  assert.match(await app.evaluate("[...document.querySelectorAll('#pre-rows .ssum .pill')].map((p) => p.textContent).join()"), /^All \d OK$/);
  const home = await app.evaluate("[document.querySelector('#set-home').value, document.querySelector('#set-home-v').textContent]");
  assert.ok(home[1].includes('…') && home[0].endsWith(home[1].split('…').pop()), `home shown as ${home[1]}`);
});

flow('a token that is none is said in the add form and marks its field until it is typed again (UI audit 26)', {}, async (app) => {
  const type = (v) => app.evaluate(`const el = document.getElementById('acc-token'); el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  const form = "return [document.getElementById('acc-add-err').textContent.includes('sk-ant-'), document.getElementById('acc-token').getAttribute('aria-invalid'), document.getElementById('acc-token').value, document.querySelectorAll('#toasts .toast').length];";
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="accounts"]');
  await type('wrong');
  await app.click('#acc-add-btn');
  await app.until("!!document.querySelector('#acc-add-err .err-line')", 'the error in the form');
  assert.deepEqual(await app.evaluate(form), [true, 'true', 'wrong', 0]);
  await type('wrong again');
  assert.deepEqual(await app.evaluate(form), [false, null, 'wrong again', 0]);
  // Another way to sign in is another form: the error does not follow there, nor to the next opening.
  await app.click('#acc-add-btn');
  await app.until("!!document.querySelector('#acc-add-err .err-line')", 'the error again');
  await app.click('button[data-segc="acc-kind"][data-v="login"]');
  assert.equal(await app.evaluate("return document.getElementById('acc-add-err').textContent;"), '');
});

flow('rows under a switch that is off are dimmed and do not answer, and do again once it is on (UI audit 45)', { settings: { voiceOn: false, mascot: false, usageHold: false } }, async (app) => {
  const rows = (id) => `return [...document.querySelectorAll('[data-needs="${id}"]')].map((r) => r.classList.contains('off') + ' ' + [...r.querySelectorAll('button, input')].every((c) => c.disabled));`;
  await app.click('[data-action="open-settings"]');
  for (const [pane, id, n] of [['accounts', 'set-uhold', 1], ['voice', 'set-von', 9], ['display', 'set-msc', 4]]) {
    await app.click(`[data-action="pane"][data-id="${pane}"]`);
    const off = await app.evaluate(rows(id));
    assert.ok(off.length >= n && off.every((x) => x === 'true true'), `${id} off: ${off.join()}`);
    await app.click(`#${id}`);
    const on = await app.evaluate(rows(id));
    assert.ok(on.length === off.length && on.every((x) => x.startsWith('false')), `${id} on: ${on.join()}`);
  }
});

flow('Escape in the Settings search clears it first and closes Settings next, and the window has a name', {}, async (app) => {
  const seen = "return [document.getElementById('sheet').hidden, document.getElementById('set-q')?.value, [...document.querySelectorAll('.snav-i')].filter((b) => !b.hidden).length];";
  await app.click('[data-action="open-settings"]');
  assert.equal(await app.evaluate("const s = document.getElementById('sheet'); return document.getElementById(s.getAttribute('aria-labelledby'))?.textContent.trim();"), 'Settings');
  await app.evaluate("const el = document.getElementById('set-q'); el.focus(); el.value = 'jira'; el.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  assert.equal((await app.evaluate(seen))[2], 1);
  await app.key('Escape', 'Escape', 27);
  assert.deepEqual(await app.evaluate(seen), [false, '', 13]);
  await app.key('Escape', 'Escape', 27);
  await app.until("document.getElementById('sheet').hidden", 'Settings closed');
});

flow('the stay-awake switch is in Settings and holds the computer awake only while it is on and a Worker works', {}, async (app) => {
  const held = () => app.evaluate("return await window.ide.call('e2e:awake');");
  assert.equal(await held(), false);
  // A Worker waiting on an approval is still working.
  await app.say(['@fake task - Update the changelog', '@@fake permission npm install left-pad'].join('\n'));
  await app.until("!!document.querySelector('#chat-tray .dec')", 'the decision waiting');
  await app.until("return await window.ide.call('e2e:awake');", 'the computer held awake');
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="workers"]');
  assert.equal(await app.evaluate("const el = document.getElementById('set-awake'); return el.checked + '|' + el.closest('.srow').querySelector('.lbl [data-tip]')?.dataset.tip;"), 'true|undefined');
  await app.click('#set-awake');
  await app.until("return (await window.ide.call('state')).settings.keepAwake === false;", 'the switch saved off');
  assert.equal(await held(), false);
  await app.click('#set-awake');
  await app.until("return (await window.ide.call('state')).settings.keepAwake === true;", 'the switch saved on');
  await app.until("return await window.ide.call('e2e:awake');", 'the computer held awake again');
});

{
  const now = new Date().toISOString();
  const seeded = (id, model) => ({ id, title: id, model, accountId: null, sessionId: null, cwd: '', repo: 'demo', status: 'idle', statusText: '', contextTokens: 150_000, taskIds: [], createdAt: now, lastActiveAt: now, knowledge: '' });
  const state = JSON.stringify({ version: 1, counters: { task: 1, worker: 3 }, workers: [seeded('W-01', 'claude-opus-5-5'), seeded('W-02', 'gpt-5.5-codex')], tasks: [] });
  flow('the Worker context limit is picked in Settings and shown on the Workers, without one for a Codex Worker (T-0727)', { files: { 'data/state.json': state } }, async (app) => {
    const tip = (id) => `document.querySelector('#wk-list .wrow[data-id="${id}"] .ctxm')?.dataset.tip`;
    await app.click('#views button[data-v="worker"]');
    await app.until(`${tip('W-01')} === 'Context 150K / 175K' && ${tip('W-02')} === 'Context 150K'`, 'the contexts, one with its limit');
    assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#wk-list .ctxm')].map((e) => [e.classList.contains('warn'), !!e.querySelector('.ring')])"), [[true, true], [false, false]]);
    await app.click('[data-action="open-settings"]');
    await app.click('[data-action="pane"][data-id="workers"]');
    assert.deepEqual(await app.evaluate("[...document.querySelectorAll('[data-segc=\"set-wctx\"]')].map((b) => b.textContent.trim() + (b.getAttribute('aria-checked') === 'true' ? '*' : ''))"),
      ['150K', '175K*', '256K', '400K', '600K', '967K']);
    await app.click('[data-segc="set-wctx"][data-v="256000"]');
    await app.until("return (await window.ide.call('state')).settings.workerCompactAt === 256000;", 'the size saved');
    await app.until(`${tip('W-01')} === 'Context 150K / 256K'`, 'the new limit on the Worker');
  });

  const dispatcher = { sessionId: null, date: null, contextTokens: 210_000, accountId: null };
  flow('the Dispatcher context limit is picked beside the Worker one and its meter goes by it (T-0919)', { files: { 'data/state.json': JSON.stringify({ ...JSON.parse(state), dispatcher }) } }, async (app) => {
    const meter = (label, chip) => `document.getElementById('chat-ctx').getAttribute('aria-label') === '${label}' && !!document.querySelector('#chat-ctx .pill') === ${chip}`;
    await app.until(meter('Dispatcher context, 210K of 200K', true), 'the context past the default limit');
    await app.click('[data-action="open-settings"]');
    await app.click('[data-action="pane"][data-id="workers"]');
    assert.deepEqual(await app.evaluate("[...document.querySelectorAll('[data-segc=\"set-dctx\"]')].map((b) => b.textContent.trim() + (b.getAttribute('aria-checked') === 'true' ? '*' : ''))"),
      ['150K', '200K*', '256K', '400K', '600K', '967K']);
    await app.click('[data-segc="set-dctx"][data-v="400000"]');
    await app.until("return (await window.ide.call('state')).settings.dispatcherCompactAt === 400000;", 'the size saved');
    await app.until(meter('Dispatcher context, 210K of 400K', false), 'the meter by the new limit');
    assert.equal((await app.state()).settings.workerCompactAt, 175_000);
  });
}

flow('sleep when done is armed from the toolbar, counts down once no work is left, cancels, and sleeps once', {}, async (app) => {
  const slept = () => app.evaluate("return await window.ide.call('e2e:slept');");
  const pressed = () => app.evaluate("document.getElementById('sleep-btn').getAttribute('aria-pressed')");
  assert.equal(await pressed(), 'false');
  assert.equal(await app.evaluate("document.getElementById('sleep-btn').getAttribute('aria-label')"), 'Sleep when done');
  // Nothing runs: arming starts the countdown at once, and its ✕ turns it off.
  await app.click('#sleep-btn');
  await app.until("!!document.getElementById('sleep-toast')", 'the countdown shown');
  assert.equal(await pressed(), 'true');
  assert.match(await app.evaluate("document.querySelector('#sleep-toast > span:not(.ic)').textContent"), /^Sleep in [01]:\d\d$/);
  assert.equal(await app.evaluate("document.querySelector('#sleep-toast .toast-x').getAttribute('aria-label')"), 'Cancel sleep');
  await app.click('#sleep-toast .toast-x');
  await app.until("!document.getElementById('sleep-toast') && document.getElementById('sleep-btn').getAttribute('aria-pressed') === 'false'", 'the countdown cancelled and the toggle off');
  await app.evaluate("return await window.ide.call('e2e:sleepTick', 120000);");
  assert.equal(await slept(), 0);
  // Armed again, a Dispatcher turn holds the countdown; once it ends the countdown runs out and the computer sleeps once.
  await app.click('#sleep-btn');
  await app.say('hello');
  await app.until("return !(await window.ide.call('state')).dispatcher.busy && !!document.getElementById('sleep-toast');", 'the countdown after the turn');
  await app.evaluate("return await window.ide.call('e2e:sleepTick', 61000);");
  await app.until("return await window.ide.call('e2e:slept') === 1;", 'the computer put to sleep');
  await app.until("!document.getElementById('sleep-toast') && document.getElementById('sleep-btn').getAttribute('aria-pressed') === 'false'", 'disarmed after sleeping');
  await app.until("return (await window.ide.call('state')).chat.some((c) => c.kind === 'event' && c.text.endsWith(' · All work finished: going to sleep.'));", 'the chat line saying so');
});

{
  const acc = (id, label) => ({ id, label, kind: 'token', plan: 'team', provider: 'claude', tokenEnc: '', planLabel: null, windowMins: null, usageSource: 'probe', limitedUntil: null, lastAssignedAt: null });
  flow("an account's menu takes the keyboard, closes on a press outside and on Escape, and gives the keyboard back to its button", { settings: { accounts: [acc('a', 'Team A'), acc('b', 'Team B'), acc('c', 'Team C')] } }, async (app) => {
    await app.click('[data-action="open-settings"]');
    await app.until("!!document.querySelector('#sheet [data-action=\"acc-menu\"][data-id=\"a\"]')", 'the accounts in Settings');
    const shown = "!!document.querySelector('#sheet .acc-more .menu')";
    const more = '#sheet [data-action="acc-menu"][data-id="a"]';
    await app.click(more);
    await app.until(`${shown} && document.activeElement.dataset.action === 'acc-rename'`, 'the menu with the keyboard on its first row');
    assert.equal(await app.evaluate("document.querySelector('#sheet [data-action=\"acc-menu\"][data-id=\"a\"]').getAttribute('aria-expanded')"), 'true');
    await app.press('#sheet .stopbar h1');
    await app.until(`!(${shown}) && !!document.querySelector('#sheet .snav-i')`, 'the menu closed by a press outside, Settings still open');
    await app.click(more);
    await app.until(shown, 'the menu again');
    await app.key('Escape', 'Escape', 27);
    await app.until(`!(${shown}) && document.activeElement.dataset.action === 'acc-menu' && document.activeElement.dataset.id === 'a'`, 'the menu closed and the keyboard on its button');
    assert.equal(await app.evaluate("!!document.querySelector('#sheet .snav-i')"), true, 'Escape closed the menu only');
    // In a pane that is scrolled, the redraw that opens the menu puts the scroll back: that is not a scroll away from it.
    await app.size(1000, 420);
    const scrolled = await app.until(`const b = document.querySelector('#sheet [data-action="acc-menu"][data-id="c"]'); b.scrollIntoView({ block: 'center' }); return document.querySelector('.spanes').scrollTop > 0 && document.querySelector('.spanes').scrollTop;`, 'the accounts pane scrolled');
    await app.click('#sheet [data-action="acc-menu"][data-id="c"]');
    await app.until(`${shown} && document.activeElement.dataset.action === 'acc-rename'`, 'the menu of the last account');
    await app.evaluate('await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return 1;');
    assert.equal(await app.evaluate(shown), true, 'the menu stays open in a scrolled pane');
    assert.equal(await app.evaluate("document.querySelector('.spanes').scrollTop"), scrolled);
    // A real scroll of the pane takes its button away, and the menu closes. It is a wheel, as a user's: the page sends
    // its scroll event with a frame, and a window off screen draws one only for an input (a macOS runner drew none
    // after a scrollTop set in script). The wheel is turned again until the pane moved, and once more if no frame came.
    const wheel = () => app.evaluate("const r = document.querySelector('.spanes').getBoundingClientRect(); return { x: Math.round(r.left + 40), y: Math.round(r.top + r.height / 2) };")
      .then((p) => app.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', ...p, deltaX: 0, deltaY: -2000 }));
    for (let i = 0; ; i++) {
      await wheel();
      const done = await app.until(`!(${shown})`, 'the menu closed by the scroll', 3000).then(() => true, (e) => { if (i === 4) throw e; return false; });
      if (done) break;
    }
    assert.equal(await app.evaluate("document.querySelector('.spanes').scrollTop"), 0, 'the pane scrolled to its top');
  });

  // A state update draws the open sheet again. It took the focus out of what lay over it to the list of panes (T-0896).
  /** Has a state update draw the open Settings again, by account b. */
  const redraws = (app, on = false) => async () => {
    await app.evaluate("window.__sheet = document.querySelector('#sheet .snav-i'); return 1;");
    await app.evaluate(`await window.ide.call('account:assign', 'b', '${on ? 'on' : 'off'}'); return 1;`);
    on = !on;
    await app.until('!window.__sheet.isConnected', 'Settings drawn again');
  };
  flow('Settings drawn again leaves the focus on a control that has no id and no action: a list, a stepper, the UI values (T-0897)', { settings: { accounts: [acc('a', 'Team A'), acc('b', 'Team B')] } }, async (app) => {
    const redraw = redraws(app);
    await app.click('[data-action="open-settings"]');
    await app.click('[data-action="pane"][data-id="display"]');
    for (const sel of ['[data-dd="set-theme-dd"]', '[data-step="1"][data-for="set-fsize"]', '[data-combo="set-font"]', '[data-uv="open"]']) {
      await app.evaluate(`document.querySelector('#sheet ${sel}').focus(); return 1;`);
      await redraw();
      assert.equal(await app.evaluate(`return document.activeElement === document.querySelector('#sheet ${sel}');`), true, sel);
    }
    // Every control of every pane has one of the names that find it again (sheetSelector, shared/focusKey.ts).
    const nameless = await app.evaluate(`const out = [];
      for (const p of [...document.querySelectorAll('.snav-i')].map((b) => b.dataset.id)) {
        document.querySelector('.snav-i[data-id="' + p + '"]').click();
        for (const e of document.querySelectorAll('#sheet :is(button, input:not([type=hidden]), textarea, a[href], [tabindex])')) if (!e.id && !['action', 'segc', 'te', 'dd', 'step', 'combo', 'uv'].some((k) => k in e.dataset)) out.push(p + ': ' + e.outerHTML.slice(0, 160));
      }
      return [...new Set(out)];`);
    assert.deepEqual(nameless, []);
  });

  flow('Settings drawn again leaves the focus in what lies over it: a colour picker, the palette, the UI values', { settings: { accounts: [acc('a', 'Team A'), acc('b', 'Team B')] } }, async (app) => {
    const inside = (sel) => `!!document.activeElement?.closest('${sel}')`;
    const redraw = redraws(app);
    await app.click('[data-action="open-settings"]');
    await app.until(inside('#sheet .snav-i'), 'Settings open, the keyboard on its panes');
    await redraw();
    assert.equal(await app.evaluate(inside('#sheet .snav-i')), true, 'the keyboard still on the panes');

    await app.click('[data-action="pane"][data-id="display"]');
    await app.click('#tc-group [data-te="new"]');
    await app.click('#te [data-te="from"][data-id="ocean"]');
    await app.until("document.querySelector('#te-name')?.value === 'Ocean'", 'a theme started from Ocean');
    await app.click('#te [data-te="color"][data-tok="accent"]');
    await app.until(inside('.cpick'), 'the keyboard in the colour picker');
    await redraw();
    assert.equal(await app.evaluate(inside('.cpick')), true, 'the keyboard still in the colour picker');
    await app.key('Escape', 'Escape', 27);
    await app.until("!document.querySelector('.cpick')", 'the picker closed');

    await app.key('KeyK', 'k', 75, process.platform === 'darwin' ? 4 : 2);
    await app.until(inside('#cmdk'), 'the keyboard in the palette');
    await redraw();
    assert.equal(await app.evaluate(inside('#cmdk')), true, 'the keyboard still in the palette');
    await app.key('Escape', 'Escape', 27);
    await app.until("document.querySelector('#cmdk').hidden", 'the palette closed');

    await app.click('#te [data-te="back"]');
    await app.click('.uv-entry [data-uv="open"]');
    await app.until("!!document.getElementById('uv-q')", 'the UI values');
    await app.evaluate("document.getElementById('uv-q').focus(); return 1;");
    await redraw();
    assert.equal(await app.evaluate("document.activeElement?.id"), 'uv-q', 'the keyboard still in the UI values');
  });
}

// T-0368: thirteen flat panes under sidebar headings; a setting keeps its id and its saved key, only its pane changed.
flow('Settings lists thirteen panes under four headings, every setting sits in one pane, and a search keeps the headings that still have a pane', {}, async (app) => {
  await app.click('[data-action="open-settings"]');
  await app.until("!!document.getElementById('set-q')?.offsetParent", 'the settings');
  const nav = "[...document.querySelectorAll('#sheet .snav-g')].filter((g) => !g.hidden).map((g) => [g.querySelector('.snav-h')?.textContent ?? '', [...g.querySelectorAll('.snav-i')].filter((b) => !b.hidden).map((b) => b.textContent)])";
  assert.deepEqual(await app.evaluate(nav), [
    ['AI', ['Accounts', 'Ollama', 'Models']],
    ['Work', ['Workers', 'Permissions', 'Folders & tools']],
    ['App', ['General', 'Display', 'Notifications', 'Voice']],
    ['Connections', ['Memory', 'Integrations']],
    ['', ['About']],
  ]);
  // A group is named for a screen reader by its heading.
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#sheet .snav-g')].map((g) => g.getAttribute('role') + ':' + (document.getElementById(g.getAttribute('aria-labelledby') ?? '')?.textContent ?? ''))"),
    ['group:AI', 'group:Work', 'group:App', 'group:Connections', 'group:']);
  // Where each setting is now.
  const paneOf = (ids) => app.evaluate(`${JSON.stringify(ids)}.map((id) => document.getElementById(id)?.closest('.pane')?.dataset.pane ?? 'none')`);
  const where = {
    accounts: ['acc-label', 'set-uwarn', 'set-unoti', 'set-uhold', 'set-uholdat'],
    ollama: ['acc-ollama-label', 'acc-ollama-url', 'acc-ollama-key'],
    models: ['set-mlist', 'set-dm', 'set-de', 'set-wm', 'set-fm', 'set-we', 'set-ept'],
    workers: ['set-maxw', 'set-cpu', 'set-wslot', 'set-wctx', 'set-dctx', 'set-awake', 'set-srev'],
    permissions: ['ask-ask.forcePush', 'ask-ask.unread', 'ask-unsure'],
    workspace: ['set-home', 'set-arch', 'set-editor', 'set-term', 'set-shprof', 'set-shrelay'],
    general: ['set-lang', 'set-bg', 'set-login', 'set-qkey'],
    display: ['set-theme', 'set-font', 'set-fsize'],
    alerts: ['set-noti', 'set-nres', 'set-qfrom', 'set-sound', 'set-dsound', 'set-vol'],
    voice: ['set-von'],
    memory: ['set-mem', 'set-msug', 'set-sksug', 'set-crules', 'set-cmem', 'set-cdir'],
    integrations: ['set-gh', 'set-jurl', 'set-jmail', 'set-jtok', 'tg-on', 'set-cconn', 'set-creply'],
    about: ['pre-rows', 'set-ver-v', 'set-upd', 'set-diag'],
  };
  for (const [pane, ids] of Object.entries(where)) assert.deepEqual(await paneOf(ids), ids.map(() => pane), pane);
  assert.deepEqual(await app.evaluate("[document.querySelectorAll('.ask-rule').length, document.querySelectorAll('.pane[data-pane=\"permissions\"] .ask-rule').length]"), [13, 13]);
  // No control is drawn twice: the form reads each by its id.
  assert.deepEqual(await app.evaluate("const ids = [...document.querySelectorAll('#sheet [id]')].map((e) => e.id); return ids.filter((x, i) => ids.indexOf(x) !== i);"), []);
  // Each pane shows its own title, and only that pane.
  for (const [id, title] of [['workers', 'Workers'], ['permissions', 'Permissions'], ['workspace', 'Folders & tools'], ['integrations', 'Integrations'], ['about', 'About'], ['ollama', 'Ollama']]) {
    await app.click(`[data-action="pane"][data-id="${id}"]`);
    assert.deepEqual(await app.evaluate("[...document.querySelectorAll('.pane')].filter((p) => !p.hidden).map((p) => p.querySelector('h2').textContent)"), [title]);
  }
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('.pane[data-pane=\"integrations\"] .scap')].map((c) => c.textContent.trim())"), ['GitHub', 'Jira', 'Telegram', 'claude.ai']);
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('.pane[data-pane=\"workspace\"] .scap')].map((c) => c.textContent.trim())"), ['Folders', 'Open with', 'Shell']);
  // A moved switch saves under the key it always had.
  await app.click('[data-action="pane"][data-id="workers"]');
  const before = (await app.state()).settings.selfReview;
  await app.click('#set-srev');
  await app.until(`return (await window.ide.call('state')).settings.selfReview !== ${before};`, 'the self-review switch saved');
  // The switch for calls auto mode was unsure about (T-0717) is saved the same way, and leaves the rules as they are.
  await app.click('[data-action="pane"][data-id="permissions"]');
  await app.click('#ask-unsure');
  await app.until("return (await window.ide.call('state')).settings.askUnsure === false;", 'the unsure switch saved');
  assert.deepEqual((await app.state()).settings.askOff, []);
  // A search lists the panes with a match, opens the first, and keeps only their headings.
  const search = (v) => app.evaluate(`const i = document.getElementById('set-q'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  await search('jira');
  assert.deepEqual(await app.evaluate(nav), [['Connections', ['Integrations']]]);
  assert.equal(await app.evaluate("document.querySelector('.snav-i.on').dataset.id"), 'integrations');
  await search('diagnostics');
  assert.deepEqual(await app.evaluate(nav), [['', ['About']]]);
  // A search finds a row by its words in any order, opens its pane and rings the row.
  await search('pr self-review');
  assert.equal(await app.evaluate("document.querySelector('.snav-i.on').dataset.id"), 'workers');
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('.pane:not([hidden]) .srow.srow-hit')].map((r) => r.querySelector('input, button')?.id)"), ['set-srev']);
  assert.notEqual(await app.evaluate("getComputedStyle(document.querySelector('.srow.srow-hit')).boxShadow"), 'none');
  await search('');
  assert.equal(await app.evaluate("document.querySelectorAll('.srow.srow-hit').length"), 0);
  assert.equal(await app.evaluate("[...document.querySelectorAll('#sheet .snav-i')].filter((b) => !b.hidden).length"), 13);
  assert.equal(await app.evaluate("[...document.querySelectorAll('#sheet .snav-g')].filter((g) => !g.hidden).length"), 5);
  // The palette goes to every pane by its name.
  await app.click('[data-action="close-settings"]');
  await app.until("!document.getElementById('set-q')?.offsetParent", 'the settings closed');
  await app.click('#cmdk-btn');
  await app.evaluate("const q = document.querySelector('#cmdk-q'); q.value = 'Permissions'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  await app.key('Enter', 'Enter', 13);
  await app.until("!!document.getElementById('set-q')?.offsetParent && document.querySelector('.snav-i.on')?.dataset.id === 'permissions'", 'the Permissions pane from the palette');
});

// T-0639: every row of the settings table, walked from the table itself, so a new setting is checked without a line here
// (one drawn by hand says below what to put in its field).
{
  const table = async () => {
    const r = await build({
      stdin: { contents: "export { SHOWN } from './settingsTable'; export { terminalsFor } from './openWith'; export { quickKeyLabel } from './quickKey';", resolveDir: path.resolve('src/shared'), loader: 'ts' },
      bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
    });
    return import(`data:text/javascript;base64,${Buffer.from(r.outputFiles[0].text).toString('base64')}`);
  };
  // Not here: updateSource has a row in an installed app only (update.e2e.mjs), and picking an editor is in workers.e2e.mjs.
  const ELSEWHERE = ['updateSource', 'editor'];
  // These draw Settings again as they are saved, so they go one by one after the rest.
  const LAST = ['language', 'home'];

  flow('every setting of the table is drawn in its pane, read back and saved', { settings: { editor: 'custom', editorCmd: 'myed {path}' } }, async (app) => {
    const { SHOWN, terminalsFor, quickKeyLabel } = await table();
    const rows = SHOWN.filter((s) => !ELSEWHERE.includes(s.key));
    const saved = async () => (await app.state()).settings;
    const open = async () => {
      await app.click('[data-action="open-settings"]');
      await app.until("!!document.getElementById('set-q')?.offsetParent", 'the settings');
    };
    /** What each field shows, with the pane it is in; a stepper that reads "Never" says 0. */
    const shown = () => app.evaluate(`return Object.fromEntries(${JSON.stringify(rows.map((s) => [s.key, s.row.id]))}.map(([key, id]) => {
      const el = document.getElementById(id);
      return [key, el && [el.closest('.pane')?.dataset.pane, el.type === 'checkbox' ? el.checked : el.value === el.dataset.never ? '0' : el.value]];
    }));`);
    // The quick key shows as the keyboard names it.
    const text = (key, v) => (key === 'quickKey' ? quickKeyLabel(v, process.platform === 'darwin') : String(v));
    const expected = (st) => Object.fromEntries(rows.map(({ key, row }) => [key, [row.section.split('.')[0], row.control === 'switch' ? st[key] : text(key, st[key])]]));

    await open();
    const was = await saved();
    assert.deepEqual(await shown(), expected(was), 'each field is in its pane and shows the setting');

    // What to put in a field and what is saved for it, where the kind of control does not say it.
    const terminal = terminalsFor(process.platform).at(-1).id;
    const special = {
      githubHost: ['HTTPS://Git.Corp.example/x', 'git.corp.example'],
      quietFrom: ['9:05', '09:05'], quietTo: ['23:30', '23:30'],
      theme: ['ocean', 'ocean'], themeLight: ['sand', 'sand'], themeDark: ['dusk', 'dusk'],
      fontFamily: [' "Segoe UI" ,, Arial', 'Segoe UI, Arial'],
      mascotPack: ['my-pack', 'my-pack'],
      quickKey: ['Ctrl+Alt+J', 'Control+Alt+J'],
      editorCmd: ['other {path}', 'other {path}'],
      terminal: [terminal, terminal],
    };
    const change = ({ key, row }) => {
      if (special[key]) return special[key];
      const now = was[key];
      switch (row.control) {
        case 'switch': return [!now, !now];
        case 'seg': { const v = row.options.find((o) => o.value !== String(now)).value; return [v, typeof now === 'number' ? Number(v) : v]; }
        case 'step': { const n = now === row.min + 2 ? row.min + 3 : row.min + 2; return [String(n), n]; }
        case 'slider': return ['35', 35];
        case 'text': return [` typed ${key} `, `typed ${key}`];
        case 'model': return ['claude-haiku-5-5', 'claude-haiku-5-5'];
        default: return assert.fail(`${key} is drawn by hand: add what to put in its field to "special"`);
      }
    };
    const changes = rows.filter((s) => !LAST.includes(s.key)).map((s) => [s, ...change(s)]);
    await app.evaluate(`for (const [id, v] of ${JSON.stringify(changes.map(([s, typed]) => [s.row.id, typed]))}) {
        const el = document.getElementById(id);
        if (typeof v === 'boolean') el.checked = v; else el.value = v;
      }
      document.getElementById('set-srev').dispatchEvent(new Event('change', { bubbles: true }));
      return 1;`);
    await app.until(`return (await window.ide.call('state')).settings.selfReview === ${!was.selfReview};`, 'the settings saved');
    const now = await saved();
    assert.deepEqual(Object.fromEntries(changes.map(([s]) => [s.key, now[s.key]])), Object.fromEntries(changes.map(([s, , want]) => [s.key, want])));
    const touched = new Set(changes.map(([s]) => s.key));
    const rest = (st) => Object.fromEntries(Object.entries(st).filter(([k]) => !touched.has(k)));
    assert.deepEqual(rest(now), rest(was), 'a setting nobody touched stays as it was');

    const put = (id, v) => app.evaluate(`document.getElementById('${id}').value = ${JSON.stringify(v)};
      document.getElementById('set-srev').dispatchEvent(new Event('change', { bubbles: true })); return 1;`);
    await put('set-lang', 'ko');
    await app.until("return (await window.ide.call('state')).settings.language === 'ko' && document.documentElement.lang === 'ko' && !!document.getElementById('set-lang');", 'Settings in Korean');
    // Drawn again from what was saved.
    assert.deepEqual(await shown(), expected(await saved()), 'each field shows what was saved');
    const home = path.join(app.home, 'other');
    await put('set-home', home);
    await app.until(`return (await window.ide.call('state')).settings.home === ${JSON.stringify(home)} && !!document.querySelector('[data-action="restart-later"]');`, 'the new home saved, and the question to restart');
  });
}

flow('Settings shows its thirteen panes and headings whole at the smallest window, without a scroll in the list', {}, async (app) => {
  await app.click('[data-action="open-settings"]');
  // The smallest size the window can have (WINDOW_MIN).
  await app.size(760, 640);
  await app.until("!!document.getElementById('set-q')?.offsetParent && window.innerWidth === 760", 'the settings at 760 wide');
  const r = await app.evaluate(`const n = document.querySelector('.snav'), box = n.getBoundingClientRect();
    const out = [...n.querySelectorAll('.snav-i, .snav-h')].filter((e) => { const b = e.getBoundingClientRect(); return b.right > box.right + 1 || b.left < box.left - 1 || e.scrollWidth > e.clientWidth + 1; }).map((e) => e.textContent);
    return { sideways: n.scrollWidth - n.clientWidth, down: Math.max(0, n.scrollHeight - n.clientHeight), out, page: document.documentElement.scrollWidth - document.documentElement.clientWidth };`);
  // At the smallest window the whole list shows without a scroll.
  assert.deepEqual(r, { sideways: 0, down: 0, out: [], page: 0 });
  await app.click('[data-action="pane"][data-id="about"]');
  await app.until("document.querySelector('.snav-i.on')?.dataset.id === 'about' && !document.querySelector('.pane[data-pane=\"about\"]').hidden", 'the About pane');
});

// T-0365: an Ollama server is added from Settings › Ollama after a connection test; one that does not answer is not.
{
  const stub = await startOllamaStub({ key: 'k-1', loadedCtx: 4096 });
  after(() => stub.close());
  const fill = (id, v) => `const el = document.getElementById('${id}'); el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('input', { bubbles: true })); return 1;`;
  const res = "const el = document.getElementById('acc-ollama-res'); return el && el.textContent !== '…' && el.textContent;";

  flow('an Ollama server is tested and added in Settings, its tool models join the model list, and its card shows them', {}, async (app) => {
    await app.click('[data-action="open-settings"]');
    await app.click('[data-action="pane"][data-id="ollama"]');
    // The pane has its own form: no sign-in kind to pick, and the Accounts pane's form does not offer Ollama.
    await app.until("const el = document.getElementById('acc-ollama-url'); return !!el?.offsetParent && !!document.getElementById('acc-ollama-btn').offsetParent && !document.querySelector('button[data-segc=\"acc-kind\"][data-v=\"ollama\"]');", 'the Ollama form');
    await app.evaluate(fill('acc-ollama-url', stub.url));
    await app.evaluate(fill('acc-ollama-key', 'wrong'));
    await app.click('[data-action="acc-ollama-test"]');
    assert.match(await app.until(res, 'the failed test'), /refused the API key/);
    assert.equal(await app.evaluate("return document.getElementById('acc-ollama-res').classList.contains('err');"), true);
    await app.evaluate(fill('acc-ollama-key', 'k-1'));
    await app.click('[data-action="acc-ollama-test"]');
    await app.until("return document.getElementById('acc-ollama-res').textContent === 'v0.40.21 · 1 model'", 'the passed test');
    // A model loaded with a small context is a warning: Claude Code needs 64k.
    assert.match(await app.evaluate("return document.getElementById('acc-ollama-warn')?.textContent ?? '';"), /Context 4096 · 64k or more needed/);
    await app.evaluate(fill('acc-ollama-label', 'GPU box'));
    await app.click('[data-action="acc-ollama-add"]');
    await app.until("return [...document.querySelectorAll('.acc-card')].some((c) => c.innerText.includes('GPU box') && c.querySelector('.plan-badge.ollama') && c.innerText.includes('1 model'));", 'the Ollama card');
    // The server's card and its models are in the Ollama pane; the Accounts pane lists sign-ins only, and both count towards one limit.
    assert.deepEqual(await app.evaluate("return ['ollama', 'accounts'].map((p) => document.querySelectorAll('.pane[data-pane=\"' + p + '\"] .acc-card').length + ' ' + document.querySelector('.pane[data-pane=\"' + p + '\"] .scap small').textContent);"), ['1 On 1 / 1', '0 1 / 4']);
    assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#oll-models .srow')].map((r) => r.querySelector('.lbl').textContent + ' ' + r.querySelector('.sval').textContent);"), ['qwen3-coder:30b 262K']);
    // The form is empty again for the next server.
    assert.deepEqual(await app.evaluate("return ['acc-ollama-label', 'acc-ollama-url', 'acc-ollama-key'].map((id) => document.getElementById(id).value);"), ['', '', '']);
    const s = await app.state();
    const a = s.accounts.find((x) => x.label === 'GPU box');
    assert.deepEqual([a.provider, a.ollama.url, a.ollama.models.map((m) => m.id)], ['ollama', stub.url, ['qwen3-coder:30b']]);
    // The key stays in the main process.
    assert.equal(JSON.stringify(s).includes('k-1'), false);
    const models = await app.evaluate("return (await window.ide.call('models:list', 'cached')).models.filter((m) => m.provider === 'ollama').map((m) => m.id + ' ' + m.ctx);");
    assert.deepEqual(models, ['qwen3-coder:30b 262144']);
  });

  flow('an Ollama server that does not answer is not added, and the form says why', {}, async (app) => {
    await app.click('[data-action="open-settings"]');
    await app.click('[data-action="pane"][data-id="ollama"]');
    // No server yet: the heading has no figure (the accounts' limit is not one of servers).
    assert.equal(await app.evaluate("return document.querySelectorAll('.pane[data-pane=\"ollama\"] .scap small').length;"), 0);
    await app.evaluate(fill('acc-ollama-url', 'http://127.0.0.1:9'));
    await app.click('[data-action="acc-ollama-add"]');
    await app.until("const el = document.getElementById('acc-ollama-res'); return el.classList.contains('err') && el.textContent.includes('No answer from http://127.0.0.1:9');", 'the error in the form');
    assert.equal(await app.evaluate("return document.querySelectorAll('#toasts .toast').length;"), 0);
    assert.equal((await app.state()).accounts.length, 0);
    // Another address is typed: what was said of the old one goes.
    await app.evaluate(fill('acc-ollama-url', stub.url));
    assert.equal(await app.evaluate("return document.getElementById('acc-ollama-res').textContent;"), '');
  });

  // T-0403: what an Ollama server's sessions run without a permission card is picked in its card's menu, and kept.
  const server = { id: 'o', label: 'GPU box', kind: 'login', plan: 'team', provider: 'ollama', tokenEnc: '', paused: false, pausedUntil: null, ollama: { url: 'http://127.0.0.1:9', models: [{ id: 'qwen3-coder:30b', ctx: 131072 }], version: '0.40.21', checkedAt: new Date(Date.now() + 3_600_000).toISOString() } };
  const card = "document.querySelector('.pane[data-pane=\"ollama\"] .acc-card')";
  const pick = async (app, v) => {
    await app.click(`.pane[data-pane="ollama"] .acc-card [data-action="acc-menu"]`);
    await app.until("!!document.querySelector('.acc-card .menu [data-action=\"acc-permit\"]')", 'the permission choice in the menu');
    await app.click(`.acc-card .menu [data-action="acc-permit"][data-v="${v}"]`);
    await app.until(`window.ide.call('state').then((s) => s.accounts[0].ollamaPermit === '${v}')`, `the setting ${v}`);
  };
  flow('an Ollama server permission setting is picked in its card menu, shows on the card and is kept after a restart', { own: true, settings: { accounts: [server] } }, async (app) => {
    assert.equal((await app.state()).accounts[0].ollamaPermit, 'ask');
    await app.click('[data-action="open-settings"]');
    await app.click('[data-action="pane"][data-id="ollama"]');
    await app.until(`!!${card}?.offsetParent && !${card}.querySelector('.acc-permit')`, 'the card with the default (no pill)');
    await pick(app, 'safe');
    await app.until(`${card}?.querySelector('.acc-permit')?.textContent === 'Safe commands'`, 'the Safe commands pill');
    await pick(app, 'all');
    await app.until(`${card}?.querySelector('.acc-permit[data-tone="warning"]')?.textContent === 'Allow all'`, 'the Allow all warning pill');
    // The menu shows the choice, and Allow all as a dangerous one.
    await app.click(`.pane[data-pane="ollama"] .acc-card [data-action="acc-menu"]`);
    assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('.acc-card .menu [data-action=\"acc-permit\"]')].map((r) => r.dataset.v + (r.getAttribute('aria-checked') === 'true' ? '*' : '') + (r.classList.contains('is-danger') ? '!' : ''));"), ['ask', 'safe', 'all*!']);
    await app.restart();
    assert.equal((await app.state()).accounts[0].ollamaPermit, 'all');
  });
}
