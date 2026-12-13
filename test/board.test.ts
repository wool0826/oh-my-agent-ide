import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOARD_COLS, boardDone, boardShown, boardStep, boardWaiting, boardWorking, inLine } from '../src/shared/board';
import type { Task } from '../src/shared/types';

function task(id: string, patch: Partial<Task> = {}): Task {
  return {
    id, title: `title ${id}`, prompt: '', kind: 'code', repo: 'demo', workerId: 'W-01', status: 'queued',
    branch: `agent/${id.toLowerCase()}`, prUrl: null, prState: null, summary: null, files: [],
    createdAt: '', updatedAt: '', finishedAt: null, reviewSyncedAt: null, seenCommentIds: [], afterTaskId: null,
    ...patch,
  };
}

test('board: the waiting column is the queue line, pinned first, then the held tasks', () => {
  const tasks = [
    task('T-1', { queueReason: 'slot', queuedSince: '2026-11-28T09:00:00Z' }),
    task('T-2', { status: 'blocked', afterTaskId: 'T-9' }),
    task('T-3', { queueReason: 'slot', queuedSince: '2026-11-28T10:00:00Z', queuePinned: true }),
    task('T-4', { queueReason: 'limit' }),
    task('T-5', { status: 'running' }),
  ];
  assert.deepEqual(boardWaiting(tasks).map((x) => x.id), ['T-3', 'T-1', 'T-2', 'T-4']);
});

test('board: only a task in the slot line can be moved', () => {
  const tasks = [task('T-1', { queueReason: 'slot' }), task('T-2', { queueReason: 'limit' })];
  assert.equal(inLine(tasks, 'T-1'), true);
  assert.equal(inLine(tasks, 'T-2'), false);
});

test('board: the done column has today\'s done and failed tasks, latest first, not those in the PR column', () => {
  const now = new Date('2026-11-28T15:00:00');
  const at = (h: number, d = 28) => new Date(2026, 10, d, h).toISOString();
  const tasks = [
    task('T-1', { status: 'done', finishedAt: at(9) }),
    task('T-2', { status: 'failed', finishedAt: at(11) }),
    task('T-3', { status: 'pr_open', finishedAt: at(12) }),
    task('T-4', { status: 'done', finishedAt: at(10, 27) }),
    task('T-5', { status: 'cancelled', finishedAt: at(13) }),
    task('T-6', { status: 'pr_open', finishedAt: at(14) }),
    task('T-7', { status: 'failed', updatedAt: at(10) }),
  ];
  assert.deepEqual(boardDone(tasks, new Set(['T-6']), now).map((x) => x.id), ['T-3', 'T-2', 'T-7', 'T-1']);
});

test('board: up and down stay in the column, Home and End go to its ends', () => {
  const counts = [2, 3, 0, 1, 1];
  assert.deepEqual(boardStep(counts, { col: 1, row: 0 }, 'ArrowDown'), { col: 1, row: 1 });
  assert.equal(boardStep(counts, { col: 1, row: 2 }, 'ArrowDown'), null);
  assert.equal(boardStep(counts, { col: 1, row: 0 }, 'ArrowUp'), null);
  assert.deepEqual(boardStep(counts, { col: 1, row: 0 }, 'End'), { col: 1, row: 2 });
  assert.deepEqual(boardStep(counts, { col: 1, row: 2 }, 'Home'), { col: 1, row: 0 });
});

test('board: left and right skip empty columns and keep the row where they can', () => {
  const counts = [2, 3, 0, 1, 0];
  assert.deepEqual(boardStep(counts, { col: 1, row: 2 }, 'ArrowLeft'), { col: 0, row: 1 });
  assert.deepEqual(boardStep(counts, { col: 1, row: 2 }, 'ArrowRight'), { col: 3, row: 0 });
  assert.equal(boardStep(counts, { col: 3, row: 0 }, 'ArrowRight'), null);
  assert.equal(boardStep(counts, { col: 0, row: 0 }, 'ArrowLeft'), null);
  assert.equal(boardStep(counts, { col: 0, row: 0 }, 'Enter'), null);
});

test('board: a narrow window shows the picked column, else the first with cards', () => {
  assert.equal(boardShown([0, 0, 2, 1, 0], 'done'), 'done');
  assert.equal(boardShown([0, 0, 2, 1, 0], null), 'run');
  assert.equal(boardShown([0, 0, 0, 0, 0], null), BOARD_COLS[0]);
});

test('board: a Worker whose decision waits for the user is left out of Working', () => {
  const workers = [{ id: 'W-01' }, { id: 'W-02' }, { id: 'W-03' }];
  const decisions = [{ status: 'pending', workerId: 'W-02' }, { status: 'answered', workerId: 'W-03' }, { status: 'pending', workerId: null }];
  assert.deepEqual(boardWorking(workers, decisions).map((w) => w.id), ['W-01', 'W-03']);
});
