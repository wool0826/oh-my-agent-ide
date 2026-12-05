import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupTasks, pickedTask, taskGlyph, taskGroup } from '../src/shared/taskList';
import type { TaskStatus } from '../src/shared/types';

const mk = (id: string, status: TaskStatus) => ({ id, status });

test('taskList: a task is still going, stopped or done', () => {
  const of = (s: TaskStatus) => taskGroup({ status: s });
  assert.deepEqual((['blocked', 'queued', 'running', 'waiting'] as const).map(of), ['open', 'open', 'open', 'open']);
  assert.deepEqual((['failed', 'cancelled'] as const).map(of), ['stopped', 'stopped']);
  assert.deepEqual((['done', 'pr_open'] as const).map(of), ['done', 'done']);
});

test('taskList: the glyph follows the status, and a stopped task is not an error', () => {
  const of = (s: TaskStatus, stopped = false) => taskGlyph({ status: s, stopped });
  assert.deepEqual((['running', 'waiting', 'queued', 'blocked', 'pr_open', 'done', 'failed', 'cancelled'] as const).map((s) => of(s)), ['run', 'ask', 'wait', 'wait', 'pr', 'done', 'err', 'idle']);
  assert.equal(of('failed', true), 'idle');
});

test('taskList: groups come open, stopped, done, newest first, without empty ones', () => {
  const tasks = [mk('T-1', 'done'), mk('T-2', 'failed'), mk('T-3', 'pr_open'), mk('T-4', 'running'), mk('T-5', 'queued')];
  assert.deepEqual(groupTasks(tasks).map((g) => [g.group, g.tasks.map((x) => x.id)]), [['open', ['T-5', 'T-4']], ['stopped', ['T-2']], ['done', ['T-3', 'T-1']]]);
  assert.deepEqual(groupTasks([mk('T-1', 'done')]).map((g) => g.group), ['done']);
  assert.deepEqual(groupTasks([]), []);
});

test('taskList: the picked task is shown while the Worker has it, else the first one listed', () => {
  const tasks = [mk('T-1', 'done'), mk('T-2', 'running'), mk('T-3', 'done')];
  assert.equal(pickedTask(tasks, 'T-1')?.id, 'T-1');
  assert.equal(pickedTask(tasks, 'T-9')?.id, 'T-2');
  assert.equal(pickedTask(tasks, null)?.id, 'T-2');
  assert.equal(pickedTask([mk('T-1', 'done'), mk('T-3', 'done')], undefined)?.id, 'T-3');
  assert.equal(pickedTask([], 'T-1'), null);
});
