// End-to-end flows: "Save as a skill?" for a kind of work the user asked for several times (T-0875): the card, its draft and
// the save. Each flow starts the built app on its own empty profile with fake agents. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { flow } from './harness.mjs';

/** The user's own skills go here: under fake agents the app uses only the folder CLAUDE_CONFIG_DIR names. */
const config = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-e2e-claude-'));
const offer = (over = {}) => ({
  name: 'release-notes', desc: 'Writes the release notes for customers', msgs: ['a', 'b', 'c', 'd'],
  md: '---\nname: release-notes\ndescription: "Writes release notes."\n---\n\n# Steps\n\n1. Read the merged work.\n',
  asks: ['Write release notes for the shop', 'Turn the merged work into release notes', 'Release notes for billing, in plain words', 'Draft the release notes for customers'].map((text, i) => ({ at: `2026-11-2${i}T09:00:00.000Z`, text })), ...over,
});
const give = (app, o) => app.evaluate(`await window.ide.call('e2e:skillOffer', ${JSON.stringify(o)}); return 1;`);
const type = (app, id, v) => app.evaluate(`const i = document.getElementById(${JSON.stringify(id)}); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
const overflow = (app, sel) => app.evaluate(`const e = document.querySelector(${JSON.stringify(sel)}); return [e, ...e.querySelectorAll('.pp-bd, .sks-top, .btns')].some((x) => x.scrollWidth > x.clientWidth + 1);`);

flow('the card shows the requests, and its draft is edited and saved as a new skill of the user (T-0875)', { repos: ['demo'], env: { CLAUDE_CONFIG_DIR: config } }, async (app) => {
  await give(app, offer());
  await app.until("!!document.querySelector('.dec.sks')", 'the card');
  assert.deepEqual(await app.evaluate("const c = document.querySelector('.dec.sks'); return [c.querySelector('.src').textContent.trim(), c.querySelector('.q').textContent, c.querySelectorAll('.sks-asks li').length, c.querySelector('.sks-asks').open]"), ['4 similar requests', '/release-notes', 4, false]);
  await app.click('.sks-asks summary');
  await app.until("document.querySelector('.sks-asks').open", 'the requests unfolded');

  await app.click('[data-action="sks-draft"]');
  await app.until("!!document.querySelector('.sks-dlg #sks-md')", 'the draft');
  assert.equal(fs.existsSync(path.join(config, 'skills')), false, 'nothing is written before the save');
  assert.equal(await overflow(app, '.sks-dlg'), false);
  await app.size(900);
  assert.equal(await overflow(app, '.sks-dlg'), false);

  // A repository takes the place of the own skills, with a PR; back again it is a file.
  await app.click('[data-action="sks-where"]');
  await app.click('.menu.pop .menu-item[data-v="demo"]');
  await app.until("document.querySelector('.sks-dlg .skp').textContent === 'demo/.claude/skills/release-notes/SKILL.md' && document.querySelector('[data-action=\"sks-save\"]').textContent.trim() === 'Open PR'", 'the repository chosen');
  await app.click('[data-action="sks-where"]');
  await app.click('.menu.pop .menu-item[data-v=""]');
  await type(app, 'sks-name', 'Weekly Notes');
  await type(app, 'sks-md', offer().md.replace('merged work', 'closed issues'));
  await app.until("document.querySelector('.sks-dlg .skp').textContent === '~/.claude/skills/weekly-notes/SKILL.md'", 'the new path');
  await app.click('[data-action="sks-save"]');
  await app.until("document.querySelector('#dlg').hidden && !document.querySelector('.dec.sks')", 'the draft saved and the card gone');
  const text = fs.readFileSync(path.join(config, 'skills', 'weekly-notes', 'SKILL.md'), 'utf8');
  assert.match(text, /^---\nname: weekly-notes\n/);
  assert.match(text, /closed issues/);

  // The same name again is refused, with the file and the draft as they were.
  await give(app, offer({ name: 'weekly-notes' }));
  await app.until("!!document.querySelector('.dec.sks')", 'the second card');
  await app.click('[data-action="sks-draft"]');
  await app.click('[data-action="sks-save"]');
  await app.until("[...document.querySelectorAll('.toast')].some((x) => x.textContent.includes('already a skill named weekly-notes'))", 'why it was not saved');
  assert.equal(await app.evaluate("!!document.querySelector('.sks-dlg #sks-md') && !document.querySelector('#sks-md').disabled"), true);
  assert.equal(fs.readFileSync(path.join(config, 'skills', 'weekly-notes', 'SKILL.md'), 'utf8'), text);
  await app.click('.sks-dlg footer [data-action="sks-close"]');
  await app.click('[data-action="sks-no"]');
  await app.until("!document.querySelector('.dec.sks')", 'no said');
});

flow('a skill there already is named without a draft, and a repository gets the skill from a Worker (T-0875)', { repos: ['demo'], env: { CLAUDE_CONFIG_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'oma-e2e-claude-')) }, settings: { theme: 'light' } }, async (app) => {
  await give(app, offer({ use: true, md: '' }));
  await app.until("document.querySelector('.dec.sks .q')?.textContent === 'You can use /release-notes'", 'the skill to use');
  assert.equal(await app.evaluate("!!document.querySelector('.dec.sks .btns')"), false);
  await app.click('.dec.sks [data-action="sks-no"]');
  await app.until("!document.querySelector('.dec.sks')", 'the card closed');

  await give(app, offer());
  await app.until("!!document.querySelector('[data-action=\"sks-draft\"]')", 'the card with a draft');
  await app.click('[data-action="sks-draft"]');
  await app.click('[data-action="sks-where"]');
  await app.click('.menu.pop .menu-item[data-v="demo"]');
  await app.click('[data-action="sks-save"]');
  await app.until("document.querySelector('#dlg').hidden && !document.querySelector('.dec.sks')", 'handed to a Worker');
  const task = (await app.state()).tasks.find((x) => x.prompt.includes('.claude/skills/release-notes/SKILL.md'));
  assert.equal(task?.repo, 'demo');
  assert.ok(task.prompt.includes('1. Read the merged work.'));
});
