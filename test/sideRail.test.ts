import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REACH, SIDE_GLYPH, SIDE_RAIL, railBadge, railOpensView, sectionAt, secShown } from '../src/shared/sideRail';

test('side rail: eight sections in four groups, bots first, then decisions, and Today with the archive last', () => {
  assert.deepEqual(SIDE_RAIL, [['bots'], ['dec'], ['run', 'pr', 'queue', 'err'], ['done', 'arch']]);
  assert.equal(new Set(SIDE_RAIL.flat()).size, 8);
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

test('side rail: the marked section is the last one whose top reached the panel top', () => {
  const tops = [{ sec: 'dec' as const, top: 0 }, { sec: 'run' as const, top: 120 }, { sec: 'pr' as const, top: 400 }, { sec: 'done' as const, top: 700 }];
  assert.equal(sectionAt(tops, 0, false), 'dec');
  assert.equal(sectionAt(tops, 120 - REACH, false), 'run');
  assert.equal(sectionAt(tops, 120 - REACH - 1, false), 'dec');
  assert.equal(sectionAt(tops, 450, false), 'pr');
});

test('side rail: scrolled to the end, the last section is marked even when it never reaches the top', () => {
  const tops = [{ sec: 'dec' as const, top: 0 }, { sec: 'err' as const, top: 300 }, { sec: 'arch' as const, top: 560 }];
  assert.equal(sectionAt(tops, 320, true), 'arch');
  assert.equal(sectionAt([], 0, false), 'bots');
});

test('side rail: only the Today button opens a view; the others scroll to their section', () => {
  assert.deepEqual(SIDE_RAIL.flat().filter(railOpensView), ['done']);
});
