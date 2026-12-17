import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listStep } from '../src/shared/listStep';

test('listStep: down and up go round at the ends', () => {
  assert.equal(listStep(2, 'ArrowDown', 3), 0);
  assert.equal(listStep(0, 'ArrowUp', 3), 2);
  assert.equal(listStep(1, 'ArrowDown', 3), 2);
});

test('listStep: from no row, down takes the first and up the last', () => {
  assert.equal(listStep(-1, 'ArrowDown', 4), 0);
  assert.equal(listStep(-1, 'ArrowUp', 4), 3);
});

test('listStep: Home and End go to the ends of a menu, and are left to the text of a list typed into', () => {
  assert.equal(listStep(2, 'Home', 5), 0);
  assert.equal(listStep(2, 'End', 5), 4);
  assert.equal(listStep(2, 'Home', 5, false), null);
  assert.equal(listStep(2, 'End', 5, false), null);
});

test('listStep: other keys and empty lists do not move', () => {
  assert.equal(listStep(1, 'Enter', 3), null);
  assert.equal(listStep(-1, 'ArrowDown', 0), null);
});
