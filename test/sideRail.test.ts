import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDLE_SHOWN, REACH, SIDE_GLYPH, SIDE_RAIL, idleShown, idleWorkers, railBadge, sectionAt, secShown } from '../src/shared/sideRail';

test('side rail: eight sections in four groups, bots first, then decisions, and the history last', () => {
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

test('side rail: an empty section is not shown, except the bots and a heading with a control of its own', () => {
  for (const sec of SIDE_RAIL.flat()) assert.equal(secShown(sec, 1), true, sec);
  for (const sec of SIDE_RAIL.flat()) assert.equal(secShown(sec, 0), sec === 'bots', sec);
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

test('side rail: idle Workers on no other row are listed, the one active last first', () => {
  const w = (id: string, status: string, at: string) => ({ id, status, lastActiveAt: at });
  const ws = [w('W-1', 'idle', '2026-12-17T08:00:00Z'), w('W-2', 'running', '2026-12-17T09:00:00Z'), w('W-3', 'idle', '2026-12-17T10:00:00Z'),
    w('W-4', 'archived', '2026-12-17T11:00:00Z'), w('W-5', 'error', '2026-12-17T12:00:00Z'), w('W-6', 'idle', '2026-12-17T13:00:00Z')];
  assert.deepEqual(idleWorkers(ws, new Set()).map((x) => x.id), ['W-6', 'W-3', 'W-1']);
  // One with a PR in review, a queued task or a running task is listed there instead.
  assert.deepEqual(idleWorkers(ws, new Set(['W-6'])).map((x) => x.id), ['W-3', 'W-1']);
  assert.deepEqual(idleWorkers([], new Set()), []);
  assert.equal(IDLE_SHOWN, 5);
});

test('side rail: idle Workers active at the same time keep their id order', () => {
  const at = '2026-12-17T08:00:00Z';
  assert.deepEqual(idleWorkers([{ id: 'W-2', status: 'idle', lastActiveAt: at }, { id: 'W-1', status: 'idle', lastActiveAt: at }], new Set()).map((x) => x.id), ['W-1', 'W-2']);
});

test('side rail: the first idle Workers are drawn, and a selected one further down after them', () => {
  const idle = ['W-1', 'W-2', 'W-3', 'W-4', 'W-5', 'W-6', 'W-7'].map((id) => ({ id }));
  assert.deepEqual(idleShown(idle, null).map((x) => x.id), ['W-1', 'W-2', 'W-3', 'W-4', 'W-5']);
  assert.deepEqual(idleShown(idle, 'W-2').map((x) => x.id), ['W-1', 'W-2', 'W-3', 'W-4', 'W-5']);
  assert.deepEqual(idleShown(idle, 'W-7').map((x) => x.id), ['W-1', 'W-2', 'W-3', 'W-4', 'W-5', 'W-7']);
  assert.deepEqual(idleShown(idle, 'W-9').map((x) => x.id), ['W-1', 'W-2', 'W-3', 'W-4', 'W-5']);
});
