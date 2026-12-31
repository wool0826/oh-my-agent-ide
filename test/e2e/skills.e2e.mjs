// End-to-end flows: Skills for a task (T-0315): "/" and the skills-open action in the chat composer, the chips that go with
// a message, the skills a task carries to its Worker, and a repository's default skills.
// Each flow starts the built app on its own empty profile with fake agents and a stand-in for gh. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { flow } from './harness.mjs';

/** A skill folder with its SKILL.md. */
function skill(dir, name, description) {
  fs.mkdirSync(path.join(dir, name), { recursive: true });
  fs.writeFileSync(path.join(dir, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`);
}

/** The user's own skills folder: under fake agents the app reads only the one CLAUDE_CONFIG_DIR names. */
const config = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-e2e-claude-'));
skill(path.join(config, 'skills'), 'review', 'Look over a change');

/** The repository's own skills, written into its checkout. */
async function repoSkills(app) {
  const repo = (await app.state()).repos[0].path;
  skill(path.join(repo, '.claude', 'skills'), 'release-notes', 'Draft the notes');
  skill(path.join(repo, '.claude', 'skills'), 'e2e-flow', 'Write an end-to-end flow');
}

const set = (app, v) => app.evaluate(`const i = document.querySelector('#chat-input'); i.focus(); i.value = ${JSON.stringify(v)}; i.setSelectionRange(i.value.length, i.value.length); i.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
const rows = (app) => app.evaluate("return [...document.querySelectorAll('#cpop-chat .cpop-it')].map((r) => (r.classList.contains('on') ? '*' : '') + r.querySelector('span').textContent + (r.getAttribute('aria-checked') === 'true' ? ' ✓' : ''))");
const chips = (app) => app.evaluate("return [...document.querySelectorAll('#chat-preset .skchip .fn')].map((c) => c.textContent)");

flow('"/" and the skills-open action pick several skills as chips, and the task carries them to its Worker', { repos: ['demo'], env: { CLAUDE_CONFIG_DIR: config } }, async (app) => {
  await repoSkills(app);
  // After a word, "/" lists the skills only, the repository's first and then the user's own, each under its source.
  await set(app, 'fix it /');
  await app.until("document.querySelector('#cpop-chat')?.dataset.kind === 'skills' && document.querySelectorAll('#cpop-chat .cpop-it').length === 3", 'the skills listed');
  assert.deepEqual(await rows(app), ['*/e2e-flow', '/release-notes', '/review']);
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#cpop-chat .cpop-l .cpop-h')].map((h) => h.textContent)"), ['demo', 'Personal']);
  // Typing narrows it; Enter picks, takes "/rel" out of the text and leaves the list open with the check, no row chosen.
  await set(app, 'fix it /rel');
  await app.until("document.querySelectorAll('#cpop-chat .cpop-it').length === 1", 'one skill for /rel');
  await app.key('Enter', 'Enter', 13);
  await app.until("document.querySelectorAll('#chat-preset .skchip').length === 1", 'the first chip');
  assert.equal(await app.evaluate("document.querySelector('#chat-input').value"), 'fix it ');
  assert.deepEqual(await rows(app), ['/e2e-flow', '/release-notes ✓', '/review']);
  assert.equal(await app.evaluate("document.querySelector('#cpop-chat').getAttribute('aria-multiselectable')"), 'true');
  // The arrows choose another and Enter picks it too; Escape closes the list.
  await app.key('ArrowDown', 'ArrowDown', 40);
  await app.key('Enter', 'Enter', 13);
  await app.until("document.querySelectorAll('#chat-preset .skchip').length === 2", 'the second chip');
  assert.deepEqual(await rows(app), ['*/e2e-flow ✓', '/release-notes ✓', '/review']);
  await app.key('Escape', 'Escape', 27);
  await app.until("!document.querySelector('#cpop-chat')", 'the list closed');
  // Inside a word "/" lists nothing; at a line's start the skills come after the commands.
  await set(app, 'src/rel');
  assert.equal(await app.evaluate("!document.querySelector('#cpop-chat')"), true);
  await set(app, '/');
  await app.until("[...document.querySelectorAll('#cpop-chat .cpop-it')].some((r) => r.textContent.includes('/review'))", 'skills under the commands');
  assert.ok((await app.evaluate("return [...document.querySelectorAll('#cpop-chat .cpop-h')].map((h) => h.textContent)")).includes('Commands'));
  await app.key('Escape', 'Escape', 27);
  // The composer has no Skills button (T-0329); its skills-open action still puts a "/" at the caret and lists the skills only.
  await set(app, '');
  assert.equal(await app.evaluate("!document.querySelector('#chat-skills, .composer [data-action=\"skills-open\"]')"), true);
  await app.evaluate("const b = document.createElement('button'); b.type = 'button'; b.id = 'e2e-skills'; b.dataset.action = 'skills-open'; document.querySelector('#chat-form').append(b); return 1;");
  await app.click('#e2e-skills');
  await app.until("document.querySelector('#cpop-chat')?.dataset.kind === 'skills'", 'the list from the action');
  await app.evaluate("document.querySelector('#e2e-skills').remove(); return 1;");
  assert.equal(await app.evaluate("document.querySelector('#chat-input').value"), '/');
  await app.evaluate("const i = document.querySelector('#chat-input'); i.value = '/rev'; i.setSelectionRange(4, 4); i.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  await app.until("document.querySelectorAll('#cpop-chat .cpop-it').length === 1", 'the button list narrowed');
  await app.key('Enter', 'Enter', 13);
  await app.until("document.querySelectorAll('#chat-preset .skchip').length === 3", 'the third chip');
  assert.deepEqual(await chips(app), ['/release-notes', '/e2e-flow', '/review']);
  await app.key('Escape', 'Escape', 27);
  // × takes one off.
  await app.click('#chat-preset [data-action="preset-x"][data-k="skill"][data-v="e2e-flow"]');
  await app.until("document.querySelectorAll('#chat-preset .skchip').length === 2", 'a chip removed');
  // Sent: the chips go with the message; the Dispatcher adds e2e-flow itself, which shows dashed.
  await set(app, '@fake task demo skills=e2e-flow Write the notes\n@@fake echo Use these skills\n@@fake result Done.');
  await app.evaluate("document.querySelector('#chat-form').requestSubmit(); return 1;");
  await app.until("return (await window.ide.call('state')).tasks.some((t) => t.title === 'Write the notes')", 'the task made');
  const s = await app.state();
  const task = s.tasks.find((x) => x.title === 'Write the notes');
  assert.deepEqual(task.skills, ['release-notes', 'review', 'e2e-flow']);
  assert.deepEqual(task.skillsSuggested, ['e2e-flow']);
  assert.deepEqual(s.chat.find((c) => c.kind === 'user' && c.text.startsWith('@fake task demo')).preset.skills, ['release-notes', 'review']);
  assert.equal(await app.evaluate("document.querySelector('#chat-preset').hidden"), true);
  await app.until("document.querySelector('#chat-thread .sent-chips')?.querySelectorAll('.skchip').length === 2", 'the chips over the sent message');
  // The task's row shows the skills; the Dispatcher's own is dashed. A request with one task is that row, done too: no
  // header folds it (T-0695).
  await app.until("return (await window.ide.call('state')).tasks.some((t) => t.title === 'Write the notes' && t.status === 'done')", 'the task done');
  await app.until("document.querySelector('#chat-thread .hand.one .hrow .pill')?.textContent === 'Finished'", 'the finished task in its card');
  assert.equal(await app.evaluate("document.querySelectorAll('#chat-thread .hand-h').length"), 0);
  await app.until("document.querySelectorAll('#chat-thread .hrow .sktag').length === 3", 'the tags on the hand-out row');
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#chat-thread .hrow .sktag')].map((x) => x.textContent + (x.classList.contains('sug') ? ' (sug)' : ''))"), ['/release-notes', '/review', '/e2e-flow (sug)']);
  // The Worker is told to use them, with the user's own skill's SKILL.md.
  const wid = (await app.state()).tasks.find((x) => x.title === 'Write the notes').workerId;
  const told = (await app.evaluate(`return (await window.ide.call('worker:log', ${JSON.stringify(wid)})).items.map((x) => x.text).join('\\n')`));
  assert.ok(told.includes('Use these skills for this task: /release-notes, /review, /e2e-flow.'), told.slice(0, 3000));
  assert.ok(told.includes(path.join(config, 'skills', 'review', 'SKILL.md')), told.slice(0, 2000));
});

flow('the closest skill for a "/word" is first and chosen, over all sources, and Enter or Tab takes it (T-0773)', { repos: ['demo'], env: { CLAUDE_CONFIG_DIR: config } }, async (app) => {
  await repoSkills(app);
  skill(path.join((await app.state()).repos[0].path, '.claude', 'skills'), 'checks', 'Run before a review');
  await set(app, '/rev');
  await app.until("document.querySelectorAll('#cpop-chat .cpop-it').length === 2", 'the skills for /rev');
  assert.deepEqual(await rows(app), ['*/review', '/checks']);
  // Another letter chooses the closest again after the arrows chose another.
  await app.key('ArrowDown', 'ArrowDown', 40);
  assert.deepEqual(await rows(app), ['/review', '*/checks']);
  await set(app, '/revi');
  assert.deepEqual(await rows(app), ['*/review', '/checks']);
  await app.key('Enter', 'Enter', 13);
  await app.until("document.querySelectorAll('#chat-preset .skchip').length === 1", 'the closest skill picked');
  assert.deepEqual(await chips(app), ['/review']);
  await app.key('Escape', 'Escape', 27);
  // Letters of a name in order; Tab takes it.
  await set(app, '/rlnt');
  await app.until("document.querySelector('#cpop-chat')?.dataset.kind === 'slash'", 'the "/" list for /rlnt');
  assert.deepEqual(await rows(app), ['*/release-notes']);
  await app.key('Tab', 'Tab', 9);
  await app.until("document.querySelectorAll('#chat-preset .skchip').length === 2", 'the skill Tab took');
  assert.deepEqual(await chips(app), ['/review', '/release-notes']);
});

const lastSent = (app) => app.evaluate("return (await window.ide.call('state')).chat.filter((c) => c.kind === 'user').at(-1)");
const sentIs = (text) => `return (await window.ide.call('state')).chat.some((c) => c.kind === 'user' && c.text === ${JSON.stringify(text)})`;
const heard = (text) => `return (await window.ide.call('state')).chat.some((c) => c.kind === 'dispatcher' && c.text.includes(${JSON.stringify(text)}))`;

flow('the app\'s own commands run from the "/" list or typed, with what the user adds, and a skill of the same name stays a skill (T-0877)', { repos: ['demo'], env: { CLAUDE_CONFIG_DIR: config } }, async (app) => {
  await repoSkills(app);
  skill(path.join((await app.state()).repos[0].path, '.claude', 'skills'), 'memory-tidy', 'Mine');
  // Each is in the list and Enter on it sends it at once, with nothing left in the composer.
  for (const name of ['status', 'memory-compact']) {
    await set(app, `/${name}`);
    await app.until(`document.querySelector('#cpop-chat .cpop-it.on')?.textContent.includes('/${name}')`, `/${name} chosen`);
    await app.key('Enter', 'Enter', 13);
    await app.until(sentIs(`/${name}`), `/${name} sent`);
    await app.until("document.querySelector('#chat-input').value === ''", 'the composer empty again');
  }
  // What else the composer holds goes after the name; the Dispatcher hears the instructions and those words.
  await set(app, 'only the ui rules\n@fake echo IDE command\n@fake echo only the ui rules\n/memory-tidy');
  await app.until("document.querySelectorAll('#cpop-chat .cpop-it').length === 2", 'the command and the skill of its name');
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#cpop-chat .cpop-l .cpop-h')].map((h) => h.textContent)"), ['Commands', 'Skills · demo']);
  assert.deepEqual(await rows(app), ['*Tidy memory', '/memory-tidy']);
  await app.key('Enter', 'Enter', 13);
  await app.until(heard('[IDE command /memory-tidy]'), 'the instructions heard');
  await app.until(heard('only the ui rules'), 'what the user added heard');
  const sent = await lastSent(app);
  assert.ok(sent.text.startsWith('/memory-tidy only the ui rules\n'), sent.text);
  assert.ok(!sent.text.includes('[IDE command'), 'the chat shows the message as sent');
  assert.equal(sent.preset, undefined);
  // The skill's own row makes a chip, and the message with it runs no command.
  await set(app, '/memory-tidy');
  await app.until("document.querySelectorAll('#cpop-chat .cpop-it').length === 2", 'both again');
  await app.key('ArrowDown', 'ArrowDown', 40);
  await app.key('Enter', 'Enter', 13);
  await app.until("document.querySelectorAll('#chat-preset .skchip').length === 1", 'the skill as a chip');
  assert.deepEqual(await chips(app), ['/memory-tidy']);
  await app.key('Escape', 'Escape', 27);
  await set(app, 'with my own skill\n@fake echo IDE command');
  await app.evaluate("document.querySelector('#chat-form').requestSubmit(); return 1;");
  await app.until(heard('(none)'), 'no instructions with the skill');
  assert.deepEqual((await lastSent(app)).preset.skills, ['memory-tidy']);
  // Typed with words after it, no list is open and Enter sends it.
  await set(app, '/status only demo');
  await app.until("!document.querySelector('#cpop-chat')", 'no list after a space');
  await app.key('Enter', 'Enter', 13);
  await app.until(sentIs('/status only demo'), 'the typed command sent');
});

flow('a repository\'s default skills are switched on in its panel and go with every task on it', { repos: ['demo'], env: { CLAUDE_CONFIG_DIR: config } }, async (app) => {
  await repoSkills(app);
  await app.click('button[data-v="repo"]');
  await app.click('#repo-main [data-action="repo-select"]');
  await app.until("document.querySelectorAll('#repo-ins [data-change=\"repo-skill\"]').length === 2", 'a switch per repository skill');
  // Only the repository's own skills, not the user's.
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#repo-ins .sk-row b')].map((b) => b.textContent)"), ['/e2e-flow', '/release-notes']);
  await app.click('#repo-ins [data-change="repo-skill"][data-v="e2e-flow"]');
  await app.until("return (await window.ide.call('state')).repos[0].skills?.[0] === 'e2e-flow'", 'the default saved');
  await app.until("document.querySelector('#repo-ins [data-v=\"e2e-flow\"]').checked", 'the switch on after the redraw');
  assert.equal(await app.evaluate("const el = document.querySelector('#repo-ins'); return el.scrollWidth <= el.clientWidth + 1"), true);
  // A task on the repository carries it, as the user's (not dashed).
  await app.say('@fake task demo Check the build\n@@fake result Done.');
  await app.until("return (await window.ide.call('state')).tasks.some((t) => t.title === 'Check the build')", 'the task made');
  const task = (await app.state()).tasks.find((x) => x.title === 'Check the build');
  assert.deepEqual(task.skills, ['e2e-flow']);
  assert.equal(task.skillsSuggested, undefined);
  // Switched off, the next task has none.
  await app.click('#repo-ins [data-change="repo-skill"][data-v="e2e-flow"]');
  await app.until("return !(await window.ide.call('state')).repos[0].skills", 'the default off');
});
