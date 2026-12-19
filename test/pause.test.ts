import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canPause, clearPause, inProgressRow, isPaused, markPaused, pauseAction, pauseRefusal, resumeRefusal } from '../src/shared/pause';
import { busyElsewhere, canStart, slotsUsed, waitStep } from '../src/shared/slots';
import { busyPrs, readyToMerge } from '../src/shared/prMerge';
import { openTask } from '../src/shared/currentTask';
import { statusWord } from '../src/shared/workerState';
import type { Task } from '../src/shared/types';

const task = (over: Partial<Task> = {}): Task => ({
  id: 'T-1', title: 'Fix', prompt: '', kind: 'code', repo: 'app', workerId: 'W-1', status: 'running', branch: 'agent/t-1',
  prUrl: null, prState: null, summary: null, files: [], createdAt: '2026-12-19T00:00:00Z', updatedAt: '2026-12-19T00:00:00Z',
  finishedAt: null, reviewSyncedAt: null, seenCommentIds: [], ...over,
});

test('pause: a running or waiting task can be paused, one that has not started or is over cannot', () => {
  assert.equal(canPause(task()), true);
  assert.equal(canPause(task({ status: 'waiting' })), true);
  assert.equal(pauseRefusal(task({ status: 'queued' })), 'notStarted');
  assert.equal(pauseRefusal(task({ status: 'blocked' })), 'notStarted');
  assert.equal(pauseRefusal(task({ status: 'pr_open' })), 'over');
  assert.equal(pauseRefusal(task({ status: 'paused' })), 'already');
  assert.equal(pauseRefusal(task({ workerId: null })), 'over');
  assert.equal(pauseRefusal(null), 'none');
});

test('pause: only a paused task can be resumed', () => {
  assert.equal(resumeRefusal(task({ status: 'paused' })), null);
  assert.equal(resumeRefusal(task()), 'notPaused');
  assert.equal(resumeRefusal(undefined), 'none');
});

test('pause: a paused task gives its Worker slot back when the setting says so', () => {
  const x = task();
  const other = task({ id: 'T-2', workerId: 'W-2' });
  assert.equal(slotsUsed([x, other]), 2);
  markPaused(x, true, '2026-12-19T01:00:00Z');
  assert.equal(isPaused(x), true);
  assert.equal(x.pausedAt, '2026-12-19T01:00:00Z');
  assert.equal(slotsUsed([x, other]), 1);
  assert.equal(canStart([x, other], 'W-3', 2), true);
});

test('pause: with the setting off a paused task keeps its slot', () => {
  const x = task();
  markPaused(x, false);
  assert.equal(slotsUsed([x]), 1);
  assert.equal(canStart([x], 'W-3', 1), false);
});

test('pause: the wait timer leaves a paused task alone, so its slot is not handed back or taken again', () => {
  const x = task({ status: 'waiting', waitingSince: '2026-12-19T00:00:00Z' });
  markPaused(x, false);
  assert.equal(x.waitingSince, null);
  assert.equal(waitStep(x, Date.parse('2026-12-19T05:00:00Z'), 10), null);
  markPaused(x, true);
  assert.equal(waitStep(x, Date.parse('2026-12-19T05:00:00Z'), 10), null);
});

test('pause: a paused task stays its Worker\'s open task, so the Worker takes no other one meanwhile', () => {
  const x = task({ status: 'paused' });
  const next = task({ id: 'T-2', status: 'queued' });
  assert.equal(openTask({ taskIds: ['T-1'] }, () => x), x);
  assert.equal(busyElsewhere([x, next], 'W-1', 'T-2'), true);
});

test('pause: a paused task\'s PR is never merged until it is resumed', () => {
  const x = task({ status: 'paused', prUrl: 'https://github.com/o/r/pull/7', prState: 'OPEN', prChecks: { ci: 'passing', failed: [], conflicts: false, review: null } });
  assert.ok(busyPrs([x]).has('https://github.com/o/r/pull/7'));
  assert.deepEqual(readyToMerge([x]), []);
  assert.deepEqual(readyToMerge([{ ...x, status: 'pr_open' }]).map((y) => y.id), ['T-1']);
});

test('pause: resuming clears the pause, and the task holds a slot again once it runs', () => {
  const x = task();
  markPaused(x, true);
  clearPause(x);
  x.status = 'running';
  assert.equal(x.pausedAt, null);
  assert.equal(slotsUsed([x]), 1);
});

test('pause: a Worker at work offers Pause, a paused one Resume and stays listed with the work in progress', () => {
  assert.equal(pauseAction({ status: 'running', request: null }, task()), 'pause');
  assert.equal(pauseAction({ status: 'idle', request: null }, task({ status: 'paused' })), 'resume');
  assert.equal(pauseAction({ status: 'idle', request: null }, task({ status: 'pr_open' })), null);
  assert.equal(pauseAction({ status: 'running', request: null }, task({ status: 'queued' })), null);
  assert.equal(inProgressRow({ status: 'idle', request: null }, task({ status: 'paused' })), true);
  assert.equal(inProgressRow({ status: 'idle', request: null }, task({ status: 'done' })), false);
});

test('pause: the Dispatcher Worker list calls a Worker with a paused task paused, not idle', () => {
  assert.equal(statusWord({ status: 'idle', request: null, stalledAt: null }, task({ status: 'paused' })), 'paused');
});
