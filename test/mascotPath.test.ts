import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampX, freeSpans, homeFloor, roamFloor, roamVisit, walkMs, wander, wantsBand } from '../src/shared/mascotPath';

test('mascotPath: free gaps skip blocks with 8 px to spare', () => {
  assert.deepEqual(freeSpans({ left: 0, right: 400 }, [{ left: 100, right: 150 }], 64), [{ left: 0, right: 92 }, { left: 158, right: 400 }]);
});

test('mascotPath: a gap narrower than the mascot plus 16 is dropped', () => {
  assert.deepEqual(freeSpans({ left: 0, right: 400 }, [{ left: 70, right: 150 }], 64), [{ left: 158, right: 400 }]);
  assert.deepEqual(freeSpans({ left: 0, right: 100 }, [{ left: 0, right: 100 }], 32), []);
});

test('mascotPath: overlapping blocks merge', () => {
  assert.deepEqual(freeSpans({ left: 0, right: 500 }, [{ left: 200, right: 260 }, { left: 100, right: 220 }], 40), [{ left: 0, right: 92 }, { left: 268, right: 500 }]);
});

test('mascotPath: home sits under the last section when there is room', () => {
  const panel = { left: 80, right: 300, bottom: 800 };
  assert.deepEqual(homeFloor(panel, 600, 64), { left: 120, right: 260, y: 776 });
  assert.equal(homeFloor(panel, 700, 64), null, 'only 60 px left');
});

test('mascotPath: roaming takes the widest free gap above the floor and ignores rows above the band', () => {
  const chat = { left: 300, right: 900 };
  const blocks = [
    { left: 320, right: 600, top: 500, bottom: 560 },
    { left: 320, right: 880, top: 100, bottom: 300 },
  ];
  assert.deepEqual(roamFloor(chat, 580, blocks, 64), { left: 640, right: 860, y: 576 });
  assert.equal(roamFloor(chat, 580, [{ left: 300, right: 900, top: 520, bottom: 600 }], 64), null);
});

test('mascotPath: the box under the feet stays clear of the composer and of what sits just above it', () => {
  const chat = { left: 300, right: 900 };
  // Feet 6 px above the box's bottom: the floor rises by those 6 px.
  assert.equal(roamFloor(chat, 580, [], 64, 6)?.y, 570);
  // A block in the last 4 px rows above the composer still counts.
  assert.equal(roamFloor(chat, 580, [{ left: 300, right: 900, top: 572, bottom: 575 }], 64, 6), null);
});

test('mascotPath: the band is wanted on a visit or with no home, and only with roaming on', () => {
  assert.equal(wantsBand(false, true, false), false);
  assert.equal(wantsBand(true, false, true), false);
  assert.equal(wantsBand(true, true, true), true);
  assert.equal(wantsBand(true, false, false), true);
});

test('mascotPath: a stroll pauses 6–20 s and goes at least a third of the way', () => {
  const f = { left: 0, right: 300 };
  const r = wander(() => 0, f, 0);
  assert.equal(r.pauseMs, 6000);
  assert.ok(r.to >= 200, `went to ${r.to}`);
  const r2 = wander(() => 0.999, f, 300);
  assert.ok(r2.pauseMs <= 20000 && r2.to <= 100, JSON.stringify(r2));
  assert.equal(clampX(f, 400), 300);
});

test('mascotPath: chat visits every 3–8 minutes for 30–60 seconds', () => {
  assert.deepEqual(roamVisit(() => 0), { inMs: 180_000, forMs: 30_000 });
  const hi = roamVisit(() => 0.9999);
  assert.ok(hi.inMs < 480_000 && hi.forMs < 60_000);
});

test('mascotPath: walk time follows speed and scale', () => {
  assert.equal(walkMs(-140, 28, 0.5), 10000);
});
