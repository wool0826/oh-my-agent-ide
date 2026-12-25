import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVE, answerResumes, AT_WORK, callers, canReopen, CURRENT, DELIVERED, ENDED, FELL_THROUGH, FINISHED, isMerged, KEEPS_AWAKE, moveLine, prSettled, QUEUED,
  REOPEN_MS, setStatus, statusMoves, takesFeedback, UNDER_WAY, UNFINISHED, workSettled,
} from '../src/shared/taskStatus';
import type { Task, TaskStatus } from '../src/shared/types';

const NOW = Date.parse('2026-11-26T12:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();

function task(patch: Partial<Task> = {}): Task {
  return {
    id: 'T-1', title: 'Task', prompt: '', kind: 'code', repo: 'demo', workerId: 'W-01', status: 'running',
    branch: 'agent/t-1', prUrl: null, prState: null, summary: null, files: [],
    createdAt: '', updatedAt: '', finishedAt: null, reviewSyncedAt: null, seenCommentIds: [], afterTaskId: null,
    ...patch,
  };
}

// Every status, checked by the compiler: a new one fails here until it is placed in the groups.
const EVERY: Record<TaskStatus, true> = { blocked: true, queued: true, running: true, waiting: true, paused: true, pr_open: true, done: true, failed: true, cancelled: true };
const ALL = Object.keys(EVERY) as TaskStatus[];
const members = (g: ReadonlySet<TaskStatus>) => [...g].sort();

test('taskStatus: each group holds exactly its statuses', () => {
  assert.deepEqual(members(AT_WORK), ['running', 'waiting']);
  assert.deepEqual(members(UNDER_WAY), ['paused', 'running', 'waiting']);
  assert.deepEqual(members(QUEUED), ['blocked', 'queued']);
  assert.deepEqual(members(ACTIVE), ['blocked', 'paused', 'queued', 'running', 'waiting']);
  assert.deepEqual(members(CURRENT), ['paused', 'queued', 'running', 'waiting']);
  assert.deepEqual(members(KEEPS_AWAKE), ['blocked', 'queued', 'running', 'waiting']);
  assert.deepEqual(members(DELIVERED), ['done', 'pr_open']);
  assert.deepEqual(members(FELL_THROUGH), ['cancelled', 'failed']);
  assert.deepEqual(members(ENDED), ['cancelled', 'done', 'failed', 'pr_open']);
  assert.deepEqual(members(FINISHED), ['cancelled', 'done', 'failed']);
  assert.deepEqual(members(UNFINISHED), ['blocked', 'paused', 'pr_open', 'queued', 'running', 'waiting']);
});

test('taskStatus: every status is either active or ended, and either finished or not', () => {
  for (const s of ALL) {
    assert.notEqual(ACTIVE.has(s), ENDED.has(s), s);
    assert.notEqual(FINISHED.has(s), UNFINISHED.has(s), s);
  }
});

test('taskStatus: a task is merged by its PR or by its branch in a local-only repository', () => {
  assert.equal(isMerged({ prState: 'MERGED' }), true);
  assert.equal(isMerged({ prState: null, mergeCommit: 'abc1234' }), true);
  assert.equal(isMerged({ prState: 'OPEN' }), false);
  assert.equal(isMerged({ prState: 'CLOSED', mergeCommit: null }), false);
  assert.equal(isMerged({}), false);
});

test('taskStatus: a closed PR is settled but not merged, and a local merge settles the work, not a PR', () => {
  assert.deepEqual([{ prState: 'MERGED' }, { prState: 'CLOSED' }, { prState: 'OPEN' }, {}].map((x) => prSettled(x as Partial<Task>)), [true, true, false, false]);
  assert.equal(prSettled({ mergeCommit: 'abc1234' } as Partial<Task>), false);
  assert.deepEqual([{ prState: 'MERGED' }, { prState: 'CLOSED' }, { mergeCommit: 'abc1234' }, { prState: 'OPEN' }, {}].map((x) => workSettled(x as Partial<Task>)), [true, true, true, false, false]);
});

test('taskStatus: starting a wait starts its timer and names what it waits on', () => {
  const x = task({ slotReleased: true });
  setStatus(x, 'waiting', 'dispatcher', '2026-11-26T12:00:00.000Z');
  assert.equal(x.status, 'waiting');
  assert.equal(x.waitingOn, 'dispatcher');
  assert.equal(x.waitingSince, '2026-11-26T12:00:00.000Z');
  assert.equal(x.slotReleased, false);
});

test('taskStatus: ending a wait forgets its timer and released slot', () => {
  const x = task({ status: 'waiting', waitingOn: 'dispatcher', waitingSince: ago(60_000), slotReleased: true });
  setStatus(x, 'running');
  assert.equal(x.waitingSince, null);
  assert.equal(x.slotReleased, false);
  assert.equal(x.waitingOn, null);
});

test('taskStatus: a wait that goes on keeps its timer', () => {
  const since = ago(60_000);
  const x = task({ status: 'waiting', waitingSince: since, slotReleased: true });
  setStatus(x, 'waiting', null, '2026-11-26T13:00:00.000Z');
  assert.equal(x.waitingSince, since);
  assert.equal(x.slotReleased, true);
});

test('taskStatus: a follow-up reopens a task done, in review or failed within 3 days', () => {
  assert.equal(canReopen(task({ status: 'done', finishedAt: ago(1000) }), NOW), true);
  assert.equal(canReopen(task({ status: 'pr_open', prState: 'OPEN', finishedAt: ago(REOPEN_MS - 1000) }), NOW), true);
  assert.equal(canReopen(task({ status: 'failed', updatedAt: ago(1000) }), NOW), true);
});

test('taskStatus: an older task, one still open, or one whose PR was merged or closed is not reopened', () => {
  assert.equal(canReopen(null, NOW), false);
  assert.equal(canReopen(task({ status: 'done', finishedAt: ago(REOPEN_MS + 1000) }), NOW), false);
  assert.equal(canReopen(task({ status: 'done', finishedAt: null }), NOW), false);
  assert.equal(canReopen(task({ status: 'cancelled', finishedAt: ago(1000) }), NOW), false);
  assert.equal(canReopen(task({ status: 'pr_open', prState: 'MERGED', finishedAt: ago(1000) }), NOW), false);
  assert.equal(canReopen(task({ status: 'pr_open', prState: 'CLOSED', finishedAt: ago(1000) }), NOW), false);
});

test('taskStatus: a task merged in a local-only repository is not reopened (T-0601)', () => {
  assert.equal(canReopen(task({ status: 'done', finishedAt: ago(1000), mergeCommit: 'fcea9bcf' }), NOW), false);
});

test('taskStatus: held feedback goes to an open PR, and to a local-only branch not merged yet', () => {
  assert.equal(takesFeedback(task({ status: 'pr_open' }), false), true);
  assert.equal(takesFeedback(task({ status: 'done' }), true), true);
  assert.equal(takesFeedback(task({ status: 'done', mergeCommit: 'fcea9bcf' }), true), false);
  assert.equal(takesFeedback(task({ status: 'done' }), false), false);
  assert.equal(takesFeedback(task({ status: 'cancelled' }), true), false);
  assert.equal(takesFeedback(null, true), false);
});

test('taskStatus: statusMoves lists each status change once, with whether the task has a PR', () => {
  const seen = new Map<string, TaskStatus>();
  const a = task({ id: 'T-1', status: 'running' });
  const b = task({ id: 'T-2', status: 'blocked' });
  assert.deepEqual(statusMoves(seen, [a, b]), [], 'first sight is not a move');
  a.status = 'done';
  b.status = 'running';
  b.prUrl = 'https://github.com/o/r/pull/1';
  assert.deepEqual(statusMoves(seen, [a, b]), [{ id: 'T-1', from: 'running', to: 'done', pr: false }, { id: 'T-2', from: 'blocked', to: 'running', pr: true }]);
  assert.deepEqual(statusMoves(seen, [a, b]), []);
  statusMoves(seen, [b]);
  assert.deepEqual([...seen.keys()], ['T-2'], 'a task gone from the list is forgotten');
  assert.equal(moveLine({ id: 'T-1', from: 'running', to: 'done', pr: false }, 'finish < onResult'), 'task T-1 running -> done (PR: no) via finish < onResult');
});

test('taskStatus: callers names the functions below one on a stack, nearest first, without anonymous frames', () => {
  const stack = [
    'Error',
    '    at Store.logMoves (C:/app/dist/main.js:10:5)',
    '    at Store.changed (C:/app/dist/main.js:20:5)',
    '    at C:/app/dist/main.js:30:5',
    '    at Store.chat (C:/app/dist/main.js:35:5)',
    '    at fail (C:/app/dist/main.js:40:5)',
    '    at async WorkerManager.onResult (C:/app/dist/main.js:50:5)',
    '    at Array.forEach (<anonymous>)',
    '    at retryQueued (C:/app/dist/main.js:60:5)',
    '    at more (C:/app/dist/main.js:70:5)',
  ].join('\n');
  assert.equal(callers(stack, 'logMoves'), 'fail < WorkerManager.onResult < retryQueued');
  assert.equal(callers('Error', 'logMoves'), 'unknown');
});

test('taskStatus: an answer resumes a task waiting on the Dispatcher even mid-turn, one waiting on the user only between turns', () => {
  assert.equal(answerResumes(task({ status: 'waiting', waitingOn: 'dispatcher' }), true), true);
  assert.equal(answerResumes(task({ status: 'waiting', waitingOn: 'dispatcher' }), false), true);
  assert.equal(answerResumes(task({ status: 'waiting', waitingOn: null }), false), true);
  assert.equal(answerResumes(task({ status: 'waiting', waitingOn: null }), true), false);
  assert.equal(answerResumes(task({ status: 'running' }), false), false);
  assert.equal(answerResumes(null, false), false);
});
