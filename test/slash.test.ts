import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SkillInfo } from '../src/shared/skills';
import { filterCommands, replaceSlash, slashAt, slashItems } from '../src/shared/slash';

test('slash: slashAt finds a slash only at the start of a line and before any space', () => {
  assert.deepEqual(slashAt('/', 1), { start: 0, query: '' });
  assert.deepEqual(slashAt('/re', 3), { start: 0, query: 're' });
  assert.deepEqual(slashAt('first line\n/de', 14), { start: 11, query: 'de' });
  assert.equal(slashAt('a /re', 5), null);
  assert.equal(slashAt('/re view', 8), null);
  assert.equal(slashAt('/re', 0), null);
  assert.equal(slashAt('/usr/bin', 8), null);
});

test('slash: filterCommands keeps the commands that start with the query', () => {
  assert.deepEqual(filterCommands(''), ['compact', 'new', 'memory-tidy', 'memory-compact', 'status']);
  assert.deepEqual(filterCommands('N'), ['new']);
  assert.deepEqual(filterCommands('compact'), ['compact']);
  assert.deepEqual(filterCommands('mem'), ['memory-tidy', 'memory-compact']);
  assert.deepEqual(filterCommands('xyz'), []);
});

test('slash: a skill with a command\'s name is listed too, under the command', () => {
  const mine: SkillInfo = { name: 'memory-tidy', description: 'Mine', source: 'personal', path: 'x' };
  assert.deepEqual(slashItems('memory-tidy', [mine]), ['memory-tidy', mine]);
});

test('slash: replaceSlash puts the text in place of the slash and its query', () => {
  assert.deepEqual(replaceSlash('/re', { start: 0, query: 're' }, 'Release it'), { value: 'Release it', caret: 10 });
  assert.deepEqual(replaceSlash('a\n/re\nb', { start: 2, query: 're' }, 'X'), { value: 'a\nX\nb', caret: 3 });
  assert.deepEqual(replaceSlash('/compact', { start: 0, query: 'compact' }, ''), { value: '', caret: 0 });
});
