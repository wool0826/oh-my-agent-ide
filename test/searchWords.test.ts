import test from 'node:test';
import assert from 'node:assert/strict';
import { searchWords } from '../src/shared/searchWords';

test('searchWords: words in lower case, cut at spaces and punctuation', () => {
  assert.deepEqual(searchWords('Deploy, on (Thursday): "npm run"'), ['deploy', 'on', 'thursday', 'npm', 'run']);
});

test('searchWords: a single character finds nothing', () => {
  assert.deepEqual(searchWords('a 배포 b'), ['배포']);
  assert.deepEqual(searchWords(' . '), []);
});
