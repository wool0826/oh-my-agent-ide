import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chainRefusal, chainStepArgs, chainText, lineText, reorderMove as reorder } from '../src/shared/queueTools';
import { moveQueued } from '../src/shared/queue';
import type { Task } from '../src/shared/types';

const q = (id: string, over: Partial<Task> = {}) => ({ id, title: id, status: 'queued' as const, queueReason: 'slot' as const, afterTaskId: null, account: null, updatedAt: `2026-12-19T10:0${id.slice(-1)}:00Z`, queuedSince: null, ...over });
const reorderMove = (line: Parameters<typeof reorder>[0], x: Parameters<typeof reorder>[1], a: Parameters<typeof reorder>[2], merge = "T-4's PR") => reorder(line, x, a, merge);

test('reorder_queue: position, before_task_id and urgent become the moves the user makes in the queue', () => {
  const line = [q('T-1'), q('T-2'), q('T-3')];
  const order = (m: ReturnType<typeof reorderMove>, id: string) => {
    assert.ok('move' in m);
    const ch = moveQueued(line, id, m.move)!;
    const ranked = line.map((x) => ({ ...x, ...ch.find((c) => c.id === x.id) }));
    return ranked.sort((a, b) => Number(!!b.queuePinned) - Number(!!a.queuePinned) || (a.queueRank ?? 0) - (b.queueRank ?? 0)).map((x) => x.id);
  };
  assert.deepEqual(order(reorderMove(line, line[2]!, { position: 1 }), 'T-3'), ['T-3', 'T-1', 'T-2']);
  assert.deepEqual(order(reorderMove(line, line[0]!, { position: 3 }), 'T-1'), ['T-2', 'T-3', 'T-1']);
  assert.deepEqual(order(reorderMove(line, line[2]!, { before_task_id: 'T-2' }), 'T-3'), ['T-1', 'T-3', 'T-2']);
  assert.deepEqual(order(reorderMove(line, line[1]!, { priority: 'urgent' }), 'T-2'), ['T-2', 'T-1', 'T-3']);
  assert.match(lineText(line), /^Line for a free Worker slot.*\n1\. T-1 "T-1"\n2\. T-2/);
});

test('reorder_queue: a task out of the line (chained, held, account) only takes a priority, and says what it waits for', () => {
  const line = [q('T-1')];
  const blocked = q('T-5', { status: 'blocked', afterTaskId: 'T-4' });
  assert.deepEqual(reorderMove(line, blocked, { priority: 'urgent' }), { move: 'pin' });
  assert.match((reorderMove(line, blocked, { position: 1 }) as { error: string }).error, /waits for T-4's PR to merge/);
  assert.match((reorderMove(line, blocked, { position: 1 }, "T-4's branch") as { error: string }).error, /waits for T-4's branch to merge/);
  assert.match((reorderMove(line, q('T-6', { queueReason: 'limit', account: 'a1' }), { before_task_id: 'T-1' }) as { error: string }).error, /waits for its account/);
  assert.match((reorderMove(line, line[0]!, { before_task_id: 'T-5' }) as { error: string }).error, /T-5 is not in the line/);
  assert.match((reorderMove(line, line[0]!, {}) as { error: string }).error, /exactly one/);
  assert.match((reorderMove(line, line[0]!, { priority: 'normal' }) as { error: string }).error, /already normal/);
});

test('create_chain: each step after the one before, on the first Worker with same_worker, with the shared topic', () => {
  const a = { tasks: [{ title: 'A', prompt: 'a' }, { title: 'B', prompt: 'b', topic: 'Own' }], repo: 'r', topic: 'Queue', same_worker: true, after_task_id: 'T-9' };
  assert.equal(chainRefusal(a), null);
  assert.deepEqual(chainStepArgs(a, 0, null, null), { title: 'A', prompt: 'a', kind: 'code', repo: 'r', topic: 'Queue', after_task_id: 'T-9' });
  assert.deepEqual(chainStepArgs(a, 1, 'T-10', 'W-3'), { title: 'B', prompt: 'b', kind: 'code', repo: 'r', topic: 'Own', worker_id: 'W-3', after_task_id: 'T-10' });
  assert.match(chainRefusal({ tasks: [{ title: 'A', prompt: 'a' }] })!, /at least two/);
  assert.match(chainRefusal({ tasks: [{ title: 'A', prompt: 'a' }, { title: 'B', prompt: 'b', kind: 'code' }] })!, /Task 2 of the chain is a code task with no repo/);
  assert.match(chainRefusal(a, (n) => n !== 'r')!, /Task 1 of the chain: repository is not registered: r/);
  assert.match(chainRefusal({ tasks: [{ title: 'A', prompt: 'a' }, { title: 'B', prompt: ' ' }] })!, /Task 2 of the chain has no prompt/);
  const text = chainText([{ id: 'T-10', title: 'A', workerId: null, afterTaskId: 'T-9' }], 2, 'Repository is not registered: x');
  assert.match(text, /^Made 1 of 2 tasks, then stopped: Repository is not registered: x\n1\. T-10 "A" after T-9 \(Worker picked when it starts\)\nThe ones made stay; cancel_task T-10/);
});
