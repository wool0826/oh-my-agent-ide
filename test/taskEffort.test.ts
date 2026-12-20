import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EFFORT_FIELD, effortRule, natureEffort, natureOf, taskEffort } from '../src/shared/taskEffort';

const code = (title: string) => natureOf({ kind: 'code', title });
const other = (title: string) => natureOf({ kind: 'other', title });
const on = { effortPerTask: true, workerEffort: 'high' as const };

test('taskEffort: mechanical code work is named mechanical', () => {
  for (const t of ['Resolve merge conflicts on #412', 'Rebase agent/t-0101 on main', 'Rename taskFields to createFields', 'Fix a typo in the README',
    'Address review comments on #500', 'Revert T-0012: Add the Today view', 'Fix lint errors in board.ts', 'Reword the settings labels',
    '설정 화면 문구 다듬기', 'PR #92, #93 머지 (충돌 해결 포함)', '오타 수정', 'Revert T-0012: 충돌 감지 기능 추가', 'Revert T-0013: 설정 화면에 사용량 표시']) {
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

test('taskEffort: real feature and bug work the first rules lowered keeps the default (T-0540)', () => {
  // Titles from the board and the T-0535 audit that ran at medium or low.
  for (const t of ['Fix the build failing on macOS', 'Detect merge conflicts before the merge queue starts', '충돌 감지 기능 추가',
    'Revert a merged task (tool + button)', 'Enhancement 3: prevent parallel UI work conflicts', 'Enhancement 4: follow-up instructions become tracked tasks',
    'Stabilize flaky e2e flows and CI timeouts', 'Fix date-dependent tests on main', 'Fix CI failure on main', 'Fix the flaky e2e test',
    'Follow-up: drop the old flag', 'Fix the typo check in the editor', '이름 변경 기능 추가', 'Fix conflict markers left by the merge queue',
    '이름 변경 후 데이터 유실 버그 수정', '자동 리베이스 실패 시 재시도', '머지 큐 충돌 해결 로직 개선', '오타 검사 개선']) {
    assert.equal(code(t), 'code', t);
  }
  for (const t of ['유저레벨 CLAUDE.md에 UI 문구 최소화 룰 추가', '간단한 사용량 보고서', 'GitHub 이슈 전체 조회','A simple comparison of two plans', 'Tiny research on Tauri']) {
    assert.notEqual(other(t), 'trivial', t);
    assert.notEqual(other(t), 'mechanical', t);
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
  assert.equal(other('Node 버전 조회'), 'trivial');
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
  assert.deepEqual(taskEffort(undefined, { kind: 'code', title: 'Resolve merge conflicts on #412' }, on), { effort: 'medium', nature: 'mechanical' });
  assert.deepEqual(taskEffort(undefined, { kind: 'code', title: 'Add a Today view' }, on), { effort: null, nature: 'code' });
});

test('taskEffort: with effort fixed in Settings there is no per-task effort', () => {
  assert.deepEqual(taskEffort('low', { kind: 'other', title: 'Look up x' }, { effortPerTask: false, workerEffort: 'high' }), { effort: null, nature: null });
  assert.deepEqual(taskEffort(undefined, { kind: 'other', title: 'Look up x' }, { effortPerTask: false, workerEffort: 'high' }), { effort: null, nature: null });
});

test('taskEffort: the Dispatcher rule and the create_task description name the same levels', () => {
  for (const s of [effortRule('high'), EFFORT_FIELD]) {
    assert.match(s, /low for a trivial lookup or simple file/);
    assert.match(s, /medium for clearly mechanical work \(resolving conflicts/);
    assert.match(s, /bug, CI and test fixes/);
    assert.match(s, /xhigh or max/);
  }
  assert.match(effortRule('high'), /the default high for ordinary code/);
});
