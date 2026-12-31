// End-to-end flows: bots (T-0317), the third view: the new-bot dialog with its templates, Bot Home and its sections,
// the sidebar's Bots section, a bot's trigger handing work to a Worker, pause and resume, and a bot's script watch (T-0312).
// Each flow starts the built app on its own empty profile with fake agents and a stand-in for gh. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { flow, waitFor } from './harness.mjs';

const MOD = process.platform === 'darwin' ? 4 : 2;
const state = (app) => app.evaluate("return await window.ide.call('state');");
const set = (sel, value) => `const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); return 1;`;
// A bot's tab is clicked once its home has drawn it: a home drawn again after a new version or run can lack it for a moment.
const tab = async (app, v) => { const sel = `#bh-tabs [data-v="${v}"]`; await app.until(`!!document.querySelector(${JSON.stringify(sel)})`, `the bot's ${v} tab`); await app.click(sel); };

flow('a bot made from a template has its home, its sidebar row, its automations and its memory file', { repos: ['demo'] }, async (app) => {
  // The tab sits between Worker and Repositories, and Ctrl/Cmd+3 opens it.
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#views [role=\"tab\"]')].map((b) => b.dataset.v);"), ['chat', 'worker', 'bots', 'repo', 'memory', 'board']);
  await app.key('Digit3', '3', 51, MOD);
  await app.until("!document.getElementById('bots-main').hidden && !!document.querySelector('#bots-main .empty-view [data-action=\"bot-new\"]')", 'the empty Bots view on Ctrl/Cmd+3');
  // No right sidebar beside the bots.
  await app.until("document.querySelector('#win').classList.contains('bots-on') && document.getElementById('ins-toggle').disabled", 'the right sidebar closed');

  // New bot is a menu: Template, Custom, Builder (T-0343).
  await app.click('#bots-main [data-action="bot-new"]');
  await app.until("[...document.querySelectorAll('.menu.pop .menu-item[data-v]')].map((b) => b.dataset.v).join() === 'template,custom,builder'", 'the new-bot menu');
  await app.click('.menu.pop .menu-item[data-v="template"]');
  await app.until("document.querySelector('#dlg .bot-dlg .bd-tpl[aria-checked=\"true\"]')?.dataset.v === 'ciWatch'", 'the dialog on CI watch');
  assert.equal(await app.evaluate("document.getElementById('bd-name').value"), 'ci-watch');
  // The dialog plays its opening once; a redraw in place (a template picked) does not play it again (T-0311).
  const motion = "return ['.dlg-back', '.bot-dlg'].map((s) => getComputedStyle(document.querySelector('#dlg ' + s)).animationName);";
  assert.deepEqual(await app.evaluate(motion), ['fade-in', 'dlg-in']);
  // Release fills in its own name, job, trigger and permission.
  await app.click('#dlg .bd-tpl[data-v="release"]');
  await app.until("document.getElementById('bd-name').value === 'release' && document.querySelectorAll('#dlg .bd-trig').length === 1 && document.getElementById('bd-perm').value === 'plan'", 'the Release template filled in');
  assert.deepEqual(await app.evaluate(motion), ['none', 'none']);
  assert.equal(await app.evaluate("document.activeElement?.dataset.v"), 'release');
  // With no Telegram connected a new bot does not report there (T-0647).
  assert.equal(await app.evaluate("return document.getElementById('bd-tg').checked;"), false);
  // A name that cannot name a file is refused in the dialog, which stays open with what was typed.
  await app.evaluate(set('#bd-name', 'Release Notes!'));
  await app.click('#dlg [data-action="bot-save"]');
  await app.until("document.querySelector('#dlg .bd-err')?.textContent.includes('lower-case') && document.getElementById('bd-name').value === 'Release Notes!'", 'the name refused');
  await app.evaluate(set('#bd-name', 'Release'));
  // One more trigger from the menu: CI failing, on the bot's repository.
  await app.click('#dlg [data-action="bot-trig-add"]');
  await app.until("!!document.querySelector('.menu.pop [data-v=\"ciFailed\"]')", 'the trigger menu');
  await app.click('.menu.pop [data-v="ciFailed"]');
  await app.until("document.querySelectorAll('#dlg .bd-trig').length === 2", 'two triggers');
  await app.click('#dlg [data-action="bot-save"]');
  await app.until("document.getElementById('dlg').hidden && document.querySelector('#bh-name')?.textContent === 'release'", 'the bot home');

  const s = await state(app);
  assert.equal(s.bots.length, 1);
  const bot = s.bots[0];
  assert.deepEqual([bot.name, bot.repo, bot.permission, bot.template, bot.paused], ['release', 'demo', 'plan', 'release', false]);
  const autos = s.automations.filter((a) => a.botId === bot.id);
  assert.deepEqual(autos.map((a) => a.trigger.kind), ['weekly', 'ciFailed']);
  assert.equal(autos[1].trigger.repo, 'demo');
  // Its home: the header, a chip for the event (the weekly run is in Planned alone, T-0647), the sections, the run counts in the footer.
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#bots-main .bh-trig')].map((b) => b.dataset.id);"), [autos[1].id]);
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#bots-main .bh-sec')].map((x) => x.dataset.sec + ':' + x.querySelector('h3 small').textContent);"), ['needs:0', 'waiting:0', 'progress:0', 'recent:0', 'planned:1']);
  // The empty ones are their headings in one line (T-0342); Planned, the only one with rows, takes the width below.
  assert.deepEqual(await app.evaluate("return [[...document.querySelectorAll('#bots-main .bh-zero > .bh-sec')].map((x) => x.dataset.sec), document.querySelectorAll('#bots-main .bh-zero .bh-rows, #bots-main .bh-zero .bh-none').length, new Set([...document.querySelectorAll('#bots-main .bh-zero h3')].map((h) => Math.round(h.getBoundingClientRect().top))).size];"), [['needs', 'waiting', 'progress', 'recent'], 0, 1]);
  assert.match(await app.evaluate("document.querySelector('#bots-main .bh-head small').textContent"), /^demo · .+ · Plan first$/);
  // The foot is the run counts alone; the memory file and its size are the Memory tab's (T-0352).
  assert.deepEqual(await app.evaluate("return [document.querySelector('#bots-main .bh-foot').children.length, !!document.querySelector('#bots-main .bh-foot .bh-n'), !!document.querySelector('#bots-main .bh-mem, #bots-main .bh-memn')];"), [2, true, false]);
  // The failed runs are counted apart, not in Done (T-0647).
  assert.equal(await app.evaluate("return document.querySelector('#bots-main .bh-foot .bh-n').textContent;"), '0 tasks · 0 done · 0 failed');
  await waitFor(() => fs.existsSync(path.join(app.home, 'memory', 'bots', 'release.md')), 'the memory file');
  assert.match(fs.readFileSync(path.join(app.home, 'memory', 'bots', 'release.md'), 'utf8'), /^# Bot release\n/);
  // The sidebar lists it with its dot, selected while its home is on screen.
  await app.until("document.querySelector('#side-sec-bots .bot-row.sel b')?.textContent === 'release'", 'the sidebar row, selected');
  // The Bots section is the sidebar's first (T-0317); folded, its heading keeps a dot a bot, and stays so.
  assert.equal(await app.evaluate("return document.querySelector('#side').firstElementChild.id;"), 'side-sec-bots');
  await app.click('#side-sec-bots [data-action="bots-fold"]');
  await app.until("document.querySelectorAll('#side-sec-bots .bot-fdots .bdot').length === 1 && !document.querySelector('#side-sec-bots .bot-row')", 'the section folded to a dot');
  assert.equal(await app.evaluate("return localStorage.getItem('oma.botsFold');"), '1');
  await app.click('#side-sec-bots [data-action="bots-fold"]');
  await app.until("!!document.querySelector('#side-sec-bots .bot-row') && !document.querySelector('#side-sec-bots .bot-fdots')", 'open again');

  // Its planned run opens the trigger's menu (T-0343, T-0647): the next run, On and Run now.
  await app.click('#bots-main .bh-sec[data-sec="planned"] .row');
  await app.until("[...document.querySelectorAll('.menu.pop .menu-item[data-v]')].map((b) => b.dataset.v).join() === 'on,run' && /^Next/.test(document.querySelector('.menu.pop .menu-hd')?.textContent ?? '')", 'the planned run\'s menu');
  assert.equal(await app.evaluate("return document.querySelector('.menu.pop .menu-item[data-v=\"on\"]').getAttribute('aria-selected');"), 'true');
  // On turns it off; off, it is not planned but a chip, with no next run.
  await app.click('.menu.pop .menu-item[data-v="on"]');
  await app.until(`window.ide.call('state').then((s) => s.automations.find((a) => a.id === ${JSON.stringify(autos[0].id)}).enabled === false)`, 'the weekly trigger off');
  await app.until("!document.querySelector('.menu.pop') && document.querySelector('#bots-main .bh-trig')?.classList.contains('off')", 'the menu closed, the chip off');
  await app.click('#bots-main .bh-trig');
  await app.until("document.querySelector('.menu.pop .menu-item[data-v=\"on\"]')?.getAttribute('aria-selected') === 'false' && /—$/.test(document.querySelector('.menu.pop .menu-hd')?.textContent ?? '')", 'the chip menu, off');
  await app.key('Escape', 'Escape', 27, 0);
  await app.until("!document.querySelector('.menu.pop')", 'the chip menu closed');
  // The memory file link opens it in Memory.
  await app.click('#side-sec-bots .bot-row .row-main');
  await app.until("!document.getElementById('bots-main').hidden", 'back on the bot');
  await app.click('#bots-main [data-action="bot-tab"][data-v="memory"]');
  await app.until("!!document.querySelector('#bh-tab-memory [data-action=\"bot-memory\"]')", 'the Memory tab with its file');
  await app.click('#bh-tab-memory [data-action="bot-memory"]');
  await app.until("document.querySelector('#views [data-v=\"memory\"]').getAttribute('aria-selected') === 'true'", 'the memory view');

  // Its settings change the job and drop a trigger; the name stays.
  await app.click('#side-sec-bots .bot-row .row-main');
  await app.click('#bots-main [data-action="bot-edit"]');
  await app.until("!!document.querySelector('#dlg .bot-dlg') && !document.getElementById('bd-name')", 'the settings dialog, without a name field');
  await app.evaluate(set('#bd-job', 'Write the release notes.'));
  await app.click('#dlg .bd-trig .achip-x');
  await app.click('#dlg [data-action="bot-save"]');
  await app.until("document.getElementById('dlg').hidden", 'the dialog closed');
  const after = await state(app);
  assert.equal(after.bots[0].job, 'Write the release notes.');
  assert.deepEqual(after.automations.filter((a) => a.botId === bot.id).map((a) => a.trigger.kind), ['ciFailed']);

  // Remove asks once more, then the bot and its trigger go.
  await app.click('#bots-main [data-action="bot-edit"]');
  await app.until("!!document.querySelector('#dlg [data-action=\"bot-remove\"]')", 'the remove button');
  await app.click('#dlg [data-action="bot-remove"]');
  await app.until("document.querySelector('#dlg [data-action=\"bot-remove\"]').textContent === 'Remove?'", 'asked once more');
  await app.click('#dlg [data-action="bot-remove"]');
  await app.until("document.getElementById('dlg').hidden && !!document.querySelector('#bots-main .empty-view') && !!document.querySelector('#side-sec-bots h4 [data-action=\"bot-new\"]') && !document.querySelector('#side-sec-bots .bot-row, #side-sec-bots .bot-empty, #side-sec-bots .sec-n')", 'no bot left: the sidebar section is its heading with New bot');
  assert.equal((await state(app)).automations.length, 0);
  // Its memory file is kept under a dated name, so a new bot named release starts with an empty one.
  const memBots = path.join(app.home, 'memory', 'bots');
  await waitFor(() => !fs.existsSync(path.join(memBots, 'release.md')) && fs.readdirSync(memBots).some((n) => /^release\.\d{4}-\d{2}-\d{2}\.md$/.test(n)), 'the memory file kept under a dated name');
});

flow('the new-bot dialog has the new templates, the PR comment, merge conflict and security alert triggers, and a model its tasks run on (T-0341)', { repos: ['demo'] }, async (app) => {
  await app.click('#views [data-v="bots"]');
  await app.click('#bots-main [data-action="bot-new"]');
  await app.click('.menu.pop .menu-item[data-v="template"]');
  await app.until("!!document.querySelector('#dlg .bd-tpl[data-v=\"digest\"]')", 'the dialog');
  // Custom and Builder are in the New bot menu, not among the tiles (T-0343).
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#dlg .bd-tpl')].map((b) => b.dataset.v);"),
    ['ciWatch', 'prReview', 'release', 'issueTriage', 'deps', 'security', 'docs', 'stalePrs', 'digest']);
  // Security check fills in its name, its Security alert trigger and Plan first.
  await app.click('#dlg .bd-tpl[data-v="security"]');
  await app.until("document.getElementById('bd-name').value === 'security' && document.querySelectorAll('#dlg .bd-trig').length === 1 && document.querySelector('#dlg .bd-trig').textContent.includes('Security alert') && document.getElementById('bd-perm').value === 'plan'", 'the Security check template filled in');
  // The trigger menu offers the three new events; Merge conflict is added.
  await app.click('#dlg [data-action="bot-trig-add"]');
  await app.until("['prComment', 'mergeConflict', 'securityAlert'].every((k) => !!document.querySelector('.menu.pop [data-v=\"' + k + '\"]'))", 'the new events in the trigger menu');
  await app.click('.menu.pop [data-v="mergeConflict"]');
  await app.until("document.querySelectorAll('#dlg .bd-trig').length === 2", 'two triggers');
  // The Model row starts on Default; a model from its menu is kept.
  assert.equal(await app.evaluate("document.querySelector('#dlg [data-action=\"bot-model\"]').textContent"), 'Default');
  await app.click('#dlg [data-action="bot-model"]');
  await app.until("document.querySelectorAll('.menu.pop [data-v]').length >= 2", 'the model menu');
  const model = await app.evaluate("return document.querySelectorAll('.menu.pop [data-v]')[1].dataset.v;");
  assert.ok(model);
  await app.click(`.menu.pop [data-v="${model}"]`);
  await app.until("document.querySelector('#dlg [data-action=\"bot-model\"]').textContent !== 'Default'", 'the model picked');
  const label = await app.evaluate("document.querySelector('#dlg [data-action=\"bot-model\"]').textContent");
  // In a narrow window the dialog's rows stay inside it.
  await app.size(900, 700);
  await app.until("const d = document.querySelector('#dlg .bot-dlg'); return document.documentElement.scrollWidth <= innerWidth && d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth;", 'the dialog fits a narrow window');
  await app.click('#dlg [data-action="bot-save"]');
  await app.until("document.getElementById('dlg').hidden && document.querySelector('#bh-name')?.textContent === 'security'", 'the bot home');
  let s = await state(app);
  const bot = s.bots[0];
  assert.deepEqual([bot.template, bot.permission, bot.model], ['security', 'plan', model]);
  assert.deepEqual(s.automations.filter((a) => a.botId === bot.id).map((a) => [a.trigger.kind, a.trigger.repo]), [['securityAlert', 'demo'], ['mergeConflict', 'demo']]);
  // Its home names the bot's model.
  assert.equal(await app.evaluate("document.querySelector('#bots-main .bh-head small').textContent"), `demo · ${label} · Plan first`);
  // Back on Default, the bot has no model of its own.
  await app.click('#bots-main [data-action="bot-edit"]');
  await app.until(`document.querySelector('#dlg [data-action="bot-model"]')?.textContent === ${JSON.stringify(label)}`, 'the settings with the model');
  await app.click('#dlg [data-action="bot-model"]');
  await app.until("!!document.querySelector('.menu.pop [data-v=\"\"]')", 'the model menu');
  await app.click('.menu.pop [data-v=""]');
  await app.until("document.querySelector('#dlg [data-action=\"bot-model\"]').textContent === 'Default'", 'Default picked');
  await app.click('#dlg [data-action="bot-save"]');
  await app.until("document.getElementById('dlg').hidden", 'the dialog closed');
  assert.equal((await state(app)).bots[0].model, null);

  // A bot with a model has its tasks run on it.
  const job = 'Check.\n@fake task demo Check the docs\n@@fake result Done.';
  await app.evaluate(`await window.ide.call('bot:add', { name: 'docs', repo: 'demo', job: ${JSON.stringify(job)}, permission: 'auto', telegram: false, template: 'docs', model: ${JSON.stringify(model)}, triggers: [{ trigger: { kind: 'weekly', day: 5, time: '10:00' }, prompt: 'Check the docs.', maxPerDay: null }] }); return 1;`);
  s = await state(app);
  const docs = s.bots.find((b) => b.name === 'docs');
  assert.equal(docs.model, model);
  await app.evaluate(`await window.ide.call('bot:run', ${JSON.stringify(docs.id)}); return 1;`);
  await app.until(`window.ide.call('state').then((s) => s.tasks.some((x) => x.botId === ${JSON.stringify(docs.id)} && x.title === 'Check the docs' && !!x.workerId))`, 'the bot\'s task on a Worker');
  s = await state(app);
  const task = s.tasks.find((x) => x.botId === docs.id);
  assert.equal(s.workers.find((w) => w.id === task.workerId).model, model);
});

flow('a bot\'s trigger hands work to a Worker as the bot, its card is in Needs your decision, and a paused bot does not fire', { repos: ['demo'], settings: { maxWorkers: 1 } }, async (app) => {
  const job = 'Fix what breaks.\n@fake task demo Fix the flaky test\n@@fake permission npm install\n@@fake result Fixed.';
  await app.evaluate(`await window.ide.call('bot:add', { name: 'ci-watch', repo: 'demo', job: ${JSON.stringify(job)}, permission: 'auto', telegram: false, template: 'ciWatch', triggers: [{ trigger: { kind: 'daily', time: '09:00', weekdays: false }, prompt: 'Look at CI.', maxPerDay: null }] }); return 1;`);
  const bot = (await state(app)).bots[0];
  await app.evaluate(`await window.ide.call('bot:run', ${JSON.stringify(bot.id)}); return 1;`);
  // The Dispatcher heard the job (its fake script made the task), and the task is the bot's.
  await app.until(`window.ide.call('state').then((s) => s.tasks.some((x) => x.botId === ${JSON.stringify(bot.id)} && x.title === 'Fix the flaky test'))`, 'the bot\'s task');
  await app.until("window.ide.call('state').then((s) => s.decisions.some((d) => d.status === 'pending' && d.source === 'permission'))", 'the permission card');
  // The chat shows the automation's message, not the bot's job and memory.
  const said = await app.evaluate("return (await window.ide.call('state')).chat.filter((c) => c.kind === 'user').map((c) => c.text).join('\\n');");
  assert.match(said, /^\[Automation: ci-watch: Look at CI\.\]/);
  // It is a line of the bot's own, not the user's bubble, and what the Dispatcher says in the turn has the bot's name (T-0650).
  const line = JSON.parse(await app.until("return (() => { const l = document.querySelector('#chat-thread .sender'); return l && JSON.stringify([l.querySelector('b').textContent, l.querySelector('.sender-t').textContent]); })();", 'the bot\'s line in the chat'));
  assert.deepEqual(line, ['ci-watch', 'Look at CI.']);
  await app.until("document.querySelector('#chat-thread .who')?.textContent === 'ci-watch'", 'the name of the bot over its answer');
  assert.equal(await app.evaluate("document.querySelectorAll('#chat-thread .bub.me').length"), 0);
  assert.doesNotMatch(said, /Memory \(bots\//);

  await app.click('#views [data-v="bots"]');
  await app.until("document.querySelector('#bots-main .bh-sec[data-sec=\"needs\"] h3 small')?.textContent === '1'", 'one row in Needs your decision');
  await app.until("document.querySelector('#side-sec-bots .bot-row .badge.ask')?.textContent === '1' && !!document.querySelector('#side-sec-bots .bdot.k-ask')", 'the needs count and dot in the sidebar');
  // The run is its last run, a chip beside its triggers that opens its Runs (T-0339, T-0343).
  await app.until("/^Last .+ · Done$/.test(document.querySelector('#bots-main .bh-trigs .bh-last')?.textContent ?? '')", 'the last run chip');
  assert.equal(await app.evaluate("return document.querySelector('#bots-main .bh-last').dataset.action;"), 'bot-tab');
  assert.equal((await state(app)).bots[0].runs.length, 1);
  // Its row goes to the card.
  await app.click('#bots-main .bh-sec[data-sec="needs"] .row');
  await app.until("document.querySelector('#views [data-v=\"chat\"]').getAttribute('aria-selected') === 'true'", 'the card in the chat');

  // Paused: the schedule's time passes and nothing fires; resumed, it runs from now.
  await app.click('#side-sec-bots .bot-row .row-main');
  await app.click('#bots-main [data-action="bot-pause"][data-v="1"]');
  await app.until("!!document.querySelector('#bots-main [data-action=\"bot-pause\"][data-v=\"0\"]') && document.querySelector('#bots-main .bh-sec[data-sec=\"planned\"] h3 small').textContent === '0'", 'paused, nothing planned');
  // Pause is one toggle, pressed while paused, with the pause icon either way; Run now alone is the play icon (T-0352).
  const btn = (sel) => app.evaluate(`const b = document.querySelector('${sel}'); return [b.getAttribute('aria-label'), b.getAttribute('aria-pressed'), b.querySelector('use').getAttribute('href')];`);
  assert.deepEqual(await btn('#bots-main [data-action="bot-pause"]'), ['Pause', 'true', '#e-pause']);
  assert.deepEqual(await btn('#side-sec-bots [data-action="bot-pause"]'), ['Pause', 'true', '#e-pause']);
  assert.deepEqual(await btn('#bots-main .bh-head [data-action="bot-run"]'), ['Run now', null, '#s-play']);
  const before = (await state(app)).automations[0];
  await app.evaluate("await window.ide.call('e2e:clock', 2 * 86_400_000); return 1;");
  await app.until(`window.ide.call('state').then((s) => s.automations[0].nextRunAt !== ${JSON.stringify(before.nextRunAt)})`, 'the missed run skipped');
  assert.equal((await state(app)).automations[0].lastRunAt, before.lastRunAt);
  await app.click('#bots-main [data-action="bot-pause"][data-v="0"]');
  await app.until("document.querySelector('#bots-main .bh-sec[data-sec=\"planned\"] h3 small').textContent === '1'", 'resumed, the next run planned');
  assert.equal((await state(app)).bots[0].paused, false);

  // The last-run chip opens Runs (T-0343): Overview and Runs only, a row per run with its trigger, result and task.
  await app.click('#bots-main .bh-last');
  await app.until("document.querySelector('#bh-tabs [aria-selected=\"true\"]')?.dataset.v === 'runs' && document.querySelectorAll('#bh-tab-runs .bt-turns .bt-row').length === 1", 'the Runs table of the trigger bot');
  const trigTabs = await app.evaluate("return [...document.querySelectorAll('#bh-tabs [role=tab]')].map((b) => b.dataset.v + ':' + (b.querySelector('small')?.textContent ?? ''));");
  assert.deepEqual(trigTabs.slice(0, 2), ['overview:', 'runs:1']);
  // Its memory too (T-0346), with its share of the budget.
  assert.match(trigTabs[2], /^memory:\d+%$/);
  assert.equal(trigTabs.length, 3);
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#bh-tab-runs .bt-turns .bt-row > [role=cell]')].slice(1, 3).map((x) => x.textContent.trim());"), ['Daily 09:00', 'Done']);
  assert.equal(await app.evaluate("return document.querySelector('#bh-tab-runs .bt-turns .bt-row > [role=cell]:nth-child(5) .bt-link')?.textContent;"), (await state(app)).tasks.find((x) => x.botId === bot.id).id);
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#bh-tab-runs .bt-bar [data-action=\"bot-runs-f\"]')].map((b) => b.dataset.v + b.querySelector('small').textContent);"), ['all1', 'done1', 'failed0', 'ask0']);
  await app.click('#bh-tab-runs [data-action="bot-runs-f"][data-v="failed"]');
  await app.until("!document.querySelector('#bh-tab-runs .bt-turns .bt-row') && !!document.querySelector('#bh-tab-runs .bt-turns .bh-none')", 'no failed run');
  await app.click('#bh-tab-runs [data-action="bot-runs-f"][data-v="all"]');
  // Rerun fires its trigger again: a second run.
  await app.click('#bh-tab-runs [data-action="bot-rerun"]');
  await app.until("document.querySelector('#bh-tabs [data-v=\"runs\"] small')?.textContent === '2' && document.querySelectorAll('#bh-tab-runs .bt-turns .bt-row').length === 2", 'the rerun in the table');
});

flow('a question asked under a bot\'s home is a turn of its own: the chat opens on the answer, and its Runs keep it under Ask, not as its last run (T-0347)', { repos: ['demo'] }, async (app) => {
  await app.evaluate(`await window.ide.call('bot:add', { name: 'release', repo: 'demo', job: 'Write the release notes.', permission: 'auto', telegram: true, triggers: [{ trigger: { kind: 'daily', time: '09:00', weekdays: false }, prompt: 'Draft the notes.', maxPerDay: null }] }); return 1;`);
  const bot = (await state(app)).bots[0];
  await app.click('#views [data-v="bots"]');
  await app.until("!!document.querySelector('#bots-main .bot-home .bh-ask #bh-ask')", 'Ask release under the home');
  assert.deepEqual(await app.evaluate("const a = document.querySelector('#bh-ask'); const b = document.querySelector('.bh-ask [data-action=\"bot-ask\"]'); return [a.getAttribute('aria-label'), a.placeholder, b.getAttribute('aria-label'), !!b.dataset.tip];"), ['Ask release', 'Ask release', 'Send', true]);
  // Nothing to send yet (T-0647).
  assert.equal(await app.evaluate("return document.querySelector('.bh-ask [data-action=\"bot-ask\"]').disabled;"), true);
  // What is typed, and the focus, stay through a redraw the user did not ask for: the bot paused from elsewhere.
  await app.evaluate("document.querySelector('#bh-ask').focus(); return 1;");
  await app.cdp('Input.insertText', { text: '@fake say The notes are in the draft PR.' });
  await app.until("!document.querySelector('.bh-ask [data-action=\"bot-ask\"]').disabled", 'Send on with words in the box');
  await app.evaluate(`await window.ide.call('bot:pause', ${JSON.stringify(bot.id)}, true); return 1;`);
  await app.until("!!document.querySelector('#bots-main [data-action=\"bot-pause\"][data-v=\"0\"]')", 'the home drawn again, paused');
  await app.until("document.querySelector('#bh-ask').value === '@fake say The notes are in the draft PR.' && document.activeElement === document.querySelector('#bh-ask')", 'the words and the focus kept');
  assert.equal(await app.evaluate("return document.querySelector('.bh-ask [data-action=\"bot-ask\"]').disabled;"), false);
  // Enter sends it, to a paused bot too, and the chat opens where its answer comes.
  await app.key('Enter', 'Enter', 13);
  await app.until("document.querySelector('#views [data-v=\"chat\"]').getAttribute('aria-selected') === 'true'", 'the chat opened');
  await app.until("window.ide.call('state').then((s) => s.chat.some((c) => c.kind === 'dispatcher' && c.text === 'The notes are in the draft PR.'))", 'the answer');
  await app.until("window.ide.call('state').then((s) => s.bots[0].runs?.length === 1)", 'kept among its runs');
  const s = await state(app);
  assert.deepEqual([s.bots[0].runs[0].ask, s.bots[0].runs[0].auto, s.bots[0].runs[0].ok], [true, '', true]);
  // The chat shows the words as typed; the job and memory went only to the model.
  assert.deepEqual(s.chat.filter((c) => c.kind === 'user').map((c) => c.text), ['@fake say The notes are in the draft PR.']);
  // Its Runs: the question under Ask with no Rerun, not under Done; and it is not the bot's last run.
  await app.click('#views [data-v="bots"]');
  await app.until("!!document.querySelector('#bh-tabs [data-v=\"runs\"]') && document.querySelector('#bh-ask')?.value === ''", 'the home again, its box empty');
  assert.equal(await app.evaluate("return document.querySelector('#bots-main .bh-last');"), null);
  await tab(app, 'runs');
  await app.until("document.querySelectorAll('#bh-tab-runs .bt-turns .bt-row').length === 1", 'the question in Runs');
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#bh-tab-runs .bt-turns .bt-row > [role=cell]')].slice(1, 3).map((x) => x.textContent.trim());"), ['Ask', 'Answered']);
  assert.equal(await app.evaluate("return document.querySelector('#bh-tab-runs [data-action=\"bot-rerun\"]');"), null);
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#bh-tab-runs .bt-bar [data-action=\"bot-runs-f\"]')].map((b) => b.dataset.v + b.querySelector('small').textContent);"), ['all1', 'done0', 'failed0', 'ask1']);
  await app.click('#bh-tab-runs [data-action="bot-runs-f"][data-v="done"]');
  await app.until("!document.querySelector('#bh-tab-runs .bt-turns .bt-row')", 'no run under Done');
  // Ask <bot> stays at the foot of every tab, in view.
  assert.equal(await app.evaluate("const h = document.querySelector('#bots-main .bot-home').getBoundingClientRect(); const a = document.querySelector('#bh-ask').closest('.bh-ask').getBoundingClientRect(); return a.bottom <= h.bottom + 1 && a.top >= h.top;"), true);
});

flow('what is typed in Ask <bot> waits for that bot while another one is open (T-0644)', { repos: ['demo'] }, async (app) => {
  for (const name of ['release', 'triage']) await app.evaluate(`await window.ide.call('bot:add', { name: '${name}', repo: 'demo', job: '@fake say Ok.', permission: 'auto', telegram: false, triggers: [{ trigger: { kind: 'daily', time: '09:00', weekdays: false }, prompt: 'Look.', maxPerDay: null }] }); return 1;`);
  const ids = Object.fromEntries((await state(app)).bots.map((b) => [b.name, b.id]));
  await app.click('#views [data-v="bots"]');
  const open = async (name) => {
    // In the sidebar or in the view's own list, whichever shows.
    const row = `[...document.querySelectorAll('[data-action="bot-open"][data-id="${ids[name]}"]')].find((x) => x.getClientRects().length)`;
    await app.until(`!!${row}`, `${name} in a list`);
    await app.evaluate(`${row}.click(); return 1;`);
    await app.until(`document.querySelector('#bh-ask')?.dataset.id === '${ids[name]}'`, `Ask ${name}`);
  };
  await open('release');
  await app.evaluate("document.querySelector('#bh-ask').focus(); return 1;");
  await app.cdp('Input.insertText', { text: 'Which tag is next?' });
  await open('triage');
  // Send follows the box shown (T-0647).
  assert.deepEqual(await app.evaluate("return [document.querySelector('#bh-ask').value, document.querySelector('.bh-ask .send').disabled];"), ['', true]);
  await open('release');
  assert.deepEqual(await app.evaluate("return [document.querySelector('#bh-ask').value, document.querySelector('.bh-ask .send').disabled];"), ['Which tag is next?', false]);
});

flow('a bot runs from the command line with --bot-run <name>, its line and Telegram in the dialog\'s Run from; a name it does not know is said in the chat (T-0347)', { repos: ['demo'] }, async (app) => {
  await app.evaluate(`await window.ide.call('bot:add', { name: 'ci-watch', repo: 'demo', job: '@fake say Watching CI.', permission: 'auto', telegram: false, triggers: [{ trigger: { kind: 'daily', time: '09:00', weekdays: false }, prompt: 'Look at CI.', maxPerDay: null }] }); return 1;`);
  await app.click('#views [data-v="bots"]');
  await app.until("!!document.querySelector('#bots-main [data-action=\"bot-edit\"]')", 'the bot home');
  await app.click('#bots-main [data-action="bot-edit"]');
  await app.until("/ --bot-run ci-watch$/.test(document.querySelector('#bd-cli')?.textContent ?? '')", 'the command line in Run from');
  const line = await app.evaluate("return document.querySelector('#bd-cli').textContent;");
  assert.equal(line.startsWith('& '), process.platform === 'win32');
  assert.deepEqual(await app.evaluate("const v = document.querySelector('#bd-cli').closest('.bd-v'); return [v.previousElementSibling.textContent, v.querySelector('[data-action=\"bot-cli-copy\"]').getAttribute('aria-label'), v.querySelector('label[for=\"bd-tg\"]').textContent, document.getElementById('bd-tg').checked];"), ['Run from', 'Copy command', 'Telegram', false]);
  // Its copy button puts the line on the clipboard.
  await app.evaluate("window.__copied = []; navigator.clipboard.writeText = async (t) => { window.__copied.push(t); }; return 1;");
  await app.click('#dlg [data-action="bot-cli-copy"]');
  await app.until('window.__copied.length === 1', 'the line copied');
  assert.deepEqual(await app.evaluate('return window.__copied;'), [line]);
  await app.click('#dlg [data-action="bot-dlg-close"]');
  await app.until("document.getElementById('dlg').hidden", 'the dialog closed');
  // A new bot's line follows the name typed.
  await app.click('#bots-main [data-action="bot-new"]');
  await app.until("!!document.querySelector('.menu.pop .menu-item[data-v=\"custom\"]')", 'the New bot menu');
  await app.click('.menu.pop .menu-item[data-v="custom"]');
  await app.until("/ --bot-run <name>$/.test(document.querySelector('#bd-cli')?.textContent ?? '')", 'a line with no name yet');
  await app.evaluate(set('#bd-name', 'Nightly Notes'));
  await app.until("/ --bot-run nightly-notes$/.test(document.querySelector('#bd-cli').textContent)", 'the typed name in the line, as it is saved');
  await app.click('#dlg [data-action="bot-dlg-close"]');
  await app.until("document.getElementById('dlg').hidden", 'the dialog closed');

  // A second launch with --bot-run, as main/index.ts hands it on: the bot runs as on Run now.
  assert.equal(await app.evaluate("return await window.ide.call('e2e:launch', ['oma', '--bot-run', 'ci-watch']);"), true);
  await app.until("window.ide.call('state').then((s) => s.chat.some((c) => c.kind === 'dispatcher' && c.text === 'Watching CI.') && s.bots[0].runs?.length === 1)", 'the bot\'s run');
  assert.equal((await state(app)).bots[0].runs[0].ask, undefined);
  // One that names no bot is not a bot run; an unknown or paused bot does not run, and the chat says why.
  assert.equal(await app.evaluate("return await window.ide.call('e2e:launch', ['oma', '--quick']);"), false);
  await app.evaluate("await window.ide.call('e2e:launch', ['oma', '--bot-run=nope']); return 1;");
  await app.until("window.ide.call('state').then((s) => s.chat.some((c) => c.kind === 'error' && c.text === 'No bot is named nope.'))", 'why it did not run');
  const id = (await state(app)).bots[0].id;
  await app.evaluate(`await window.ide.call('bot:pause', ${JSON.stringify(id)}, true); await window.ide.call('e2e:launch', ['oma', '--bot-run', 'ci-watch']); return 1;`);
  await app.until("window.ide.call('state').then((s) => s.chat.some((c) => c.kind === 'error' && c.text === 'ci-watch is paused.'))", 'a paused bot does not run');
  assert.equal((await state(app)).bots[0].runs.length, 1);
});

flow('a Report only bot\'s task reads and reports: its Worker\'s writes are refused, its reads run, and it has no branch (T-0345)', { repos: ['demo'] }, async (app) => {
  // The dialog keeps Report only and a precheck, and its settings open with both.
  await app.evaluate("await window.ide.call('bot:add', { name: 'triage', repo: 'demo', job: 'Look.', permission: 'auto', telegram: false, triggers: [] }); return 1;");
  await app.click('#views [data-v="bots"]');
  await app.until("document.querySelector('#bh-name')?.textContent === 'triage'", 'the bot home');
  // With neither a trigger nor a script, Run now is off and says why (T-0647).
  assert.deepEqual(await app.evaluate("const b = document.querySelector('#bots-main .bh-head [data-action=\"bot-run\"]'); return [b.getAttribute('aria-disabled'), b.getAttribute('aria-label')];"), ['true', 'Run now · No triggers']);
  await app.click('#bots-main [data-action="bot-edit"]');
  await app.until("!!document.querySelector('#dlg #bd-pre') && [...document.querySelectorAll('#dlg [data-segc=\"bd-perm\"]')].map((b) => b.dataset.v).join() === 'auto,plan,report'", 'the settings with three permissions and a precheck');
  await app.click('#dlg [data-segc="bd-perm"][data-v="report"]');
  await app.evaluate(set('#bd-pre', '  gh pr list\n --state open  '));
  await app.click('#dlg [data-action="bot-save"]');
  await app.until("document.getElementById('dlg').hidden", 'the dialog closed');
  let bot = (await state(app)).bots[0];
  assert.deepEqual([bot.permission, bot.precheck], ['report', 'gh pr list --state open']);
  await app.until("/· Report only$/.test(document.querySelector('#bots-main .bh-head small')?.textContent ?? '')", 'Report only on its home');
  await app.click('#bots-main [data-action="bot-edit"]');
  await app.until("document.getElementById('bd-pre')?.value === 'gh pr list --state open' && document.getElementById('bd-perm')?.value === 'report'", 'the settings with both');
  await app.key('Escape', 'Escape', 27, 0);
  await app.until("document.getElementById('dlg').hidden", 'the dialog closed');

  // Its task: writes refused in git, files and an unknown tool; reads run.
  const job = 'Report.\n@fake task demo Report the failures\n@@fake permission git commit -m x\n@@fake mcp Edit\n@@fake permission echo hi > note.txt\n@@fake permission git status\n@@fake result Two failures.';
  await app.evaluate(`await window.ide.call('bot:update', ${JSON.stringify(bot.id)}, { name: 'triage', repo: 'demo', job: ${JSON.stringify(job)}, permission: 'report', telegram: false, precheck: '', triggers: [{ trigger: { kind: 'daily', time: '09:00', weekdays: false }, prompt: 'Report.', maxPerDay: null }] }); return 1;`);
  bot = (await state(app)).bots[0];
  assert.equal(bot.precheck ?? null, null);
  await app.evaluate(`await window.ide.call('bot:run', ${JSON.stringify(bot.id)}); return 1;`);
  // The writes are refused with no card; the read asks as any command does.
  await app.until("window.ide.call('state').then((s) => s.decisions.some((d) => d.status === 'pending' && d.source === 'permission'))", 'the card for the read');
  const cards = (await state(app)).decisions.filter((d) => d.source === 'permission');
  assert.equal(cards.length, 1);
  assert.match(JSON.stringify(cards[0]), /git status/);
  await app.evaluate(`await window.ide.call('decision:answer', ${JSON.stringify(cards[0].id)}, 'allow'); return 1;`);
  await app.until(`window.ide.call('state').then((s) => s.tasks.some((x) => x.botId === ${JSON.stringify(bot.id)} && x.status === 'done'))`, 'the report task done');
  const s = await state(app);
  const task = s.tasks.find((x) => x.botId === bot.id);
  assert.deepEqual([task.readOnly, task.kind, task.planFirst, task.branch ?? null], [true, 'other', false, null]);
  const log = await app.workerLog(task.workerId);
  assert.match(log, /Not allowed: git commit -m x/);
  assert.match(log, /Not allowed: Edit/);
  assert.match(log, /Not allowed: echo hi > note\.txt/);
  assert.match(log, /Ran: git status/);
});

flow('a bot\'s precheck that fails skips its scheduled run with a Skipped row and no turn; one that passes lets it run (T-0345)', { repos: ['demo'] }, async (app) => {
  const job = 'Look.\n@fake task demo Look at CI\n@@fake result Done.';
  const input = (precheck) => `{ name: 'ci-watch', repo: 'demo', job: ${JSON.stringify(job)}, permission: 'auto', telegram: false, precheck: ${JSON.stringify(precheck)}, triggers: [{ trigger: { kind: 'daily', time: '09:00', weekdays: false }, prompt: 'Look at CI.', maxPerDay: null }] }`;
  await app.evaluate(`await window.ide.call('bot:add', ${input('exit 3')}); return 1;`);
  const bot = (await state(app)).bots[0];
  const turns = async () => (await state(app)).chat.filter((c) => c.kind === 'user').length;
  const before = await turns();
  await app.evaluate("await window.ide.call('e2e:clock', 86_400_000 + 60_000); return 1;");
  await app.until("window.ide.call('state').then((s) => s.bots[0].runs?.[0]?.skipped?.exit === 3)", 'a skipped run with its exit');
  assert.equal(await turns(), before);
  assert.equal((await state(app)).tasks.length, 0);
  // Its Runs: a Skipped row, counted with neither Done nor Failed.
  await app.click('#views [data-v="bots"]');
  await app.until("/· Skipped$/.test(document.querySelector('#bots-main .bh-trigs .bh-last')?.textContent ?? '')", 'the last run chip Skipped');
  await app.click('#bots-main .bh-last');
  await app.until("document.querySelector('#bh-tabs [aria-selected=\"true\"]')?.dataset.v === 'runs' && document.querySelectorAll('#bh-tab-runs .bt-turns .bt-row').length === 1", 'the Runs table');
  await app.until("document.querySelector('#bh-tab-runs .bt-turns .bt-row > [role=cell]:nth-child(3)')?.textContent.trim() === 'Skipped · exit 3'", 'the Skipped row');
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#bh-tab-runs .bt-bar [data-action=\"bot-runs-f\"]')].map((b) => b.dataset.v + b.querySelector('small').textContent);"), ['all1', 'done0', 'failed0', 'ask0']);

  // A precheck that passes lets the next scheduled run go on.
  await app.evaluate(`await window.ide.call('bot:update', ${JSON.stringify(bot.id)}, ${input('exit 0')}); return 1;`);
  await app.evaluate("await window.ide.call('e2e:clock', 2 * 86_400_000 + 60_000); return 1;");
  await app.until(`window.ide.call('state').then((s) => s.tasks.some((x) => x.botId === ${JSON.stringify(bot.id)} && x.title === 'Look at CI'))`, 'the run after a passing precheck');
  assert.equal((await state(app)).bots[0].runs.filter((r) => r.skipped).length, 1);
});

const account = { id: 'a', label: 'Team A', kind: 'token', plan: 'team', provider: 'claude', tokenEnc: '', planLabel: null, windowMins: null, usageSource: 'probe',
  limitedUntil: null, lastAssignedAt: null, lastError: null, usageBackoffUntil: null, usageUpdatedAt: null, fiveHour: null, sevenDay: null };

flow('a bot\'s run held by a usage limit says so with the reset time on its sidebar row and its home (T-0339)', { repos: ['demo'], settings: { accounts: [account] } }, async (app) => {
  await app.evaluate("await window.ide.call('bot:add', { name: 'ci-watch', repo: 'demo', job: 'Look at CI.', permission: 'auto', telegram: false, triggers: [{ trigger: { kind: 'daily', time: '09:00', weekdays: false }, prompt: 'Look at CI.', maxPerDay: null }] }); return 1;");
  const id = (await state(app)).bots[0].id;
  const reset = Date.now() + 2 * 3_600_000;
  await app.evaluate(`await window.ide.call('e2e:limit', ${reset}); await window.ide.call('bot:run', ${JSON.stringify(id)}); return 1;`);
  await app.until(`window.ide.call('state').then((s) => s.botWait?.bots.join() === ${JSON.stringify(id)} && !s.botWait.off)`, 'the run held');
  assert.equal(Date.parse((await state(app)).botWait.until), reset);
  await app.click('#views [data-v="bots"]');
  await app.until("/^Usage limit · .+/.test(document.querySelector('#side-sec-bots .bot-row small')?.textContent ?? '') && !!document.querySelector('#side-sec-bots .bot-row .bdot.k-wait')", 'the wait on the sidebar row');
  await app.until("document.querySelector('#bots-main .bh-st')?.dataset.st === 'limit' && /^Usage limit · .+/.test(document.querySelector('#bots-main .bh-st').textContent)", 'the wait on its home');
  // Not counted on the rail: nothing for the user to do.
  assert.equal(await app.evaluate("return document.querySelector('#side-tabs .rail-btn[data-v=\"bots\"] .n');"), null);
});

flow('a bot\'s run is a turn of its own: it waits for the user\'s turn, the user waits for it, and only its tasks are the bot\'s', { repos: ['demo'] }, async (app) => {
  await app.evaluate(`await window.ide.call('bot:add', { name: 'ci-watch', repo: 'demo', job: '@fake say Bot at work.\\n@fake wait 1500\\n@fake task demo Bot fix', permission: 'plan', telegram: false, triggers: [{ trigger: { kind: 'daily', time: '09:00', weekdays: false }, prompt: 'Look at CI.', maxPerDay: null }] }); return 1;`);
  const bot = (await state(app)).bots[0];
  const titles = "window.ide.call('state').then((s) => s.tasks.map((x) => x.title))";
  // The Dispatcher is busy with the user: the bot's run waits; more from the user joins the user's turns.
  await app.evaluate("await window.ide.call('chat:send', '@fake wait 1500\\n@fake task demo User one'); return 1;");
  await app.evaluate(`await window.ide.call('bot:run', ${JSON.stringify(bot.id)}); return 1;`);
  await app.evaluate("await window.ide.call('chat:send', '@fake task demo User two'); return 1;");
  await app.until(`${titles}.then((t) => t.includes('User two') && !t.includes('Bot fix'))`, 'the user\'s tasks first');
  await app.until("window.ide.call('state').then((s) => s.chat.some((c) => c.kind === 'dispatcher' && c.text === 'Bot at work.'))", 'the bot\'s turn on');
  // The bot's turn is on: what the user sends now waits for it.
  await app.evaluate("await window.ide.call('chat:send', '@fake task demo User three'); return 1;");
  await app.until(`${titles}.then((t) => t.length === 4)`, 'all four tasks');
  const s = await state(app);
  assert.deepEqual(s.tasks.map((x) => x.title), ['User one', 'User two', 'Bot fix', 'User three']);
  assert.deepEqual(s.tasks.map((x) => x.botId ?? null), [null, null, bot.id, null]);
  // The bot plans first; the user's tasks do not.
  assert.deepEqual(s.tasks.map((x) => !!x.planFirst), [false, false, true, false]);
});

flow('a bot\'s script watch runs only its approved script, hands on a change once, hides its secret, stops on a changed file and caps time and output', { repos: ['demo'] }, async (app) => {
  const call = (ch, ...args) => app.evaluate(`return await window.ide.call(${[ch, ...args].map((x) => JSON.stringify(x)).join(', ')});`);
  const SECRET = 'tok-secret-1234';
  await call('bot:add', { name: 'value-watch', repo: 'demo', job: 'Watch the value.', permission: 'auto', telegram: false, triggers: [] });
  const id = (await state(app)).bots[0].id;
  const home = path.join(app.home, 'bots', 'value-watch');
  const runs = () => call('bot:runs', id);
  const ran = async (n, what) => { await app.until(`window.ide.call('bot:runs', ${JSON.stringify(id)}).then((r) => r.length === ${n})`, what); return (await runs())[0]; };
  const botTasks = async () => (await state(app)).tasks.filter((x) => x.botId === id);
  const pack = (name, manifest, script) => {
    const dir = path.join(app.home, name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'bot.json'), JSON.stringify(manifest));
    fs.writeFileSync(path.join(dir, 'collect.js'), script);
    fs.writeFileSync(path.join(dir, 'analyze.md'), 'Say what the value became.');
    return dir;
  };
  // Held while installing, so only "Run now" runs it until the timer part below.
  await call('bot:pause', id, true);
  await call('bot:secret', id, 'DEMO_TOKEN', SECRET);
  const v1 = pack('pkg1', { script: 'collect.js', every: 5, cooldownMin: 0, secrets: ['DEMO_TOKEN'], ignore: ['at'] },
    "const fs = require('fs'); let v = 'none'; try { v = fs.readFileSync(require('path').join(process.env.OMA_STATE, 'value.txt'), 'utf8').trim(); } catch {}\n"
    + 'console.log(JSON.stringify({ at: Date.now(), value: v, token: process.env.DEMO_TOKEN }));\n');
  await call('e2e:watchInstall', id, v1);
  assert.deepEqual(await call('bot:secrets', id), ['DEMO_TOKEN']);
  // The secret is kept encrypted and never reaches the window.
  assert.doesNotMatch(JSON.stringify(await state(app)), new RegExp(SECRET));
  assert.doesNotMatch(fs.readFileSync(path.join(app.home, 'data', 'bot-secrets.json'), 'utf8'), new RegExp(SECRET));

  // The first run sets the base; the same output again is no change; neither makes a task.
  await call('bot:run', id);
  let r = await ran(1, 'the first run');
  assert.equal(r.error, null);
  assert.equal(r.changed, false);
  const last = fs.readFileSync(path.join(home, 'out', 'last.txt'), 'utf8');
  assert.match(last, /"token":"\*\*\*"/);
  assert.doesNotMatch(last, new RegExp(SECRET));
  await call('bot:run', id);
  r = await ran(2, 'the second run');
  assert.equal(r.changed, false);
  assert.equal((await botTasks()).length, 0);

  // The value moves: one analysis task as the bot, with the change in its prompt and no secret.
  fs.writeFileSync(path.join(home, 'state', 'value.txt'), '42');
  await call('bot:run', id);
  r = await ran(3, 'the run that sees the change');
  assert.equal(r.changed, true);
  assert.ok(r.analysis);
  await app.until(`window.ide.call('state').then((s) => s.tasks.some((x) => x.id === ${JSON.stringify(r.analysis)} && x.botId === ${JSON.stringify(id)}))`, 'the analysis task');
  const task = (await botTasks())[0];
  assert.equal(task.kind, 'other');
  assert.match(task.prompt, /^\[Bot: value-watch\]/);
  assert.match(task.prompt, /\+ .*"value": ?"42"/);
  assert.match(task.prompt, /Say what the value became\./);
  assert.doesNotMatch(task.prompt, new RegExp(SECRET));

  // Resumed, its timer runs it when due; nothing changed since the analysis, so no second task.
  await call('bot:pause', id, false);
  await call('e2e:clock', 6 * 60_000);
  r = await ran(4, 'the timer\'s run');
  assert.equal(r.changed, false);
  assert.equal((await botTasks()).length, 1);

  // A file changed after approval: the run is refused, the watch stops and Bot Home asks for approval.
  fs.appendFileSync(path.join(home, 'v1', 'collect.js'), 'console.log("more");\n');
  await call('bot:run', id);
  r = await ran(5, 'the refused run');
  assert.equal(r.error, 'changed');
  assert.equal(r.exit, null);
  const w = (await state(app)).bots[0].watch;
  assert.equal(w.blocked, true);
  assert.equal(w.nextRunAt, null);
  await app.click('#views [data-v="bots"]');
  await app.until("document.querySelector('#bots-main .bh-st')?.dataset.st === 'approval'", 'the approval state on Bot Home');

  // The next version runs too long and says too much: stopped at its time and cut at its size.
  await call('bot:pause', id, true);
  const v2 = pack('pkg2', { script: 'collect.js', every: 5, timeoutSec: 5, maxOutputKb: 1, secrets: ['DEMO_TOKEN'] },
    "process.stdout.write('x'.repeat(4096));\nsetInterval(() => {}, 1000);\n");
  assert.equal((await call('e2e:watchInstall', id, v2)).version, 2);
  await call('bot:run', id);
  r = await ran(6, 'the run stopped at its time');
  assert.equal(r.error, 'timeout');
  assert.equal(r.timedOut, true);
  assert.equal(r.truncated, true);
  assert.ok(r.bytes >= 4096);
  assert.equal((await state(app)).bots[0].watch.fails, 1);
  assert.equal((await botTasks()).length, 1);
});

const CARD = '#chat-tray .dec.botp';
const packIn = (app, name, manifest, script) => {
  const dir = path.join(app.home, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'bot.json'), JSON.stringify(manifest));
  fs.writeFileSync(path.join(dir, 'collect.js'), script);
  fs.writeFileSync(path.join(dir, 'analyze.md'), 'Say what changed.');
  return dir;
};
const lookCard = (app) => app.evaluate(`const c = document.querySelector('${CARD}'); const vis = (el) => !!el && el.getClientRects().length > 0; return {
  name: c.querySelector('.bc-h b').textContent,
  pills: [...c.querySelectorAll('.bc-h .pill')].map((x) => x.textContent),
  cols: [...c.querySelectorAll('.bc-tbl thead th')].map((x) => x.textContent),
  rows: c.querySelectorAll('.bc-tbl tbody tr').length,
  changed: [...c.querySelectorAll('.bc-tbl tr.chg')].map((x) => [...x.children].map((td) => td.textContent)),
  secrets: [...c.querySelectorAll('.bc-body > .bc-pills .pill')].map((x) => [x.textContent, x.dataset.tone ?? null]),
  files: [...c.querySelectorAll('.bc-files [role="radio"]')].map((x) => [x.firstChild.textContent, x.getAttribute('aria-checked'), x.textContent.slice(x.firstChild.textContent.length)]),
  diff: [...c.querySelectorAll('.bc-diff .bc-l.add, .bc-diff .bc-l.del')].map((x) => x.textContent),
  body: vis(c.querySelector('.bc-body')), fits: c.scrollWidth <= c.clientWidth,
  icons: [...c.querySelectorAll('.bc-btns .btn-icon')].map((b) => [b.getAttribute('aria-label'), b.dataset.tip]),
};`);
const openCard = async (app) => {
  if (!(await app.evaluate(`document.querySelector('${CARD} .bc-body').getClientRects().length > 0`))) await app.click(`${CARD} .bc-h`);
  await app.until(`document.querySelector('${CARD} .bc-body').getClientRects().length > 0`, 'the card open');
};

flow('a bot builder\'s proposal is a card with its settings, secrets and files that dry-runs them and installs a new bot on Approve', { repos: ['demo'] }, async (app) => {
  const call = (ch, ...args) => app.evaluate(`return await window.ide.call(${[ch, ...args].map((x) => JSON.stringify(x)).join(', ')});`);
  const dir = packIn(app, 'draft', { script: 'collect.js', every: 15, secrets: ['API_TOKEN'], requires: ['oma-no-such-cli'], env: { DEMO_ORG: 'acme' } },
    "console.log(JSON.stringify({ up: true, org: process.env.DEMO_ORG }));\n");
  assert.match(await call('e2e:botPropose', dir, { name: 'status', repo: 'demo', job: 'Watch the status page.' }), /^Proposed status v1 /);
  await app.until(`!!document.querySelector('${CARD}')`, 'the bot card');
  const d = (await state(app)).decisions.find((x) => x.source === 'bot');
  assert.equal(d.bot.from, null);
  await openCard(app);
  const c = await lookCard(app);
  assert.equal(c.name, 'status');
  assert.deepEqual(c.pills, ['New · v1', 'Desktop only']);
  assert.deepEqual([c.cols, c.rows, c.changed], [['Item', 'v1'], 15, []]);
  // What it needs to run is approved with it: the programs it calls, its plain env values and its model (T-0340).
  assert.deepEqual(await app.evaluate(`return [...document.querySelectorAll('${CARD} .bc-tbl tbody tr')].map((r) => [...r.children].map((x) => x.textContent)).filter(([k]) => ['Requires', 'Env', 'Model'].includes(k));`),
    [['Requires', 'oma-no-such-cli'], ['Env', 'DEMO_ORG=acme'], ['Model', 'Default']]);
  assert.deepEqual(c.secrets, [['API_TOKEN · No value', 'warning'], ['oma-no-such-cli · Not found', 'warning']]);
  assert.deepEqual(c.files.map((f) => f[0]), ['bot.json', 'collect.js', 'analyze.md']);
  assert.equal(c.files[0][1], 'true');
  assert.deepEqual([c.body, c.fits], [true, true]);
  assert.ok(c.icons.length >= 2 && c.icons.every(([label, tip]) => label && label === tip));
  // The card is longer than the tray, and its answer row stays in view at the tray's foot (T-0352).
  await app.until(`return (() => { const box = document.querySelector('#chat-tray .dtray-box').getBoundingClientRect(), c = document.querySelector('${CARD}'), b = c.querySelector('.bc-btns').getBoundingClientRect(); return c.scrollHeight > box.height && b.top >= box.top && b.bottom <= box.bottom + 1; })()`, 'the answer row inside the tray under a card longer than it');
  // The script's tab shows it whole as added lines.
  await app.click(`${CARD} .bc-files [data-v="collect.js"]`);
  await app.until(`document.querySelector('${CARD} .bc-files [data-v="collect.js"]').getAttribute('aria-checked') === 'true'`, 'the script picked');
  assert.deepEqual((await lookCard(app)).diff, ['+console.log(JSON.stringify({ up: true, org: process.env.DEMO_ORG }));']);
  // A dry run from the card: exit 0, and the missing secret named.
  await app.click(`${CARD} [data-action="bot-card-trial"]`);
  await app.until(`!!document.querySelector('${CARD} .bc-trial .pill[data-tone="success"]')`, 'the dry run passed');
  assert.match(await app.evaluate(`document.querySelector('${CARD} .bc-out').textContent`), /"up":true,"org":"acme"/);
  assert.deepEqual(await app.evaluate(`return [...document.querySelectorAll('${CARD} .bc-trial .pill[data-tone="warning"]')].map((x) => x.textContent);`), ['API_TOKEN', 'oma-no-such-cli · Not found']);
  // The result shows beside the button pressed, and the whole result is scrolled to, above the answer row (T-0647).
  assert.equal(await app.evaluate(`return document.querySelector('${CARD} .bc-btns .bc-sum .pill')?.dataset.tone;`), 'success');
  await app.until(`const r = document.querySelector('${CARD} .bc-trial').getBoundingClientRect(), f = document.querySelector('${CARD} .bc-btns').getBoundingClientRect(); return r.bottom <= f.top + 1;`, 'the result above the answer row');
  // Its files open in the file manager, from the staged copy, not the builder's draft.
  await app.click(`${CARD} [data-action="bot-card-files"]`);
  await app.until(`window.ide.call('e2e:opened').then((o) => o.some(([k, p]) => k === 'open:path' && p === ${JSON.stringify(d.bot.dir)}))`, 'the staged copy opened');
  assert.notEqual(d.bot.dir, dir);
  if (process.env.OMA_E2E_SHOTS) {
    await app.shot(path.join(process.env.OMA_E2E_SHOTS, 'bot-card-dark.png'), 1440, 900);
    await app.evaluate("await window.ide.call('settings:save', { theme: 'light' }); return 1;");
    await app.until("document.documentElement.dataset.theme === 'light'", 'light');
    await app.shot(path.join(process.env.OMA_E2E_SHOTS, 'bot-card-light.png'), 1440, 900);
  }
  // In a narrow window the card, its table and its diff stay inside the tray.
  await app.size(880, 700);
  await app.until(`const c = document.querySelector('${CARD}'); return document.documentElement.scrollWidth <= innerWidth && c.scrollWidth <= c.clientWidth && c.getBoundingClientRect().right <= innerWidth;`, 'the card fits a narrow window');
  if (process.env.OMA_E2E_SHOTS) await app.shot(path.join(process.env.OMA_E2E_SHOTS, 'bot-card-narrow.png'), 880, 700);
  // Approve: the bot is made with v1 installed and the staged copy goes.
  await app.click(`${CARD} [data-action="answer"][data-val="allow"]`);
  await app.until("window.ide.call('state').then((s) => s.bots.some((b) => b.name === 'status' && b.watch?.version === 1))", 'the bot made with v1');
  const bot = (await state(app)).bots.find((b) => b.name === 'status');
  assert.deepEqual([bot.repo, bot.job, bot.permission], ['demo', 'Watch the status page.', 'auto']);
  await waitFor(() => !fs.existsSync(d.bot.dir), 'the staged copy removed');
  assert.ok(fs.existsSync(path.join(app.home, 'bots', 'status', 'v1', 'collect.js')));
});

flow('a bot builder\'s change shows the version it replaces with the changed rows and lines, a newer one replaces it, and Reject keeps the bot as it was', { repos: ['demo'] }, async (app) => {
  const call = (ch, ...args) => app.evaluate(`return await window.ide.call(${[ch, ...args].map((x) => JSON.stringify(x)).join(', ')});`);
  await call('bot:add', { name: 'value-watch', repo: 'demo', job: 'Watch the value.', permission: 'auto', telegram: false, triggers: [] });
  const id = (await state(app)).bots[0].id;
  await call('bot:pause', id, true);
  await call('e2e:watchInstall', id, packIn(app, 'pkg1', { script: 'collect.js', every: 15 }, "console.log('a');\nconsole.log('b');\n"));
  // A first change, then a newer one for the same bot: only the newer card is left.
  assert.match(await call('e2e:botPropose', packIn(app, 'pkg2', { script: 'collect.js', every: 20 }, "console.log('a');\n"), { bot: 'value-watch' }), /^Proposed value-watch v2 /);
  await app.until(`!!document.querySelector('${CARD}')`, 'the first card');
  const first = (await state(app)).decisions.find((x) => x.source === 'bot').bot.dir;
  assert.match(await call('e2e:botPropose', packIn(app, 'pkg3', { script: 'collect.js', every: 30 }, "console.log('a');\nconsole.log('c');\n"), { bot: 'value-watch', repo: 'elsewhere', job: 'other' }), /^Proposed value-watch v2 /);
  await app.until(`window.ide.call('state').then((s) => s.decisions.filter((x) => x.source === 'bot').length === 1 && s.decisions.find((x) => x.source === 'bot').bot.dir !== ${JSON.stringify(first)})`, 'the older proposal withdrawn');
  await waitFor(() => !fs.existsSync(first), 'the older staged copy removed');
  const d = (await state(app)).decisions.find((x) => x.source === 'bot' && x.status === 'pending');
  await app.until(`document.querySelectorAll('${CARD}').length === 1 && document.querySelector('${CARD}').dataset.dec === ${JSON.stringify(d.id)}`, 'only the newer card');
  assert.deepEqual([d.bot.repo, d.bot.job, d.bot.from, d.bot.version], ['demo', 'Watch the value.', 1, 2]);
  await openCard(app);
  const c = await lookCard(app);
  assert.deepEqual(c.pills, ['v1 → v2', 'Desktop only']);
  assert.deepEqual(c.cols, ['Item', 'v1', 'v2']);
  assert.deepEqual(c.changed, [['Every', '15 min', '30 min']]);
  // The first changed file is shown first, with its counts; its diff marks the changed line.
  assert.deepEqual(c.files.filter((f) => f[1] === 'true').map((f) => f[0]), ['bot.json']);
  assert.deepEqual(c.files.find((f) => f[0] === 'collect.js')[2], '+1−1');
  await app.click(`${CARD} .bc-files [data-v="collect.js"]`);
  await app.until(`document.querySelector('${CARD} .bc-files [data-v="collect.js"]').getAttribute('aria-checked') === 'true'`, 'the script picked');
  assert.deepEqual((await lookCard(app)).diff, ["-console.log('b');", "+console.log('c');"]);
  // Reject: the bot keeps v1 and the staged copy goes.
  await app.click(`${CARD} [data-action="answer"][data-val="deny"]`);
  await app.until(`!document.querySelector('${CARD}')`, 'the card gone');
  await waitFor(() => !fs.existsSync(d.bot.dir), 'the staged copy removed');
  assert.equal((await state(app)).bots[0].watch.version, 1);
  assert.ok(!fs.existsSync(path.join(app.home, 'bots', 'value-watch', 'v2')));
});

flow('the New bot menu\'s Custom opens the dialog with no template: no tiles, an empty name, job and triggers (T-0343)', { repos: ['demo'] }, async (app) => {
  await app.click('#views [data-v="bots"]');
  await app.click('#bots-main [data-action="bot-new"]');
  await app.until("document.querySelector('.menu.pop .menu-item[data-v=\"template\"] small')?.textContent === '9'", 'the menu with the template count');
  await app.click('.menu.pop .menu-item[data-v="custom"]');
  await app.until("!!document.getElementById('bd-name') && !document.querySelector('#dlg .bd-tpl')", 'the dialog without tiles');
  assert.deepEqual(await app.evaluate("return [document.getElementById('bd-name').value, document.getElementById('bd-job').value, document.querySelectorAll('#dlg .bd-trig').length];"), ['', '', 0]);
  await app.evaluate(set('#bd-name', 'mine'));
  await app.evaluate(set('#bd-job', 'Do my thing.'));
  await app.click('#dlg [data-action="bot-save"]');
  await app.until("document.getElementById('dlg').hidden && document.querySelector('#bh-name')?.textContent === 'mine'", 'the bot home');
  assert.equal((await state(app)).bots[0].template, 'custom');
});

flow('the new-bot dialog\'s Builder asks for a request and hands it to a Worker as a bot builder task', { repos: ['demo'] }, async (app) => {
  await app.click('#views [data-v="bots"]');
  await app.click('#bots-main [data-action="bot-new"]');
  await app.click('.menu.pop .menu-item[data-v="builder"]');
  await app.until("!document.querySelector('#dlg .bd-tpl')", 'no tiles in the builder dialog');
  await app.until("!!document.getElementById('bd-req') && !document.getElementById('bd-name') && !document.getElementById('bd-job')", 'the request field only');
  // An empty request is refused in the dialog.
  await app.click('#dlg [data-action="bot-save"]');
  await app.until("!!document.querySelector('#dlg .bd-err')", 'the empty request refused');
  await app.evaluate(set('#bd-req', 'Watch https://status.example.com and tell me when it is not green.'));
  await app.click('#dlg [data-action="bot-save"]');
  await app.until("document.getElementById('dlg').hidden && document.querySelector('#views [data-v=\"worker\"]').getAttribute('aria-selected') === 'true'", 'the Worker view');
  const t = (await state(app)).tasks.find((x) => x.role === 'bot-builder');
  assert.ok(t);
  assert.deepEqual([t.repo, t.kind], ['demo', 'other']);
  assert.match(t.prompt, /^Watch https:\/\/status\.example\.com/);
  assert.match(t.prompt, /propose_bot/);
  assert.equal((await state(app)).bots.length, 0);
});

flow('a new bot\'s proposal is a draft row until it is approved, an approved script runs at once, and a builder at work shows its version and Worker on the bot (T-0341)', { repos: ['demo'] }, async (app) => {
  const call = (ch, ...args) => app.evaluate(`return await window.ide.call(${[ch, ...args].map((x) => JSON.stringify(x)).join(', ')});`);
  await call('e2e:botPropose', packIn(app, 'draft', { script: 'collect.js', every: 15 }, "console.log(JSON.stringify({ up: true }));\n"), { name: 'status', repo: 'demo', job: 'Watch the status page.' });
  // The sidebar lists the draft with its repository and the version to approve.
  await app.until("const r = document.querySelector('#side-sec-bots .bot-draft'); return r?.querySelector('b')?.textContent === 'status' && r.querySelector('small')?.textContent === 'demo · v1 to approve';", 'the draft row in the sidebar');
  assert.equal(await app.evaluate("return document.querySelectorAll('#side-sec-bots .bot-draft .bmark[aria-label]').length;"), 1);
  // With a draft and no bot the heading counts both and nothing says "No bots" (T-0352).
  assert.deepEqual(await app.evaluate("const s = document.querySelector('#side-sec-bots'); return [s.querySelector('.sec-n').textContent, !!s.querySelector('.bot-empty'), !!s.querySelector('h4 [data-action=\"bot-new\"]')];"), ['0 · 1 draft', false, true]);
  // It goes to the card.
  await app.click('#side-sec-bots .bot-draft .row-main');
  await app.until(`document.querySelector('#views [data-v="chat"]').getAttribute('aria-selected') === 'true' && !!document.querySelector('${CARD}')`, 'the card in the chat');
  // Approved: the row is the bot's, and its script has run once, so later runs compare with it.
  const approvedAt = Date.now();
  await app.click(`${CARD} [data-action="answer"][data-val="allow"]`);
  await app.until("!document.querySelector('#side-sec-bots .bot-draft') && document.querySelector('#side-sec-bots .bot-row b')?.textContent === 'status'", 'the bot\'s own row');
  await app.until("window.ide.call('state').then((s) => s.bots.some((b) => b.name === 'status' && !!b.watch?.lastRunAt && !!b.watch.baseHash))", 'the first run right after approval');
  const bot = (await state(app)).bots.find((b) => b.name === 'status');
  assert.ok(Date.parse(bot.watch.lastRunAt) - approvedAt < 5000, 'run at once, not at the next tick');

  // A builder changing it: its chip says the version it is writing and its Worker.
  await call('bot:build', 'Check every 5 minutes.\n@fake wait 20000', 'demo', bot.id);
  await app.until(`window.ide.call('state').then((s) => s.tasks.some((x) => x.role === 'bot-builder' && x.botId === ${JSON.stringify(bot.id)} && x.status === 'running'))`, 'the builder at work');
  await app.click('#views [data-v="bots"]');
  await app.until("/^v2 · W-\\d+$/.test(document.querySelector('#bots-main .bh-build')?.textContent ?? '')", 'the builder chip');
  assert.equal(await app.evaluate("document.querySelector('#bots-main .bh-build').dataset.action"), 'open-worker');
});

flow('a bot builder\'s dry run asks on a permission card first and takes only a folder inside its working folder', { repos: ['demo'] }, async (app) => {
  const call = (ch, ...args) => app.evaluate(`return await window.ide.call(${[ch, ...args].map((x) => JSON.stringify(x)).join(', ')});`);
  const req = [
    'Watch the status page.',
    '@fake write draft/bot.json {"script":"collect.js","every":15}',
    '@fake write draft/collect.js console.log(JSON.stringify({ up: true }));',
    '@fake bot dry-run {"dir":"../.."}',
    '@fake bot dry-run {"dir":"draft"}',
    '@fake bot dry-run {"dir":"draft"}',
  ].join('\n');
  const { worker } = await call('bot:build', req, 'demo');
  // Every text of the Worker's conversation, one per line.
  const texts = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(texts) : []);
  const log = async () => texts(await call('worker:log', worker, { limit: 200 })).join('\n');
  const PERM = "s.decisions.find((d) => d.source === 'permission' && d.status === 'pending' && /bot_dry_run/.test(d.title))";
  // The first card: denied, so nothing runs.
  await app.until(`window.ide.call('state').then((s) => !!${PERM})`, 'the dry run\'s permission card');
  let d = (await state(app)).decisions.find((x) => x.source === 'permission' && x.status === 'pending');
  assert.match(d.code ?? '', /draft/);
  await call('decision:answer', d.id, 'deny');
  // The second: allowed, and the draft runs.
  await app.until(`window.ide.call('state').then((s) => (${PERM})?.id !== ${JSON.stringify(d.id)} && !!${PERM})`, 'the second permission card');
  d = (await state(app)).decisions.find((x) => x.source === 'permission' && x.status === 'pending');
  await call('decision:answer', d.id, 'allow');
  await waitFor(async () => /"exit": 0/.test(await log()), 'the allowed dry run\'s result');
  const text = await log();
  assert.match(text, /No such folder in your working folder: \.\.\/\.\./);
  assert.match(text, /\[dry-run\] Not run\. The user denied/);
  assert.match(text, /\\"up\\":true/);
});

flow('a bot\'s Script tab dry run refuses files changed after approval, and its button is off while the bot is blocked', { repos: ['demo'] }, async (app) => {
  const call = (ch, ...args) => app.evaluate(`return await window.ide.call(${[ch, ...args].map((x) => JSON.stringify(x)).join(', ')});`);
  await call('bot:add', { name: 'tamper', repo: 'demo', job: 'Watch.', permission: 'auto', telegram: false, triggers: [] });
  const id = (await state(app)).bots[0].id;
  await call('bot:pause', id, true);
  await call('e2e:watchInstall', id, packIn(app, 'pkg', { script: 'collect.js', every: 15 }, "console.log('a');\n"));
  assert.equal((await call('bot:trial', id)).exit, 0);
  // Changed on disk: the dry run does not run it, with its secrets or without.
  fs.writeFileSync(path.join(app.home, 'bots', 'tamper', 'v1', 'collect.js'), "console.log('changed');\n");
  assert.match((await call('bot:trial', id)).error, /v1 changed after its approval/);
  // A run finds it and blocks the bot: the Script tab's Dry run is off.
  await call('bot:run', id);
  await app.until(`window.ide.call('state').then((s) => s.bots[0].watch.blocked === true)`, 'the bot blocked');
  await app.click('#views [data-v="bots"]');
  await app.until("!!document.querySelector('#bh-tabs [data-v=\"script\"]')", 'the bot\'s tabs');
  await tab(app, 'script');
  await app.until("document.querySelector('#bots-main [data-action=\"bot-trial\"]')?.disabled === true", 'the Dry run button off');
});

flow('a dry run on a bot card writes a large output in MB, as the list of runs does (T-0643)', { repos: ['demo'] }, async (app) => {
  const dir = packIn(app, 'draft', { script: 'collect.js', every: 15 }, "process.stdout.write('x'.repeat(5 * 1024 * 1024));\n");
  assert.match(await app.evaluate(`return await window.ide.call('e2e:botPropose', ${JSON.stringify(dir)}, { name: 'status', repo: 'demo', job: 'Watch the status page.' });`), /^Proposed status v1 /);
  await app.until(`!!document.querySelector('${CARD}')`, 'the bot card');
  await openCard(app);
  await app.click(`${CARD} [data-action="bot-card-trial"]`);
  await app.until(`document.querySelectorAll('${CARD} .bc-trial .pill').length >= 3`, 'the dry run ended');
  const pills = await app.evaluate(`return [...document.querySelectorAll('${CARD} .bc-trial .pill')].map((x) => x.textContent.trim());`);
  assert.match(pills[1], /^(\d\.\ds|\d{2,}s)$/);
  assert.equal(pills[2], '5.0 MB');
});

flow('a bot proposal installs only the files its card showed: a changed staged copy is refused, and a file too long for the card is not proposed', { repos: ['demo'] }, async (app) => {
  const call = (ch, ...args) => app.evaluate(`return await window.ide.call(${[ch, ...args].map((x) => JSON.stringify(x)).join(', ')});`);
  const big = packIn(app, 'big', { script: 'collect.js', every: 15 }, `// ${'x'.repeat(20_001)}\nconsole.log(1);\n`);
  assert.match(await call('e2e:botPropose', big, { name: 'big', repo: 'demo', job: 'Watch.' }), /^Not proposed: collect\.js is longer than 20000 characters/);
  assert.equal((await state(app)).decisions.filter((x) => x.source === 'bot').length, 0);
  const dir = packIn(app, 'draft', { script: 'collect.js', every: 15 }, "console.log('shown');\n");
  assert.match(await call('e2e:botPropose', dir, { name: 'status', repo: 'demo', job: 'Watch the status page.' }), /^Proposed status v1 /);
  const d = (await state(app)).decisions.find((x) => x.source === 'bot');
  assert.match(d.bot.sha256, /^[0-9a-f]{64}$/);
  // The staged copy changed after the card was made: its dry run and Approve refuse it.
  fs.writeFileSync(path.join(d.bot.dir, 'collect.js'), "console.log('hidden');\n");
  assert.match((await call('bot:proposalTrial', d.id)).error, /changed after the card was made/);
  await call('decision:answer', d.id, 'allow');
  await app.until("window.ide.call('state').then((s) => s.decisions.find((x) => x.source === 'bot')?.status === 'answered')", 'the card answered');
  const s = await state(app);
  assert.equal(s.bots.length, 0);
  assert.match(s.decisions.find((x) => x.source === 'bot').bot.error, /changed after the card was made/);
});

flow('a bot proposal outlasts a restart, scripts share two slots with Run now, and a removed bot\'s name starts again at v1', { own: true, repos: ['demo'] }, async (app) => {
  const call = (ch, ...args) => app.evaluate(`return await window.ide.call(${[ch, ...args].map((x) => JSON.stringify(x)).join(', ')});`);
  const dir = packIn(app, 'draft', { script: 'collect.js', every: 15 }, "console.log('a');\n");
  assert.match(await call('e2e:botPropose', dir, { name: 'keep', repo: 'demo', job: 'Watch.' }), /^Proposed keep v1 /);
  const saved = path.join(app.home, 'data', 'state.json');
  const onDisk = () => { try { return JSON.parse(fs.readFileSync(saved, 'utf8')).decisions.filter((x) => x.source === 'bot' && x.status === 'pending').length; } catch { return 0; } };
  await waitFor(() => onDisk() === 1, 'the proposal saved');
  await app.restart();
  let d = (await state(app)).decisions.find((x) => x.source === 'bot' && x.status === 'pending');
  assert.ok(d, 'the proposal is still open after a restart');
  assert.ok(fs.existsSync(path.join(d.bot.dir, 'collect.js')), 'with its staged copy');
  await call('decision:answer', d.id, 'allow');
  await app.until("window.ide.call('state').then((s) => s.bots.some((b) => b.name === 'keep' && b.watch?.version === 1))", 'keep v1 installed');
  // Approved, it runs once at once (T-0341); then off its timer, so only the runs below take the slots.
  const keepId = (await state(app)).bots.find((b) => b.name === 'keep').id;
  await app.until(`window.ide.call('bot:runs', ${JSON.stringify(keepId)}).then((r) => r.length > 0)`, 'keep\'s first run right after approval');
  await call('bot:pause', keepId, true);
  // A card that compared with v1 is refused once the bot is at another version.
  assert.match(await call('e2e:botPropose', dir, { bot: 'keep', repo: 'demo', job: 'Watch.' }), /^Proposed keep v2 /);
  d = (await state(app)).decisions.find((x) => x.source === 'bot' && x.status === 'pending');
  await call('e2e:watchInstall', keepId, dir);
  await call('decision:answer', d.id, 'allow');
  await app.until(`window.ide.call('state').then((s) => s.decisions.find((x) => x.id === ${JSON.stringify(d.id)})?.status === 'answered')`, 'the stale card answered');
  assert.match((await state(app)).decisions.find((x) => x.id === d.id).bot.error, /keep is at v2 now, not the v1 the card compared with/);

  // Two slow scripts take both slots: Run now of a third is refused, as a dry run is.
  const slow = "setTimeout(() => console.log('done'), 4000);\n";
  for (const name of ['slow-a', 'slow-b']) {
    await call('bot:add', { name, repo: 'demo', job: 'Watch.', permission: 'auto', telegram: false, triggers: [] });
    const id = (await state(app)).bots.find((b) => b.name === name).id;
    await call('bot:pause', id, true);
    await call('e2e:watchInstall', id, packIn(app, name, { script: 'collect.js', every: 15 }, slow));
  }
  const ids = (await state(app)).bots.map((b) => [b.name, b.id]);
  const idOf = (n) => ids.find(([name]) => name === n)[1];
  await call('bot:run', idOf('slow-a'));
  await call('bot:run', idOf('slow-b'));
  await assert.rejects(call('bot:run', idOf('keep')), /2 scripts are running/);
  assert.match((await call('bot:trial', idOf('keep'))).error, /2 scripts are running/);
  await app.until(`window.ide.call('bot:runs', ${JSON.stringify(idOf('slow-b'))}).then((r) => r.length > 0)`, 'the slow runs done');
  await app.until(`window.ide.call('bot:runs', ${JSON.stringify(idOf('slow-a'))}).then((r) => r.length > 0)`, 'both slow runs done');
  assert.equal((await call('bot:trial', idOf('keep'))).exit, 0);

  // Removed: a new bot of its name starts at v1, with none of its versions or runs.
  await call('bot:remove', idOf('keep'));
  assert.ok(fs.existsSync(path.join(app.home, 'bots', '.removed', `keep-${idOf('keep')}`, 'v1')), 'its folder set aside');
  assert.match(await call('e2e:botPropose', dir, { name: 'keep', repo: 'demo', job: 'Watch.' }), /^Proposed keep v1 /);
  d = (await state(app)).decisions.find((x) => x.source === 'bot' && x.status === 'pending');
  assert.equal(d.bot.from, null);
});

flow('a bot with a script has Overview, Runs and Script tabs: its runs and a change\'s diff, its secrets, earlier versions and a rollback, and the sidebar marks its trouble', { repos: ['demo'] }, async (app) => {
  const call = (ch, ...args) => app.evaluate(`return await window.ide.call(${[ch, ...args].map((x) => JSON.stringify(x)).join(', ')});`);
  await call('bot:add', { name: 'value-watch', repo: 'demo', job: 'Watch the value.', permission: 'auto', telegram: false, triggers: [] });
  const id = (await state(app)).bots[0].id;
  const home = path.join(app.home, 'bots', 'value-watch');
  const ran = (n, what) => app.until(`window.ide.call('bot:runs', ${JSON.stringify(id)}).then((r) => r.length === ${n})`, what);
  const script = "const fs = require('fs'); let v = 'none'; try { v = fs.readFileSync(require('path').join(process.env.OMA_STATE, 'value.txt'), 'utf8').trim(); } catch {}\n"
    + "if (v === 'fail') process.exit(1);\n"
    + 'console.log(JSON.stringify({ at: Date.now(), value: v }));\n';
  await call('e2e:watchInstall', id, packIn(app, 'pkg1', { script: 'collect.js', every: 5, cooldownMin: 0, secrets: ['DEMO_TOKEN'], ignore: ['at'] }, script));

  // Its secret has no value: Needs setup, with a key on its sidebar row, counted on the rail, and the secret in Needs
  // your decision, whose button opens the secret's field on the Tools tab (T-0339, T-0343). Its timer does not run it.
  await app.click('#views [data-v="bots"]');
  await app.until("document.querySelector('#side-sec-bots .bot-row small.warn')?.textContent === 'Needs setup' && document.querySelector('#side-sec-bots .bot-row .bmark.warn use')?.getAttribute('href') === '#s-key'", 'Needs setup on the sidebar row');
  await app.until("document.querySelector('#side-tabs .rail-btn[data-v=\"bots\"] .n:not(.err)')?.textContent === '1'", 'the rail counting it');
  await app.click('#side-sec-bots .bot-row .row-main');
  await app.until("document.querySelector('#bots-main .bh-st')?.dataset.st === 'setup' && document.querySelector('#bots-main .bh-st').textContent === 'Needs setup' && document.querySelector('#bots-main .bh-sec[data-sec=\"needs\"] h3 small')?.textContent === '1'", 'Needs setup on its home');
  assert.equal((await state(app)).bots[0].watch.missing.join(), 'DEMO_TOKEN');
  // Run by hand only from here.
  await call('bot:pause', id, true);
  await app.click('#bots-main .bh-sec[data-sec="needs"] [data-action="bot-secret-go"][data-v="DEMO_TOKEN"]');
  await app.until("document.querySelector('#bh-tabs [aria-selected=\"true\"]')?.dataset.v === 'tools' && document.activeElement?.id === 'bs-val'", 'the secret field on the Tools tab');
  assert.equal(await app.evaluate("return document.querySelector('#bh-tabs [data-v=\"script\"] small')?.textContent;"), 'v1');
  await app.evaluate(set('#bs-val', 'tok-1'));
  // The Enter that ends a syllable (key code 229) does not save (T-0638).
  assert.equal(await app.evaluate("document.getElementById('bs-val').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 229, bubbles: true, cancelable: true }))"), true, 'the key is left to the input method');
  await app.key('Enter', 'Enter', 13);
  await app.until(`window.ide.call('bot:secrets', ${JSON.stringify(id)}).then((n) => n.includes('DEMO_TOKEN'))`, 'the secret kept');
  await app.until("!document.getElementById('bs-val') && document.querySelector('#bt-secs small')?.textContent === '1 / 1'", 'the secret set');
  await app.until("window.ide.call('state').then((s) => !s.bots[0].watch.missing)", 'no secret left to set');

  // Each run fails; the third in a row puts an alert on its sidebar row.
  fs.mkdirSync(path.join(home, 'state'), { recursive: true });
  fs.writeFileSync(path.join(home, 'state', 'value.txt'), 'fail');
  for (let n = 1; n <= 3; n++) { await call('bot:run', id); await ran(n, `failed run ${n}`); }
  // A paused bot shows as paused; resumed (its next run backs off for minutes), the failing state shows.
  await call('bot:pause', id, false);
  await app.until("!!document.querySelector('#side-sec-bots .bot-row .bmark.bad[aria-label]')", 'the alert on the sidebar row');
  // The row says why it fails (T-0317), its card counts the day's runs, the rail's Bots button counts it in red, and
  // the row opens its Runs.
  // What fails first, then its next run (T-0647); one bot has no need of its repository.
  await app.until("/^Exit 1 ×3 · /.test(document.querySelector('#side-sec-bots .bot-row small.err')?.textContent ?? '')", 'the reason on the row');
  assert.equal(await app.evaluate("return document.querySelector('#side-tabs .rail-btn[data-v=\"bots\"] .n.err')?.textContent;"), '1');
  // A screen reader hears that count too (T-0321).
  assert.equal(await app.evaluate("return document.querySelector('#side-tabs .rail-btn[data-v=\"bots\"]').getAttribute('aria-label');"), 'Bots 1, Needs your decision 1');
  await app.hover('#side-sec-bots .bot-row .row-main b');
  await app.until("/Runs 3/.test(document.querySelector('.tip.card.on .bsc-dl')?.textContent ?? '') && /Exit 1 ×3/.test(document.querySelector('.tip.card.on .bsc-dl dd.err')?.textContent ?? '')", 'the card with the runs of the day and the error');
  await app.hover({ x: 3, y: 3 });
  await app.click('#views [data-v="worker"]');
  await app.click('#side-sec-bots .bot-row .row-main');
  await app.until("document.querySelector('#bh-tabs [aria-selected=\"true\"]')?.dataset.v === 'runs'", 'Runs, from the failing row');
  // The bot already on screen keeps the tab the user picked.
  await tab(app, 'overview');
  await app.click('#side-sec-bots .bot-row .row-main');
  await app.until("document.querySelector('#bh-tabs [aria-selected=\"true\"]')?.dataset.v === 'overview'", 'Overview kept on a second click of the row');
  await call('bot:pause', id, true);
  const tabs = await app.evaluate("return [...document.querySelectorAll('#bh-tabs[role=tablist] [role=tab]')].map((b) => [b.dataset.v, b.getAttribute('aria-selected')]);");
  assert.deepEqual(tabs, [['overview', 'true'], ['runs', 'false'], ['script', 'false'], ['tools', 'false'], ['memory', 'false']]);
  assert.ok(await app.evaluate("return !!document.querySelector('#bh-tab-overview .bh-secs');"));

  // Two good runs: the base, then a change. The alert goes; Runs lists five, two of them failing filters away.
  fs.writeFileSync(path.join(home, 'state', 'value.txt'), 'none');
  await call('bot:run', id);
  await ran(4, 'the base run');
  fs.writeFileSync(path.join(home, 'state', 'value.txt'), '42');
  await call('bot:run', id);
  await ran(5, 'the changed run');
  // Its last run is the script's (T-0339).
  await app.until("/^Last .+ · Changed$/.test(document.querySelector('#bots-main .bh-last')?.textContent ?? '')", 'the last run chip');
  await app.until("!document.querySelector('#side-sec-bots .bmark')", 'no mark once it runs again');
  await tab(app, 'runs');
  await app.until("document.querySelectorAll('#bh-tab-runs .bt-row').length === 5", 'five runs');
  assert.equal(await app.evaluate("return document.querySelector('#bh-tabs [data-v=\"runs\"] small').textContent;"), '5');
  await app.click('#bh-tab-runs [data-action="bot-runs-f"][data-v="failed"]');
  await app.until("document.querySelectorAll('#bh-tab-runs .bt-row').length === 3", 'three failed runs');
  await app.click('#bh-tab-runs [data-action="bot-runs-f"][data-v="changed"]');
  await app.until("document.querySelectorAll('#bh-tab-runs .bt-row').length === 1", 'one change');
  const row = await app.evaluate("const r = document.querySelector('#bh-tab-runs .bt-row'); return { cells: [...r.children].map((c) => c.textContent.trim()), link: r.querySelector('.bt-link')?.textContent };");
  assert.equal(row.cells[1], 'Changed');
  assert.match(row.cells[4], /^\+1−1$/);
  assert.match(row.link, /^T-\d{4}$/);

  // The change opens on its diff, ringed in the table; Output shows what the script printed.
  await app.click('#bh-tab-runs .bt-row');
  await app.until("document.querySelector('#bh-tab-runs .bt-row.sel[aria-selected=true]') && [...document.querySelectorAll('#bh-tab-runs .bt-detail .bc-diff .add')].some((l) => l.textContent.includes('\"42\"'))", 'the diff of the change');
  assert.ok(await app.evaluate("return [...document.querySelectorAll('#bh-tab-runs .bt-detail .bc-diff .del')].some((l) => l.textContent.includes('\"none\"'));"));
  await app.click('#bh-tab-runs [data-action="bot-run-view"][data-v="out"]');
  await app.until("/\"value\":\"42\"/.test(document.querySelector('#bh-tab-runs .bt-detail .bc-out')?.textContent ?? '')", 'the output');

  // A new version; the earlier one compares and, asked twice, comes back as v3.
  await call('e2e:watchInstall', id, packIn(app, 'pkg2', { script: 'collect.js', every: 10, cooldownMin: 0, secrets: ['DEMO_TOKEN'], ignore: ['at'] }, `${script}// v2\n`));
  await tab(app, 'script');
  await app.until("document.querySelectorAll('#bt-vers + .bt-list .bt-li').length === 2 && !!document.querySelector('#bh-tab-script .bt-li.cur .pill')", 'two versions, v2 in use');
  await app.click('#bh-tab-script [data-action="bot-compare"][data-v="1"]');
  await app.until("[...document.querySelectorAll('#bh-tab-script .bt-filebox .bc-diff .add')].some((l) => l.textContent.includes('// v2'))", 'v1 against v2');
  await app.click('#bh-tab-script [data-action="bot-rollback"][data-v="1"]');
  await app.until("!!document.querySelector('#bh-tab-script [data-action=\"bot-rollback\"][data-v=\"1\"].sure')", 'rollback asks again');
  assert.equal((await state(app)).bots[0].watch.version, 2);
  await app.click('#bh-tab-script [data-action="bot-rollback"][data-v="1"]');
  await app.until("window.ide.call('state').then((s) => s.bots[0].watch.version === 3)", 'v1 back as v3');
  assert.equal(fs.readFileSync(path.join(home, 'v3', 'collect.js'), 'utf8'), script);
  // An earlier version edited since its approval does not come back.
  fs.appendFileSync(path.join(home, 'v2', 'collect.js'), '// edited\n');
  await app.until("document.querySelector('#bh-tabs [data-v=\"script\"] small')?.textContent === 'v3' && !!document.querySelector('#bh-tab-script [data-action=\"bot-rollback\"][data-v=\"2\"]')", 'v3 in use');
  await app.click('#bh-tab-script [data-action="bot-rollback"][data-v="2"]');
  await app.click('#bh-tab-script [data-action="bot-rollback"][data-v="2"]');
  await app.until("[...document.querySelectorAll('.toast')].some((x) => /v2/.test(x.textContent))", 'the refusal');
  assert.equal((await state(app)).bots[0].watch.version, 3);

  // The dry run of the version in use, its folder, and Fix with builder with the bot named.
  await app.click('#bh-tab-script [data-action="bot-trial"]');
  await app.until("!!document.querySelector('#bh-tab-script .bc-trial .pill[data-tone=\"success\"]')", 'the dry run');
  await app.click('#bh-tab-script [data-action="bot-folder"][data-v="files"]');
  await app.until(`window.ide.call('e2e:opened').then((o) => o.some(([k, p]) => k === 'open:path' && p === ${JSON.stringify(path.join(home, 'v3'))}))`, 'the version folder opened');
  const shots = process.env.OMA_E2E_SHOTS;
  if (shots) {
    await app.shot(path.join(shots, 'bot-script-dark.png'), 1440, 900);
    await tab(app, 'runs');
    await app.click('#bh-tab-runs [data-action="bot-runs-f"][data-v="all"]');
    await app.until("document.querySelectorAll('#bh-tab-runs .bt-row').length === 5", 'all runs');
    await app.shot(path.join(shots, 'bot-runs-dark.png'), 1440, 900);
  }

  // A narrow window: the tabs, the table and the panels fit without scrolling sideways.
  await app.size(880, 700);
  for (const v of ['runs', 'script']) {
    await app.click(`#bh-tabs [data-v="${v}"]`);
    await app.until(`!!document.getElementById('bh-tab-${v}')`, `the ${v} tab`);
    const fits = await app.evaluate("const m = document.getElementById('bots-main'); return [document.documentElement.scrollWidth <= innerWidth, m.scrollWidth <= m.clientWidth];");
    assert.deepEqual(fits, [true, true], v);
    if (shots) await app.shot(path.join(shots, `bot-${v}-narrow.png`), 880, 700);
  }

  // The approved files changed: the run is refused and the sidebar row shows a lock.
  fs.appendFileSync(path.join(home, 'v3', 'collect.js'), '// edited\n');
  await call('bot:run', id);
  await app.until("window.ide.call('state').then((s) => s.bots[0].watch.blocked === true)", 'the refused run');
  // A stopped watch has no next run, so resuming it runs nothing.
  await call('bot:pause', id, false);
  await app.until("!!document.querySelector('#side-sec-bots .bot-row .bmark.warn')", 'the lock on the sidebar row');
  if (shots) {
    await app.evaluate("await window.ide.call('settings:save', { theme: 'light' }); return 1;");
    await app.until("document.documentElement.dataset.theme === 'light'", 'light');
    await app.shot(path.join(shots, 'bot-script-light.png'), 1440, 900);
  }

  await app.click('#bh-tab-script [data-action="bot-fix"]');
  await app.until("!!document.getElementById('bd-req') && !document.querySelector('#dlg .bd-tpl')", 'the builder dialog for the bot');
  await app.evaluate(set('#bd-req', 'Also report the value\'s unit.'));
  await app.click('#dlg [data-action="bot-save"]');
  await app.until("document.getElementById('dlg').hidden", 'the dialog closed');
  const t = (await state(app)).tasks.find((x) => x.role === 'bot-builder');
  assert.match(t.prompt, /^Also report the value's unit\./);
  assert.match(t.prompt, /propose_bot with bot: "value-watch"/);
});

flow('the Bots screen keeps its place: a scrolled output stays put over a redraw, a rollback asks again after a tab change, and a second new bot opens', { repos: ['demo'] }, async (app) => {
  const call = (ch, ...args) => app.evaluate(`return await window.ide.call(${[ch, ...args].map((x) => JSON.stringify(x)).join(', ')});`);
  await call('bot:add', { name: 'long-out', repo: 'demo', job: 'Print many rows.', permission: 'auto', telegram: false, triggers: [] });
  const id = (await state(app)).bots[0].id;
  await call('bot:pause', id, true);
  const script = "console.log(JSON.stringify({ rows: Array.from({ length: 300 }, (_, i) => 'row ' + i) }, null, 1));\n";
  await call('e2e:watchInstall', id, packIn(app, 'pkg1', { script: 'collect.js', every: 5, cooldownMin: 0 }, script));
  await call('e2e:watchInstall', id, packIn(app, 'pkg2', { script: 'collect.js', every: 5, cooldownMin: 0 }, `${script}// v2\n`));
  await app.click('#views [data-v="bots"]');
  await call('bot:run', id);
  await app.until(`window.ide.call('bot:runs', ${JSON.stringify(id)}).then((r) => r.length === 1)`, 'the run');

  // The output scrolled down stays where it was when the screen is drawn again (T-0321).
  await tab(app, 'runs');
  await app.until("document.querySelectorAll('#bh-tab-runs .bt-row').length === 1", 'the run in Runs');
  await app.click('#bh-tab-runs .bt-row');
  await app.click('#bh-tab-runs [data-action="bot-run-view"][data-v="out"]');
  await app.until("document.querySelector('#bh-tab-runs .bc-out')?.scrollHeight > (document.querySelector('#bh-tab-runs .bc-out')?.clientHeight ?? 1e9) + 300", 'a long output');
  await app.evaluate("const o = document.querySelector('#bh-tab-runs .bc-out'); o.scrollTop = 300; o.dataset.old = '1'; return 1;");
  await call('bot:pause', id, false);
  await app.until("!!document.querySelector('#bh-tab-runs .bc-out') && !document.querySelector('#bh-tab-runs .bc-out[data-old]')", 'the output drawn again');
  assert.equal(await app.evaluate("return document.querySelector('#bh-tab-runs .bc-out').scrollTop;"), 300);
  await call('bot:pause', id, true);

  // A rollback asked once and left for another tab asks again when its tab comes back.
  await tab(app, 'script');
  await app.until("document.querySelectorAll('#bt-vers + .bt-list .bt-li').length === 2", 'two versions');
  await app.click('#bh-tab-script [data-action="bot-rollback"][data-v="1"]');
  await app.until("!!document.querySelector('#bh-tab-script [data-action=\"bot-rollback\"][data-v=\"1\"].sure')", 'rollback asks again');
  await tab(app, 'runs');
  await tab(app, 'script');
  await app.until("!!document.querySelector('#bh-tab-script [data-action=\"bot-rollback\"][data-v=\"1\"]:not(.sure)')", 'rollback asks from the start');
  assert.equal((await state(app)).bots[0].watch.version, 2);

  // A second bot made in the dialog is the one on screen.
  await app.click('#side-sec-bots [data-action="bot-new"]');
  await app.click('.menu.pop .menu-item[data-v="template"]');
  await app.until("!!document.querySelector('#dlg .bot-dlg') && document.getElementById('bd-name').value === 'ci-watch'", 'the new-bot dialog');
  await app.click('#dlg [data-action="bot-save"]');
  await app.until("document.getElementById('dlg').hidden && document.querySelector('#bh-name')?.textContent === 'ci-watch'", 'the new bot on screen');
  // A bot picked in the list is the one the sidebar rings; the list shows beside the sidebar in a narrow window (T-0342).
  await app.size(880, 900);
  await app.click(`#bots-main .bl-rows [data-action="bot-open"][data-id="${id}"]`);
  await app.until(`document.querySelector('#bh-name')?.textContent === 'long-out' && document.querySelector('#side-sec-bots .bot-row.sel')?.dataset.id === ${JSON.stringify(id)}`, 'the sidebar ringing the bot picked in the list');
});

flow('in a narrow window the bot list wraps above the home and nothing scrolls sideways', { repos: ['demo'] }, async (app) => {
  for (const name of ['ci-watch', 'release-notes', 'issue-triage']) {
    await app.evaluate(`await window.ide.call('bot:add', { name: '${name}', repo: 'demo', job: 'x', permission: 'auto', telegram: true, triggers: [{ trigger: { kind: 'weekly', time: '15:00', day: 5 }, prompt: 'Go.', maxPerDay: null }, { trigger: { kind: 'prOpened' }, prompt: 'Review.', maxPerDay: 3 }] }); return 1;`);
  }
  await app.size(880, 700);
  await app.click('#views [data-v="bots"]');
  await app.until("document.querySelectorAll('#bots-main .bl-rows .bot-row').length === 3 && !!document.querySelector('#bots-main .bot-home')", 'the list and the home');
  const fits = await app.evaluate("const m = document.getElementById('bots-main'); const l = document.querySelector('#bots-main .bot-list').getBoundingClientRect(); const h = document.querySelector('#bots-main .bot-home').getBoundingClientRect(); return [document.documentElement.scrollWidth <= innerWidth, m.scrollWidth <= m.clientWidth, h.top >= l.bottom - 1];");
  assert.deepEqual(fits, [true, true, true]);
  if (process.env.OMA_E2E_SHOTS) {
    await app.shot(path.join(process.env.OMA_E2E_SHOTS, 'bots-narrow.png'), 880, 700);
    await app.shot(path.join(process.env.OMA_E2E_SHOTS, 'bots-wide.png'), 1440, 900);
    await app.evaluate("await window.ide.call('settings:save', { theme: 'light' }); return 1;");
    await app.until("document.documentElement.dataset.theme === 'light'", 'light');
    await app.shot(path.join(process.env.OMA_E2E_SHOTS, 'bots-light.png'), 1440, 900);
    await app.click('#side-sec-bots [data-action="bot-new"]');
    await app.click('.menu.pop .menu-item[data-v="template"]');
    await app.until("!!document.querySelector('#dlg .bot-dlg')", 'dialog');
    await app.shot(path.join(process.env.OMA_E2E_SHOTS, 'bots-dlg-light.png'), 1440, 900);
    await app.shot(path.join(process.env.OMA_E2E_SHOTS, 'bots-dlg-narrow.png'), 880, 700);
  }
});

// A bot with four ended tasks and a weekly run, and six more bots (T-0342).
const AGO = (h) => new Date(Date.now() - h * 3_600_000).toISOString();
const botTask = (id, more) => ({ id, title: `${id} title`, prompt: `Do ${id}.`, kind: 'code', repo: 'demo', workerId: 'W-01', status: 'done', branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: AGO(60), updatedAt: AGO(50), finishedAt: AGO(50), reviewSyncedAt: null, seenCommentIds: [], afterTaskId: null, botId: 'b-release', ...more });
const seededBot = (id, name) => ({ id, name, repo: 'demo', job: 'Do it.', permission: 'auto', telegram: false, paused: false, template: 'release', createdAt: AGO(100) });
const RECENT_STATE = JSON.stringify({
  version: 1, workers: [], counters: { task: 4, worker: 1 },
  tasks: [
    botTask('T-1', { prUrl: 'https://github.com/o/demo/pull/41', prState: 'MERGED', mergedAt: AGO(2), finishedAt: AGO(3) }),
    botTask('T-2', { status: 'failed', finishedAt: AGO(5) }), botTask('T-3', { finishedAt: AGO(30) }), botTask('T-4', { finishedAt: AGO(48) }),
  ],
  bots: [seededBot('b-release', 'release'), ...['a', 'b', 'c', 'd', 'e', 'f'].map((x) => seededBot(`b-${x}`, `bot-${x}`))],
  automations: [{ id: 'A-1', title: 'Weekly', prompt: 'Go.', trigger: { kind: 'weekly', time: '15:00', day: 5 }, enabled: true, lastRunAt: null, nextRunAt: null, createdAt: AGO(100), botId: 'b-release' }],
});

flow('Bot Home folds its empty sections into one line and lists its recent ended tasks, and the wide Bots view leaves its list to the sidebar (T-0342)', { repos: ['demo'], files: { 'data/state.json': RECENT_STATE } }, async (app) => {
  await app.click('#views [data-v="bots"]');
  await app.until("document.querySelector('#bh-name')?.textContent === 'release' && document.querySelectorAll('#bots-main .bh-sec[data-sec=\"recent\"] .row').length === 3", 'the home with Recent');
  // Recent: the three newest ended tasks, by their merge or their end, with the PR or the task id; each opens its Worker.
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#bots-main .bh-sec[data-sec=\"recent\"] .row')].map((r) => [r.querySelector('b').textContent, r.querySelector('small').textContent.split(' · ').pop(), r.querySelector('use').getAttribute('href'), r.dataset.action, r.dataset.id]);"),
    [['T-1 title', 'PR #41', '#e-merged', 'open-worker', 'W-01'], ['T-2 title', 'T-2', '#e-failed', 'open-worker', 'W-01'], ['T-3 title', 'T-3', '#e-check', 'open-worker', 'W-01']]);
  assert.equal(await app.evaluate("document.querySelector('#bots-main .bh-sec[data-sec=\"recent\"] h3 small').textContent"), '3');
  // The empty sections are one line of headings; Planned and Recent sit side by side below.
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#bots-main .bh-secs')].map((g) => [g.classList.contains('bh-zero'), [...g.children].map((x) => x.dataset.sec)]);"),
    [[true, ['needs', 'waiting', 'progress']], [false, ['planned', 'recent']]]);
  assert.equal(await app.evaluate("const [a, b] = [...document.querySelectorAll('#bots-main .bh-secs:not(.bh-zero) > .bh-sec')].map((x) => x.getBoundingClientRect()); return Math.abs(a.top - b.top) < 1 && a.right <= b.left;"), true);

  // Wide with the sidebar open, the sidebar lists every bot (no "more" row in this view) and the view's own list goes.
  // With or without its list, the view keeps one level-1 heading (the hidden one stands in for the list's).
  const list = (on) => `(!!document.querySelector('#bots-main .bot-list') && getComputedStyle(document.querySelector('#bots-main .bot-list')).display !== 'none') === ${on} && [...document.querySelectorAll('#bots-main [aria-level="1"]')].filter((e) => e.getClientRects().length).length === 1`;
  await app.until(`document.querySelectorAll('#side-sec-bots .bot-row').length === 7 && !document.querySelector('#side-sec-bots .bot-more') && ${list(false)}`, 'every bot in the sidebar, no list in the view');
  assert.equal(await app.evaluate("return Math.abs(document.querySelector('#bots-main .bot-home').getBoundingClientRect().width - document.querySelector('#bots-main .bots').getBoundingClientRect().width) < 1;"), true);
  // Elsewhere the section keeps its cap and its more row, which opens the view.
  await app.click('#views [data-v="worker"]');
  await app.until("document.querySelectorAll('#side-sec-bots .bot-row').length === 5 && !!document.querySelector('#side-sec-bots .bot-more')", 'five rows and the more row');
  await app.click('#side-sec-bots .bot-more');
  await app.until(`document.querySelectorAll('#side-sec-bots .bot-row').length === 7 && ${list(false)}`, 'the Bots view again');
  // The section folded or the sidebar closed, the view's list is back.
  await app.click('#side-sec-bots [data-action="bots-fold"]');
  await app.until(`document.querySelectorAll('#bots-main .bl-rows .bot-row').length === 7 && ${list(true)}`, 'the list with the section folded');
  await app.click('#side-sec-bots [data-action="bots-fold"]');
  await app.until(list(false), 'no list with the section open');
  await app.click('#side-toggle');
  await app.until(`document.getElementById('win').classList.contains('side-min') && ${list(true)}`, 'the list with the sidebar closed');
  await app.click('#side-toggle');
  await app.until(`!document.getElementById('win').classList.contains('side-min') && ${list(false)}`, 'no list with the sidebar open');
  // Narrow, the list wraps above the home as before.
  await app.size(880, 900);
  await app.until(list(true), 'the list in a narrow window');
  assert.deepEqual(await app.evaluate("const l = document.querySelector('#bots-main .bot-list').getBoundingClientRect(); const h = document.querySelector('#bots-main .bot-home').getBoundingClientRect(); return [h.top >= l.bottom - 1, document.documentElement.scrollWidth <= innerWidth];"), [true, true]);
});

flow('a failing script\'s overview opens with an error band: why and what it said last, Run now, its output and Fix with builder (T-0342)', { repos: ['demo'] }, async (app) => {
  const call = (ch, ...args) => app.evaluate(`return await window.ide.call(${[ch, ...args].map((x) => JSON.stringify(x)).join(', ')});`);
  await call('bot:add', { name: 'value-watch', repo: 'demo', job: 'Watch the value.', permission: 'auto', telegram: false, triggers: [] });
  const id = (await state(app)).bots[0].id;
  const ran = (n, what) => app.until(`window.ide.call('bot:runs', ${JSON.stringify(id)}).then((r) => r.length === ${n})`, what);
  await call('e2e:watchInstall', id, packIn(app, 'pkg1', { script: 'collect.js', every: 5, cooldownMin: 0 }, "console.error('fetching');\nconsole.error('HTTP 401 Unauthorized');\nprocess.exit(1);\n"));
  await ran(1, 'the run right after approval');
  for (let n = 2; n <= 3; n++) { await call('bot:run', id); await ran(n, `failed run ${n}`); }
  await app.click('#views [data-v="bots"]');
  const BAND = '#bh-tab-overview .bh-err';
  await app.until(`document.querySelector('${BAND} .bd-err span')?.textContent === 'Exit 1 ×3 · HTTP 401 Unauthorized'`, 'the error band');
  assert.deepEqual(await app.evaluate(`return [document.querySelector('${BAND}').getAttribute('role'), ...[...document.querySelectorAll('${BAND} button')].map((b) => [b.dataset.action, b.getAttribute('aria-label'), b.dataset.tip, b.textContent.trim()])];`),
    ['alert', ['bot-run', 'Run now', 'Run now', ''], ['bot-err-out', 'Output', 'Output', ''], ['bot-fix', 'Fix with builder', 'Fix with builder', '']]);
  // Over the sections, under the chips.
  assert.equal(await app.evaluate(`const b = document.querySelector('${BAND}').getBoundingClientRect(); return b.bottom <= document.querySelector('#bh-tab-overview .bh-secs').getBoundingClientRect().top && b.top >= document.querySelector('#bh-tab-overview .bh-trigs').getBoundingClientRect().bottom;`), true);
  // Output: the failed run in Runs, on its error output.
  await app.click(`${BAND} [data-action="bot-err-out"]`);
  await app.until("document.querySelector('#bh-tabs [aria-selected=\"true\"]')?.dataset.v === 'runs' && document.querySelectorAll('#bh-tab-runs .bt-row.sel').length === 1 && /HTTP 401 Unauthorized/.test(document.querySelector('#bh-tab-runs .bc-out')?.textContent ?? '')", 'the failed run open on its error output');
  await tab(app, 'overview');
  // Run now runs it again; in a narrow window the band fits.
  await app.click(`${BAND} [data-action="bot-run"]`);
  await ran(4, 'run again from the band');
  await app.size(880, 900);
  await app.until(`document.querySelector('${BAND} .bd-err span')?.textContent === 'Exit 1 ×4 · HTTP 401 Unauthorized'`, 'four failures');
  assert.deepEqual(await app.evaluate(`const b = document.querySelector('${BAND}').getBoundingClientRect(); const h = document.querySelector('#bots-main .bot-home').getBoundingClientRect(); return [b.right <= h.right + 1, document.documentElement.scrollWidth <= innerWidth];`), [true, true]);
  // Fix with builder asks for the request for this bot's builder.
  await app.click(`${BAND} [data-action="bot-fix"]`);
  await app.until("!document.getElementById('dlg').hidden && !!document.querySelector('#dlg .bot-dlg')", 'the builder dialog');
});

flow('a bot tab whose read fails says so with a retry, and a redraw the user did not ask for keeps the focus and the scroll (T-0323)', { repos: ['demo'] }, async (app) => {
  const call = (ch, ...args) => app.evaluate(`return await window.ide.call(${[ch, ...args].map((x) => JSON.stringify(x)).join(', ')});`);
  const failNext = (ch) => call('e2e:failNext', ch);
  await call('bot:add', { name: 'value-watch', repo: 'demo', job: 'Watch the value.', permission: 'auto', telegram: false, triggers: [] });
  const id = (await state(app)).bots[0].id;
  const script = "console.log(JSON.stringify({ value: 1 }));\n";
  await call('bot:pause', id, true);
  await call('e2e:watchInstall', id, packIn(app, 'pkg1', { script: 'collect.js', every: 5, cooldownMin: 0, ignore: [] }, script));
  /** Runs the bot by hand and waits until its runs are drawn: the tab's count, written by the redraw that also draws the sidebar. */
  const run = async (n) => {
    await call('bot:run', id);
    await app.until(`document.querySelector('#bh-tabs [data-v="runs"] small')?.textContent === '${n}'`, `run ${n} drawn`);
  };
  const err = (tab) => `document.querySelector('#bh-tab-${tab} .bd-err[role="alert"]')`;

  // The script cannot be read: the error in place of the tab, and a retry that reads it again.
  await failNext('bot:script');
  await app.click('#views [data-v="bots"]');
  await app.until("!!document.querySelector('#bh-tabs [data-v=\"script\"]')", 'the bot\'s tabs');
  await tab(app, 'script');
  await app.until(`${err('script')}?.innerText.includes('bot:script failed')`, 'the Script tab\'s error');
  const retry = await app.evaluate(`const b = ${err('script')}.querySelector('[data-action="bot-retry"]'); return [b.getAttribute('aria-label'), b.dataset.tip];`);
  assert.deepEqual(retry, ['Try again', 'Try again']);
  await app.click('#bh-tab-script [data-action="bot-retry"]');
  await app.until(`!${err('script')} && !!document.querySelector('#bh-tab-script .bt-filebox')`, 'the script read again');

  // A run arriving draws the view and the sidebar again; the tab focused, then the sidebar row focused, keep the focus.
  await app.evaluate("document.querySelector('#bh-tabs [data-v=\"script\"]').focus(); return 1;");
  await run(1);
  assert.equal(await app.evaluate("return document.activeElement?.matches('#bh-tabs [data-v=\"script\"]') ?? false;"), true, 'the tab keeps the focus');
  await app.evaluate("document.querySelector('#side-sec-bots .bot-row .row-main').focus(); return 1;");
  await run(2);
  assert.equal(await app.evaluate("return document.activeElement?.matches('#side-sec-bots .bot-row .row-main') ?? false;"), true, 'the sidebar row keeps the focus');

  // The runs cannot be read after a new run: an error, not "no runs" or the old list; the retry lists all three.
  await tab(app, 'runs');
  await app.until("document.querySelectorAll('#bh-tab-runs .bt-row').length === 2", 'two runs');
  await failNext('bot:runs');
  await call('bot:run', id);
  await app.until(`${err('runs')}?.innerText.includes('bot:runs failed')`, 'the Runs tab\'s error');
  assert.equal(await app.evaluate("return document.querySelectorAll('#bh-tab-runs .bt-row').length;"), 0);
  await app.click('#bh-tab-runs [data-action="bot-retry"]');
  await app.until("document.querySelectorAll('#bh-tab-runs .bt-row').length === 3", 'three runs after the retry');

  // A run's output that cannot be read: an error, not "gone"; the retry shows it.
  await failNext('bot:runOutput');
  await app.click('#bh-tab-runs .bt-row');
  await app.click('#bh-tab-runs [data-action="bot-run-view"][data-v="out"]');
  await app.until(`${err('runs')}?.innerText.includes('bot:runOutput failed')`, 'the output\'s error');
  await app.click('#bh-tab-runs .bt-detail [data-action="bot-retry"]');
  await app.until(`!${err('runs')} && /"value":1/.test(document.querySelector('#bh-tab-runs .bt-detail .bc-out')?.textContent ?? '')`, 'the output read again');

  // An earlier version that cannot be read: an error, not every line drawn as added; the retry shows the real diff.
  await call('e2e:watchInstall', id, packIn(app, 'pkg2', { script: 'collect.js', every: 5, cooldownMin: 0, ignore: [] }, `${script}// v2\n`));
  await tab(app, 'script');
  await app.until("!!document.querySelector('#bh-tab-script [data-action=\"bot-compare\"][data-v=\"1\"]')", 'v2 in use');
  await failNext('bot:version');
  await app.click('#bh-tab-script [data-action="bot-compare"][data-v="1"]');
  await app.until(`${err('script')}?.innerText.includes('bot:version failed')`, 'the compare\'s error');
  assert.equal(await app.evaluate("return document.querySelectorAll('#bh-tab-script .bt-filebox .bc-diff .add').length;"), 0);
  await app.click('#bh-tab-script .bt-filebox [data-action="bot-retry"]');
  const adds = "[...document.querySelectorAll('#bh-tab-script .bt-filebox .bc-diff .add')].map((l) => l.textContent)";
  await app.until(`const a = ${adds}; return a.length === 1 && a[0].includes('// v2');`, 'only the new line added', 20_000, adds);

  // A narrow window scrolled down: a run arriving leaves the view where it was.
  await app.size(880, 600);
  await app.until("const b = document.querySelector('#bots-main .bots'); return b.scrollHeight > b.clientHeight + 200;", 'the view taller than the window');
  const top = await app.evaluate("const b = document.querySelector('#bots-main .bots'); b.scrollTop = 200; return Math.round(b.scrollTop);");
  await run(4);
  assert.equal(await app.evaluate("return Math.round(document.querySelector('#bots-main .bots').scrollTop);"), top, 'the view keeps its scroll');
});

flow('a bot\'s script gets its env values, shows what it requires on its Tools tab, and a run without a required program says CLI missing (T-0340)', { repos: ['demo'] }, async (app) => {
  const call = (ch, ...args) => app.evaluate(`return await window.ide.call(${[ch, ...args].map((x) => JSON.stringify(x)).join(', ')});`);
  await call('bot:add', { name: 'errors', repo: 'demo', job: 'Watch the errors.', permission: 'auto', telegram: false, triggers: [] });
  const id = (await state(app)).bots[0].id;
  await call('bot:pause', id, true);
  const script = 'console.log(JSON.stringify({ org: process.env.DEMO_ORG ?? null }));\n';
  await call('e2e:watchInstall', id, packIn(app, 'pkg1', { script: 'collect.js', every: 15, requires: ['oma-no-such-cli'], env: { DEMO_ORG: 'acme' }, model: 'claude-sonnet-5-5' }, script));
  await app.click('#views [data-v="bots"]');
  await app.until("!!document.querySelector('#side-sec-bots .bot-row .row-main')", 'its sidebar row');
  await app.click('#side-sec-bots .bot-row .row-main');
  await app.until("document.querySelector('#bh-name')?.textContent === 'errors'", 'its home');
  // The tabs come with the installed script, in a state update that may reach the page after the home (T-0370).
  await app.until("!!document.querySelector('#bh-tabs [data-v=\"script\"]')", 'its Script tab');

  // The program it misses is a row of Needs you, and its interval a chip (T-0647). Run by its timer it would only fail: it needs setting up.
  await app.until("document.querySelector('#bots-main .bh-sec[data-sec=\"needs\"] .row[data-v=\"tools\"] b')?.textContent === 'oma-no-such-cli'", 'the missing program in Needs you');
  assert.equal(await app.evaluate("return document.querySelector('#bots-main .bh-trigs > .achip')?.textContent;"), 'Every 15 min');
  await call('bot:pause', id, false);
  await app.until("document.querySelector('#bots-main .bh-st')?.dataset.st === 'setup' && document.querySelector('#bots-main .bh-sec[data-sec=\"planned\"] h3 small').textContent === '0'", 'Needs setup, nothing planned');
  assert.deepEqual(await call('bot:runs', id), []);
  await call('bot:pause', id, true);

  // Its Script tab has its settings in two boxes, Run and Analysis, the model in Analysis and values left out dimmed (T-0343).
  await tab(app, 'script');
  await app.until("const s = [...document.querySelectorAll('#bh-tab-script #bt-set-analysis + .bt-kvs > span')].map((x) => x.textContent); return s[s.indexOf('Model') + 1] === 'Sonnet 5.5';", 'the Model row in Analysis');
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#bh-tab-script .bt-box h3 > span')].map((x) => x.textContent);"), ['Versions', 'Run', 'Analysis']);
  assert.equal(await app.evaluate("return [...document.querySelectorAll('#bh-tab-script .bt-kvs > span')].some((x) => ['Requires', 'Env', 'Secrets'].includes(x.textContent));"), false);
  assert.equal(await app.evaluate("const s = [...document.querySelectorAll('#bh-tab-script #bt-set-run + .bt-kvs > span')]; const i = s.findIndex((x) => x.textContent === 'Time limit'); return s[i + 1].classList.contains('bt-dim');"), true);
  // Its Tools tab lists the program it requires, not found on the PATH, and its env value; Check again reads the PATH again.
  await tab(app, 'tools');
  await app.until("document.querySelector('#bh-tab-tools #bt-cli small')?.textContent === '0 / 1' && document.querySelector('#bh-tab-tools #bt-cli + .bt-list .pill')?.textContent === 'Not found'", 'the CLI not found');
  assert.equal(await app.evaluate("return [...document.querySelectorAll('#bh-tab-tools #bt-env + .bt-list .bt-li')].map((x) => x.textContent).join();"), 'DEMO_ORGacme');
  assert.equal(await app.evaluate("return document.querySelector('#bh-tab-tools #bt-secs + .bh-none')?.textContent;"), 'None yet');
  await app.click('#bh-tab-tools [data-action="bot-cli-check"][data-v="oma-no-such-cli"]');
  await app.until("document.querySelector('#bh-tab-tools #bt-cli + .bt-list .pill')?.textContent === 'Not found' && !!document.querySelector('#bh-tab-tools [data-action=\"bot-cli-check\"]:not(:disabled)')", 'read again, still not found');

  // A run without the program does not start the script: CLI missing, in the Runs table and on the last-run chip.
  await call('bot:run', id);
  await app.until(`window.ide.call('bot:runs', ${JSON.stringify(id)}).then((r) => r.length === 1)`, 'the run');
  const [run] = await call('bot:runs', id);
  assert.deepEqual([run.error, run.cli, run.exit], ['cli', ['oma-no-such-cli'], null]);
  await tab(app, 'runs');
  await app.until("[...document.querySelectorAll('#bh-tab-runs .bt-row .bt-res')].some((x) => x.textContent === 'CLI missing · oma-no-such-cli')", 'CLI missing in the Runs table');
  await app.until("/CLI missing · oma-no-such-cli$/.test(document.querySelector('#bots-main .bh-last')?.textContent ?? '')", 'CLI missing on the last-run chip');
  if (process.env.OMA_E2E_SHOTS) await app.shot(path.join(process.env.OMA_E2E_SHOTS, 'bot-runs-cli.png'), 1440, 900);

  // Without the requirement it runs, and the script reads its env value.
  await call('e2e:watchInstall', id, packIn(app, 'pkg2', { script: 'collect.js', every: 15, env: { DEMO_ORG: 'acme' } }, script));
  await call('bot:run', id);
  await app.until(`window.ide.call('bot:runs', ${JSON.stringify(id)}).then((r) => r.length === 2 && !r[0].error)`, 'the second run done');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(app.home, 'bots', 'errors', 'out', 'last.txt'), 'utf8')), { org: 'acme' });
  await tab(app, 'script');
  if (process.env.OMA_E2E_SHOTS) await app.shot(path.join(process.env.OMA_E2E_SHOTS, 'bot-script-env.png'), 1440, 900);
});

// A stand-in MCP server on the PATH (T-0344): `mcp-stub` runs test/e2e/mcp-stub.mjs on the Node running the tests.
const MCP_BIN = path.join(os.tmpdir(), `oma-e2e-mcp-${process.pid}`);
const PATH_KEY = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
const MCP_ENV = { [PATH_KEY]: `${MCP_BIN}${path.delimiter}${process.env[PATH_KEY] ?? ''}` };
const mcpShim = () => {
  fs.mkdirSync(MCP_BIN, { recursive: true });
  const stub = path.join(path.dirname(fileURLToPath(import.meta.url)), 'mcp-stub.mjs');
  if (process.platform === 'win32') fs.writeFileSync(path.join(MCP_BIN, 'mcp-stub.cmd'), `@"${process.execPath}" "${stub}" %*\r\n`);
  else fs.writeFileSync(path.join(MCP_BIN, 'mcp-stub'), `#!/bin/sh\nexec "${process.execPath}" "${stub}" "$@"\n`, { mode: 0o755 });
};
const MCP_MANIFEST = {
  mcp: { server: 'demo', tool: 'read_status', args: { project: 'web' } }, every: 5, cooldownMin: 0, requires: ['mcp-stub'], secrets: ['DEMO_TOKEN'],
  mcpServers: {
    demo: { command: 'mcp-stub', env: { DEMO_TOKEN: '${DEMO_TOKEN}', DEMO_OUT: 'value.txt' }, tools: ['read_status', 'write_note'] },
    far: { url: 'http://127.0.0.1:9/mcp', tools: [] },
  },
};
const mcpPack = (app, name, guide) => {
  const dir = path.join(app.home, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'bot.json'), JSON.stringify(MCP_MANIFEST));
  fs.writeFileSync(path.join(dir, 'analyze.md'), guide);
  return dir;
};

flow('a bot\'s MCP servers and watch tool are rows of its proposal card, and an MCP watch has no script file (T-0344)', { repos: ['demo'], env: MCP_ENV }, async (app) => {
  mcpShim();
  const call = (ch, ...args) => app.evaluate(`return await window.ide.call(${[ch, ...args].map((x) => JSON.stringify(x)).join(', ')});`);
  assert.match(await call('e2e:botPropose', mcpPack(app, 'draft', 'Say what changed.'), { name: 'issues', repo: 'demo', job: 'Watch the issues.' }), /^Proposed issues v1 /);
  await app.until(`!!document.querySelector('${CARD}')`, 'the bot card');
  await openCard(app);
  const rows = await app.evaluate(`return [...document.querySelectorAll('${CARD} .bc-tbl tbody tr')].map((r) => [...r.children].map((x) => x.textContent));`);
  const keys = rows.map((r) => r[0]);
  assert.ok(!keys.includes('Script') && !keys.includes('Runtime'));
  assert.deepEqual(rows.filter(([k]) => ['MCP watch', 'MCP', 'Requires'].includes(k)), [
    ['MCP watch', 'demo · read_status · project=web'],
    ['MCP', 'demo (mcp-stub) · DEMO_TOKEN=${DEMO_TOKEN} · DEMO_OUT=value.txt · read_status, write_note; far (http://127.0.0.1:9/mcp)'],
    ['Requires', 'mcp-stub'],
  ]);
  const c = await lookCard(app);
  assert.deepEqual(c.files.map((f) => f[0]), ['bot.json', 'analyze.md']);
  // The program the server runs is on the PATH; its secret has no value yet.
  assert.deepEqual(c.secrets, [['DEMO_TOKEN · No value', 'warning']]);
  assert.ok(c.fits);
  if (process.env.OMA_E2E_SHOTS) await app.shot(path.join(process.env.OMA_E2E_SHOTS, 'bot-card-mcp.png'), 1440, 900);
});

flow('a bot\'s MCP servers show their status and tool switches on its Tools tab, its watch calls a tool with no model, and its task gets only its tools that are on (T-0344)', { repos: ['demo'], env: MCP_ENV }, async (app) => {
  mcpShim();
  const call = (ch, ...args) => app.evaluate(`return await window.ide.call(${[ch, ...args].map((x) => JSON.stringify(x)).join(', ')});`);
  const TOKEN = 'good-mcp-5678';
  await call('bot:add', { name: 'issues', repo: 'demo', job: 'Watch the issues.', permission: 'auto', telegram: false, triggers: [] });
  const id = (await state(app)).bots[0].id;
  const home = path.join(app.home, 'bots', 'issues');
  await call('bot:pause', id, true);
  const guide = ['Say what the value became.', '@fake servers', '@fake mcp mcp__bot-demo__write_note', '@fake mcp mcp__bot-far__list', '@fake mcp mcp__bot-demo__read_status'].join('\n');
  await call('e2e:watchInstall', id, mcpPack(app, 'pkg1', guide));
  await app.click('#views [data-v="bots"]');
  await app.until("!!document.querySelector('#side-sec-bots .bot-row .row-main')", 'its sidebar row');
  await app.click('#side-sec-bots .bot-row .row-main');
  await app.until("document.querySelector('#bh-name')?.textContent === 'issues'", 'its home');

  // Its Script tab: the source is MCP, and the Run box names the server, the tool and its arguments.
  await tab(app, 'script');
  await app.until("!!document.querySelector('#bh-tab-script #bt-set-run')", 'the Script tab');
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#bh-tab-script .bt-bar .seg [role=\"radio\"]')].map((x) => [x.textContent, x.getAttribute('aria-checked'), x.disabled]);"),
    [['Script', 'false', true], ['MCP', 'true', false]]);
  const run = await app.evaluate("const s = [...document.querySelectorAll('#bh-tab-script #bt-set-run + .bt-kvs > span')].map((x) => x.textContent); return s.filter((_, i) => i % 2 === 0).map((k, i) => [k, s[i * 2 + 1]]);");
  assert.deepEqual(run.slice(0, 3), [['Source', 'MCP · demo'], ['Tool', 'read_status'], ['Args', 'project=web']]);

  // Its Tools tab: demo needs its secret, far does not answer; no tools listed yet.
  await tab(app, 'tools');
  const servers = "[...document.querySelectorAll('#bh-tab-tools #bt-mcp + .bt-list .bt-li')].map((li) => [li.querySelector('b').textContent, li.querySelector('small').textContent, li.querySelector('.pill')?.textContent ?? ''])";
  await app.until(`JSON.stringify(${servers}) === ${JSON.stringify(JSON.stringify([['demo', 'command', 'Needs sign-in'], ['far', 'web', 'Can\'t reach']]))}`, 'demo needs sign-in and far cannot be reached');
  assert.equal(await app.evaluate("return document.querySelector('#bh-tab-tools #bt-mcp small')?.textContent;"), '2');
  assert.equal(await app.evaluate("return document.querySelector('#bh-tab-tools #bt-mcp-demo');"), null);
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#bh-tab-tools #bt-mcp + .bt-list .bt-li .btn')].map((b) => [b.dataset.action, b.dataset.v, b.getAttribute('aria-label')]);"),
    [['bot-secret-go', 'DEMO_TOKEN', 'Sign in'], ['bot-mcp-refresh', 'far', 'Refresh']]);

  // Sign in opens its secret; with a value the server is listed again: three tools, the one bot.json lists that only reads is on.
  await app.click('#bh-tab-tools #bt-mcp + .bt-list [data-action="bot-secret-go"]');
  await app.until("document.activeElement?.id === 'bs-val'", 'the secret field');
  await app.evaluate(set('#bs-val', TOKEN));
  await app.key('Enter', 'Enter', 13);
  await app.until(`(${servers})[0]?.join() === 'demo,3 tools,Connected'`, 'demo connected with its tools');
  const tools = "[...document.querySelectorAll('#bh-tab-tools #bt-mcp-demo + .bt-list .bt-li')].map((li) => [li.querySelector('code').textContent, li.querySelector('.pill').textContent, li.querySelector('input.switch').checked])";
  assert.deepEqual(await app.evaluate(`return ${tools};`), [['read_status', 'Read', true], ['write_note', 'Write', false], ['search', 'Read', false]]);
  assert.deepEqual(await app.evaluate("const h = document.querySelector('#bh-tab-tools #bt-mcp-demo'); return [h.querySelector('span').textContent, h.querySelector('small').textContent];"), ['demo · Tools', '1 / 3']);
  if (process.env.OMA_E2E_SHOTS) await app.shot(path.join(process.env.OMA_E2E_SHOTS, 'bot-tools-mcp.png'), 1440, 900);

  // The watch calls its tool with no model: the first run sets the base, a change hands on one task; the secret is hidden.
  await call('bot:run', id);
  await app.until(`window.ide.call('bot:runs', ${JSON.stringify(id)}).then((r) => r.length === 1)`, 'the first run');
  let [r] = await call('bot:runs', id);
  assert.deepEqual([r.error, r.changed], [null, false]);
  const last = fs.readFileSync(path.join(home, 'out', 'last.txt'), 'utf8');
  assert.match(last, /"project":"web"/);
  assert.match(last, /"token":"\*\*\*"/);
  fs.writeFileSync(path.join(home, 'state', 'value.txt'), '42');
  await call('bot:run', id);
  await app.until(`window.ide.call('bot:runs', ${JSON.stringify(id)}).then((r) => r.length === 2)`, 'the run that sees the change');
  [r] = await call('bot:runs', id);
  assert.equal(r.changed, true);
  assert.ok(r.analysis);
  await app.until(`window.ide.call('state').then((s) => s.tasks.some((x) => x.id === ${JSON.stringify(r.analysis)} && x.workerId))`, 'the analysis task on a Worker');
  const task = (await state(app)).tasks.find((x) => x.id === r.analysis);
  assert.match(task.prompt, /MCP tools you may call: mcp__bot-demo__read_status\./);

  // Its session has the bot's servers; a tool switched off and a server with none on are refused without a card, the one on is asked.
  await app.until(`window.ide.call('state').then((s) => s.decisions.some((d) => d.status === 'pending' && d.source === 'permission' && d.taskId === ${JSON.stringify(r.analysis)}))`, 'the card for read_status');
  const log = await app.workerLog(task.workerId);
  assert.match(log, /Servers: bot-demo, bot-far/);
  assert.match(log, /Not allowed: mcp__bot-demo__write_note/);
  assert.match(log, /Not allowed: mcp__bot-far__list/);
  const d = (await state(app)).decisions.find((x) => x.status === 'pending' && x.taskId === r.analysis);
  await call('decision:answer', d.id, 'allow');
  await app.until(`window.ide.call('worker:log', ${JSON.stringify(task.workerId)}).then((l) => l.items.some((x) => x.text === 'Called: mcp__bot-demo__read_status'))`, 'read_status called');
  assert.doesNotMatch(JSON.stringify(await state(app)), new RegExp(TOKEN));

  // A switch is the user's: write_note turned on stays on.
  await tab(app, 'tools');
  await app.until("!!document.querySelector('#bh-tab-tools input[data-tool=\"write_note\"]')", 'the write_note switch');
  await app.click('#bh-tab-tools input[data-tool="write_note"]');
  await app.until("document.querySelector('#bh-tab-tools #bt-mcp-demo small')?.textContent === '2 / 3'", 'two tools on');
  assert.deepEqual((await state(app)).bots[0].watch.mcpTools, { demo: { write_note: true } });
});

flow('a bot\'s Memory tab shows its file against the budget, Tidy proposes a shorter one to reject or apply, and the nightly switch tidies by itself (T-0346)', { repos: ['demo'] }, async (app) => {
  const call = (ch, ...args) => app.evaluate(`return await window.ide.call(${[ch, ...args].map((x) => JSON.stringify(x)).join(', ')});`);
  await call('bot:add', { name: 'release', repo: 'demo', job: 'Write the release notes.', permission: 'auto', telegram: false, triggers: [] });
  const id = (await state(app)).bots[0].id;
  const file = path.join(app.home, 'memory', 'bots', 'release.md');
  const long = `# Bot release\n\n${Array.from({ length: 40 }, (_, i) => `- 0.${i}.0: PR #${i + 10}, ${'notes '.repeat(6)}_(2026-11-${String((i % 28) + 1).padStart(2, '0')})_`).join('\n')}\n`;
  await waitFor(() => fs.existsSync(file), 'its memory file');
  fs.writeFileSync(file, long);
  // A change to the bot pushes the state again, with the file's new size.
  await call('bot:pause', id, true);
  await app.click('#views [data-v="bots"]');
  await app.until("!!document.querySelector('#side-sec-bots .bot-row .row-main')", 'its sidebar row');
  await app.click('#side-sec-bots .bot-row .row-main');
  await app.until("document.querySelector('#bh-name')?.textContent === 'release'", 'its home');

  // The tab says how much of the budget the file takes; Used is over it, never tidied, Nightly off.
  const pct = Math.round((long.length / 1500) * 100);
  await app.until(`document.querySelector('#bh-tabs [data-v="memory"] small')?.textContent === '${pct}%'`, 'the share on the Memory tab');
  await tab(app, 'memory');
  await app.until("document.querySelectorAll('#bh-tab-memory pre.bt-code > span').length === 42", 'the file, line by line');
  const kvs = "return [...document.querySelectorAll('#bh-tab-memory .bt-bar .bt-kv')].map((x) => x.textContent + (x.querySelector('.bt-warn') ? '!' : ''));";
  assert.deepEqual(await app.evaluate(kvs), [`Used${long.length.toLocaleString('en-US')}/1,500!`, 'Tidied—', 'Nightly']);
  assert.equal(await app.evaluate("document.querySelector('#bh-tab-memory input[data-change=\"bot-mem-nightly\"]').checked"), false);
  assert.equal(await app.evaluate("document.querySelector('#bh-tab-memory .bt-dh b').textContent"), 'bots/release.md');
  assert.deepEqual(await app.evaluate("const b = document.querySelector('#bh-tab-memory [data-action=\"bot-memory\"]'); return [b.dataset.id, b.getAttribute('aria-label'), b.dataset.tip];"), ['bots/release.md', 'Open memory file', 'Open memory file']);

  // Tidy: a shorter file beside it as a diff; Reject keeps the file as it was.
  await app.click('#bh-tab-memory [data-action="bot-mem-tidy"]');
  await app.until("!!document.querySelector('#bh-tab-memory [data-action=\"bot-mem-apply\"]')", 'the tidy proposal');
  const prop = await app.evaluate("const s = document.querySelector('#bh-tab-memory .bt-grid .bt-box:nth-child(2)'); return [s.querySelector('.bt-dh b').textContent, s.querySelector('.bt-dh small').textContent, s.querySelectorAll('.bc-l.del').length > 0, [...s.querySelectorAll('.bt-dh .btn')].map((b) => b.textContent)];");
  assert.equal(prop[0], 'Tidy');
  const [before, after] = prop[1].split(' → ').map((x) => Number(x.replace(/,/g, '')));
  assert.equal(before, long.length);
  assert.ok(after <= 1050, `tidied to ${after}`);
  assert.deepEqual(prop.slice(2), [true, ['Reject', 'Apply']]);
  await app.click('#bh-tab-memory [data-action="bot-mem-reject"]');
  await app.until("!document.querySelector('#bh-tab-memory .bt-grid') && document.querySelectorAll('#bh-tab-memory pre.bt-code > span').length === 42", 'the proposal gone');
  assert.equal(fs.readFileSync(file, 'utf8'), long);

  // A run that adds to the file after the tidy: Apply says so and leaves it.
  await app.click('#bh-tab-memory [data-action="bot-mem-tidy"]');
  await app.until("!!document.querySelector('#bh-tab-memory [data-action=\"bot-mem-apply\"]')", 'the tidy proposal again');
  fs.appendFileSync(file, '- 0.99.0: PR #99\n');
  await app.click('#bh-tab-memory [data-action="bot-mem-apply"]');
  await app.until("document.querySelector('#bh-tab-memory .bd-err')?.textContent === 'Memory changed since the tidy · Tidy again'", 'the changed file refused');
  assert.equal(fs.readFileSync(file, 'utf8'), `${long}- 0.99.0: PR #99\n`);

  // Apply: the file is the shorter one, Used is within the budget and Tidied has its time.
  await app.click('#bh-tab-memory [data-action="bot-mem-tidy"]');
  await app.until("!!document.querySelector('#bh-tab-memory [data-action=\"bot-mem-apply\"]') && !document.querySelector('#bh-tab-memory .bd-err')", 'a new proposal');
  await app.click('#bh-tab-memory [data-action="bot-mem-apply"]');
  await waitFor(() => fs.readFileSync(file, 'utf8').length <= 1050, 'the file tidied');
  const tidied = fs.readFileSync(file, 'utf8');
  assert.match(tidied, /^# Bot release\n\n- /);
  assert.ok(tidied.includes('- 0.99.0: PR #99'), 'the newest entry kept');
  await app.until("const k = [...document.querySelectorAll('#bh-tab-memory .bt-bar .bt-kv')]; return !document.querySelector('#bh-tab-memory .bt-grid') && !k[0].querySelector('.bt-warn') && k[1].querySelector('b').textContent !== '—';", 'Used within the budget and Tidied set');
  assert.ok((await state(app)).bots[0].memory.tidiedAt);
  // A file with nothing to cut: Tidy says so.
  await app.click('#bh-tab-memory [data-action="bot-mem-tidy"]');
  await app.until("document.querySelector('#bh-tab-memory .bd-err')?.textContent === 'Nothing to tidy'", 'nothing to tidy');

  // Nightly: off, its check leaves a long file alone; on, the next night's check tidies it, once.
  fs.writeFileSync(file, long);
  const night = new Date();
  night.setDate(night.getDate() + 1);
  night.setHours(4, 0, 0, 0);
  await call('e2e:tidyNightly', night.toISOString());
  assert.equal(fs.readFileSync(file, 'utf8'), long);
  await app.click('#bh-tab-memory input[data-change="bot-mem-nightly"]');
  await app.until("return (await window.ide.call('state')).bots[0].memory?.nightly === true;", 'Nightly on');
  await call('e2e:tidyNightly', night.toISOString());
  await waitFor(() => fs.readFileSync(file, 'utf8').length <= 1050, 'the nightly tidy');
  assert.equal((await state(app)).bots[0].memory.tidiedAt, night.toISOString());
  await app.until("document.querySelector('#bh-tab-memory input[data-change=\"bot-mem-nightly\"]').checked", 'the switch on after the redraw');

  // In a narrow window the bar wraps and nothing scrolls sideways.
  await app.size(880, 700);
  await app.until("const m = document.getElementById('bots-main'); return document.documentElement.scrollWidth <= innerWidth && m.scrollWidth <= m.clientWidth;", 'the Memory tab fits a narrow window');
});

// Folded dots (T-0408): a bot a stage, by its next run or its state, and one Worker running a bot's task for a while.
const IN = (min) => new Date(Date.now() + min * 60_000).toISOString();
const dotAuto = (id, botId, min) => ({ id, title: id, prompt: 'Go.', trigger: { kind: 'daily', time: '15:00' }, enabled: true, lastRunAt: null, nextRunAt: IN(min), createdAt: AGO(100), botId });
// Made at launch (a getter), not at load: the flows before this one take minutes.
const dotsState = () => JSON.stringify({
  version: 1, counters: { task: 1, worker: 1 },
  workers: [{ id: 'W-01', title: 'T-1 title', model: 'opus', accountId: null, sessionId: null, cwd: os.tmpdir(), repo: 'demo', status: 'running', statusText: '', contextTokens: 0, taskIds: ['T-1'], createdAt: AGO(1), lastActiveAt: AGO(1), knowledge: '' }],
  tasks: [botTask('T-1', { botId: 'b-busy', status: 'running', finishedAt: null, prompt: '@fake wait 30000\n@fake result Done.' })],
  bots: [seededBot('b-near', 'near'), seededBot('b-soon', 'soon'), seededBot('b-far', 'far'), { ...seededBot('b-off', 'paused'), paused: true }, seededBot('b-busy', 'busy'),
    { ...seededBot('b-broken', 'broken'), watch: { version: 1, sha256: 'x', nextRunAt: null, fails: 3 } }],
  automations: [dotAuto('A-1', 'b-near', 3), dotAuto('A-2', 'b-soon', 30), dotAuto('A-3', 'b-far', 300), dotAuto('A-4', 'b-off', 2)],
});

flow('the folded Bots dots: colour by time to the next run, a pulse only while a bot works, name and time left on hover, kept up by the clock (T-0408)', { repos: ['demo'], files: { get 'data/state.json'() { return dotsState(); } } }, async (app) => {
  // Motion on, whatever the computer's setting (a CI runner asks for reduced motion); the reduced case comes below.
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await app.until("document.querySelector('#side-sec-bots .sec-n')?.textContent === '6'", 'six bots');
  await app.click('#side-sec-bots [data-action="bots-fold"]');
  const stages = "[...document.querySelectorAll('#side-sec-bots .bot-fdots .bot-fdot')].map((b) => b.dataset.id.slice(2) + ':' + b.dataset.stage).join()";
  await app.until(`${stages} === 'broken:err,busy:run,near:now,soon:soon,far:far,off:off'`, 'a dot a bot, each in its stage');
  // Grey far, a blue tint soon, blue now and working; red failing; a grey ring paused. The colours differ and come from tokens.
  const colours = await app.evaluate("const c = (id) => getComputedStyle(document.querySelector(`#side-sec-bots .bot-fdot[data-id=\"${id}\"] .bdot`)); return ['b-far', 'b-soon', 'b-near', 'b-broken'].map((id) => c(id).backgroundColor).concat([c('b-off').backgroundColor, c('b-busy').animationName, c('b-near').animationName]);");
  assert.equal(new Set(colours.slice(0, 4)).size, 4, `four colours: ${colours}`);
  assert.deepEqual(colours.slice(4), ['rgba(0, 0, 0, 0)', 'pulse', 'none']);
  // Each dot is a button that names its bot and its time left; the tip says the same, and the heading keeps its size.
  assert.deepEqual(await app.evaluate("return ['b-near', 'b-far', 'b-off', 'b-busy', 'b-broken'].map((id) => document.querySelector(`#side-sec-bots .bot-fdot[data-id=\"${id}\"]`).getAttribute('aria-label').replace(/[0-9]+/g, 'N'));"),
    ['near · Nm', 'far · Nh Nm', 'paused · Paused', 'busy · Running', 'broken · Script failing']);
  const box = "const r = document.getElementById('side-sec-bots').getBoundingClientRect(); const d = document.querySelector('#side-sec-bots .bot-fdots').getBoundingClientRect(); return [r.width, r.height, d.left, d.width].map((v) => Math.round(v * 10)).join();";
  const before = await app.evaluate(box);
  await app.hover('#side-sec-bots .bot-fdot[data-id="b-soon"]');
  await app.until("const el = document.querySelector('#tip'); return !el.hidden && el.classList.contains('on') && /^soon · (29|30)m$/.test(el.textContent);", 'the tip with the name and the time left');
  assert.equal(await app.evaluate(box), before, 'the section keeps its size under the pointer');
  // Reduced motion: the working dot stays still, its halo kept.
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  assert.deepEqual(await app.evaluate("const s = getComputedStyle(document.querySelector('#side-sec-bots .bot-fdot[data-id=\"b-busy\"] .bdot')); return [s.animationName, s.boxShadow !== 'none'];"), ['none', true]);
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  // Its task done, the bot no longer works: no pulse.
  await app.until("document.querySelector('#side-sec-bots .bot-fdot[data-id=\"b-busy\"]')?.dataset.stage === 'far' && getComputedStyle(document.querySelector('#side-sec-bots .bot-fdot[data-id=\"b-busy\"] .bdot')).animationName === 'none'", 'the pulse gone with the run', 40_000);
  // 27 minutes later by the window's clock, soon is due within minutes: the clock patches the dots, the heading stays the same element.
  await app.evaluate("window.__fd = [document.querySelector('#side-sec-bots h4'), document.querySelector('#side-sec-bots .bot-fdot[data-id=\"b-far\"]')]; const real = Date.now; Date.now = () => real() + 27 * 60_000; return 1;");
  await app.until("const b = document.querySelector('#side-sec-bots .bot-fdot[data-id=\"b-soon\"]'); return b.dataset.stage === 'now' && /^soon · [23]m$/.test(b.getAttribute('aria-label')) && document.querySelector('#side-sec-bots .bot-fdot[data-id=\"b-near\"]').getAttribute('aria-label') === 'near · Now';", 'soon turned now by the clock', 20_000);
  assert.deepEqual(await app.evaluate("return [window.__fd[0] === document.querySelector('#side-sec-bots h4'), window.__fd[1] === document.querySelector('#side-sec-bots .bot-fdot[data-id=\"b-far\"]')];"), [true, true]);
  // A dot opens its bot.
  await app.click('#side-sec-bots .bot-fdot[data-id="b-far"]');
  await app.until("document.querySelector('#bh-name')?.textContent === 'far'", 'the bot home of far');
});

flow('a bot: a Korean syllable being composed stays whole when the bot changes, and its form keeps what is typed when Remove lapses', { repos: ['demo'] }, async (app) => {
  await app.evaluate("await window.ide.call('bot:add', { name: 'release', repo: 'demo', job: 'Write the release notes.', permission: 'auto', telegram: true, triggers: [] }); return 1;");
  const [bot] = (await app.state()).bots;
  await app.click('#views [data-v="bots"]');
  await app.until("!!document.querySelector('#bots-main #bh-ask')", 'the Ask box');
  await app.evaluate("window.ends = 0; document.addEventListener('compositionstart', () => { window.composing = true; }, true); document.addEventListener('compositionend', () => window.ends++, true); document.getElementById('bh-ask').focus(); return 1;");
  await app.key('ShiftLeft', 'Shift', 16);
  await app.cdp('Input.imeSetComposition', { text: '하', selectionStart: 1, selectionEnd: 1 });
  await app.until('window.composing === true', 'a syllable being composed');
  // The bot is paused elsewhere; the sidebar, drawn in the same step, says when the window has it.
  await app.evaluate(`window.drawn = 0; new MutationObserver(() => window.drawn++).observe(document.querySelector('#side'), { subtree: true, childList: true, attributes: true, characterData: true }); await window.ide.call('bot:pause', ${JSON.stringify(bot.id)}, true); return 1;`);
  await app.until('window.drawn > 0', 'the window drawn with the paused bot');
  assert.equal(await app.evaluate('return window.ends;'), 0, 'still composing');
  await app.cdp('Input.imeSetComposition', { text: '한', selectionStart: 1, selectionEnd: 1 });
  await app.cdp('Input.insertText', { text: '한' });
  // The draw that waited comes once the syllable is whole.
  await app.until("!!document.querySelector('#bots-main [data-action=\"bot-pause\"][data-v=\"0\"]')", 'the paused bot on its page');
  assert.equal(await app.evaluate("return document.getElementById('bh-ask').value;"), '한');

  await app.click('#bots-main [data-action="bot-edit"]');
  await app.click('#dlg [data-action="bot-remove"]');
  await app.until("document.querySelector('#dlg [data-action=\"bot-remove\"]').textContent === 'Remove?'", 'asked once more');
  await app.evaluate("const e = document.querySelector('#bd-job'); e.focus(); e.select(); return 1;");
  await app.cdp('Input.insertText', { text: 'Write them in Korean.' });
  await app.until("document.querySelector('#dlg [data-action=\"bot-remove\"]').textContent === 'Remove bot'", 'the question taken back', 20_000);
  assert.deepEqual(await app.evaluate("const e = document.querySelector('#bd-job'); return { typed: e.value, focus: document.activeElement === e };"), { typed: 'Write them in Korean.', focus: true });
});

/** Opens the new-bot dialog in one of its ways from the Bots view's New bot menu. */
const newBot = async (app, way) => {
  await app.click('#bots-main [data-action="bot-new"]');
  await app.until(`!!document.querySelector('.menu.pop .menu-item[data-v="${way}"]')`, 'the New bot menu');
  await app.click(`.menu.pop .menu-item[data-v="${way}"]`);
  await app.until("!!document.querySelector('#dlg .bot-dlg')", 'the new-bot dialog');
};
const dlgGone = (app) => app.until("document.getElementById('dlg').hidden", 'the dialog closed');
/** A click outside the dialog, at the window's corner. */
const outside = (app) => app.evaluate("document.elementFromPoint(4, innerHeight - 4).click(); return 1;");

flow('what is typed for a new bot stays through a click outside and Escape; Cancel and a bot made drop it (T-0631)', { repos: ['demo'] }, async (app) => {
  await app.click('#views [data-v="bots"]');
  const typed = "const v = (id) => document.getElementById(id)?.value; return [v('bd-name'), v('bd-job')];";
  // Nothing typed: a click outside closes it, a template looked at included.
  await newBot(app, 'template');
  await app.click('#dlg .bd-tpl[data-v="release"]');
  await app.until("document.getElementById('bd-name').value === 'release'", 'the Release template');
  await outside(app);
  await dlgGone(app);

  await newBot(app, 'custom');
  await app.evaluate(set('#bd-name', 'nightly'));
  await app.evaluate(set('#bd-job', 'Read the nightly log and say what broke.'));
  await outside(app);
  assert.equal(await app.evaluate("return document.getElementById('dlg').hidden;"), false);
  assert.deepEqual(await app.evaluate(typed), ['nightly', 'Read the nightly log and say what broke.']);
  await app.key('Escape', 'Escape', 27);
  await dlgGone(app);
  // Each way in has its own.
  await newBot(app, 'template');
  assert.equal(await app.evaluate("return document.getElementById('bd-name').value;"), 'ci-watch');
  await app.key('Escape', 'Escape', 27);
  await dlgGone(app);
  await newBot(app, 'custom');
  assert.deepEqual(await app.evaluate(typed), ['nightly', 'Read the nightly log and say what broke.']);
  // Cancel drops it.
  await app.click('#dlg .dlg-btns [data-action^="bot-dlg-"]');
  await dlgGone(app);
  await newBot(app, 'custom');
  assert.deepEqual(await app.evaluate(typed), ['', '']);

  // The builder's request, with the X.
  await app.key('Escape', 'Escape', 27);
  await dlgGone(app);
  await newBot(app, 'builder');
  await app.evaluate(set('#bd-req', 'Watch the release page.'));
  await app.click('#dlg .bot-dlg [aria-label="Close"]');
  await dlgGone(app);
  await newBot(app, 'builder');
  assert.equal(await app.evaluate("return document.getElementById('bd-req').value;"), 'Watch the release page.');
  await app.key('Escape', 'Escape', 27);
  await dlgGone(app);

  // Closed while it is being made, and it fails: a toast says why and the text is still there.
  const createAndClose = () => app.evaluate("document.querySelector('#dlg [data-action=\"bot-save\"]').click(); document.querySelector('#dlg .bot-dlg [aria-label=\"Close\"]').click(); return 1;");
  await newBot(app, 'custom');
  await app.evaluate(set('#bd-name', 'weekly'));
  await app.evaluate(set('#bd-job', 'Read the weekly log.'));
  await app.evaluate("await window.ide.call('e2e:failNext', 'bot:add', 1); return 1;");
  await createAndClose();
  await app.until("[...document.querySelectorAll('#toasts .toast')].some((x) => x.textContent.includes('bot:add failed'))", 'the error');
  await newBot(app, 'custom');
  assert.deepEqual(await app.evaluate(typed), ['weekly', 'Read the weekly log.']);
  await app.click('#dlg [data-action="bot-dlg-cancel"]');
  await dlgGone(app);

  // Closed while it is being made: the bot is there, and the next one starts empty.
  await newBot(app, 'custom');
  await app.evaluate(set('#bd-name', 'nightly'));
  await app.evaluate(set('#bd-job', 'Read the nightly log.'));
  await createAndClose();
  await app.until("window.ide.call('state').then((s) => s.bots.some((b) => b.name === 'nightly'))", 'the bot made');
  await app.until("!!document.querySelector('#side-sec-bots .bot-row')", 'its row');
  await newBot(app, 'custom');
  assert.deepEqual(await app.evaluate(typed), ['', '']);
  await app.key('Escape', 'Escape', 27);
  await dlgGone(app);

  // The settings of a bot: a click outside does not drop a change either.
  await app.click('#side-sec-bots .bot-row .row-main');
  await app.until("!!document.querySelector('#bots-main [data-action=\"bot-edit\"]')", 'its home');
  await app.click('#bots-main [data-action="bot-edit"]');
  await app.until("!!document.querySelector('#dlg #bd-job')", 'its settings');
  await app.evaluate(set('#bd-job', 'Read the nightly log twice.'));
  await outside(app);
  assert.deepEqual(await app.evaluate("return [document.getElementById('dlg').hidden, document.getElementById('bd-job').value];"), [false, 'Read the nightly log twice.']);
});
