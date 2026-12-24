import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOLD_DEFAULT, canHold, clampHoldAt, holdUntil, isUsageHeld, type HoldAccount } from '../src/shared/usageHold';

const NOW = Date.parse('2026-12-24T12:00:00Z');
const M = 60_000;
const at = (min: number) => new Date(NOW + min * M).toISOString();
const none = { utilization: null, resetsAt: null };
/** An account whose 5h window is `five` percent used and resets in `reset` minutes. */
const acc = (id: string, five: number | null, reset: number, extra: Partial<HoldAccount> = {}): HoldAccount => ({
  id, provider: 'claude', limited: false, limitedUntil: null, paused: false, pausedUntil: null,
  fiveHour: { utilization: five, resetsAt: at(reset) }, sevenDay: none, ...extra,
});
// 80% with the reset in 90 min runs out in 52.5 min; 85% with it in 120 min in about 32; 30% lasts.
const OUT = acc('a', 80, 90);
const OUT2 = acc('b', 85, 120);
const OK = acc('c', 30, 90);
const NONE = acc('d', 20, 280);
const claude = { provider: 'claude', leadMins: 60 };

test('usageHold: a new task waits until the earliest reset when every account runs out before its reset', () => {
  assert.equal(holdUntil([OUT], claude, NOW), NOW + 90 * M);
  assert.equal(holdUntil([OUT2, OUT], claude, NOW), NOW + 90 * M);
});

test('usageHold: one account that lasts, or has no forecast, frees the task', () => {
  assert.equal(holdUntil([OUT, OK], claude, NOW), null);
  assert.equal(holdUntil([OUT, NONE], claude, NOW), null);
  assert.equal(holdUntil([OUT, acc('e', null, 90)], claude, NOW), null);
  assert.equal(holdUntil([], claude, NOW), null);
});

test('usageHold: the level is how long before the run-out the hold begins', () => {
  assert.equal(holdUntil([OUT], { ...claude, leadMins: 30 }, NOW), null);
  assert.equal(holdUntil([OUT], { ...claude, leadMins: 120 }, NOW), NOW + 90 * M);
  // 32 min to the run-out is not within 30; 90% used, 20 min to it, is.
  assert.equal(holdUntil([OUT2], { ...claude, leadMins: 30 }, NOW), null);
  assert.equal(holdUntil([acc('b', 90, 120)], { ...claude, leadMins: 30 }, NOW), NOW + 120 * M);
});

test('usageHold: accounts switched off or of another provider do not count', () => {
  assert.equal(holdUntil([OUT, { ...OK, paused: true }], claude, NOW), NOW + 90 * M);
  assert.equal(holdUntil([{ ...OUT, paused: true }], claude, NOW), null);
  assert.equal(holdUntil([OUT, { ...OK, provider: 'codex' }], claude, NOW), NOW + 90 * M);
  assert.equal(holdUntil([OUT], { provider: 'codex', leadMins: 60 }, NOW), null);
});

test('usageHold: a task pinned to an account goes by that account only', () => {
  assert.equal(holdUntil([OUT, OK], { ...claude, account: 'a' }, NOW), NOW + 90 * M);
  assert.equal(holdUntil([OUT, OK], { ...claude, account: 'c' }, NOW), null);
  assert.equal(holdUntil([OUT, OK], { ...claude, account: 'gone' }, NOW), null);
});

test('usageHold: an account used up counts as out, until its reset', () => {
  assert.equal(holdUntil([acc('a', 100, 30), OUT2], claude, NOW), NOW + 30 * M);
});

test('usageHold: it is released when the forecast no longer holds or the window reset', () => {
  assert.equal(holdUntil([OUT], claude, NOW), NOW + 90 * M);
  // A quiet half hour: it lasts.
  const calm = acc('a', 60, 90, { pace: [[{ t: NOW - 30 * M, u: 60, r: NOW + 90 * M }, { t: NOW, u: 60, r: NOW + 90 * M }], []] });
  assert.equal(holdUntil([calm], claude, NOW), null);
  // Past the reset there is no forecast.
  assert.equal(holdUntil([OUT], claude, NOW + 91 * M), null);
});

test('usageHold: only new work is held: not a started task, one with a PR or finished once, an urgent one or one started by hand', () => {
  const t = { status: 'queued' as const };
  assert.equal(canHold(t, false), true);
  assert.equal(canHold(t, true), false);
  assert.equal(canHold({ ...t, prUrl: 'https://github.com/o/r/pull/1' }, false), false);
  assert.equal(canHold({ ...t, finishedAt: at(-10) }, false), false);
  assert.equal(canHold({ ...t, queuePinned: true }, false), false);
  assert.equal(canHold({ ...t, noUsageHold: true }, false), false);
});

test('usageHold: a task is held while it is queued with a hold time, and the user\'s own hold comes first', () => {
  assert.equal(isUsageHeld({ status: 'queued', usageHold: at(90) }), true);
  assert.equal(isUsageHeld({ status: 'queued', usageHold: null }), false);
  assert.equal(isUsageHeld({ status: 'running', usageHold: at(90) }), false);
  assert.equal(isUsageHeld({ status: 'queued', usageHold: at(90), held: true }), false);
});

test('usageHold: the level from settings is one of the three, else an hour', () => {
  assert.equal(clampHoldAt(30), 30);
  assert.equal(clampHoldAt('120'), 120);
  assert.equal(clampHoldAt(45), HOLD_DEFAULT);
  assert.equal(clampHoldAt(undefined), HOLD_DEFAULT);
});
