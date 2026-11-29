// End-to-end flows for the Memory view. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import { flow } from './harness.mjs';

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
  // A picked lesson edited in the file meanwhile: the request fails, nothing else goes in, and the dialog stays.
  await app.evaluate(`return window.ide.call('memory:write', 'repos/app.md', ${JSON.stringify(notes.replace('Run `npm ci`', 'Run `npm install`'))}).then(() => 1);`);
  await app.click('[data-action="skill-go"]');
  await app.until("[...document.querySelectorAll('.toast')].some((x) => x.textContent.includes('A picked lesson changed'))", 'the error');
  assert.equal(await app.evaluate("document.activeElement.dataset.action"), 'skill-go');
  await app.evaluate("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return 1;");
  await app.until("document.getElementById('dlg').hidden", 'closed with Esc');
  assert.equal(await app.evaluate("return (await window.ide.call('state')).tasks.filter((x) => x.title.startsWith('Add lessons')).length;"), 1);
});
