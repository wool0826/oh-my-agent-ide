import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  botTabs, byteSize, filterRuns, filterTriggerRuns, isRunAt, numbered, outStamp, prunedOut, rollbackError, runAnalysis, runCounts, runKind, runResult, runSecs, shownTab, stateMark,
  triggerCounts, triggerResult, turnMs, turnTasks, turnTime,
} from '../src/shared/botRuns';
import { analysesToday, type WatchRun } from '../src/shared/botWatch';
import { tr, type Key } from '../src/shared/i18n';

const run = (r: Partial<WatchRun>): WatchRun => ({
  at: '2026-12-10T05:00:00.000Z', ms: 400, exit: 0, timedOut: false, bytes: 120, truncated: false, hash: 'h', changed: false,
  analysis: null, pending: false, error: null, stderr: '', ...r,
});
const watch = { version: 3, sha256: 'x', nextRunAt: null };

test('botRuns: a run is a change, the same, or a failure', () => {
  assert.equal(runKind(run({ changed: true })), 'changed');
  assert.equal(runKind(run({})), 'same');
  assert.equal(runKind(run({ error: 'timeout', changed: false })), 'fail');
});

test('botRuns: the filter keeps changes or failures, and counts each', () => {
  const runs = [run({ changed: true }), run({}), run({ error: 'exit', exit: 1 }), run({ changed: true })];
  assert.equal(filterRuns(runs, 'all').length, 4);
  assert.equal(filterRuns(runs, 'changed').length, 2);
  assert.deepEqual(filterRuns(runs, 'failed').map((r) => r.exit), [1]);
  assert.deepEqual(runCounts(runs), { all: 4, changed: 2, failed: 1 });
});

test('botRuns: the result column names how a run failed; changed files read as one', () => {
  assert.equal(runResult(run({ changed: true })), 'changed');
  assert.equal(runResult(run({ error: 'changed' })), 'files');
  assert.equal(runResult(run({ error: 'manifest' })), 'files');
  assert.equal(runResult(run({ error: 'spawn' })), 'spawn');
  assert.equal(runResult(run({ error: 'cli', cli: ['sentry-cli'] })), 'cli');
  // Each result has words in both languages.
  for (const k of ['changed', 'same', 'timeout', 'exit', 'spawn', 'secret', 'files', 'io']) {
    for (const lang of ['en', 'ko'] as const) assert.ok(tr(lang, `bot.runs.r.${k}` as Key, { code: 1 }));
  }
});

test('botRuns: the analysis column shows the task, the Dispatcher, or why a finding waits', () => {
  assert.deepEqual(runAnalysis(run({ analysis: 'T-0042', changed: true })), { task: 'T-0042' });
  assert.equal(runAnalysis(run({ analysis: 'dispatcher' })), 'dispatcher');
  assert.deepEqual(runAnalysis(run({ changed: true, held: 'cooldown', pending: true })), { held: 'cooldown' });
  assert.deepEqual(runAnalysis(run({ changed: true })), { held: 'retry' });
  assert.equal(runAnalysis(run({})), null);
  assert.equal(runAnalysis(run({ error: 'exit', pending: true })), null);
});

test('botRuns: times in seconds and sizes in B, KB or MB', () => {
  assert.equal(runSecs(420), '0.4s');
  assert.equal(runSecs(12_600), '13s');
  assert.equal(byteSize(512), '512 B');
  assert.equal(byteSize(2048), '2.0 KB');
  assert.equal(byteSize(3 * 1024 * 1024), '3.0 MB');
});

test('botRuns: a run\'s output file is named by its time', () => {
  assert.equal(outStamp('2026-12-10T05:00:00.000Z'), '2026-12-10T05-00-00-000Z');
});

test('botRuns: only a run\'s ISO time can name an output to read', () => {
  assert.ok(isRunAt('2026-12-10T05:00:00.000Z'));
  assert.ok(!isRunAt('2026-12-10T05:00:00.000Z/x'));
  assert.ok(!isRunAt('..\\last'));
  assert.ok(!isRunAt(''));
});

test('botRuns: the out folder keeps the newest runs, each with its base, and last.txt and base.txt', () => {
  const files = ['a.txt', 'a-base.txt', 'b.txt', 'c.txt', 'c-base.txt', 'last.txt', 'base.txt'];
  assert.deepEqual(prunedOut(files, 2), ['a.txt', 'a-base.txt']);
  assert.deepEqual(prunedOut(files, 3), []);
  assert.deepEqual(prunedOut(files, 0), ['a.txt', 'a-base.txt', 'b.txt', 'c.txt', 'c-base.txt']);
});

test('botRuns: a bot with a script has every tab, one with triggers only Overview, Runs and Memory; an unknown tab falls back to the overview', () => {
  assert.deepEqual(botTabs({}), ['overview', 'runs', 'memory']);
  assert.deepEqual(botTabs({ watch }), ['overview', 'runs', 'script', 'tools', 'memory']);
  assert.equal(shownTab({}, 'memory'), 'memory');
  assert.equal(shownTab({ watch }, 'runs'), 'runs');
  assert.equal(shownTab({}, 'runs'), 'runs');
  assert.equal(shownTab({}, 'tools'), 'overview');
  assert.equal(shownTab({}, 'script'), 'overview');
  assert.equal(shownTab({ watch }, 'nope'), 'overview');
});

test('botRuns: the sidebar marks a changed script with a lock and a failing one with an alert', () => {
  assert.equal(stateMark('approval'), 'lock');
  assert.equal(stateMark('error'), 'alert');
  assert.equal(stateMark('needs'), null);
  assert.equal(stateMark('idle'), null);
});

test('botRuns: an earlier version comes back only as it was approved', () => {
  const approved = { 1: { sha256: 'a' }, 2: { sha256: 'b' } };
  assert.equal(rollbackError(2, 3, approved, 'b'), null);
  assert.equal(rollbackError(3, 3, approved, 'c'), 'current');
  assert.equal(rollbackError(2, 3, approved, 'x'), 'changed');
  assert.equal(rollbackError(2, 3, approved, null), 'changed');
  assert.equal(rollbackError(1, 3, {}, 'a'), 'unknown');
});

test('botRuns: a file shows as numbered lines, CRLF as LF, no line after the last newline', () => {
  assert.deepEqual(numbered('a\r\nb\n'), [{ n: 1, t: 'a' }, { n: 2, t: 'b' }]);
  assert.deepEqual(numbered(''), [{ n: 1, t: '' }]);
});

test('botRuns: the analyses counted today start again on a new day', () => {
  const now = new Date(2026, 11, 10, 12);
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  assert.equal(analysesToday({ analyses: { day, n: 2 } }, now), 2);
  assert.equal(analysesToday({ analyses: { day: '2026-12-09', n: 5 } }, now), 0);
  assert.equal(analysesToday({}, now), 0);
});

const turn = (at: string, end: string, ok = true) => ({ at, end, auto: 'a1', chat: 'c1', ok });

test('botRuns: a trigger bot\'s Runs filter keeps the turns that ended well, or the others, and counts each', () => {
  const runs = [turn('2026-12-10T05:00:00.000Z', '2026-12-10T05:04:00.000Z'), turn('2026-12-10T04:00:00.000Z', '2026-12-10T04:01:00.000Z', false), turn('2026-12-10T03:00:00.000Z', '2026-12-10T03:02:00.000Z')];
  assert.equal(filterTriggerRuns(runs, 'all').length, 3);
  assert.deepEqual(filterTriggerRuns(runs, 'done').map((r) => r.at.slice(11, 13)), ['05', '03']);
  assert.deepEqual(filterTriggerRuns(runs, 'failed').map((r) => r.at.slice(11, 13)), ['04']);
  assert.deepEqual(triggerCounts(runs), { all: 3, done: 2, failed: 1, ask: 0 });
  assert.deepEqual(triggerCounts([]), { all: 0, done: 0, failed: 0, ask: 0 });
});

test('botRuns: questions the user asked are under Ask and All only, not under Done or Failed (T-0347)', () => {
  const ask = (at: string, ok = true) => ({ ...turn(at, at, ok), auto: '', ask: true as const });
  const runs = [ask('2026-12-10T06:00:00.000Z'), turn('2026-12-10T05:00:00.000Z', '2026-12-10T05:04:00.000Z'), ask('2026-12-10T04:30:00.000Z', false), turn('2026-12-10T04:00:00.000Z', '2026-12-10T04:01:00.000Z', false)];
  assert.deepEqual(filterTriggerRuns(runs, 'ask').map((r) => r.at.slice(11, 16)), ['06:00', '04:30']);
  assert.deepEqual(filterTriggerRuns(runs, 'done').map((r) => r.at.slice(11, 16)), ['05:00']);
  assert.deepEqual(filterTriggerRuns(runs, 'failed').map((r) => r.at.slice(11, 16)), ['04:00']);
  assert.equal(filterTriggerRuns(runs, 'all').length, 4);
  assert.deepEqual(triggerCounts(runs), { all: 4, done: 1, failed: 1, ask: 2 });
});

test('botRuns: a turn lasts from when it fired to its end, never less than nothing, in s, m or h m', () => {
  assert.equal(turnMs(turn('2026-12-10T05:00:00.000Z', '2026-12-10T05:04:00.000Z')), 240_000);
  assert.equal(turnMs(turn('2026-12-10T05:00:00.000Z', '2026-12-10T04:00:00.000Z')), 0);
  assert.equal(turnMs(turn('x', '2026-12-10T04:00:00.000Z')), 0);
  assert.equal(turnTime(4_200), '4.2s');
  assert.equal(turnTime(42_000), '42s');
  assert.equal(turnTime(240_000), '4m');
  assert.equal(turnTime(125 * 60_000), '2h 5m');
});

test('botRuns: the tasks of a turn are the bot\'s tasks created while it ran, oldest first', () => {
  const r = turn('2026-12-10T05:00:00.000Z', '2026-12-10T05:04:00.000Z');
  const x = (id: string, botId: string | null, createdAt: string) => ({ id, botId, createdAt });
  const tasks = [x('T-3', 'b', '2026-12-10T05:03:00.000Z'), x('T-1', 'b', '2026-12-10T05:01:00.000Z'), x('T-2', 'other', '2026-12-10T05:02:00.000Z'),
    x('T-0', 'b', '2026-12-10T04:59:59.000Z'), x('T-9', 'b', '2026-12-10T05:05:00.000Z')];
  assert.deepEqual(turnTasks(r, 'b', tasks).map((t) => t.id), ['T-1', 'T-3']);
});

test('botRuns: a run its precheck skipped is neither done nor failed, and shows under All only', () => {
  const skipped = { ...turn('2026-12-10T06:00:00.000Z', '2026-12-10T06:00:00.000Z', false), chat: '', skipped: { exit: 1, tail: 'no failure' } };
  const runs = [skipped, turn('2026-12-10T05:00:00.000Z', '2026-12-10T05:04:00.000Z'), turn('2026-12-10T04:00:00.000Z', '2026-12-10T04:01:00.000Z', false)];
  assert.deepEqual(runs.map(triggerResult), ['skipped', 'done', 'failed']);
  assert.deepEqual(triggerCounts(runs), { all: 3, done: 1, failed: 1, ask: 0 });
  assert.deepEqual(filterTriggerRuns(runs, 'failed').map((r) => r.at.slice(11, 13)), ['04']);
});
