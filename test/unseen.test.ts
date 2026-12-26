import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seenUpTo, unseenCount } from '../src/shared/unseen';

const at = (...min: number[]) => min.map((m) => ({ ts: new Date(Date.UTC(2026, 11, 26, 9, m)).toISOString() }));

test('unseen: counts the results that came after the one seen last', () => {
  const [a, b, c] = at(1, 2, 3);
  assert.equal(unseenCount([a, b, c], a.ts), 2);
  assert.equal(unseenCount([a, b, c], c.ts), 0);
});

test('unseen: without a mark none is new, and an empty mark counts all', () => {
  assert.equal(unseenCount(at(1, 2), null), 0);
  assert.equal(unseenCount(at(1, 2), ''), 2);
});

test('unseen: seeing the inbox marks its newest result, whatever the order', () => {
  const [a, b] = at(1, 5);
  assert.equal(seenUpTo([b, a], null), b.ts);
  assert.equal(seenUpTo([], null), '');
});

test('unseen: clearing the results does not take the mark back', () => {
  const [a, b] = at(1, 5);
  assert.equal(seenUpTo([a], b.ts), b.ts);
  assert.equal(unseenCount([a], seenUpTo([], b.ts)), 0);
});
