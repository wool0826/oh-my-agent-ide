import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultSkillName, pickLessons, repoLessons, skillDescription, skillMd, skillName, skillPath, skillPrPrompt, SKILL_DESC_MAX, SKILL_NAME_MAX } from '../src/shared/skillPr';

const notes = [
  '# app repository',
  '',
  '- Run `npm ci` before the e2e suite. _(2026-11-20, source: T-0190 W-02 lesson)_',
  '- Uses pnpm. _(2026-11-21, source: T-0191 W-03 decision:1a2b3c4d)_',
  '- Windows CI needs `shell: bash` for scripts _(2026-11-29, source: T-0196 W-02 lesson)_',
  '- Hand-written note',
].join('\n');

test('skillPr: only saved lesson lines are lessons, with their line, date and source', () => {
  assert.deepEqual(repoLessons(notes), [
    { line: 3, text: 'Run `npm ci` before the e2e suite.', date: '2026-11-20', source: 'T-0190 W-02 lesson' },
    { line: 5, text: 'Windows CI needs `shell: bash` for scripts', date: '2026-11-29', source: 'T-0196 W-02 lesson' },
  ]);
  assert.deepEqual(repoLessons(notes.replace(/\n/g, '\r\n')).map((l) => l.line), [3, 5]);
  assert.deepEqual(repoLessons(''), []);
});

test('skillPr: a name becomes lower-case words joined by single hyphens', () => {
  assert.equal(skillName('  My Repo__CI Lessons! '), 'my-repo-ci-lessons');
  assert.equal(skillName('Café-Build'), 'cafe-build');
  assert.equal(skillName('--a---b--'), 'a-b');
  assert.equal(skillName('저장소 교훈'), '');
});

test('skillPr: a name is at most 64 characters and never ends in a hyphen', () => {
  const n = skillName(`${'a'.repeat(63)} b`);
  assert.ok(n.length <= SKILL_NAME_MAX);
  assert.ok(!n.endsWith('-'));
  assert.equal(n, 'a'.repeat(63));
});

test('skillPr: the default name comes from the repository', () => {
  assert.equal(defaultSkillName('oh-my-agent-ide'), 'oh-my-agent-ide-lessons');
  assert.equal(defaultSkillName('한글'), 'lessons');
  assert.equal(skillPath('x-y'), '.claude/skills/x-y/SKILL.md');
});

test('skillPr: the description says when to use the skill and names the lessons', () => {
  const d = skillDescription('app', repoLessons(notes));
  assert.match(d, /^Lessons from past tasks in the app repository/);
  assert.match(d, /Use when working in app before you build, test, run CI or change tooling/);
  assert.match(d, /Run `npm ci` before the e2e suite; Windows CI needs/);
  assert.ok(d.endsWith('.'));
  assert.equal(skillDescription('app', []), 'Lessons from past tasks in the app repository that got stuck. Use when working in app before you build, test, run CI or change tooling.');
});

test('skillPr: a long description is cut to the limit', () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ text: `Lesson number ${i} about a long and winding build step` }));
  const d = skillDescription('app', many);
  assert.ok(d.length <= SKILL_DESC_MAX);
  assert.ok(d.endsWith('…'));
  assert.match(d, /^Lessons from past tasks.*Use when/);
});

test('skillPr: SKILL.md has the name and a quoted description in front matter, then the lessons with their tasks', () => {
  const md = skillMd('app-lessons', 'app', repoLessons(notes));
  const lines = md.split('\n');
  assert.equal(lines[0], '---');
  assert.equal(lines[1], 'name: app-lessons');
  assert.ok(lines[2].startsWith('description: "Lessons from past tasks'));
  assert.equal(JSON.parse(lines[2].slice('description: '.length)), skillDescription('app', repoLessons(notes)));
  assert.equal(lines[3], '---');
  assert.ok(md.includes('# app-lessons\n'));
  assert.ok(md.includes('- Run `npm ci` before the e2e suite. _(T-0190, 2026-11-20)_\n'));
  assert.ok(md.includes('- Windows CI needs `shell: bash` for scripts _(T-0196, 2026-11-29)_\n'));
  assert.ok(!md.includes('pnpm'));
});

test('skillPr: a description with quotes stays one valid YAML line', () => {
  const md = skillMd('x', 'app', [{ line: 1, text: 'Quote "this": then\tthat', date: '2026-11-29', source: 'lesson' }]);
  const desc = md.split('\n')[2];
  assert.ok(desc.startsWith('description: "'));
  assert.match(JSON.parse(desc.slice(13)), /Quote "this": then that\.$/);
  assert.ok(md.includes('- Quote "this": then that _(2026-11-29)_'));
});

test('skillPr: the Worker is told the path, the name rule, the CLAUDE.md split and to merge into an existing skill', () => {
  const md = skillMd('app-lessons', 'app', repoLessons(notes));
  const p = skillPrPrompt('app', 'app-lessons', md);
  assert.match(p, /Open a PR in the app repository that adds the skill below as `\.claude\/skills\/app-lessons\/SKILL\.md`/);
  assert.match(p, /Keep `name: app-lessons` equal to its directory name/);
  assert.match(p, /always-on rule: leave it out of the skill and list it in the PR body as one for CLAUDE\.md/);
  assert.match(p, /already exists, add only the lessons it does not have yet/);
  assert.ok(p.endsWith(md));
});

test('skillPr: picked lessons are matched by text, once each, and a changed one is not there', () => {
  const all = repoLessons(notes);
  assert.deepEqual(pickLessons(all, ['Windows CI needs `shell: bash` for scripts', 'Run `npm ci` before the e2e suite.', 'Run `npm ci` before the e2e suite.']).map((l) => l.line), [3, 5]);
  assert.deepEqual(pickLessons(all, ['Run npm ci first']), []);
});

test('skillPr: a cut description never ends in half of an emoji', () => {
  for (let pad = 0; pad < 4; pad++) {
    const d = skillDescription('app', [{ text: `${'x'.repeat(pad)}${'🚀'.repeat(600)}` }]);
    assert.ok(d.length <= SKILL_DESC_MAX);
    assert.ok(!/[\uD800-\uDBFF]…$/.test(d), `pad ${pad}`);
  }
});
