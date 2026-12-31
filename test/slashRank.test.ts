import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chosenRow } from '../src/shared/quickInput';
import { filterSkills, type SkillInfo } from '../src/shared/skills';
import { BUILTIN_COMMANDS, slashItems } from '../src/shared/slash';
import { closeness } from '../src/shared/slashRank';

const sk = (name: string, repo: string | null, description = ''): SkillInfo => ({ name, description, path: `/${repo}/${name}`, ...(repo ? { source: 'repo', repo } : { source: 'personal' }) });
const repos = ['app', 'api'];
const list = (skills: SkillInfo[], q: string) => slashItems(q, filterSkills(skills, q, repos)).map((x) => (typeof x === 'string' ? x : `${x.repo ?? 'me'}/${x.name}`));

test('slashRank: the name, its start, a word in it, any part, its letters in order, then the description', () => {
  const at = (name: string, q: string, d = '') => closeness(name, d, q);
  assert.deepEqual([at('notes', 'Notes'), at('notes-old', 'notes'), at('release_notes', 'notes'), at('keynotes', 'notes'), at('release-notes', 'rlnt'), at('deploy', 'notes', 'Ship the Notes')], [0, 1, 2, 3, 4, 5]);
  assert.equal(at('prerelease.release', 'rel'), 2, 'a word later in the name counts too');
  assert.equal(at('release-notes', 'tnlr', 'Draft them'), null);
});

test('slashRank: the closest is first over all groups, and each group comes once', () => {
  const skills = [sk('checks', 'app', 'Run before a review'), sk('pre-review', 'app'), sk('deploy', 'api'), sk('review', null), sk('review-all', null)];
  assert.deepEqual(list(skills, 'review'), ['me/review', 'me/review-all', 'app/pre-review', 'app/checks']);
});

test('slashRank: ties keep the order of the bare list, commands before skills', () => {
  const skills = [sk('commit', 'api'), sk('compare', 'app'), sk('common', 'app')];
  assert.deepEqual(list(skills, ''), [...BUILTIN_COMMANDS, 'app/compare', 'app/common', 'api/commit']);
  assert.deepEqual(list(skills, 'com'), ['compact', 'app/compare', 'app/common', 'api/commit']);
});

test('slashRank: a command matches by the start of its name only, and an exact skill goes before it', () => {
  assert.deepEqual(list([sk('cpt', 'app')], 'cpt'), ['app/cpt']);
  assert.deepEqual(list([], 'pact'), []);
  assert.deepEqual(list([sk('co', 'app')], 'co'), ['app/co', 'compact']);
});

test('slashRank: rows that come in leave the choice of the arrows, and else choose the first', () => {
  const p = { before: ['a', 'b'], at: 1, now: ['best', 'a', 'b'], first: 0 };
  assert.equal(chosenRow({ ...p, stay: 'moved', moved: true }), 2);
  assert.equal(chosenRow({ ...p, stay: 'moved', moved: false }), 0);
  assert.equal(chosenRow({ ...p, stay: false, moved: true }), 0, 'another letter typed');
  assert.equal(chosenRow({ ...p, stay: true, moved: false }), 2);
  assert.equal(chosenRow({ ...p, stay: 'moved', moved: false, first: -1 }), -1);
});
