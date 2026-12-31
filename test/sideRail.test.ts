import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SIDE_GLYPH, SIDE_RAIL, railBadge, railOpensView, secShown } from '../src/shared/sideRail';

test('side rail: ten sections in four groups, bots first, then decisions, loops above the running work, and Today with the archive last', () => {
  assert.deepEqual(SIDE_RAIL, [['bots'], ['dec'], ['loop', 'run', 'pr', 'merge', 'queue', 'err'], ['done', 'arch']]);
  assert.equal(new Set(SIDE_RAIL.flat()).size, 10);
  for (const sec of SIDE_RAIL.flat()) assert.ok(SIDE_GLYPH[sec], sec);
});

test('side rail: each button shows the state glyph of its rows', () => {
  assert.equal(SIDE_GLYPH.dec, 'ask');
  assert.equal(SIDE_GLYPH.run, 'run');
  assert.equal(SIDE_GLYPH.queue, 'wait');
  assert.equal(SIDE_GLYPH.err, 'err');
  assert.equal(SIDE_GLYPH.done, 'done');
  assert.equal(SIDE_GLYPH.bots, 'bot');
});

test('side rail: the count is orange for decisions, red for errors, grey otherwise, and absent at zero', () => {
  assert.equal(railBadge('dec', 2), 'ask');
  assert.equal(railBadge('err', 1), 'err');
  assert.equal(railBadge('run', 3), 'plain');
  assert.equal(railBadge('arch', 14), 'plain');
  for (const sec of SIDE_RAIL.flat()) assert.equal(railBadge(sec, 0), null, sec);
});

test('side rail: an empty section is not shown, except the bots, Today and a heading with a control of its own', () => {
  for (const sec of SIDE_RAIL.flat()) assert.equal(secShown(sec, 1), true, sec);
  for (const sec of SIDE_RAIL.flat()) assert.equal(secShown(sec, 0), sec === 'bots' || sec === 'done', sec);
  assert.equal(secShown('pr', 0, true), true);
});

test('side rail: only the Today button opens a view; the others scroll to their section', () => {
  assert.deepEqual(SIDE_RAIL.flat().filter(railOpensView), ['done']);
});
