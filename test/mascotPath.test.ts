import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRAG_PX, bodyBox, clampX, covers, dragTo, dropRestMs, feetArea, fromFrac, homeFloor, isDrag, pauseMs, pickSpot, reach, readFrac, route, toFrac, walkMs, wander } from '../src/shared/mascotPath';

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

/* ---------- T-0481: the window in 2D, and dragging ---------- */

const BODY = { w: 64, h: 64, ax: 32, ay: 60 };
const ROOM = { left: 0, top: 56, right: 1000, bottom: 800 };
const seqOf = (...v: number[]) => () => v.shift() ?? 0;

test('mascotPath: the feet area keeps the whole box 8 px inside the room', () => {
  const a = feetArea(ROOM, BODY)!;
  assert.deepEqual(a, { left: 40, right: 960, top: 124, bottom: 788 });
  assert.deepEqual(bodyBox({ x: a.left, y: a.top }, BODY), { left: 8, top: 64, right: 72, bottom: 128 });
  assert.equal(feetArea({ left: 0, top: 0, right: 70, bottom: 500 }, BODY), null);
});

test('mascotPath: a spot never puts the box over what it must keep off', () => {
  const area = feetArea(ROOM, BODY)!;
  const composer = { left: 300, top: 700, right: 900, bottom: 790 };
  for (let i = 0; i < 200; i++) {
    const p = pickSpot(Math.random, { area, from: { x: 500, y: 400 }, body: BODY, keepOut: [composer] });
    assert.ok(p && !covers(p, BODY, [composer]), JSON.stringify(p));
    const b = bodyBox(p, BODY);
    assert.ok(b.right <= composer.left - 8 || b.left >= composer.right + 8 || b.bottom <= composer.top - 8 || b.top >= composer.bottom + 8, JSON.stringify(b));
  }
});

test('mascotPath: a spot goes up and down as well as across, and prefers far over near', () => {
  const area = feetArea(ROOM, BODY)!;
  const from = { x: 500, y: 400 };
  let up = 0, down = 0, far = 0;
  for (let i = 0; i < 300; i++) {
    const p = pickSpot(Math.random, { area, from, body: BODY, keepOut: [] })!;
    if (p.y < from.y - 100) up++;
    if (p.y > from.y + 100) down++;
    if (Math.hypot(p.x - from.x, p.y - from.y) >= 299) far++;
  }
  assert.ok(up > 50 && down > 50, `up ${up}, down ${down}`);
  assert.ok(far > 270, `far ${far}`);
});

test('mascotPath: a slow pack takes shorter trips, within about 12 s of walking', () => {
  const area = feetArea(ROOM, BODY)!;
  const from = { x: 500, y: 400 };
  const r = reach(14, 1);
  assert.equal(r, 168);
  let within = 0;
  for (let i = 0; i < 300; i++) {
    const p = pickSpot(Math.random, { area, from, body: BODY, keepOut: [], reach: r })!;
    const d = Math.hypot(p.x - from.x, p.y - from.y);
    if (d >= r / 2 - 1 && d <= r + 1) within++;
  }
  assert.ok(within > 250, `within ${within}`);
});

test('mascotPath: a spot over an empty place wins over a busy one', () => {
  const area = feetArea(ROOM, BODY)!;
  // Two candidates, both far: (0.1, 0.1) is busy, (0.9, 0.9) is empty.
  const busy = (b: { left: number }) => (b.left < 300 ? 1 : 0);
  const p = pickSpot(seqOf(0.1, 0.1, 0.9, 0.9), { area, from: { x: 500, y: 400 }, body: BODY, keepOut: [], busy, tries: 2 })!;
  assert.ok(p.x > 800 && p.y > 600, JSON.stringify(p));
});

test('mascotPath: no spot when everything is kept off', () => {
  const area = feetArea(ROOM, BODY)!;
  assert.equal(pickSpot(Math.random, { area, from: { x: 500, y: 400 }, body: BODY, keepOut: [ROOM] }), null);
});

test('mascotPath: the way is straight when clear and goes round the corners when not', () => {
  const area = feetArea(ROOM, BODY)!;
  assert.deepEqual(route({ x: 100, y: 300 }, { x: 900, y: 300 }, [], BODY, area), [{ x: 900, y: 300 }]);
  const box = { left: 400, top: 200, right: 600, bottom: 500 };
  const r = route({ x: 100, y: 350 }, { x: 900, y: 350 }, [box], BODY, area)!;
  assert.ok(r.length >= 2, JSON.stringify(r));
  assert.deepEqual(r.at(-1), { x: 900, y: 350 });
  // Neither leg crosses the box: sample both.
  const pts = [{ x: 100, y: 350 }, ...r];
  for (let i = 1; i < pts.length; i++) {
    for (let t = 0; t <= 1; t += 0.02) {
      const p = { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t };
      assert.ok(!covers(p, BODY, [box]), `leg ${i} at ${t}: ${JSON.stringify(p)}`);
    }
  }
});

test('mascotPath: no way when a wall of kept-off boxes closes the room', () => {
  const area = feetArea(ROOM, BODY)!;
  const wall = { left: 450, top: 0, right: 550, bottom: 900 };
  assert.equal(route({ x: 100, y: 350 }, { x: 900, y: 350 }, [wall], BODY, area), null);
});

test('mascotPath: it may walk off what it stands on, but never to a covered spot', () => {
  const area = feetArea(ROOM, BODY)!;
  const composer = { left: 300, top: 700, right: 900, bottom: 790 };
  assert.deepEqual(route({ x: 600, y: 760 }, { x: 600, y: 300 }, [composer], BODY, area), [{ x: 600, y: 300 }]);
  assert.equal(route({ x: 600, y: 300 }, { x: 600, y: 760 }, [composer], BODY, area), null);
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

test('mascotPath: after a drop it rests 15–30 s', () => {
  assert.equal(dropRestMs(() => 0), 15000);
  assert.ok(dropRestMs(() => 0.9999) < 30000);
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
