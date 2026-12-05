import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayWord, focusAfter, gridStep, keepPick, listStep } from '../src/shared/insPanes';

test('keepPick keeps the selection while it exists', () => {
  assert.equal(keepPick(['a', 'b'], 'b', 'a'), 'b');
  assert.equal(keepPick(['a'], 'b', 'a'), 'a');
  assert.equal(keepPick([], 'b', null), null);
  assert.equal(keepPick(['a'], null, 'new'), 'new');
});

test('listStep: ↑/↓ stop at the ends, Home and End go to them, other keys do nothing', () => {
  assert.equal(listStep(3, 0, 'ArrowDown'), 1);
  assert.equal(listStep(3, 2, 'ArrowDown'), 2);
  assert.equal(listStep(3, 0, 'ArrowUp'), 0);
  assert.equal(listStep(3, -1, 'ArrowDown'), 0);
  assert.equal(listStep(3, 1, 'Home'), 0);
  assert.equal(listStep(3, 1, 'End'), 2);
  assert.equal(listStep(3, 1, 'ArrowLeft'), null);
  assert.equal(listStep(0, 0, 'ArrowDown'), null);
});

test('focusAfter: the next item once one is cleared, the one before it at the end, none when it was the only one', () => {
  assert.equal(focusAfter(['a', 'b', 'c'], 'a'), 'b');
  assert.equal(focusAfter(['a', 'b', 'c'], 'c'), 'b');
  assert.equal(focusAfter(['a'], 'a'), null);
  assert.equal(focusAfter(['a'], 'x'), null);
});

test('dayWord names the days around today in local time', () => {
  const now = new Date(2026, 10, 23, 23, 50);
  assert.equal(dayWord(new Date(2026, 10, 23, 0, 5), now), 'today');
  assert.equal(dayWord(new Date(2026, 10, 24, 0, 5), now), 'tomorrow');
  assert.equal(dayWord(new Date(2026, 10, 22, 9, 0), now), 'yesterday');
  assert.equal(dayWord(new Date(2026, 10, 25, 9, 0), now), 'week');
  assert.equal(dayWord(new Date(2026, 10, 29, 9, 0), now), 'week');
  assert.equal(dayWord(new Date(2026, 10, 30, 9, 0), now), 'date');
  assert.equal(dayWord(new Date(2026, 10, 20, 9, 0), now), 'date');
  // Across a month and a year end.
  assert.equal(dayWord(new Date(2027, 0, 1, 9, 0), new Date(2026, 11, 31, 22, 0)), 'tomorrow');
});

test('insPanes: in a grid, the side arrows step in order and the others go to the nearest item a row away', () => {
  // Two groups: three tiles then one in the first (two rows), two in the second.
  const boxes = [{ left: 0, top: 0 }, { left: 100, top: 0 }, { left: 200, top: 0 }, { left: 0, top: 90 }, { left: 0, top: 220 }, { left: 100, top: 220 }];
  assert.equal(gridStep(boxes, 1, 'ArrowRight'), 2);
  assert.equal(gridStep(boxes, 3, 'ArrowLeft'), 2);
  assert.equal(gridStep(boxes, 5, 'ArrowRight'), 5);
  assert.equal(gridStep(boxes, 0, 'ArrowDown'), 3);
  // No tile under the third one: the row's nearest.
  assert.equal(gridStep(boxes, 2, 'ArrowDown'), 3);
  assert.equal(gridStep(boxes, 3, 'ArrowDown'), 4);
  assert.equal(gridStep(boxes, 5, 'ArrowUp'), 3);
  assert.equal(gridStep(boxes, 1, 'ArrowUp'), 1);
  assert.equal(gridStep(boxes, 4, 'ArrowDown'), 4);
  assert.equal(gridStep(boxes, 2, 'End'), 5);
  assert.equal(gridStep(boxes, -1, 'ArrowDown'), 0);
  assert.equal(gridStep([], 0, 'ArrowDown'), null);
});
