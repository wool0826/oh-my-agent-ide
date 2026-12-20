import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanRepoSkills, cleanSkillName, cleanSkills, dropSkillSlash, filterSkills, findSkill, parseSkillMd, rememberPicks, repoSkillsLine,
  skillGroup, skillSlashAt, skillsNote, skillsTaskLine, taskSkills, toggleSkill, uniqueSkills, userPicks, TASK_SKILLS_MAX, type SkillInfo,
} from '../src/shared/skills';

const sk = (name: string, source: SkillInfo['source'], repo?: string, description = ''): SkillInfo => ({ name, description, source, ...(repo ? { repo } : {}), path: `/${repo ?? 'home'}/${name}/SKILL.md` });
const all = [
  sk('e2e-flow', 'repo', 'app', 'Write an end-to-end flow'),
  sk('release-notes', 'repo', 'app', 'Draft release notes'),
  sk('deploy', 'repo', 'api', 'Ship the API'),
  sk('review', 'personal', undefined, 'Review a change before release'),
  sk('release-notes', 'personal'),
];

test('skills: a name loses its slash and spaces, and what is not a name is empty', () => {
  assert.equal(cleanSkillName(' /release-notes '), 'release-notes');
  assert.equal(cleanSkillName('e2e_flow.v2'), 'e2e_flow.v2');
  assert.equal(cleanSkillName('two words'), '');
  assert.equal(cleanSkillName('-dash'), '');
  assert.equal(cleanSkillName('x'.repeat(65)), '');
  assert.equal(cleanSkillName(42), '');
});

test('skills: SKILL.md front matter gives the name and description, the folder the name when it has none', () => {
  assert.deepEqual(parseSkillMd('---\nname: release-notes\ndescription: "Draft the notes"\n---\n# Body', 'x'), { name: 'release-notes', description: 'Draft the notes' });
  assert.deepEqual(parseSkillMd('﻿---\r\ndescription: Only a description\r\n---\r\n', 'e2e-flow'), { name: 'e2e-flow', description: 'Only a description' });
  assert.deepEqual(parseSkillMd('# No front matter', 'plain'), { name: 'plain', description: '' });
  assert.deepEqual(parseSkillMd('---\nname: bad name\ndescription: >\n---', 'folder'), { name: 'folder', description: '' });
});

test('skills: "/" opens at the start of the text or after a space, never inside a word', () => {
  assert.deepEqual(skillSlashAt('/', 1), { start: 0, query: '' });
  assert.deepEqual(skillSlashAt('fix it /rel', 11), { start: 7, query: 'rel' });
  assert.deepEqual(skillSlashAt('line\n/e2e', 9), { start: 5, query: 'e2e' });
  assert.equal(skillSlashAt('src/rel', 7), null);
  assert.equal(skillSlashAt('a /rel more', 11), null);
  assert.equal(skillSlashAt('a //x', 5), null);
});

test('skills: the "/word" being typed leaves the text and the caret stays where it was', () => {
  assert.deepEqual(dropSkillSlash('fix it /rel now', { start: 7, query: 'rel' }), { value: 'fix it  now', caret: 7 });
});

test('skills: the list keeps repositories in their order, then the personal ones, prefix matches first', () => {
  assert.deepEqual(filterSkills(all, '', ['api', 'app']).map((s) => `${skillGroup(s)}/${s.name}`), ['api/deploy', 'app/e2e-flow', 'app/release-notes', 'personal/review', 'personal/release-notes']);
  assert.deepEqual(filterSkills(all, 'rel', ['app', 'api']).map((s) => `${skillGroup(s)}/${s.name}`), ['app/release-notes', 'personal/release-notes', 'personal/review']);
  assert.deepEqual(filterSkills(all, '/e2e', ['app']).map((s) => s.name), ['e2e-flow']);
  assert.deepEqual(filterSkills(all, 'zzz'), []);
});

test('skills: picking again takes a skill out', () => {
  assert.deepEqual(toggleSkill(['a'], 'b'), ['a', 'b']);
  assert.deepEqual(toggleSkill(['a', 'b'], 'a'), ['b']);
});

test('skills: names are cleaned, each kept once, unknown ones and those past the cap left out', () => {
  assert.deepEqual(uniqueSkills(['/a', 'a', 'b c', 'b', 7]), ['a', 'b']);
  assert.deepEqual(cleanSkills(['a', 'x'], (n) => n === 'a'), ['a']);
  assert.deepEqual(cleanSkills('a'), []);
  assert.equal(uniqueSkills(Array.from({ length: 20 }, (_, i) => `s${i}`)).length, TASK_SKILLS_MAX);
});

test('skills: a task carries the picks, then the repository defaults, then the Dispatcher additions as suggested', () => {
  assert.deepEqual(taskSkills({ picked: ['release-notes'], repoDefaults: ['e2e-flow', 'release-notes'], dispatcher: ['release-notes', 'deploy'] }), { skills: ['release-notes', 'e2e-flow', 'deploy'], suggested: ['deploy'] });
  assert.deepEqual(taskSkills({ dispatcher: ['made-up', 'review'] }, (n) => n !== 'made-up'), { skills: ['review'], suggested: ['review'] });
  assert.deepEqual(taskSkills({}), { skills: [], suggested: [] });
});

test('skills: a skill the user picked earlier stays theirs when the Dispatcher passes it on later', () => {
  assert.deepEqual(userPicks(['a'], ['b', 'c'], ['b']), ['a', 'b']);
  assert.deepEqual(userPicks(undefined, undefined, ['b']), []);
  assert.deepEqual(rememberPicks(['a', 'b'], ['a', 'c']), ['b', 'a', 'c']);
  assert.deepEqual(rememberPicks(['a', 'b', 'c'], ['d'], 2), ['c', 'd']);
});

test('skills: a repository default must be one of its own skills', () => {
  assert.deepEqual(cleanRepoSkills(['e2e-flow', 'review', 'e2e-flow'], all.filter((s) => s.repo === 'app')), ['e2e-flow']);
  assert.deepEqual(cleanRepoSkills(null, []), []);
});

test('skills: a name means the task repository skill first, then the personal one, then any other', () => {
  assert.equal(findSkill(all, 'release-notes', 'app')?.path, '/app/release-notes/SKILL.md');
  assert.equal(findSkill(all, 'release-notes', 'api')?.source, 'personal');
  assert.equal(findSkill(all, 'deploy', 'app')?.repo, 'api');
  assert.equal(findSkill(all, 'none', null), null);
});

test('skills: the agents read the picks, the task line and the repository line', () => {
  assert.equal(skillsNote(['a', 'b']), "[Skills the user picked: /a, /b. Pass them in create_task's skills for the tasks of this message; the app adds them too.]");
  assert.equal(skillsTaskLine([]), '');
  assert.equal(skillsTaskLine([{ name: 'a', where: null }]), 'Use these skills for this task: /a. Load each with the Skill tool by its name and follow it.');
  assert.match(skillsTaskLine([{ name: 'a', where: null }, { name: 'b', where: '/home/b/SKILL.md' }]), /\/a, \/b\..*\(b: \/home\/b\/SKILL\.md\)\.$/);
  assert.match(skillsTaskLine([{ name: 'a', where: null }], 'message'), /^Use these skills for this message: \/a\./);
  assert.equal(repoSkillsLine([]), '');
  assert.equal(repoSkillsLine([{ name: 'a' }, { name: 'b' }], ['b']), ' Skills: a, b (always added).');
});
