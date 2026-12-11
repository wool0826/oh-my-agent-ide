import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPreset, cleanPreset, comparePicks, presetEmpty, presetNote, presetOf } from '../src/shared/preset';

test('preset: a preset carries skills only when some are picked, each once', () => {
  assert.equal(presetOf([]), null);
  assert.equal(presetOf(undefined), null);
  assert.deepEqual(presetOf(['/e2e', 'e2e', 'lint']), { skills: ['e2e', 'lint'] });
  assert.equal(presetEmpty(null), true);
  assert.equal(presetEmpty({}), true);
  assert.equal(presetEmpty({ skills: ['e2e'] }), false);
});

test('preset: one from the window keeps only the skills some folder has, and nothing else', () => {
  assert.deepEqual(cleanPreset({ skills: ['e2e', 'gone', 3], repo: 'app', model: 'm', planFirst: true }, (n) => n === 'e2e'), { skills: ['e2e'] });
  assert.equal(cleanPreset({ skills: ['gone'] }, () => false), null);
  assert.equal(cleanPreset({ repo: 'app', planFirst: true }), null);
  assert.equal(cleanPreset('x'), null);
  assert.equal(cleanPreset(null), null);
});

test('preset: the skills reach the task as the user picks and the Dispatcher hears them', () => {
  assert.deepEqual(applyPreset({ title: 't', picked_skills: ['x'] }, { skills: ['a', 'x'] }), { title: 't', picked_skills: ['x', 'a'] });
  assert.deepEqual(applyPreset({ title: 't' }, null), { title: 't' });
  assert.deepEqual(applyPreset({ title: 't' }, {}), { title: 't' });
  assert.match(presetNote({ skills: ['a'] }), /^\[Skills the user picked: \/a\./);
  assert.equal(presetNote({}), '');
});

test('preset: a comparison takes the preset skills and the earlier picks passed on', () => {
  assert.deepEqual(comparePicks({ skills: ['e2e'] }, ['tdd', 'lint'], ['tdd']), ['e2e', 'tdd']);
  assert.deepEqual(comparePicks(null, ['tdd'], ['tdd']), ['tdd']);
  assert.deepEqual(comparePicks(null, ['lint'], []), []);
  assert.deepEqual(comparePicks(null, undefined, ['tdd']), []);
});
