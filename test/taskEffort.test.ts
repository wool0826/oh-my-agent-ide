import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EFFORT_FIELD, effortRule, natureEffort, natureOf, taskEffort } from '../src/shared/taskEffort';

const code = (title: string) => natureOf({ kind: 'code', title });
const other = (title: string) => natureOf({ kind: 'other', title });
const on = { effortPerTask: true, workerEffort: 'high' as const };

test('taskEffort: mechanical code work is named mechanical', () => {
  for (const t of ['Resolve merge conflicts on #412', 'Rebase agent/t-0101 on main', 'Fix CI failure on main', 'Fix date-dependent tests on main',
    'Fix the flaky e2e test', 'Rename taskFields to createFields', 'Fix a typo in the README', 'Address review comments on #500',
    'Follow-up: drop the old flag', 'Revert T-0012: Add the Today view', '설정 화면 문구 다듬기']) {
    assert.equal(code(t), 'mechanical', t);
  }
});

test('taskEffort: ordinary code stays code', () => {
  for (const t of ['Add a Today view', 'Split dispatcher.ts tools into files', 'Fix blocked tasks', 'Show the queue in the sidebar']) {
    assert.notEqual(code(t), 'mechanical', t);
    assert.notEqual(code(t), 'trivial', t);
  }
  assert.equal(code('Add a Today view'), 'code');
});

test('taskEffort: design, debugging and concurrency words are never lowered, also next to mechanical ones', () => {
  for (const t of ['Debug the flaky e2e race', 'Fix the CI failure root cause in the queue', 'Design the merge queue', 'Investigate failing tests', 'Refactor the session lifecycle']) {
    assert.equal(code(t), 'design', t);
    assert.equal(natureEffort(code(t), 'high'), 'high', t);
  }
});

test('taskEffort: feature work and real bugs that name a mechanical word are not lowered', () => {
  for (const t of ['Let users rename tasks from the board', 'Show merge conflicts in the merge queue', 'Add a rebase button to the PR panel',
    'Show PR comments in the inspector', 'Add a lint rule that bans fixed sleeps', 'Fix memory leak in test runner', 'Fix data loss on build',
    'Fix crash after build', 'Follow up on the sidebar redesign']) {
    assert.notEqual(code(t), 'mechanical', t);
  }
});

test('taskEffort: research that starts with check, find or list is not trivial', () => {
  for (const t of ['Check why the e2e shard hangs on Windows', 'Find the cause of the memory leak', 'List the risks of moving to Tauri', 'Check new issues']) {
    assert.notEqual(other(t), 'trivial', t);
  }
});

test('taskEffort: plan_first, the design model, bot builders and tasks built from a mock-up keep the default', () => {
  assert.equal(natureOf({ kind: 'code', title: 'Rename the tabs', planFirst: true }), 'design');
  assert.equal(natureOf({ kind: 'code', title: 'Rename the tabs', design: true }), 'design');
  assert.equal(natureOf({ kind: 'other', title: 'Fix the typo check bot', role: 'bot-builder' }), 'code');
  assert.equal(natureOf({ kind: 'code', title: 'Rename the tabs', fromMockup: true }), 'code');
});

test('taskEffort: kind other is trivial, a mock-up or research', () => {
  assert.equal(other('Make a very simple YAML file'), 'trivial');
  assert.equal(other('Look up the Node version CI uses'), 'trivial');
  assert.equal(other('Mock up the new Inspector'), 'mockup');
  assert.equal(other('Token usage report'), 'research');
  assert.equal(code('Make a simple settings row'), 'code');
});

test('taskEffort: the effort by nature, never above the Worker default', () => {
  assert.equal(natureEffort('trivial', 'high'), 'low');
  assert.equal(natureEffort('mechanical', 'high'), 'medium');
  assert.equal(natureEffort('mechanical', 'xhigh'), 'medium');
  assert.equal(natureEffort('mechanical', 'low'), 'low');
  for (const n of ['code', 'research', 'mockup', 'design'] as const) assert.equal(natureEffort(n, 'high'), 'high');
});

test('taskEffort: a named effort wins, and a default equal to the Worker default is kept as null', () => {
  assert.deepEqual(taskEffort('xhigh', { kind: 'code', title: 'Fix CI failure' }, on), { effort: 'xhigh', nature: null });
  assert.deepEqual(taskEffort(undefined, { kind: 'code', title: 'Fix CI failure' }, on), { effort: 'medium', nature: 'mechanical' });
  assert.deepEqual(taskEffort(undefined, { kind: 'code', title: 'Add a Today view' }, on), { effort: null, nature: 'code' });
});

test('taskEffort: with effort fixed in Settings there is no per-task effort', () => {
  assert.deepEqual(taskEffort('low', { kind: 'other', title: 'Look up x' }, { effortPerTask: false, workerEffort: 'high' }), { effort: null, nature: null });
  assert.deepEqual(taskEffort(undefined, { kind: 'other', title: 'Look up x' }, { effortPerTask: false, workerEffort: 'high' }), { effort: null, nature: null });
});

test('taskEffort: the Dispatcher rule and the create_task description name the same levels', () => {
  for (const s of [effortRule('high'), EFFORT_FIELD]) {
    assert.match(s, /low for a trivial lookup or simple file/);
    assert.match(s, /medium for mechanical work \(resolving conflicts/);
    assert.match(s, /xhigh or max/);
  }
  assert.match(effortRule('high'), /the default high for ordinary code/);
});
