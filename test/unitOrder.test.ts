import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error -- a plain script of the test runner, no types
import { longestFirst } from './order.mjs';

test('unit test order: the files that took longest start first, a new one before them', () => {
  const files = ['a.test.mjs', 'b.test.mjs', 'c.test.mjs', 'new.test.mjs'];
  assert.deepEqual(longestFirst(files, '{"a.test.mjs":100,"b.test.mjs":9000,"c.test.mjs":100,"gone.test.mjs":5}'), ['new.test.mjs', 'b.test.mjs', 'a.test.mjs', 'c.test.mjs']);
});

test('unit test order: every file still runs without a record or with a broken one', () => {
  for (const text of ['', '{', 'null', '[]', '{"b":"x"}']) assert.deepEqual(longestFirst(['b', 'a'], text), ['a', 'b'], text);
});
