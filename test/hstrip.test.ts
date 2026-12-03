import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrowItem, stepLeft, stripEdges, wheelLeft } from '../src/shared/hstrip';

const row = (left: number) => ({ left, view: 300, full: 1000 });

test('hstrip: a row that fits has no end with more past it', () => {
  assert.deepEqual(stripEdges({ left: 0, view: 300, full: 300 }), { l: false, r: false });
});

test('hstrip: the ends with more past them follow the scroll, a fraction of a pixel counting as reached', () => {
  assert.deepEqual(stripEdges(row(0)), { l: false, r: true });
  assert.deepEqual(stripEdges(row(350)), { l: true, r: true });
  assert.deepEqual(stripEdges(row(699.5)), { l: true, r: false });
});

test('hstrip: an upright wheel turn moves the row, within its ends', () => {
  assert.equal(wheelLeft(row(100), 0, 120), 220);
  assert.equal(wheelLeft(row(100), 0, -300), 0);
  assert.equal(wheelLeft(row(650), 0, 120), 700);
});

test('hstrip: a wheel turn past the row\'s end, on a row that fits, or sideways is left to the page', () => {
  assert.equal(wheelLeft(row(0), 0, -120), null);
  assert.equal(wheelLeft(row(700), 0, 120), null);
  assert.equal(wheelLeft({ left: 0, view: 300, full: 300 }, 0, 120), null);
  assert.equal(wheelLeft(row(100), 40, 10), null);
  assert.equal(wheelLeft(row(100), 0, 0), null);
});

test('hstrip: a ‹ › button moves the row by most of its width, within its ends', () => {
  assert.equal(stepLeft(row(0), 1), 240);
  assert.equal(stepLeft(row(600), 1), 700);
  assert.equal(stepLeft(row(100), -1), 0);
});

test('hstrip: the arrow keys and Home/End pick a neighbour or an end, without wrapping', () => {
  assert.equal(arrowItem(2, 5, 'ArrowRight'), 3);
  assert.equal(arrowItem(2, 5, 'ArrowLeft'), 1);
  assert.equal(arrowItem(4, 5, 'ArrowRight'), null);
  assert.equal(arrowItem(0, 5, 'ArrowLeft'), null);
  assert.equal(arrowItem(3, 5, 'Home'), 0);
  assert.equal(arrowItem(1, 5, 'End'), 4);
  assert.equal(arrowItem(0, 5, 'Home'), null);
  assert.equal(arrowItem(1, 5, 'Enter'), null);
});
