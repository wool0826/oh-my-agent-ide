// End-to-end flows: bots (T-0317), the third view: the new-bot dialog with its templates, Bot Home and its sections,
// the sidebar's Bots section, a bot's trigger handing work to a Worker, and pause and resume.
// Each flow starts the built app on its own empty profile with fake agents and a stand-in for gh. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { flow, waitFor } from './harness.mjs';

const MOD = process.platform === 'darwin' ? 4 : 2;
const state = (app) => app.evaluate("return await window.ide.call('state');");
const set = (sel, value) => `const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); return 1;`;

flow('a bot made from a template has its home, its sidebar row, its automations and its memory file', { repos: ['demo'] }, async (app) => {
  // The tab sits between Worker and Repositories, and Ctrl/Cmd+3 opens it.
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#views [role=\"tab\"]')].map((b) => b.dataset.v);"), ['chat', 'worker', 'bots', 'repo', 'memory', 'board']);
  await app.key('Digit3', '3', 51, MOD);
  await app.until("!document.getElementById('bots-main').hidden && !!document.querySelector('#bots-main .empty-view [data-action=\"bot-new\"]')", 'the empty Bots view on Ctrl/Cmd+3');
  // No right sidebar beside the bots.
  await app.until("document.querySelector('#win').classList.contains('bots-on') && document.getElementById('ins-toggle').disabled", 'the right sidebar closed');

  await app.click('#bots-main [data-action="bot-new"]');
  await app.until("document.querySelector('#dlg .bot-dlg .bd-tpl[aria-checked=\"true\"]')?.dataset.v === 'ciWatch'", 'the dialog on CI watch');
  assert.equal(await app.evaluate("document.getElementById('bd-name').value"), 'ci-watch');
  // Release fills in its own name, job, trigger and permission.
  await app.click('#dlg .bd-tpl[data-v="release"]');
  await app.until("document.getElementById('bd-name').value === 'release' && document.querySelectorAll('#dlg .bd-trig').length === 1 && document.getElementById('bd-perm').value === 'plan'", 'the Release template filled in');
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
  // Its home: the header, two chips, four sections with the weekly run planned, the memory file in the footer.
  assert.equal(await app.evaluate("document.querySelectorAll('#bots-main .bh-trig').length"), 2);
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#bots-main .bh-sec')].map((x) => x.dataset.sec + ':' + x.querySelector('h3 small').textContent);"), ['needs:0', 'waiting:0', 'progress:0', 'planned:1']);
  assert.match(await app.evaluate("document.querySelector('#bots-main .bh-head small').textContent"), /^demo · .+ · Plan first$/);
  assert.equal(await app.evaluate("document.querySelector('#bots-main .bh-mem').textContent"), 'bots/release.md');
  await waitFor(() => fs.existsSync(path.join(app.home, 'memory', 'bots', 'release.md')), 'the memory file');
  assert.match(fs.readFileSync(path.join(app.home, 'memory', 'bots', 'release.md'), 'utf8'), /^# Bot release\n/);
  // The sidebar lists it with its dot, selected while its home is on screen.
  await app.until("document.querySelector('#side-sec-bots .bot-row.sel b')?.textContent === 'release'", 'the sidebar row, selected');

  // A chip opens its automation in the chat's Automations.
  await app.click('#bots-main .bh-trig');
  await app.until("document.querySelector('#views [data-v=\"chat\"]').getAttribute('aria-selected') === 'true' && !!document.querySelector('#chat-ins .memo.auto.open')", 'the automation open in Automations');
  // The memory file link opens it in Memory.
  await app.click('#side-sec-bots .bot-row');
  await app.until("!document.getElementById('bots-main').hidden", 'back on the bot');
  await app.click('#bots-main .bh-mem');
  await app.until("document.querySelector('#views [data-v=\"memory\"]').getAttribute('aria-selected') === 'true'", 'the memory view');

  // Its settings change the job and drop a trigger; the name stays.
  await app.click('#side-sec-bots .bot-row');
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
  await app.until("document.getElementById('dlg').hidden && !!document.querySelector('#bots-main .empty-view') && !document.getElementById('side-sec-bots')", 'no bot left');
  assert.equal((await state(app)).automations.length, 0);
  // Its memory file is kept under a dated name, so a new bot named release starts with an empty one.
  const memBots = path.join(app.home, 'memory', 'bots');
  await waitFor(() => !fs.existsSync(path.join(memBots, 'release.md')) && fs.readdirSync(memBots).some((n) => /^release\.\d{4}-\d{2}-\d{2}\.md$/.test(n)), 'the memory file kept under a dated name');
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
  assert.doesNotMatch(said, /Memory \(bots\//);

  await app.click('#views [data-v="bots"]');
  await app.until("document.querySelector('#bots-main .bh-sec[data-sec=\"needs\"] h3 small')?.textContent === '1'", 'one row in Needs your decision');
  await app.until("document.querySelector('#side-sec-bots .bot-row .badge.ask')?.textContent === '1' && !!document.querySelector('#side-sec-bots .bdot.k-ask')", 'the needs count and dot in the sidebar');
  // Its row goes to the card.
  await app.click('#bots-main .bh-sec[data-sec="needs"] .row');
  await app.until("document.querySelector('#views [data-v=\"chat\"]').getAttribute('aria-selected') === 'true'", 'the card in the chat');

  // Paused: the schedule's time passes and nothing fires; resumed, it runs from now.
  await app.click('#side-sec-bots .bot-row');
  await app.click('#bots-main [data-action="bot-pause"][data-v="1"]');
  await app.until("!!document.querySelector('#bots-main [data-action=\"bot-pause\"][data-v=\"0\"]') && document.querySelector('#bots-main .bh-sec[data-sec=\"planned\"] h3 small').textContent === '0'", 'paused, nothing planned');
  const before = (await state(app)).automations[0];
  await app.evaluate("await window.ide.call('e2e:clock', 2 * 86_400_000); return 1;");
  await app.until(`window.ide.call('state').then((s) => s.automations[0].nextRunAt !== ${JSON.stringify(before.nextRunAt)})`, 'the missed run skipped');
  assert.equal((await state(app)).automations[0].lastRunAt, before.lastRunAt);
  await app.click('#bots-main [data-action="bot-pause"][data-v="0"]');
  await app.until("document.querySelector('#bots-main .bh-sec[data-sec=\"planned\"] h3 small').textContent === '1'", 'resumed, the next run planned');
  assert.equal((await state(app)).bots[0].paused, false);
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
    await app.click('#bots-main [data-action="bot-new"]');
    await app.until("!!document.querySelector('#dlg .bot-dlg')", 'dialog');
    await app.shot(path.join(process.env.OMA_E2E_SHOTS, 'bots-dlg-light.png'), 1440, 900);
    await app.shot(path.join(process.env.OMA_E2E_SHOTS, 'bots-dlg-narrow.png'), 880, 700);
  }
});
