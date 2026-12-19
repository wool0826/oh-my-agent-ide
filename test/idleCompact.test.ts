import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDLE_COMPACT_AFTER, IDLE_COMPACT_UNTIL, idleCompactSkip, type IdleCompactCtx } from '../src/shared/idleCompact';
import { WORKER_TASK_COMPACT } from '../src/shared/context';
import type { Task, Worker } from '../src/shared/types';

const NOW = Date.parse('2026-12-19T12:00:00Z');
const minAgo = (n: number) => new Date(NOW - n * 60_000).toISOString();
const OK: IdleCompactCtx = { live: true, accountFree: true, nearLimit: false };

function worker(patch: Partial<Worker> = {}): Worker {
  return {
    id: 'W-01', title: 'W-01', model: 'claude-opus-5-5', accountId: 'a', sessionId: 's', cwd: '/w', repo: 'demo', status: 'idle', statusText: '',
    contextTokens: 190_000, taskIds: ['T-1'], createdAt: '', lastActiveAt: minAgo(35), knowledge: '',
    ...patch,
  };
}

const done = { id: 'T-1', title: 't', summary: null, repo: 'demo', workerId: 'W-01', status: 'done' } as Pick<Task, 'id' | 'title' | 'summary' | 'repo' | 'status' | 'workerId'>;

test('idleCompact: an idle Claude Worker at 190K, 35 min after its task, on a free account, is compacted', () => {
  assert.equal(idleCompactSkip(worker(), [done], OK, NOW), null);
  assert.equal(idleCompactSkip(worker({ contextTokens: WORKER_TASK_COMPACT }), [done], OK, NOW), null);
});

test('idleCompact: only between 30 and 55 minutes idle, while the 1-hour prompt cache is warm', () => {
  assert.equal(IDLE_COMPACT_AFTER, 30 * 60_000);
  assert.equal(IDLE_COMPACT_UNTIL, 55 * 60_000);
  assert.equal(idleCompactSkip(worker({ lastActiveAt: minAgo(29) }), [done], OK, NOW), 'idle too short', 'a follow-up still finds the whole task');
  assert.equal(idleCompactSkip(worker({ lastActiveAt: minAgo(30) }), [done], OK, NOW), null);
  assert.equal(idleCompactSkip(worker({ lastActiveAt: minAgo(54) }), [done], OK, NOW), null);
  assert.equal(idleCompactSkip(worker({ lastActiveAt: minAgo(55) }), [done], OK, NOW), 'cache cold');
  assert.equal(idleCompactSkip(worker({ lastActiveAt: minAgo(600) }), [done], OK, NOW), 'cache cold', 'likely never used again, or archived');
});

test('idleCompact: a context under the task-start threshold is left alone', () => {
  assert.equal(idleCompactSkip(worker({ contextTokens: WORKER_TASK_COMPACT - 1 }), [done], OK, NOW), 'small context');
});

test('idleCompact: a busy, compacting, archived or failed Worker, or one with work open or queued, is left alone', () => {
  assert.equal(idleCompactSkip(worker({ status: 'running' }), [done], OK, NOW), 'busy');
  assert.equal(idleCompactSkip(worker({ compactingSince: minAgo(1) }), [done], OK, NOW), 'compacting its context');
  assert.equal(idleCompactSkip(worker({ status: 'archived' }), [done], OK, NOW), 'archived');
  assert.equal(idleCompactSkip(worker({ status: 'error' }), [done], OK, NOW), 'stopped with an error');
  for (const status of ['queued', 'blocked', 'paused', 'waiting'] as const) {
    assert.equal(idleCompactSkip(worker(), [done, { ...done, id: 'T-2', status }], OK, NOW), 'has open work', status);
  }
  assert.equal(idleCompactSkip(worker(), [{ ...done, status: 'pr_open' }], OK, NOW), null, 'a PR in review: the summary keeps its state');
});

test('idleCompact: a Codex Worker is never compacted by the app', () => {
  assert.equal(idleCompactSkip(worker({ model: 'gpt-5.5-codex' }), [done], OK, NOW), 'not compacted by the app');
});

test('idleCompact: no open session, an account held by a limit or past the usage warning: left to the next task', () => {
  assert.equal(idleCompactSkip(worker(), [done], { ...OK, live: false }, NOW), 'no open session');
  assert.equal(idleCompactSkip(worker(), [done], { ...OK, accountFree: false }, NOW), 'account held');
  assert.equal(idleCompactSkip(worker(), [done], { ...OK, nearLimit: true }, NOW), 'near the usage limit');
});

test('idleCompact: one that failed is not asked again until a new task or 20K more context', () => {
  const tried = { task: 'T-1', tokens: 190_000 };
  assert.equal(idleCompactSkip(worker(), [done], { ...OK, tried }, NOW), 'tried already', 'a failed compaction left 190K');
  assert.equal(idleCompactSkip(worker({ contextTokens: 210_000 }), [done], { ...OK, tried }, NOW), null, 'a follow-up added 20K');
  assert.equal(idleCompactSkip(worker({ taskIds: ['T-1', 'T-2'] }), [done], { ...OK, tried }, NOW), null, 'a new task since');
});
