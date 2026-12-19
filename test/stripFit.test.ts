import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ringFold, stripLevel, UNFOLD_ROOM } from '../src/shared/stripFit';

test('stripFit: a row that fits folds nothing', () => {
  assert.equal(stripLevel(0, [-40, -60, -80, -120]), 0);
});

test('stripFit: a short row folds the first step that fits, in order', () => {
  assert.equal(stripLevel(0, [10, -5, -30, -90]), 1);
  assert.equal(stripLevel(0, [60, 20, -2, -70]), 2);
  assert.equal(stripLevel(0, [120, 80, 40, -10, -200]), 3);
  assert.equal(stripLevel(0, [160, 120, 80, 20, -180]), 4);
});

test('stripFit: a fraction of a pixel past the end still fits', () => {
  assert.equal(stripLevel(0, [0.4, -20, -40, -60]), 0);
});

test('stripFit: with no step fitting the last one stays', () => {
  assert.equal(stripLevel(0, [200, 150, 100, 60, 10]), 4);
});

test('stripFit: a folded step unfolds only with room to spare', () => {
  assert.equal(stripLevel(2, [30, -10, -40, -90]), 2);
  assert.equal(stripLevel(2, [30, -UNFOLD_ROOM, -40, -90]), 1);
  assert.equal(stripLevel(1, [-(UNFOLD_ROOM - 1), -40, -60, -90]), 1);
  assert.equal(stripLevel(1, [-UNFOLD_ROOM - 1, -40, -60, -90]), 0);
});

test('stripFit: a step that no longer fits folds further at once', () => {
  assert.equal(stripLevel(1, [40, 3, -30, -90]), 2);
});

test('stripFit: folded rings keep the first two and count the rest with those switched off', () => {
  assert.deepEqual(ringFold(4, 1, true), { rings: 2, count: 3 });
  assert.deepEqual(ringFold(4, 1, false), { rings: 4, count: 1 });
  assert.deepEqual(ringFold(2, 0, true), { rings: 2, count: 0 });
  assert.deepEqual(ringFold(1, 2, true), { rings: 1, count: 2 });
});
