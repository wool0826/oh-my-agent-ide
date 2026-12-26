import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOT_NOW_MIN, DOT_SOON_MIN, SIDE_ROWS, botsBadge, dotStage, draftRows, failLine, failReason, landingTab, minutesUntil, nextRun, planRows, runsToday, sideCap, sideOrder, sideRows, timeLeft, worstState } from '../src/shared/botSide';
import type { BotState, PlannedRow } from '../src/shared/bots';
import type { WatchRun } from '../src/shared/botWatch';

const watch = { version: 1, sha256: 'x', nextRunAt: '2026-12-10T05:30:00.000Z' };
const run = (r: Partial<WatchRun>): Pick<WatchRun, 'at' | 'changed' | 'error'> => ({ at: '2026-12-10T05:00:00.000Z', changed: false, error: null, ...r });

test('botSide: rows go from trouble to quiet, bots of one state in their own order', () => {
  const xs = (['idle', 'working', 'paused', 'error', 'needs', 'idle', 'approval', 'waiting'] as BotState[]).map((state, i) => ({ state, i }));
  assert.deepEqual(sideOrder(xs).map((x) => `${x.state}${x.i}`), ['error3', 'approval6', 'needs4', 'working1', 'waiting7', 'idle0', 'idle5', 'paused2']);
});

test('botSide: rows past the cap become a count', () => {
  assert.deepEqual(sideRows([1, 2, 3], 5), { shown: [1, 2, 3], more: 0 });
  assert.deepEqual(sideRows([1, 2, 3, 4, 5], 5), { shown: [1, 2, 3, 4, 5], more: 0 });
  assert.deepEqual(sideRows([1, 2, 3, 4, 5, 6, 7], 5), { shown: [1, 2, 3, 4, 5], more: 2 });
});

test('botSide: the rail shows the worst state, none without bots', () => {
  assert.equal(worstState([]), null);
  assert.equal(worstState(['idle', 'paused']), 'idle');
  assert.equal(worstState(['working', 'needs', 'idle']), 'needs');
  assert.equal(worstState(['needs', 'approval']), 'approval');
});

test('botSide: the rail counts bots waiting for the user, red while a script is in trouble', () => {
  assert.equal(botsBadge(['idle', 'working', 'paused']), null);
  assert.deepEqual(botsBadge(['needs', 'needs', 'idle']), { n: 2, tone: 'ask' });
  assert.deepEqual(botsBadge(['needs', 'error', 'approval']), { n: 3, tone: 'err' });
  // A paused bot's open decision still counts.
  assert.deepEqual(botsBadge(['paused', 'idle'], 1), { n: 1, tone: 'ask' });
});

test('botSide: a row opens Runs for a failing script, Script for a changed one, Tools for a missing secret, else Overview', () => {
  assert.equal(landingTab('error', { watch }), 'runs');
  assert.equal(landingTab('approval', { watch }), 'script');
  assert.equal(landingTab('needs', { watch }), 'overview');
  assert.equal(landingTab('setup', { watch }), 'tools');
  assert.equal(landingTab('error', {}), 'overview');
});

test('botSide: the next run is the earlier of the script and the triggers, none while paused or blocked', () => {
  const planned = [{ at: '2026-12-10T09:00:00.000Z' }, { at: '2026-12-10T04:00:00.000Z' }];
  assert.equal(nextRun({ paused: false, watch }, planned), '2026-12-10T04:00:00.000Z');
  assert.equal(nextRun({ paused: false, watch }, []), watch.nextRunAt);
  assert.equal(nextRun({ paused: false, watch: { ...watch, blocked: true } }, []), null);
  assert.equal(nextRun({ paused: true, watch }, planned), null);
  assert.equal(nextRun({ paused: false }, []), null);
});

test('botSide: Planned lists the script\'s own run among the schedules, soonest first', () => {
  const early = { at: '2026-12-10T04:00:00.000Z', auto: { id: 'a' } } as unknown as PlannedRow;
  const late = { at: '2026-12-10T09:00:00.000Z', auto: { id: 'b' } } as unknown as PlannedRow;
  const own = { ...watch, every: 15 };
  assert.deepEqual(planRows({ paused: false, watch: own }, [early, late]), [early, { auto: null, at: watch.nextRunAt, every: 15 }, late]);
  assert.deepEqual(planRows({ paused: false }, [early]), [early]);
});

test('botSide: Planned leaves the script out while it does not run by itself', () => {
  const own = { ...watch, every: 15 };
  assert.deepEqual(planRows({ paused: true, watch: own }, []), []);
  for (const held of [{ blocked: true }, { missing: ['TOKEN'] }, { noCli: ['sentry-cli'] }]) assert.deepEqual(planRows({ paused: false, watch: { ...own, ...held } }, []), []);
});

test('botSide: a run within the hour is counted in minutes, a later one is not', () => {
  const now = Date.parse('2026-12-10T05:00:00.000Z');
  assert.equal(minutesUntil('2026-12-10T05:06:30.000Z', now), 7);
  assert.equal(minutesUntil('2026-12-10T04:59:00.000Z', now), 0);
  assert.equal(minutesUntil('2026-12-10T06:00:00.000Z', now), null);
});

test('botSide: today counts runs and changes of the day only, and says when all it read was today', () => {
  const now = Date.parse('2026-12-10T12:00:00.000Z');
  const runs = [run({ at: '2026-12-10T11:00:00.000Z', changed: true }), run({ at: '2026-12-10T10:00:00.000Z', error: 'timeout' }), run({ at: '2026-12-10T09:00:00.000Z' }), run({ at: '2026-12-09T23:00:00.000Z', changed: true })];
  assert.deepEqual(runsToday(runs, now, 100, 'UTC'), { runs: 3, changes: 1, more: false });
  assert.deepEqual(runsToday(runs.slice(0, 2), now, 2, 'UTC'), { runs: 2, changes: 1, more: true });
  assert.deepEqual(runsToday([], now, 100, 'UTC'), { runs: 0, changes: 0, more: false });
});

test('botSide: a failing script says its newest error and how many runs failed in a row', () => {
  assert.equal(failReason(undefined, 3), null);
  assert.equal(failReason([run({})], 0), null);
  assert.deepEqual(failReason([{ error: 'timeout', changed: false }], 3), { result: 'timeout', times: 3 });
  assert.deepEqual(failReason([{ error: 'manifest', changed: false }], undefined), { result: 'files', times: 1 });
});

test('botSide: a draft row a new bot proposed and not answered yet; a change to a bot is not one', () => {
  const d = (id: string, status: 'pending' | 'answered', botId: string | null, source: 'bot' | 'permission' = 'bot') =>
    ({ id, status, source, bot: { botId, name: `n${id}`, repo: 'demo', version: botId ? 2 : 1 } as never });
  assert.deepEqual(draftRows([d('1', 'pending', null), d('2', 'answered', null), d('3', 'pending', 'b'), d('4', 'pending', null, 'permission'), { id: '5', status: 'pending', source: 'bot', bot: null }]),
    [{ id: '1', name: 'n1', repo: 'demo', version: 1 }]);
});

test("botSide: the error band takes the last line of a failing script's error output that has text, cut when long", () => {
  assert.equal(failLine('Traceback\n  at x\nHTTP 401 Unauthorized\n\n  \r\n'), 'HTTP 401 Unauthorized');
  assert.equal(failLine(''), '');
  assert.equal(failLine(undefined), '');
  assert.equal(failLine('x'.repeat(130), 10), `${'x'.repeat(9)}…`);
  assert.equal(failLine('abc', 3), 'abc');
});

test('botSide: the sidebar lists every bot in the Bots view, else SIDE_ROWS', () => {
  assert.equal(sideCap(true), Infinity);
  assert.equal(sideCap(false), SIDE_ROWS);
  assert.deepEqual(sideRows([1, 2, 3, 4, 5, 6, 7], sideCap(true)), { shown: [1, 2, 3, 4, 5, 6, 7], more: 0 });
});

test('botSide: a folded dot says how near the next run is: now within 5 minutes (or overdue), soon within the hour, else far', () => {
  const now = Date.parse('2026-12-10T05:00:00.000Z');
  const at = (min: number) => new Date(now + min * 60_000).toISOString();
  assert.deepEqual([DOT_NOW_MIN, DOT_SOON_MIN], [5, 60]);
  assert.deepEqual([-3, 0, 5, 5.01, 60, 61, 600].map((m) => dotStage('idle', at(m), now)), ['now', 'now', 'now', 'soon', 'soon', 'far', 'far']);
  assert.equal(dotStage('waiting', at(30), now), 'soon');
  assert.equal(dotStage('idle', null, now), 'far');
  assert.equal(dotStage('idle', 'not a time', now), 'far');
});

test('botSide: a folded dot shows its state over the time: working, failing, waiting for the user, held by a limit, paused', () => {
  const now = Date.parse('2026-12-10T05:00:00.000Z');
  const soon = '2026-12-10T05:02:00.000Z';
  const st: BotState[] = ['working', 'error', 'approval', 'setup', 'needs', 'limit', 'paused'];
  assert.deepEqual(st.map((s) => dotStage(s, soon, now)), ['run', 'err', 'user', 'user', 'user', 'held', 'off']);
});

test('botSide: the time left to a run is Now once due, minutes, hours and minutes, then days and hours', () => {
  const now = Date.parse('2026-12-10T05:00:00.000Z');
  const at = (min: number) => new Date(now + min * 60_000).toISOString();
  assert.deepEqual(timeLeft(at(-1), now), { k: 'now' });
  assert.deepEqual(timeLeft(at(0), now), { k: 'now' });
  assert.deepEqual(timeLeft(at(6.5), now), { k: 'm', m: 7 });
  assert.deepEqual(timeLeft(at(59), now), { k: 'm', m: 59 });
  assert.deepEqual(timeLeft(at(60), now), { k: 'h', h: 1, m: 0 });
  assert.deepEqual(timeLeft(at(185), now), { k: 'h', h: 3, m: 5 });
  assert.deepEqual(timeLeft(at(24 * 60 + 150), now), { k: 'd', d: 1, h: 2 });
  assert.equal(timeLeft('bad', now), null);
});
