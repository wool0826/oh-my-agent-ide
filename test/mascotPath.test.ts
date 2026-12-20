import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRAG_PX, RAMP, clampX, dragTo, dropRestMs, fallMs, feetArea, floorAt, floorLine, floorTo, floorWay, fromFrac, homeFloor, isDrag, pauseMs, reach, readFrac, settled, stepsOf, swing, toFrac, walkMs, wander, type Swing } from '../src/shared/mascotPath';

test('mascotPath: home sits under the last section when there is room', () => {
  const panel = { left: 80, right: 300, bottom: 800 };
  assert.deepEqual(homeFloor(panel, 600, 64), { left: 120, right: 260, y: 776 });
  assert.equal(homeFloor(panel, 700, 64), null, 'only 60 px left');
});

test('mascotPath: a stroll pauses 2.5–8 s and goes at least 45% of the way', () => {
  const f = { left: 0, right: 300 };
  const seq = (...v: number[]) => () => v.shift() ?? 0;
  const r = wander(seq(0.5, 0, 0.1), f, 0);
  assert.equal(r.pauseMs, 2500);
  assert.ok(r.to >= 135, `went to ${r.to}`);
  const r2 = wander(() => 0.999, f, 300);
  assert.ok(r2.pauseMs <= 8000 && r2.to <= 165, JSON.stringify(r2));
  assert.equal(clampX(f, 400), 300);
});

test('mascotPath: one stroll in three follows the last after a short 0.6–1.8 s pause', () => {
  const f = { left: 0, right: 300 };
  assert.equal(wander(() => 0, f, 0).pauseMs, 600);
  const seq = (...v: number[]) => () => v.shift() ?? 0;
  assert.ok(wander(seq(0.3, 0.999), f, 0).pauseMs < 1800);
});

test('mascotPath: a stroll from the middle goes either way', () => {
  const f = { left: 0, right: 300 };
  const seq = (...v: number[]) => () => v.shift() ?? 0;
  assert.ok(wander(seq(0.5, 0, 0.05), f, 150).to < 50);
  assert.ok(wander(seq(0.5, 0, 0.95), f, 150).to > 250);
});

test('mascotPath: a first pick too near is moved at least 45% away, never past the edge', () => {
  const f = { left: 0, right: 300 };
  const seq = (...v: number[]) => () => v.shift() ?? 0;
  for (const [x, pick, then] of [[150, 0.5, 0], [150, 0.45, 0.999], [180, 0.6, 0.5], [100, 0.3, 0]]) {
    const to = wander(seq(0.5, 0, pick, then), f, x).to;
    assert.ok(Math.abs(to - x) >= 135 && to >= 0 && to <= 300, `${x} -> ${to}`);
  }
});

test('mascotPath: walk time follows speed and scale', () => {
  assert.equal(walkMs(-140, 28, 0.5), 10000);
});

/* ---------- T-0481, T-0534: the window, its floor, and dragging ---------- */

const BODY = { w: 64, h: 64, ax: 32, ay: 60 };
const ROOM = { left: 0, top: 56, right: 1000, bottom: 800 };
const seqOf = (...v: number[]) => () => v.shift() ?? 0;

test('mascotPath: the feet area keeps the whole box 8 px inside the room', () => {
  const a = feetArea(ROOM, BODY)!;
  assert.deepEqual(a, { left: 40, right: 960, top: 124, bottom: 788 });
  assert.equal(feetArea({ left: 0, top: 0, right: 70, bottom: 500 }, BODY), null);
});

const SPAN = { left: 40, right: 960 };
const COMPOSER = { left: 300, top: 700, right: 700, bottom: 790 };

test("mascotPath: the floor is the panels' bottom, stepping up onto the composer and down after it", () => {
  const line = floorLine(SPAN, 788, [COMPOSER]);
  assert.deepEqual(line, [{ x: 40, y: 788 }, { x: 300 - RAMP, y: 788 }, { x: 300, y: 700 }, { x: 700, y: 700 }, { x: 700 + RAMP, y: 788 }, { x: 960, y: 788 }]);
  assert.equal(floorAt(line, 100), 788);
  assert.equal(floorAt(line, 500), 700);
  assert.equal(floorAt(line, 300 - RAMP / 2), 744, 'half way up the slope');
  assert.equal(floorAt(line, -50), 788, 'kept on the floor');
  assert.deepEqual(floorLine(SPAN, 788, []), [{ x: 40, y: 788 }, { x: 960, y: 788 }]);
});

test("mascotPath: a composer at the window's edge has no slope past it, and one below the base is no step", () => {
  assert.deepEqual(floorLine(SPAN, 788, [{ left: 0, top: 700, right: 400, bottom: 790 }]), [{ x: 40, y: 700 }, { x: 400, y: 700 }, { x: 400 + RAMP, y: 788 }, { x: 960, y: 788 }]);
  assert.deepEqual(floorLine(SPAN, 788, [{ left: 300, top: 795, right: 700, bottom: 800 }]), [{ x: 40, y: 788 }, { x: 960, y: 788 }]);
});

test('mascotPath: a panel laid over the composer (a narrow window) leaves only the part beside it to step onto', () => {
  assert.deepEqual(stepsOf([COMPOSER], [{ left: 0, right: 40 }, { left: 600, right: 900 }]), [{ ...COMPOSER, right: 600 }]);
  assert.deepEqual(stepsOf([COMPOSER], [{ left: 400, right: 500 }]), [{ ...COMPOSER, right: 400 }, { ...COMPOSER, left: 500 }]);
  assert.deepEqual(stepsOf([COMPOSER], [{ left: 200, right: 800 }]), []);
});

test('mascotPath: a walk along the floor goes through its bends, either way', () => {
  const line = floorLine(SPAN, 788, [COMPOSER]);
  assert.deepEqual(floorWay(line, 100, 500), [{ x: 300 - RAMP, y: 788 }, { x: 300, y: 700 }, { x: 500, y: 700 }]);
  assert.deepEqual(floorWay(line, 900, 500), [{ x: 700 + RAMP, y: 788 }, { x: 700, y: 700 }, { x: 500, y: 700 }]);
  assert.deepEqual(floorWay(line, 400, 600), [{ x: 600, y: 700 }]);
  assert.deepEqual(floorWay(line, 900, 2000), [{ x: 960, y: 788 }], 'kept on the floor');
});

test('mascotPath: a stroll along the floor stays within about 12 s of walking and at least half of that', () => {
  const r = reach(14, 1);
  assert.equal(r, 168);
  for (let i = 0; i < 300; i++) {
    const x = 40 + Math.random() * 920;
    const to = floorTo(Math.random, SPAN, x, r);
    const d = Math.abs(to - x);
    assert.ok(to >= 40 && to <= 960 && d <= r + 1e-9, `${x} -> ${to}`);
    if (x - 40 >= r && 960 - x >= r) assert.ok(d >= r / 2 - 1e-9, `${x} -> ${to}`);
  }
});

test('mascotPath: a stroll from near an edge turns to the side with room, and goes either way from the middle', () => {
  assert.ok(floorTo(seqOf(0, 0), SPAN, 50, 300) >= 50 + 150, 'away from the left edge');
  assert.ok(floorTo(seqOf(0.9, 0), SPAN, 950, 300) <= 950 - 150, 'away from the right edge');
  assert.ok(floorTo(seqOf(0, 0), SPAN, 500, 300) < 500 && floorTo(seqOf(0.9, 0), SPAN, 500, 300) > 500);
});

test('mascotPath: a drop falls under gravity; dropped under the floor it hops up; on it, nothing', () => {
  assert.equal(fallMs(0), 0);
  assert.equal(fallMs(-30), 160);
  assert.ok(fallMs(400) > fallMs(100) && fallMs(400) <= 2 * fallMs(100) + 1, 'four times as far takes twice as long');
  assert.ok(fallMs(600) >= 600 && fallMs(600) <= 750, String(fallMs(600)));
});

test('mascotPath: dragged right it leans the other way and swings back; still, it settles', () => {
  let s: Swing = { a: 0, w: 0 };
  for (let i = 0; i < 20; i++) s = swing(s, 800, 1 / 60, 1);
  assert.ok(s.a > 5, `leans: ${s.a}`);
  const held = swing({ a: 0, w: 0 }, 800, 1 / 60, -1);
  assert.ok(held.w < 0, 'held from below it leans the other way');
  let max = 0, min = 0, n = 0;
  while (!settled(s) && n < 600) { s = swing(s, 0, 1 / 60, 1); max = Math.max(max, s.a); min = Math.min(min, s.a); n++; }
  assert.ok(min < -1, `swings past upright: ${min}`);
  assert.ok(n < 240, `settles within 4 s: ${n} frames`);
  assert.ok(Math.abs(swing({ a: 0, w: 0 }, 1e6, 1, 1).a) <= 60, 'never past 60 deg');
});

test('mascotPath: walk time follows the length of the way', () => {
  assert.equal(walkMs(Math.hypot(300, 400), 25, 2), 10000);
});

test('mascotPath: a drag starts past a few pixels, so a click stays a click', () => {
  assert.equal(isDrag(3, 3), false);
  assert.equal(isDrag(DRAG_PX, 0), true);
  assert.equal(isDrag(0, -6), true);
});

test('mascotPath: while dragged it keeps its grab offset and stays in the window', () => {
  const area = feetArea(ROOM, BODY)!;
  assert.deepEqual(dragTo(area, { x: 500, y: 400 }, { x: 4, y: 30 }), { x: 504, y: 430 });
  assert.deepEqual(dragTo(area, { x: -200, y: 5000 }, { x: 4, y: 30 }), { x: 40, y: 788 });
});

test('mascotPath: after it lands it rests 1.5–3 s', () => {
  assert.equal(dropRestMs(() => 0), 1500);
  assert.ok(dropRestMs(() => 0.9999) < 3000);
});

test('mascotPath: a kept spot comes back at the same place in a window of another size', () => {
  const a = feetArea(ROOM, BODY)!;
  const f = toFrac(a, { x: 500, y: 456 });
  const b = feetArea({ left: 0, top: 56, right: 1400, bottom: 900 }, BODY)!;
  const p = fromFrac(b, f);
  assert.ok(Math.abs((p.x - b.left) / (b.right - b.left) - f.x) < 1e-9 && p.y >= b.top && p.y <= b.bottom);
  assert.deepEqual(readFrac(JSON.parse(JSON.stringify(f))), f);
  assert.equal(readFrac({ x: 2, y: 0 }), null);
  assert.equal(readFrac(null), null);
  assert.equal(readFrac('x'), null);
});

test('mascotPath: the pause between walks is 0.6–1.8 s or 2.5–8 s', () => {
  assert.equal(pauseMs(seqOf(0, 0)), 600);
  assert.equal(pauseMs(seqOf(0.5, 0)), 2500);
  assert.ok(pauseMs(() => 0.9999) < 8000);
});
