import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EARLY, accountOutlook, chipWarning, earlyWarning, accountWarning, clampWarnAt, exhaustAt, forecastLines, limitedProviders, nearLimit, newLimits, newWarnings, leaveEarly, stripWarning, winName, type WarnAccount } from '../src/shared/usageForecast';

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

// T-0579: the outlook and the chip ahead of the threshold. A 5h window that resets in 90 min began 210 min ago.
const M = 60_000;

test('usageForecast: an account\'s outlook is the window that runs out first, that it lasts, or none', () => {
  // 80% in 210 min: the last 20% in 52.5 min more.
  const o = accountOutlook(acc('a', 80, 90), NOW);
  assert.deepEqual(o, { kind: 'out', at: NOW + 52.5 * M, win: 0, reset: NOW + 90 * M, basis: 'window' });
  assert.deepEqual(accountOutlook(acc('a', 30, 90), NOW), { kind: 'ok' });
  // The 7d window runs out first.
  const week = accountOutlook(acc('a', 30, 90, { sevenDay: { utilization: 99, resetsAt: at(3000) } }), NOW);
  assert.equal(week.kind === 'out' && week.win, 1);
});

test('usageForecast: no outlook with too little data, no figure or the account switched off', () => {
  assert.deepEqual(accountOutlook(acc('a', 20, 280), NOW), { kind: 'none' });
  assert.deepEqual(accountOutlook(acc('a', null, 90), NOW), { kind: 'none' });
  assert.deepEqual(accountOutlook(acc('a', 80, 90, { paused: true }), NOW), { kind: 'none' });
});

test('usageForecast: an account used up is out now', () => {
  const o = accountOutlook(acc('a', 100, 30), NOW);
  assert.equal(o.kind === 'out' && o.at, NOW);
  assert.equal(o.kind === 'out' && o.reset, NOW + 30 * M);
});

test('usageForecast: the chip shows under the threshold for an account that runs out before its reset', () => {
  const { warn, state } = chipWarning([acc('a', 80, 90)], 90, true, null, NOW);
  assert.deepEqual(warn, { kind: 'warn', id: 'a', win: 0, pct: 80, reset: at(90), exhaust: NOW + 52.5 * M, basis: 'window', early: true });
  assert.equal(state?.id, 'a');
});

test('usageForecast: no chip when every account lasts, has no forecast, or the forecast setting is off', () => {
  assert.equal(chipWarning([acc('a', 30, 90), acc('b', 20, 280)], 90, true, null, NOW).warn, null);
  assert.equal(chipWarning([acc('a', 80, 90)], 90, false, null, NOW).warn, null);
});

test('usageForecast: at the threshold the chip is the warning as before, not the early one', () => {
  const { warn, state } = chipWarning([acc('a', 91, 90)], 90, true, null, NOW);
  assert.deepEqual(warn, stripWarning([acc('a', 91, 90)], 90, NOW));
  assert.equal(warn?.kind === 'warn' && warn.early, undefined);
  assert.equal(state, null);
});

test('usageForecast: the early chip is the account that runs out soonest', () => {
  // b: 85% in 180 min, the rest in about 32 min.
  const { warn } = earlyWarning([acc('a', 80, 90), acc('b', 85, 120)], null, NOW);
  assert.equal(warn?.id, 'b');
});

test('usageForecast: a run-out at the edge of the reset does not bring the chip up, but keeps one that is up', () => {
  // 72% in 210 min runs out about 8 min before the reset: under the 15 min (5% of the window) it takes to appear.
  const edge = [acc('a', 72, 90)];
  assert.equal(earlyWarning(edge, null, NOW).warn, null);
  const shown = earlyWarning([acc('a', 80, 90)], null, NOW).state;
  const kept = earlyWarning(edge, shown, NOW);
  assert.equal(kept.warn?.pct, 72);
  assert.equal(kept.state?.clearSince, null);
  assert.equal(Math.round((kept.warn!.exhaust! - NOW) / M), 82);
});

test('usageForecast: a 5h run-out at the edge of its reset does not hide a 7d run-out', () => {
  // 7d: three days gone, four to go, 60% used: the rest goes in two days. 5h: inside its margin.
  const week = (pct: number) => ({ sevenDay: { utilization: pct, resetsAt: at(4 * 24 * 60) } });
  const both = [acc('a', 72, 90, week(60))];
  const look = accountOutlook(both[0], NOW);
  assert.equal(look.kind === 'out' && look.win, 0);
  const first = earlyWarning(both, null, NOW);
  assert.equal(first.warn?.win, 1);
  assert.equal(first.warn?.pct, 60);
  // The 7d run-out moves inside its own margin (45%: about 8 h before the reset) while the 5h one is the sooner:
  // the chip stays on the window it came up for, with no countdown.
  const kept = earlyWarning([acc('a', 72, 90, week(45))], first.state, NOW);
  assert.equal(earlyWarning([acc('a', 72, 90, week(45))], null, NOW).warn, null);
  assert.equal(kept.warn?.win, 1);
  assert.equal(kept.state?.clearSince, null);
});

test('usageForecast: a chip that is up stays ten minutes after its forecast cleared', () => {
  const shown = earlyWarning([acc('a', 80, 90)], null, NOW).state;
  // A quiet hour: the account lasts now.
  const calm = [acc('a', 60, 90, { pace: [[{ t: NOW - 30 * M, u: 60, r: NOW + 90 * M }, { t: NOW, u: 60, r: NOW + 90 * M }], []] })];
  const first = earlyWarning(calm, shown, NOW);
  assert.equal(first.warn?.early, true);
  assert.equal(first.state?.clearSince, NOW);
  const later = earlyWarning(calm, first.state, NOW + (EARLY.keepMins - 1) * M);
  assert.equal(later.warn?.id, 'a');
  assert.deepEqual(earlyWarning(calm, later.state, NOW + EARLY.keepMins * M), { warn: null, state: null });
  // Running out again inside those minutes starts the count over.
  assert.equal(earlyWarning([acc('a', 82, 90)], later.state, NOW + 9 * M).state?.clearSince, null);
});

test('usageForecast: the early chip goes at once at the reset, at its run-out time, and with its account off or gone', () => {
  const shown = earlyWarning([acc('a', 80, 90)], null, NOW).state!;
  // The window reset: a new one with nothing to go by.
  assert.equal(earlyWarning([acc('a', 2, 390)], shown, NOW + 91 * M).warn, null);
  assert.equal(earlyWarning([acc('a', 20, 280)], { ...shown, at: NOW - M }, NOW).warn, null);
  assert.equal(earlyWarning([acc('a', 80, 90, { paused: true })], shown, NOW).warn, null);
  assert.equal(earlyWarning([], shown, NOW).warn, null);
  // Without a forecast left (too little data) but neither reset nor run-out yet: it keeps its ten minutes.
  assert.equal(earlyWarning([acc('a', 20, 280)], shown, NOW).warn?.id, 'a');
});
