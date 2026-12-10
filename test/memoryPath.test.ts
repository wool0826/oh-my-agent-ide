import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoryPathOk } from '../src/shared/memoryPath';

test('memory path: markdown files below the memory folder are allowed', () => {
  assert.equal(memoryPathOk('preferences.md'), true);
  assert.equal(memoryPathOk('repos/app.md'), true);
  assert.equal(memoryPathOk('tasks\\T-0001.md'), true);
  assert.equal(memoryPathOk('..notes.md'), true);
});

test('memory path: paths that leave the folder, reach into .git or are not markdown are refused (T-0322)', () => {
  for (const p of ['../memory-x/a.md', 'repos/../../a.md', '/etc/a.md', '\\a.md', 'C:/a.md', 'c:a.md', '.git/hooks/pre-commit', '.GIT/a.md', 'repos/.git/a.md', '.git./hooks/a.md', '.git /a.md', '... /a.md', 'a:b.md', 'notes.txt', '', '  ']) {
    assert.equal(memoryPathOk(p), false, p);
  }
});
