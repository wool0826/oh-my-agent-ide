import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkFrames } from '../src/shared/mascot';

// A 4-cell row of 16×16 frames; anchor at (8, 13).
const m = { frame: { w: 16, h: 16 }, anchor: { x: 8, y: 13 } };
const row = () => new Uint8Array(64 * 16 * 4);
const paint = (b: Uint8Array, cell: number, x0: number, y0: number, x1: number, y1: number) => {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) b[(y * 64 + cell * 16 + x) * 4 + 3] = 255;
};
const codes = (b: Uint8Array, frames: number) => checkFrames(b, 64, 0, m, frames, 'sheet.png', 'idle').map((i) => `${i.code}${i.warn ? '?' : ''}:${i.vars?.n ?? i.vars?.got ?? ''}`);

test('mascotFrames: frames standing on the baseline pass', () => {
  const b = row();
  for (let c = 0; c < 3; c++) paint(b, c, 4, 4, 11, 13);
  assert.deepEqual(codes(b, 3), []);
});

test('mascotFrames: a blank frame stops the import', () => {
  const b = row();
  paint(b, 0, 4, 4, 11, 13);
  assert.deepEqual(codes(b, 2), ['blank:2']);
});

test('mascotFrames: paint past the last frame is a warning', () => {
  const b = row();
  paint(b, 0, 4, 4, 11, 13);
  paint(b, 3, 4, 4, 5, 5);
  assert.deepEqual(codes(b, 1), ['unused?:4']);
});

test('mascotFrames: paint within 2 px of the edge is a warning', () => {
  const b = row();
  paint(b, 0, 0, 4, 11, 13);
  paint(b, 1, 4, 4, 11, 13);
  assert.deepEqual(codes(b, 2), ['edge?:1']);
});

test('mascotFrames: feet off the baseline by more than 2 px are a warning', () => {
  const b = row();
  paint(b, 0, 4, 2, 11, 9);
  assert.deepEqual(codes(b, 1), ['baseline?:9']);
  const c = row();
  paint(c, 0, 4, 4, 11, 11);
  assert.deepEqual(codes(c, 1), [], 'two px above is fine');
});

test('mascotFrames: a row further down the sheet is read at its offset', () => {
  const b = new Uint8Array(64 * 32 * 4);
  for (let y = 20; y <= 29; y++) for (let x = 4; x <= 11; x++) b[(y * 64 + x) * 4 + 3] = 255;
  assert.deepEqual(checkFrames(b, 64, 16, m, 1, 'sheet.png', 'walk'), []);
});

test('mascotFrames: a fall row may be all in the air; dangle and jump touch the ground somewhere in their row', () => {
  const b = row();
  paint(b, 0, 4, 2, 11, 9);
  assert.deepEqual(checkFrames(b, 64, 0, m, 1, 'sheet.png', 'fall'), []);
  assert.deepEqual(checkFrames(b, 64, 0, m, 1, 'sheet.png', 'jump').map((i) => i.code), ['baseline']);
  paint(b, 1, 4, 4, 11, 13);
  assert.deepEqual(checkFrames(b, 64, 0, m, 2, 'sheet.png', 'jump'), []);
});
