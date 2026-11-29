import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampView, fitScale, fitView, isFit, panBy, stepZoom, toggleZoom, wheelZoom, zoomAt, zoomLabel, ZOOM_MAX } from '../src/shared/zoom';

const img = { w: 2000, h: 1000 }, box = { w: 1000, h: 800 };

test('zoom: a large image fits the box, a small one stays at 100%', () => {
  assert.equal(fitScale(img, box), 0.5);
  assert.equal(fitScale({ w: 200, h: 100 }, box), 1);
  assert.equal(fitScale({ w: 0, h: 0 }, box), 1);
});

test('zoom: the fitted image is centred', () => {
  assert.deepEqual(fitView(img, box), { scale: 0.5, x: 0, y: 150 });
});

test('zoom: the scale stays between fit and the maximum', () => {
  const f = fitView(img, box);
  assert.equal(zoomAt(f, 100, 0, 0, img, box).scale, ZOOM_MAX);
  assert.equal(zoomAt(f, 0.01, 0, 0, img, box).scale, 0.5);
  assert.equal(stepZoom(f, -1, img, box).scale, 0.5);
});

test('zoom: the point under the cursor stays put', () => {
  const v = zoomAt({ scale: 1, x: -500, y: -100 }, 2, 300, 400, img, box);
  // Image point under (300, 400) at scale 1: (800, 500); at scale 2 it is drawn at x + 1600, y + 1000.
  assert.deepEqual(v, { scale: 2, x: 300 - 1600, y: 400 - 1000 });
});

test('zoom: a zoomed image leaves no gap at an edge, a narrower side is centred', () => {
  assert.deepEqual(clampView({ scale: 1, x: 100, y: 50 }, img, box), { scale: 1, x: 0, y: 0 });
  assert.deepEqual(clampView({ scale: 1, x: -5000, y: -5000 }, img, box), { scale: 1, x: -1000, y: -200 });
  assert.deepEqual(clampView({ scale: 0.6, x: -100, y: 0 }, img, box), { scale: 0.6, x: -100, y: 100 });
});

test('zoom: dragging pans within the edges', () => {
  assert.deepEqual(panBy({ scale: 1, x: -500, y: -100 }, 100, -50, img, box), { scale: 1, x: -400, y: -150 });
  assert.deepEqual(panBy(fitView(img, box), 300, 300, img, box), fitView(img, box));
});

test('zoom: the wheel and a pinch zoom in on a negative delta, a pinch faster per unit', () => {
  const f = fitView(img, box);
  assert.ok(wheelZoom(f, -100, false, 500, 400, img, box).scale > 0.5);
  assert.equal(wheelZoom(f, 100, false, 500, 400, img, box).scale, 0.5);
  assert.ok(wheelZoom(f, -10, true, 500, 400, img, box).scale > wheelZoom(f, -10, false, 500, 400, img, box).scale);
});

test('zoom: double click goes from fit to 100% (2x for a small image) and back', () => {
  const f = fitView(img, box);
  const z = toggleZoom(f, 500, 400, img, box);
  assert.equal(z.scale, 1);
  assert.ok(isFit(toggleZoom(z, 0, 0, img, box), img, box));
  const small = { w: 400, h: 300 };
  assert.equal(toggleZoom(fitView(small, box), 500, 400, small, box).scale, 2);
});

test('zoom: the value is a whole percent', () => {
  assert.equal(zoomLabel(1.5), '150%');
  assert.equal(zoomLabel(0.333), '33%');
});
