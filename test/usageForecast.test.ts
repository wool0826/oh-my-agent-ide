import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountWarning, clampWarnAt, exhaustAt, forecastLines, limitedProviders, nearLimit, newLimits, newWarnings, leaveEarly, stripWarning, winName, type WarnAccount } from '../src/shared/usageForecast';

const NOW = Date.parse('2026-11-28T12:50:00Z');
const at = (min: number) => new Date(NOW + min * 60_000).toISOString();
const none = { utilization: null, resetsAt: null };
const acc = (id: string, five: number | null, fiveReset: number, extra: Partial<WarnAccount> = {}): WarnAccount => ({
  id, limited: false, limitedUntil: null, paused: false, pausedUntil: null,
  fiveHour: { utilization: five, resetsAt: at(fiveReset) }, sevenDay: none, ...extra,
});

test('usageForecast: the pace since the window began says when it runs out', () => {
  // The 5h window began 210 min ago (reset in 90): 91% in 210 min leaves 9% for about 21 min more.
  const t = exhaustAt({ utilization: 91, resetsAt: at(90) }, 300, NOW);
  assert.ok(t !== null);
  assert.equal(Math.round((t - NOW) / 60_000), 21);
});

test('usageForecast: no forecast when it lasts until the reset, or nothing is known', () => {
  assert.equal(exhaustAt({ utilization: 30, resetsAt: at(90) }, 300, NOW), null);
  assert.equal(exhaustAt({ utilization: null, resetsAt: at(90) }, 300, NOW), null);
  assert.equal(exhaustAt({ utilization: 50, resetsAt: null }, 300, NOW), null);
  assert.equal(exhaustAt({ utilization: 95, resetsAt: at(-1) }, 300, NOW), null);
});

test('usageForecast: a full window runs out now', () => {
  assert.equal(exhaustAt({ utilization: 100, resetsAt: at(30) }, 300, NOW), NOW);
});

test('usageForecast: under the threshold or switched off, no warning', () => {
  assert.equal(accountWarning(acc('a', 89, 90), 90, NOW), null);
  assert.equal(accountWarning(acc('a', 95, 90, { paused: true }), 90, NOW), null);
  assert.equal(accountWarning(acc('a', 95, -5), 90, NOW), null);
});

test('usageForecast: past the threshold, the fuller window with its forecast', () => {
  const w = accountWarning(acc('a', 91, 90, { sevenDay: { utilization: 93, resetsAt: at(3000) } }), 90, NOW);
  assert.equal(w?.kind, 'warn');
  assert.equal(w?.kind === 'warn' && w.win, 1);
  assert.equal(w?.kind === 'warn' && w.pct, 93);
});

test('usageForecast: a used-up account is a limit with its time back', () => {
  const w = accountWarning(acc('a', 40, 90, { limited: true, limitedUntil: at(60) }), 90, NOW);
  assert.deepEqual(w, { kind: 'limit', id: 'a', at: at(60) });
});

test('usageForecast: the strip shows a limit first, else the fullest account', () => {
  const list = [acc('a', 92, 90), acc('b', 97, 90), acc('c', 10, 90)];
  assert.equal(stripWarning(list, 90, NOW)?.id, 'b');
  const limited = [...list, acc('d', 0, 90, { limited: true, limitedUntil: at(200) }), acc('e', 0, 90, { limited: true, limitedUntil: at(100) })];
  assert.deepEqual(stripWarning(limited, 90, NOW), { kind: 'limit', id: 'e', at: at(100) });
  assert.equal(stripWarning([acc('c', 10, 90)], 90, NOW), null);
});

test('usageForecast: a crossing is told once per window period', () => {
  const seen = new Set<string>();
  assert.equal(newWarnings([acc('a', 91, 90)], 90, seen, NOW).length, 1);
  assert.equal(newWarnings([acc('a', 94, 90)], 90, seen, NOW).length, 0);
  // The next 5h window is a new period.
  assert.equal(newWarnings([acc('a', 91, 390)], 90, seen, NOW).length, 1);
});

test('usageForecast: the same reset written another way is the same period', () => {
  const seen = new Set<string>();
  const iso = new Date(Date.parse(at(90)) + 412).toISOString();
  assert.equal(newWarnings([acc('a', 91, 90, { fiveHour: { utilization: 91, resetsAt: iso } })], 90, seen, NOW).length, 1);
  assert.equal(newWarnings([acc('a', 92, 90, { fiveHour: { utilization: 92, resetsAt: at(90).replace('.000Z', 'Z') } })], 90, seen, NOW).length, 0);
});

test('usageForecast: near the limit means past the threshold in a live window', () => {
  assert.equal(nearLimit(acc('a', 91, 90), 90, NOW), true);
  assert.equal(nearLimit(acc('a', 89, 90), 90, NOW), false);
  assert.equal(nearLimit(acc('a', 99, -1), 90, NOW), false);
});

test('usageForecast: a threshold is one of 80, 90, 95', () => {
  assert.equal(clampWarnAt(80), 80);
  assert.equal(clampWarnAt('95'), 95);
  assert.equal(clampWarnAt(42), 90);
  assert.equal(clampWarnAt(undefined), 90);
});

test('usageForecast: a window is named 5h and 7d, or by a ChatGPT plan\'s own length', () => {
  assert.equal(winName(0), '5h');
  assert.equal(winName(1, null), '7d');
  assert.equal(winName(0, [300, 10080]), '5h');
  assert.equal(winName(1, [null, 43200]), '30d');
});

test('usageForecast: a session leaves an account past the threshold only for one under it', () => {
  const list = [acc('a', 92, 90), acc('b', 40, 90), acc('c', 95, 90)];
  assert.equal(leaveEarly(list, 'a', 90, 'claude', NOW), true);
  assert.equal(leaveEarly(list, 'b', 90, 'claude', NOW), false);
  // Every other account is past it too, limited or switched off: it stays.
  assert.equal(leaveEarly([acc('a', 92, 90), acc('c', 95, 90)], 'a', 90, 'claude', NOW), false);
  assert.equal(leaveEarly([acc('a', 92, 90), acc('b', 40, 90, { paused: true })], 'a', 90, 'claude', NOW), false);
  assert.equal(leaveEarly([acc('a', 92, 90), acc('b', 40, 90, { limitedUntil: at(30) })], 'a', 90, 'claude', NOW), false);
  assert.equal(leaveEarly([acc('a', 92, 90), { ...acc('b', 40, 90), provider: 'chatgpt' }], 'a', 90, 'claude', NOW), false);
});

test('usageForecast: a forecast per window with a figure, under the threshold too, each with its own reset', () => {
  // 5h: 92% two hours in, resets in 3h. 7d: 10% six days in, resets in a day: safe.
  const a = acc('a', 92, 180, { sevenDay: { utilization: 10, resetsAt: at(24 * 60) } });
  const lines = forecastLines(a, NOW);
  assert.deepEqual(lines.map((l) => [l.win, l.reset, l.basis]), [[0, at(180), 'window'], [1, at(24 * 60), 'window']]);
  assert.ok(lines[0].at! > NOW && lines[0].at! < Date.parse(at(180)));
  assert.equal(lines[1].at, null);
  assert.deepEqual(forecastLines({ ...a, paused: true }, NOW), []);
});

test('usageForecast: the warning runs out at the recent pace when the samples show one', () => {
  const r = Date.parse(at(180));
  // 80% to 90% over the last 30 minutes: 10% left at that pace is 30 minutes.
  const pace: [{ t: number; u: number; r: number }[], never[]] = [[{ t: NOW - 30 * 60_000, u: 80, r }, { t: NOW, u: 90, r }], []];
  const w = accountWarning(acc('a', 90, 180, { pace }), 90, NOW);
  assert.ok(w?.kind === 'warn');
  assert.equal(w.basis, 'recent');
  assert.equal(w.exhaust, NOW + 30 * 60_000);
});

test('usageForecast: a provider is at its limit when every account switched on is, back at the soonest reset', () => {
  const lim = (id: string, until: number, provider = 'claude') => ({ ...acc(id, 50, 90), limited: true, limitedUntil: at(until), provider });
  assert.deepEqual(limitedProviders([lim('a', 60), lim('b', 30)], NOW), [{ provider: 'claude', at: at(30) }]);
  // One account still free: no limit. One switched off: it does not count.
  assert.deepEqual(limitedProviders([lim('a', 60), { ...acc('b', 50, 90), provider: 'claude' }], NOW), []);
  assert.deepEqual(limitedProviders([lim('a', 60), { ...acc('b', 50, 90), provider: 'claude', paused: true }], NOW), [{ provider: 'claude', at: at(60) }]);
  // Per provider; every account off is not a limit; a full window with no reset known is back at null.
  assert.deepEqual(limitedProviders([lim('a', 60), { ...acc('c', 50, 90), provider: 'codex' }], NOW), [{ provider: 'claude', at: at(60) }]);
  assert.deepEqual(limitedProviders([{ ...acc('a', 50, 90), paused: true }], NOW), []);
  assert.deepEqual(limitedProviders([{ ...acc('a', 100, 90), fiveHour: { utilization: 100, resetsAt: null } }], NOW), [{ provider: 'claude', at: null }]);
});

test('usageForecast: a limit is told once while it lasts, and again when it comes back', () => {
  const lim = { ...acc('a', 50, 90), limited: true, limitedUntil: at(60) };
  const seen = new Set<string>();
  assert.deepEqual(newLimits([lim], seen, NOW).map((l) => l.at), [at(60)]);
  assert.deepEqual(newLimits([lim], seen, NOW), []);
  // A reset estimate that moves while it lasts is the same limit.
  assert.deepEqual(newLimits([{ ...lim, limitedUntil: at(75) }], seen, NOW), []);
  // Over (an account is free again), then at the limit again: told again.
  assert.deepEqual(newLimits([acc('a', 50, 90)], seen, NOW), []);
  assert.equal(newLimits([lim], seen, NOW).length, 1);
});
