import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEEP_MARKS, ciRetries, firstMarks, permKind, stampHistory, taskRounds, withPermission } from '../src/shared/retro';
import { ALLOW, ALLOW_TASK, DENY, GRANT_USED, type Task } from '../src/shared/types';

const task = (over: Partial<Task>): Task => ({
  id: 'T-1', title: 't', prompt: '', kind: 'code', repo: 'r', workerId: 'W-01', status: 'done', branch: null, prUrl: null, prState: null,
  summary: null, files: [], createdAt: '2026-11-22T10:00:00Z', updatedAt: '2026-11-22T10:00:00Z', finishedAt: null, reviewSyncedAt: null, seenCommentIds: [], ...over,
});
const at = (hm: string) => `2026-11-22T${hm}:00Z`;

test('retro: a status change is marked once, and a wait for the Dispatcher apart from one for the user', () => {
  const x = task({ status: 'queued', history: firstMarks('queued', at('10:00')) });
  assert.equal(stampHistory([x], at('10:01')), false);
  x.status = 'running';
  assert.equal(stampHistory([x], at('10:05')), true);
  x.status = 'waiting'; x.waitingOn = 'dispatcher';
  stampHistory([x], at('10:20'));
  x.waitingOn = null;
  stampHistory([x], at('10:25'));
  assert.deepEqual(x.history, [
    { status: 'queued', at: at('10:00') }, { status: 'running', at: at('10:05') },
    { status: 'waiting', on: 'dispatcher', at: at('10:20') }, { status: 'waiting', at: at('10:25') },
  ]);
});

test('retro: tasks made before histories existed are not given one', () => {
  const x = task({ status: 'running' });
  assert.equal(stampHistory([x], at('10:00')), false);
  assert.equal(x.history, undefined);
});

test('retro: a history and the permission list keep only their latest marks', () => {
  const x = task({ status: 'running', history: Array.from({ length: KEEP_MARKS }, (_, i) => ({ status: i % 2 ? 'running' as const : 'waiting' as const, at: at('10:00') })) });
  x.status = 'waiting';
  stampHistory([x], at('11:00'));
  assert.equal(x.history!.length, KEEP_MARKS);
  assert.equal(x.history!.at(-1)!.at, at('11:00'));
  let list = withPermission(null, { at: at('10:00'), answeredAt: null, code: 'a', answer: ALLOW });
  for (let i = 0; i < KEEP_MARKS; i++) list = withPermission(list, { at: at('10:01'), answeredAt: null, code: 'b', answer: ALLOW });
  assert.equal(list.length, KEEP_MARKS);
  assert.equal(list[0].code, 'b');
});

test('retro: rule uses go before the user\'s answers past the cap', () => {
  let list = withPermission(null, { at: at('10:00'), answeredAt: at('10:01'), code: 'mine', answer: ALLOW_TASK });
  for (let i = 0; i < KEEP_MARKS + 5; i++) list = withPermission(list, { at: at('10:02'), answeredAt: null, code: 'rule', answer: GRANT_USED });
  assert.equal(list.length, KEEP_MARKS);
  assert.equal(list[0].code, 'mine');
});





test('retro: a task sent back to work after it ended counts another round', () => {
  assert.equal(taskRounds(task({})), 1);
  assert.equal(taskRounds(task({ history: [{ status: 'running', at: at('10:00') }, { status: 'waiting', at: at('10:10') }, { status: 'running', at: at('10:12') }, { status: 'pr_open', at: at('10:30') }] })), 1);
  assert.equal(taskRounds(task({ history: [{ status: 'running', at: at('10:00') }, { status: 'pr_open', at: at('10:30') }, { status: 'running', at: at('12:00') }, { status: 'pr_open', at: at('12:10') }, { status: 'queued', at: at('13:00') }] })), 3);
});

test('retro: CI retries count every one, also past a "keep fixing"', () => {
  assert.equal(ciRetries({ ciFixAttempts: 1, ciFixTotal: 4 }), 4);
  assert.equal(ciRetries({ ciFixAttempts: 2 }), 2);
  assert.equal(ciRetries({}), 0);
});




test('retro: permission answers are told apart', () => {
  assert.deepEqual([ALLOW, ALLOW_TASK, GRANT_USED, DENY, 'only inside the worktree'].map(permKind), ['allow', 'task', 'rule', 'deny', 'note']);
});
