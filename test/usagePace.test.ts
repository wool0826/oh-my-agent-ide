import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PACE, addSample, cleanPace, paceForecast, recentRate, type PaceSample } from '../src/shared/usagePace';

const NOW = Date.parse('2026-11-29T03:00:00Z');
const M = 60_000;
const RESET = NOW + 3 * 60 * M;
const win = (u: number | null, reset = RESET) => ({ utilization: u, resetsAt: new Date(reset).toISOString() });
/** Readings every `step` minutes ending at NOW. */
const feed = (us: number[], step = 5, reset = RESET) =>
  us.reduce<PaceSample[]>((xs, u, i) => addSample(xs, win(u, reset), NOW - (us.length - 1 - i) * step * M), []);

test('usagePace: no samples falls back to the whole window average', () => {
  const f = paceForecast(win(50), 300, [], NOW);
  // 50% in the two hours since the window began: the other 50% in two more hours.
  assert.deepEqual(f, { at: NOW + 120 * M, basis: 'window' });
});

test('usagePace: flat use over the last hour falls back to the window average', () => {
  const xs = feed([60, 60, 60, 60, 60, 60, 60]);
  assert.equal(recentRate(xs, RESET, NOW), null);
  assert.equal(paceForecast(win(60), 300, xs, NOW)!.basis, 'window');
});

test('usagePace: a burst in the last hour runs out sooner at the recent pace', () => {
  // 40% to 70% in 30 minutes: 1% a minute, so 30 more minutes.
  const xs = feed([40, 45, 50, 55, 60, 65, 70]);
  const f = paceForecast(win(70), 300, xs, NOW)!;
  assert.equal(f.basis, 'recent');
  assert.equal(f.at, NOW + 30 * M);
});

test('usagePace: a one-point rise is not a pace', () => {
  assert.equal(recentRate(feed([60, 60, 60, 61, 61, 61, 61]), RESET, NOW), null);
});

test('usagePace: samples spanning less than the minimum do not make a pace', () => {
  const xs = feed([40, 50, 60], 2.5);
  assert.ok(5 < PACE.minSpanMins);
  assert.equal(recentRate(xs, RESET, NOW), null);
});

test('usagePace: a recent pace that ends after the reset is safe', () => {
  const xs = feed([10, 10.5, 11, 11.5, 12, 12.5, 13]);
  assert.deepEqual(paceForecast(win(13), 300, xs, NOW), { at: null, basis: 'recent' });
});

test('usagePace: a new window after the reset drops the old samples', () => {
  const old = feed([80, 85, 90, 95], 5, NOW - M);
  const next = addSample(old, win(2), NOW + M);
  assert.equal(next.length, 1);
  assert.equal(next[0].u, 2);
  // Use going down with the same reset also starts over.
  assert.equal(addSample(feed([80, 90]), win(5), NOW + M).length, 1);
});

test('usagePace: a reading older than the last (clock went back) starts over', () => {
  const xs = addSample(feed([40, 50, 60]), win(61), NOW - 60 * M);
  assert.deepEqual(xs.map((x) => x.u), [61]);
});

test('usagePace: a clock jump forward leaves no recent pace', () => {
  const xs = feed([40, 50, 60, 70]);
  assert.equal(recentRate(xs, RESET, NOW + 3 * 60 * M), null);
});

test('usagePace: samples stay bounded however often figures come', () => {
  let xs: PaceSample[] = [];
  for (let i = 0; i < 2000; i++) xs = addSample(xs, win(Math.min(99, i / 20)), NOW - 2000 * 30_000 + i * 30_000);
  assert.ok(xs.length <= PACE.max);
  assert.ok(xs[0].t >= xs[xs.length - 1].t - PACE.keepMins * M);
  for (let i = 1; i < xs.length - 1; i++) assert.ok(xs[i].t - xs[i - 1].t >= PACE.gapMins * M);
});

test('usagePace: a reading without a figure adds nothing', () => {
  assert.equal(addSample([], { utilization: null, resetsAt: null }, NOW).length, 0);
  assert.equal(paceForecast(win(null), 300, [], NOW), null);
});

test('usagePace: settings keep only well-formed samples', () => {
  assert.equal(cleanPace(undefined), null);
  assert.equal(cleanPace([[], []]), null);
  assert.deepEqual(cleanPace([[{ t: 1, u: 2, r: null }, { t: 'x', u: 1, r: null }], 'bad']), [[{ t: 1, u: 2, r: null }], []]);
});
