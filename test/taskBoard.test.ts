import { test } from 'node:test';
import assert from 'node:assert/strict';
import { broadcastTargets, broadcastText, deliveryOf, filterTasks, messageBlock, similarTasks, similarText, taskPage, taskRow } from '../src/shared/taskBoard';
import type { Task } from '../src/shared/types';

const task = (over: Partial<Task>): Task => ({
  id: 'T-1', title: 'One', prompt: '', kind: 'code', repo: 'r', workerId: 'W-1', status: 'running', branch: null, prUrl: null, prState: null,
  summary: null, files: [], createdAt: '2026-12-10T10:00:00.000Z', updatedAt: '', finishedAt: null, reviewSyncedAt: null, seenCommentIds: [], ...over,
});
const time = (iso: string) => iso.slice(5, 16).replace('T', ' ');

const board = [
  task({ id: 'T-1', title: 'Telegram result images', status: 'done', topic: 'Telegram', prUrl: 'https://github.com/o/r/pull/488', mergedAt: '2026-12-18T05:00:00.000Z', finishedAt: '2026-12-18T04:00:00.000Z', createdAt: '2026-12-18T01:00:00.000Z' }),
  task({ id: 'T-2', title: 'Pause a running task', status: 'paused', workerId: 'W-2', createdAt: '2026-12-17T01:00:00.000Z' }),
  task({ id: 'T-3', title: 'Held docs', status: 'queued', held: true, workerId: null, repo: 'docs', createdAt: '2026-12-16T01:00:00.000Z' }),
  task({ id: 'T-4', title: 'Blocked chain step', status: 'blocked', workerId: null, createdAt: '2026-12-15T01:00:00.000Z' }),
  task({ id: 'T-5', title: 'Fix PR comments', status: 'pr_open', workerId: 'W-5', prUrl: 'https://github.com/o/r/pull/9', createdAt: '2026-12-14T01:00:00.000Z' }),
  task({ id: 'T-6', title: 'Old cancelled', status: 'cancelled', finishedAt: '2026-12-13T02:00:00.000Z', createdAt: '2026-12-13T01:00:00.000Z' }),
  task({ id: 'T-7', title: 'Waiting for an answer', status: 'waiting', workerId: 'W-7', createdAt: '2026-12-12T01:00:00.000Z' }),
];

test('list_tasks: filters by state, repository, Worker, title words and dates, newest first', () => {
  const ids = (q: Parameters<typeof filterTasks>[1]) => filterTasks(board, q).map((t) => t.id);
  assert.deepEqual(ids({ status: ['open'] }), ['T-2', 'T-3', 'T-4', 'T-5', 'T-7']);
  // A held task is held, not queued.
  assert.deepEqual(ids({ status: ['held'] }), ['T-3']);
  assert.deepEqual(ids({ status: ['queued'] }), []);
  assert.deepEqual(ids({ repo: 'DOCS' }), ['T-3']);
  assert.deepEqual(ids({ worker: 'w-2' }), ['T-2']);
  assert.deepEqual(ids({ query: 'task running' }), ['T-2']);
  assert.deepEqual(ids({ date: 'finished', from: '2026-12-18T00:00:00.000Z' }), ['T-1']);
  assert.deepEqual(ids({ from: '2026-12-15T00:00:00.000Z', to: '2026-12-16T23:00:00.000Z' }), ['T-3', 'T-4']);
  assert.throws(() => filterTasks(board, { from: 'yesterday' }), /YYYY-MM-DD/);
});

test('list_tasks: one short row per task, paged', () => {
  assert.equal(taskRow(board[0]!, time), '- T-1 [done] Telegram result images · W-1 · r · "Telegram" · PR #488 · merged 12-18 05:00');
  assert.equal(taskRow(board[2]!, time), '- T-3 [held] Held docs · no Worker · docs');
  const page = taskPage(board, 2, 3, time).split('\n');
  assert.deepEqual(page.map((l) => l.split(' ')[1]), ['T-4', 'T-5', 'T-6', 'task(s),']);
  assert.equal(page.at(-1), '7 task(s), page 2 of 3 (next: page 3).');
  assert.equal(taskPage([], 1, 3, time), 'No task matches.');
});

test('broadcast_instruction: each open task by its state; a PR waiting to merge and finished tasks only when named', () => {
  assert.deepEqual(board.map((t) => `${t.id}:${deliveryOf(t)}`),
    ['T-1:finished', 'T-2:onResume', 'T-3:prompt', 'T-4:prompt', 'T-5:message', 'T-6:finished', 'T-7:message']);
  // Default: every open task but the PR waiting to merge, oldest first.
  assert.deepEqual(broadcastTargets(board, {}).targets.map((t) => t.id), ['T-7', 'T-4', 'T-3', 'T-2']);
  assert.deepEqual(broadcastTargets(board, { repo: 'r', status: ['open'] }).targets.map((t) => t.id), ['T-7', 'T-5', 'T-4', 'T-2']);
  const named = broadcastTargets(board, { task_ids: ['t-5', 'T-1', 'T-99'] });
  assert.deepEqual(named.targets.map((t) => t.id), ['T-5', 'T-1']);
  assert.deepEqual(named.unknown, ['T-99']);
  assert.deepEqual(broadcastTargets(board, { task_ids: ['T-5', 'T-3'], repo: 'docs' }).filtered, ['T-5']);
  // A message goes only to the task its Worker is on, and never in place of the answer to its question.
  assert.equal(messageBlock(board[6]!, 'T-7', false), null);
  assert.equal(messageBlock(board[6]!, 'T-8', false), 'W-7 is on T-8');
  assert.match(messageBlock(board[6]!, 'T-7', true)!, /asked you something/);
  assert.equal(messageBlock(board[2]!, null, false), 'no Worker yet');
  assert.equal(broadcastText([
    { id: 'T-5', title: 'Fix PR comments', how: 'message', worker: 'W-5' },
    { id: 'T-2', title: 'Pause', how: 'onResume', worker: 'W-2' },
    { id: 'T-3', title: 'Held docs', how: 'prompt' },
    { id: 'T-1', title: 'Telegram', how: 'finished' },
  ], ['T-99'], ['T-5']), [
    'Reached 3 of 4 task(s).',
    '- T-5 Fix PR comments: sent to W-5',
    '- T-2 Pause: waits for the resume on W-2',
    '- T-3 Held docs: added to its prompt',
    '- T-1 Telegram: not reached: it is finished',
    'No such task: T-99',
    'Not in the status, repo or topic given: T-5',
  ].join('\n'));
});

test('find_similar_tasks: shared rare words and files rank first; a single common prompt word is not a match', () => {
  const tasks = [
    task({ id: 'T-10', title: 'Telegram result images', topic: 'Telegram', prompt: 'Send screenshots as photos. Run tests.', changedFiles: ['src/main/remote/bridge.ts'] }),
    task({ id: 'T-11', title: 'Pause a running task', prompt: 'Pause and resume. Run tests.' }),
    task({ id: 'T-12', title: 'Dispatcher notify tool', prompt: 'Telegram notify_user sends a message. Run tests.', repo: 'other' }),
    task({ id: 'T-13', title: 'Settings layout', prompt: 'Spacing in settings. Run tests.' }),
  ];
  const found = similarTasks('Attach images to Telegram messages, in src/main/remote/bridge.ts; run tests', tasks);
  assert.deepEqual(found.map((s) => s.task.id), ['T-10', 'T-12']);
  assert.deepEqual(found[0]!.files, ['src/main/remote/bridge.ts']);
  assert.ok(found[0]!.words.includes('telegram') && found[0]!.words.includes('images'));
  assert.deepEqual(similarTasks('Attach images to Telegram; run tests', tasks, { repo: 'other' }).map((s) => s.task.id), ['T-12']);
  assert.match(similarText(found.slice(0, 1), time), /^- T-10 \[running\] Telegram result images .*\n {2}Why: words: images, telegram, tests; files: src\/main\/remote\/bridge\.ts$/);
  assert.equal(similarText([], time), 'No similar task.');
  // A bare file name many tasks change, or one title word most tasks have, is not enough.
  const common = [...tasks, task({ id: 'T-14', title: 'Images grid', changedFiles: ['src/renderer/index.ts'] }), task({ id: 'T-15', title: 'Images cache' }), task({ id: 'T-16', title: 'Images zoom' })];
  assert.deepEqual(similarTasks('Fix index.ts', common).map((s) => s.task.id), []);
  assert.deepEqual(similarTasks('Crop images', common).map((s) => s.task.id), []);
});
