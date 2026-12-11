import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARRY_PROMPT_MAX, carryOf, carryText, parseCarry, restoreSteps } from '../src/shared/taskCarry';
import type { Task, TaskStep, Worker } from '../src/shared/types';

const at = '2026-12-11T10:00:00.000Z';
const w: Pick<Worker, 'id' | 'cwd' | 'statusText' | 'request' | 'ask'> = { id: 'W-3', cwd: '/wt/W-3', statusText: 'Running npm test', request: null, ask: null };
const plan = (done: number, titles = ['Find the cause', 'Fix it', 'Run checks']): TaskStep[] =>
  titles.map((title, i) => ({ title, doneAt: i < done ? `2026-12-11T09:0${i}:00.000Z` : null }));
const task = (over: Partial<Task> = {}) => ({
  id: 'T-9', title: 'Keep steps', kind: 'code' as const, repo: 'app', status: 'running' as const, prompt: 'Do the thing.',
  steps: plan(1), branch: 'agent/t-9', prUrl: null, finishedAt: null, ...over,
});

test('taskCarry: the record names the task, its steps, branch, folder, PR and open questions', () => {
  const c = carryOf({ ...w, request: { text: 'Which base branch?', at } }, task({ prUrl: 'https://github.com/o/app/pull/7' }), at);
  assert.deepEqual([c.workerId, c.taskId, c.branch, c.cwd, c.request, c.note], ['W-3', 'T-9', 'agent/t-9', '/wt/W-3', 'Which base branch?', 'Running npm test']);
  const text = carryText(c, 'compact');
  assert.match(text, /compacted while you were on T-9/);
  assert.match(text, /Task: T-9 "Keep steps" \(code, repository app\), status running\./);
  assert.match(text, /Branch: agent\/t-9\. Folder: \/wt\/W-3\. PR: https:\/\/github\.com\/o\/app\/pull\/7\./);
  assert.match(text, /1\. \[done\] Find the cause\n {2}2\. \[now\] Fix it\n {2}3\. \[ \] Run checks/);
  assert.match(text, /do not call set_steps again/);
  assert.match(text, /You asked the Dispatcher, no answer yet: Which base branch\?/);
  assert.match(text, /Task message:\nDo the thing\.$/);
});

test('taskCarry: a record is a copy, so later changes to the task do not change it', () => {
  const x = task();
  const c = carryOf(w, x, at);
  x.steps![1].doneAt = at;
  assert.equal(c.steps[1].doneAt, null);
});

test('taskCarry: a long task message is cut, saying how much was left out', () => {
  const c = carryOf(w, task({ prompt: 'x'.repeat(CARRY_PROMPT_MAX + 50) }), at);
  assert.match(c.prompt, /\[… 50 more characters of the task message not kept\]$/);
});

test('taskCarry: after a restart the record leaves out the task message, which the resumed session still holds', () => {
  const text = carryText(carryOf(w, task(), at), 'restart');
  assert.match(text, /This is the app's record of T-9/);
  assert.match(text, /2\. \[now\] Fix it/);
  assert.doesNotMatch(text, /Task message:|Do the thing/);
});

test('taskCarry: a task with no steps yet is told to declare them', () => {
  assert.match(carryText(carryOf(w, task({ steps: null }), at), 'restart'), /Steps: none declared yet/);
});

test('taskCarry: parseCarry reads a saved record and refuses what is not one', () => {
  const c = carryOf(w, task(), at);
  assert.deepEqual(parseCarry(JSON.parse(JSON.stringify(c))), c);
  assert.equal(parseCarry(null), null);
  assert.equal(parseCarry({ taskId: 'T-9' }), null);
  assert.deepEqual(parseCarry({ workerId: 'W-3', taskId: 'T-9', title: 't', steps: [{ title: 'a' }, 5] })!.steps, [{ title: 'a', doneAt: null }]);
});

test('taskCarry: a task that lost its steps gets them back from its record', () => {
  const x = task({ steps: null });
  assert.equal(restoreSteps(x, carryOf(w, task({ steps: plan(2) }), at)), true);
  assert.deepEqual(x.steps, plan(2));
});

test('taskCarry: the same plan gets the done marks the saved state missed; a different plan is newer and kept', () => {
  const same = task({ steps: plan(1) });
  assert.equal(restoreSteps(same, carryOf(w, task({ steps: plan(2) }), at)), true);
  assert.deepEqual(same.steps, plan(2));
  const other = task({ steps: plan(0, ['New plan', 'Second']) });
  assert.equal(restoreSteps(other, carryOf(w, task({ steps: plan(2) }), at)), false);
  assert.deepEqual(other.steps, plan(0, ['New plan', 'Second']));
});

test("taskCarry: another task's record, or one from before the task last finished (a reopened round), brings nothing back", () => {
  const c = carryOf(w, task({ steps: plan(2) }), at);
  assert.equal(restoreSteps(task({ id: 'T-10', steps: null }), c), false);
  const reopened = task({ steps: null, finishedAt: '2026-12-11T11:00:00.000Z' });
  assert.equal(restoreSteps(reopened, c), false);
  assert.equal(reopened.steps, null);
  // Written in the same millisecond as the finish: still the old round's.
  assert.equal(restoreSteps(reopened, { ...c, at: '2026-12-11T11:00:00.000Z' }), false);
  assert.equal(restoreSteps(reopened, { ...c, at: '2026-12-11T12:00:00.000Z' }), true);
});
