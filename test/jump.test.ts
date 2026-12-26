import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterDraw, afterScroll, badge } from '../src/shared/jump';

test('jump: new items while scrolled up add up', () => {
  const one = afterDraw({ who: 'chat', n: 0 }, 'chat', 1, false);
  assert.deepEqual(one, { who: 'chat', n: 1 });
  assert.deepEqual(afterDraw(one, 'chat', 2, false), { who: 'chat', n: 3 });
});

test('jump: scrolled up with nothing new shows nothing', () => {
  assert.deepEqual(afterDraw({ who: 'chat', n: 0 }, 'chat', 0, false), { who: 'chat', n: 0 });
  assert.deepEqual(afterDraw({ who: 'chat', n: 0 }, 'chat', -3, false), { who: 'chat', n: 0 });
});

test('jump: a thread that follows its end has nothing unread', () => {
  assert.deepEqual(afterDraw({ who: 'chat', n: 4 }, 'chat', 2, true), { who: 'chat', n: 0 });
});

test('jump: another conversation in the same thread starts from nothing', () => {
  assert.deepEqual(afterDraw({ who: 'W-01', n: 4 }, 'W-02', 2, false), { who: 'W-02', n: 0 });
  assert.deepEqual(afterDraw(undefined, 'W-02', 2, false), { who: 'W-02', n: 0 });
});

test('jump: scrolling back to the end clears the count, scrolling elsewhere keeps it', () => {
  const u = { who: 'chat', n: 3 };
  assert.deepEqual(afterScroll(u, true), { who: 'chat', n: 0 });
  assert.equal(afterScroll(u, false), u);
});

test('jump: the badge caps at 99+', () => {
  assert.equal(badge(7), '7');
  assert.equal(badge(99), '99');
  assert.equal(badge(100), '99+');
});
