import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  botTabs, byteSize, filterRuns, isRunAt, numbered, outStamp, prunedOut, rollbackError, runAnalysis, runCounts, runKind, runResult, runSecs, shownTab, stateMark,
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

test('botRuns: only a bot with a script has tabs, and an unknown tab falls back to the overview', () => {
  assert.deepEqual(botTabs({}), []);
  assert.deepEqual(botTabs({ watch }), ['overview', 'runs', 'script']);
  assert.equal(shownTab({ watch }, 'runs'), 'runs');
  assert.equal(shownTab({}, 'runs'), 'overview');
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
