// T-0339: a bot's last run, Needs setup, the usage-limit wait and its memory against the budget.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOT_RUNS_KEEP, botState, withRun } from '../src/shared/bots';
import { lastRun, stateMark } from '../src/shared/botRuns';
import { STATE_RANK, botsBadge, limitWait, nextRun, sideOrder } from '../src/shared/botSide';
import { dueWatches, missingSecrets, runAfterSetup, watchTrouble, type WatchRun } from '../src/shared/botWatch';
import { botWaitOf, limitedBots } from '../src/shared/autoRuns';
import { MEM_BUDGET, budgetLabel, overBudget } from '../src/shared/memoryBudget';
import type { Bot, BotRun, BotWatch } from '../src/shared/types';

const home = { needs: [], progress: [], waiting: [] };
const watch = (w: Partial<BotWatch> = {}): BotWatch => ({ version: 1, sha256: 'x', nextRunAt: '2026-12-12T09:00:00.000Z', ...w });
const run = (at: string, ok = true): BotRun => ({ at, end: at, auto: 'a1', chat: `c-${at}`, ok });
const wrun = (at: string, r: Partial<WatchRun> = {}): WatchRun => ({
  at, ms: 10, exit: 0, timedOut: false, bytes: 1, truncated: false, hash: 'h', changed: false, analysis: null, pending: false, error: null, stderr: '', ...r,
});

test('botWatch: the secrets with no value are those of the manifest not kept, in its order', () => {
  assert.deepEqual(missingSecrets(['B', 'A', 'C'], ['C', 'X']), ['B', 'A']);
  assert.deepEqual(missingSecrets(['A'], ['A']), []);
  assert.deepEqual(missingSecrets([], []), []);
});

test('botWatch: a secret with no value is Needs setup, after a changed script and before failing', () => {
  assert.equal(watchTrouble(watch({ missing: ['TOKEN'], fails: 5 })), 'setup');
  assert.equal(watchTrouble(watch({ missing: ['TOKEN'], blocked: true })), 'approval');
  assert.equal(watchTrouble(watch({ missing: [], fails: 5 })), 'error');
  assert.equal(watchTrouble(watch({ missing: [] })), null);
});

test('botWatch: a required program not installed is Needs setup, before failing', () => {
  assert.equal(watchTrouble(watch({ noCli: ['sentry-cli'], fails: 5 })), 'setup');
  assert.equal(watchTrouble(watch({ noCli: ['sentry-cli'], blocked: true })), 'approval');
  assert.equal(watchTrouble(watch({ noCli: [], fails: 5 })), 'error');
});

test('botWatch: a script runs at once when its last missing program is there, else as planned', () => {
  const now = new Date('2026-12-12T10:00:00.000Z');
  const at = '2026-12-12T10:40:00.000Z';
  assert.equal(runAfterSetup({ noCli: ['a', 'b'], nextRunAt: at }, [], now), now.toISOString());
  assert.equal(runAfterSetup({ noCli: ['a', 'b'], nextRunAt: at }, ['b'], now), at);
  assert.equal(runAfterSetup({ nextRunAt: at }, [], now), at);
});

test('botWatch: a script with a secret to set or a program missing is not run by its timer', () => {
  const now = new Date('2026-12-12T10:00:00.000Z');
  const bots = [
    { id: 'a', paused: false, watch: watch({ missing: ['TOKEN'] }) },
    { id: 'c', paused: false, watch: watch({ noCli: ['sentry-cli'] }) },
    { id: 'b', paused: false, watch: watch() },
  ];
  assert.deepEqual(dueWatches(bots, now, new Set(), 3), ['b']);
});

test('bots: Needs setup goes before failing and decisions; a usage-limit wait after decisions, before work', () => {
  const b = { paused: false, watch: watch({ missing: ['TOKEN'], fails: 3 }) };
  assert.equal(botState(b, home), 'setup');
  assert.equal(botState({ paused: true, watch: b.watch }, home), 'paused');
  const busy = { needs: [], progress: [{}] as never[], waiting: [] };
  assert.equal(botState({ paused: false }, busy, true), 'limit');
  assert.equal(botState({ paused: false }, busy), 'working');
  assert.equal(botState({ paused: false }, { ...home, needs: [{}] as never[] }, true), 'needs');
});

test('bots: a trigger run goes first and the oldest past the cap go', () => {
  assert.deepEqual(withRun(undefined, run('a')), [run('a')]);
  const many = Array.from({ length: BOT_RUNS_KEEP }, (_, i) => run(`r${i}`));
  const next = withRun(many, run('new'));
  assert.equal(next.length, BOT_RUNS_KEEP);
  assert.equal(next[0].at, 'new');
  assert.equal(next.at(-1)!.at, `r${BOT_RUNS_KEEP - 2}`);
});

test('botRuns: the last run is the script\'s newest run, else the triggers\' newest turn', () => {
  const trig: Pick<Bot, 'watch' | 'runs'> = { runs: [run('2026-12-11T06:02:00.000Z', false), run('2026-12-10T06:02:00.000Z')] };
  assert.deepEqual(lastRun(trig, undefined), { at: '2026-12-11T06:02:00.000Z', ok: false, result: 'failed', exit: null, chat: 'c-2026-12-11T06:02:00.000Z' });
  assert.equal(lastRun({ runs: [run('x')] }, undefined)!.result, 'done');
  assert.equal(lastRun({}, undefined), null);
  // A question the user asked is not the bot's run (T-0347).
  assert.equal(lastRun({ runs: [{ ...run('q'), auto: '', ask: true }, run('t', false)] }, undefined)!.at, 't');
  assert.equal(lastRun({ runs: [{ ...run('q'), auto: '', ask: true }] }, undefined), null);
  // A script's runs come from its own file; before they are read there is none, whatever the triggers did.
  const script: Pick<Bot, 'watch' | 'runs'> = { watch: watch(), runs: [run('t')] };
  assert.equal(lastRun(script, undefined), null);
  assert.deepEqual(lastRun(script, [wrun('s2', { error: 'exit', exit: 1 }), wrun('s1')]), { at: 's2', ok: false, result: 'exit', exit: 1, chat: null });
  assert.equal(lastRun(script, [wrun('s3', { changed: true })])!.result, 'changed');
  // A run held by a missing program names it (T-0340).
  assert.deepEqual(lastRun(script, [wrun('s4', { error: 'cli', exit: null, cli: ['sentry-cli'] })]), { at: 's4', ok: false, result: 'cli', exit: null, chat: null, cli: ['sentry-cli'] });
});

test('botRuns: Needs setup is marked with a key', () => {
  assert.equal(stateMark('setup'), 'key');
  assert.equal(stateMark('limit'), null);
});

test('botSide: Needs setup counts on the rail as a decision does; a usage-limit wait does not', () => {
  assert.deepEqual(botsBadge(['setup', 'limit', 'idle']), { n: 1, tone: 'ask' });
  assert.deepEqual(botsBadge(['setup', 'error']), { n: 2, tone: 'err' });
  assert.equal(botsBadge(['limit']), null);
});

test('botSide: Needs setup and the usage-limit wait sit among the states by how much they need the user', () => {
  assert.deepEqual(sideOrder([{ state: 'limit' }, { state: 'idle' }, { state: 'setup' }, { state: 'needs' }, { state: 'error' }]).map((x) => x.state),
    ['error', 'setup', 'needs', 'limit', 'idle']);
  assert.equal(STATE_RANK.length, 9);
});

test('botSide: a script with a secret to set or a program missing has no next run of its own; its triggers still do', () => {
  const at = '2026-12-12T09:00:00.000Z';
  assert.equal(nextRun({ paused: false, watch: watch({ missing: ['T'], nextRunAt: at }) }, []), null);
  assert.equal(nextRun({ paused: false, watch: watch({ noCli: ['x'], nextRunAt: at }) }, []), null);
  assert.equal(nextRun({ paused: false, watch: watch({ missing: ['T'], nextRunAt: at }) }, [{ at: '2026-12-13T09:00:00.000Z' }]), '2026-12-13T09:00:00.000Z');
});

test('botSide: a bot waits for a limit only when the wait names it', () => {
  const wait = { bots: ['a'], until: '2026-12-12T00:00:00.000Z', off: false };
  assert.deepEqual(limitWait('a', wait), { until: wait.until, off: false });
  assert.equal(limitWait('b', wait), null);
  assert.equal(limitWait('a', null), null);
});

test('autoRuns: the bots on hold are the cut-off turn\'s, and the waiting ones only while no account can run', () => {
  assert.deepEqual(limitedBots(['a'], ['b', 'a'], true), ['a', 'b']);
  assert.deepEqual(limitedBots(['a'], ['b'], false), ['a']);
  assert.deepEqual(limitedBots([], ['b'], false), []);
});

test('autoRuns: the bots wait until the account resets, with no time while every account is off', () => {
  const at = Date.parse('2026-12-12T09:00:00.000Z');
  const base = { parked: [], waiting: ['a', ''], cutOff: false, nextFree: null };
  assert.deepEqual(botWaitOf({ ...base, wait: { kind: 'limit', at, id: 'x' } }), { bots: ['a'], until: '2026-12-12T09:00:00.000Z', off: false });
  assert.deepEqual(botWaitOf({ ...base, wait: { kind: 'off' } }), { bots: ['a'], until: null, off: true });
  assert.deepEqual(botWaitOf({ ...base, wait: { kind: 'pause', at, id: 'x' } }), { bots: ['a'], until: '2026-12-12T09:00:00.000Z', off: true });
  assert.equal(botWaitOf({ ...base, wait: null }), null);
  // A cut-off turn waits for the first account to free up.
  assert.deepEqual(botWaitOf({ ...base, parked: ['p'], cutOff: true, wait: null, nextFree: at }), { bots: ['p', 'a'], until: '2026-12-12T09:00:00.000Z', off: false });
});

test('memoryBudget: a bot file over its budget is marked, one at or under it is not', () => {
  assert.equal(overBudget(MEM_BUDGET.bot + 1, MEM_BUDGET.bot), true);
  assert.equal(overBudget(MEM_BUDGET.bot, MEM_BUDGET.bot), false);
  assert.equal(overBudget(10_000, null), false);
  assert.equal(budgetLabel(1620, MEM_BUDGET.bot), '1,620/1,500');
});

test('botStatus: a bot\'s last run skipped by its precheck reads as skipped, not as a failure, with its exit', () => {
  const at = '2026-12-12T06:00:00.000Z';
  assert.deepEqual(lastRun({ runs: [{ at, end: at, auto: 'a', chat: '', ok: false, skipped: { exit: 1, tail: '' } }] }, undefined), { at, ok: true, result: 'skipped', exit: 1, chat: null });
});
