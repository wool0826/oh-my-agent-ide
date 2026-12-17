import { test } from 'node:test';
import assert from 'node:assert/strict';
import { taskTone, workerTone } from '../src/shared/taskTone';

test('taskTone: each task status has the colour of the hand-out table', () => {
  assert.equal(taskTone({ status: 'running' }), 'accent');
  assert.equal(taskTone({ status: 'waiting' }), 'ask');
  assert.equal(taskTone({ status: 'failed' }), 'danger');
  assert.equal(taskTone({ status: 'queued' }), 'warning');
  assert.equal(taskTone({ status: 'blocked' }), 'warning');
  assert.equal(taskTone({ status: 'pr_open' }), 'pr-open');
  assert.equal(taskTone({ status: 'done' }), 'success');
  assert.equal(taskTone({ status: 'cancelled' }), '');
});

test('taskTone: a task the user stopped is neutral, not a failure', () => {
  assert.equal(taskTone({ status: 'failed', stopped: true }), '');
});

test('taskTone: a Worker state and its task status share the colour', () => {
  assert.equal(workerTone('done'), taskTone({ status: 'done' }));
  assert.equal(workerTone('queued'), taskTone({ status: 'queued' }));
  assert.equal(workerTone('pr'), taskTone({ status: 'pr_open' }));
  assert.equal(workerTone('run'), taskTone({ status: 'running' }));
  assert.equal(workerTone('stopped'), '');
  assert.equal(workerTone('idle'), '');
});
