import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AMEND_HEAD, amendRefusal, amendedPrompt, amendedSkills, applyAmend, describeAmend } from '../src/shared/amend';
import type { Task } from '../src/shared/types';

const at = '2026-12-19T10:00:00.000Z';
const base = (over: Partial<Task> = {}): Task => ({
  id: 'T-0001', title: 'Task', prompt: 'Do it.', kind: 'other', repo: null, workerId: null, status: 'queued',
  branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: at, updatedAt: at, startedAt: null,
  finishedAt: null, reviewSyncedAt: null, seenCommentIds: [], ...over,
});

test('amend: a queued, blocked or held task that has not started can be amended', () => {
  assert.equal(amendRefusal(base(), false), null);
  assert.equal(amendRefusal(base({ status: 'blocked', afterTaskId: 'T-0000' }), false), null);
  assert.equal(amendRefusal(base({ held: true }), false), null);
});

test('amend: a started task is refused with send_to_worker to its Worker', () => {
  assert.match(amendRefusal(base({ status: 'running', workerId: 'W-01' }), true)!, /already started \(running\): send the addition to W-01 with send_to_worker/);
  // Paused by a usage limit after it started: queued again, but its Worker has the task.
  assert.match(amendRefusal(base({ workerId: 'W-01' }), true)!, /send_to_worker/);
  // Queued review work of a task whose PR is open.
  assert.match(amendRefusal(base({ prUrl: 'https://github.com/o/r/pull/1' }), false)!, /already started/);
});

test('amend: a finished task is refused with a follow-up task', () => {
  assert.match(amendRefusal(base({ status: 'done', finishedAt: at }), false)!, /is done, so there is nothing to amend/);
  assert.match(amendRefusal(base({ status: 'cancelled' }), false)!, /follow-up task/);
});

test('amend: appended text goes under its heading at the end; replace swaps the prompt first', () => {
  assert.equal(amendedPrompt('Do it.', 'Also B.'), `Do it.\n\n${AMEND_HEAD}\nAlso B.`);
  assert.equal(amendedPrompt('Do it.', undefined, 'Do C.'), 'Do C.');
  assert.equal(amendedPrompt('Do it.', 'And D.', 'Do C.'), `Do C.\n\n${AMEND_HEAD}\nAnd D.`);
  assert.equal(amendedPrompt('Do it.', '  ', ''), 'Do it.');
});

test('amend: added skills keep the ones it had, and only those the user did not pick count as suggested', () => {
  const sk = amendedSkills({ skills: ['a'], skillsSuggested: [] }, ['a', 'b', '/c', 'c'], ['c']);
  assert.deepEqual(sk, { skills: ['a', 'b', 'c'], suggested: ['b'] });
});

test('amend: applyAmend changes the fields given, records them and keeps id, queue place, pins and chain', () => {
  const x = base({ status: 'blocked', afterTaskId: 'T-0000', held: true, workerId: 'W-02', account: 'acc', queueRank: 3, queuedSince: at, topic: 'Board' });
  const later = '2026-12-19T11:00:00.000Z';
  const changed = applyAmend(x, { append: 'Also B.', title: 'Task v2', scope: { target: 'the board' }, effort: 'high', planFirst: true }, later, 'dispatcher');
  assert.deepEqual(changed, ['prompt', 'title', 'scope', 'effort', 'plan_first']);
  assert.deepEqual([x.id, x.status, x.afterTaskId, x.held, x.workerId, x.account, x.queueRank, x.queuedSince, x.topic],
    ['T-0001', 'blocked', 'T-0000', true, 'W-02', 'acc', 3, at, 'Board']);
  assert.deepEqual(x.scope, { target: 'the board', change: '', keep: '' });
  assert.deepEqual(x.amends, [{ at: later, by: 'dispatcher', fields: changed, added: 'Also B.' }]);
  assert.equal(x.updatedAt, later);
});

test('amend: nothing different changes nothing and adds no mark', () => {
  const x = base({ topic: 'Board' });
  assert.deepEqual(applyAmend(x, { title: 'Task', topic: 'Board', planFirst: false }, at, 'dispatcher'), []);
  assert.equal(x.amends, undefined);
  assert.match(describeAmend(x, []), /unchanged/);
});

test('amend: the answer names what changed and that the place and chain stay', () => {
  const x = base({ status: 'blocked', afterTaskId: 'T-0000', workerId: 'W-02' });
  assert.match(describeAmend(x, ['prompt']), /^T-0001 "Task" amended \(prompt\)\. It keeps its id, place \(blocked on T-0000\), Worker W-02 and the tasks chained after it/);
});
