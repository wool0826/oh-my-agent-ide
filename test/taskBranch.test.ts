import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adoptedBranch, branchHolder, branchRefusal, defaultTaskBranch, isTaskBranch, notMadeByTask, parseRefLog, protectedBranchWhy, recordedBranches, validBranchName } from '../src/shared/taskBranch';
import type { Task } from '../src/shared/types';

const REPO = { defaultBranch: 'main' };
const task = (id: string, o: Partial<Task> = {}) => ({ id, kind: 'code', branch: defaultTaskBranch(id), repo: 'r', status: 'running', prState: null, mergeCommit: null, parentId: null, ...o }) as Task;

test('taskBranch: a task starts on agent/<id>', () => {
  assert.equal(defaultTaskBranch('T-1091'), 'agent/t-1091');
});

test('taskBranch: valid names are git branch names that are no option, ref path or range', () => {
  for (const b of ['agent/t-1', 'feature/login', 'fix/T-12_x', 'wool/feat.v2', 'a']) assert.equal(validBranchName(b), true, b);
  for (const b of ['', 'HEAD', '@', '-x', '/x', 'x/', 'x.', 'x.lock', 'x/.y', 'a..b', 'a//b', 'a b', 'a~1', 'a^', 'a:b', 'a?', 'a*', 'a[', 'a\\b', '@{-1}', 'refs/heads/x', 'origin/x', 'x'.repeat(201)]) {
    assert.equal(validBranchName(b), false, b);
  }
});

test('taskBranch: the default branch and long-lived names are protected', () => {
  assert.match(protectedBranchWhy('main', 'main')!, /default branch/);
  assert.match(protectedBranchWhy('Trunk', 'trunk')!, /default branch/);
  for (const b of ['master', 'develop', 'dev', 'release/2.0', 'releases/x', 'production', 'gh-pages']) assert.match(protectedBranchWhy(b, 'main')!, /protected/, b);
  assert.match(protectedBranchWhy('a..b', 'main')!, /not a valid branch name/);
  assert.equal(protectedBranchWhy('feature/x', 'main'), null);
  assert.equal(protectedBranchWhy('release-notes', 'main'), null);
});

test('taskBranch: another open task\'s branch is held; a parent, a follow-up or a finished one is not', () => {
  const me = task('T-2');
  assert.equal(branchHolder('feature/x', me, [me, task('T-1', { branch: 'feature/x' })])?.id, 'T-1');
  assert.equal(branchHolder('feature/x', me, [task('T-1', { branch: 'feature/x', status: 'done' })])?.id, 'T-1', 'done with no merge still holds it');
  assert.equal(branchHolder('feature/x', me, [task('T-1', { branch: 'feature/x', status: 'cancelled' })]), null);
  assert.equal(branchHolder('feature/x', me, [task('T-1', { branch: 'feature/x', status: 'done', prState: 'MERGED' })]), null);
  assert.equal(branchHolder('feature/x', me, [task('T-1', { branch: 'feature/x', status: 'done', mergeCommit: 'abc' })]), null);
  assert.equal(branchHolder('feature/x', me, [task('T-1', { branch: 'feature/x', repo: 'other' })]), null);
  assert.equal(branchHolder('feature/x', task('T-2', { parentId: 'T-1' }), [task('T-1', { branch: 'feature/x' })]), null);
  assert.equal(branchHolder('feature/x', me, [task('T-3', { branch: 'feature/x', parentId: 'T-2' })]), null);
  // Case-blind, as refs are on Windows and macOS.
  assert.equal(branchHolder('Agent/T-0001', task('T-2', { repo: 'R' }), [task('T-0001')])?.id, 'T-0001');
});

test('taskBranch: a refusal says why the branch is not the task\'s', () => {
  const me = task('T-2');
  assert.match(branchRefusal('main', me, REPO, [])!, /main is the repository's default branch/);
  assert.match(branchRefusal('feature/x', me, REPO, [task('T-1', { branch: 'feature/x' })])!, /feature\/x is the branch of T-1/);
  assert.match(branchRefusal('feature/x', task('T-2', { kind: 'other' }), REPO, [])!, /not a code task/);
  assert.equal(branchRefusal('feature/x', me, REPO, [me]), null);
});

test('taskBranch: a rename in mid-task is taken; detached, the same name or a refused one keeps the record', () => {
  const me = task('T-1091');
  assert.equal(adoptedBranch(me, 'feature/t-1091-login', REPO, [me]), 'feature/t-1091-login');
  const renamed = { ...me, branch: 'feature/t-1091-login' };
  assert.equal(adoptedBranch(renamed, 'fix/login', REPO, [renamed]), 'fix/login');
  assert.equal(adoptedBranch(me, 'HEAD', REPO, [me]), null);
  assert.equal(adoptedBranch(me, null, REPO, [me]), null);
  assert.equal(adoptedBranch(me, 'agent/t-1091', REPO, [me]), null);
  assert.equal(adoptedBranch(me, 'main', REPO, [me]), null);
  assert.equal(adoptedBranch(me, 'master', REPO, [me]), null);
  assert.equal(adoptedBranch(me, 'agent/t-0001', REPO, [me, task('T-0001')]), null);
});

test('taskBranch: only agent/* and recorded branches count as task branches', () => {
  const rec = recordedBranches('R', [task('T-1', { branch: 'feature/x', repo: 'r' }), task('T-2', { branch: 'main', repo: 'r' }), task('T-3', { branch: 'fix/y', repo: 'other' }), task('T-4', { kind: 'other', branch: 'docs/z', repo: 'r' })], 'main');
  assert.deepEqual([...rec], ['feature/x']);
  assert.equal(isTaskBranch('agent/t-1', rec), true);
  assert.equal(isTaskBranch('feature/x', rec), true);
  assert.equal(isTaskBranch('feature/mine', rec), false);
  assert.equal(isTaskBranch('main', rec), false);
});

test('taskBranch: a reflog is read oldest first', () => {
  assert.deepEqual(parseRefLog('feature/x@{200}\tBranch: renamed refs/heads/agent/t-1 to refs/heads/feature/x\nfeature/x@{100}\tbranch: Created from HEAD\n'), [
    { at: 100, msg: 'branch: Created from HEAD' }, { at: 200, msg: 'Branch: renamed refs/heads/agent/t-1 to refs/heads/feature/x' },
  ]);
});

test('taskBranch: only a branch the task made is its own; the name alone is no proof', () => {
  const at = Date.parse('2026-12-22T10:00:00Z') / 1000;
  const me = { branch: 'agent/t-1', createdAt: '2026-12-22T10:00:00Z' };
  const e = (dt: number, msg: string) => ({ at: at + dt, msg });
  assert.equal(notMadeByTask('feature/x', me, { local: [e(5, 'branch: Created from HEAD')], remote: null }), null);
  assert.equal(notMadeByTask('feature/x', me, { local: [e(-900, 'branch: Created from origin/main'), e(5, 'Branch: renamed refs/heads/agent/t-1 to refs/heads/feature/x')], remote: null }), null, 'a stale agent/ branch renamed');
  assert.equal(notMadeByTask('feature/x', me, { local: [e(5, 'branch: Created from HEAD')], remote: [e(9, 'update by push')] }), null);
  assert.match(notMadeByTask('feature/mine', me, { local: [e(-900, 'branch: Created from HEAD'), e(5, 'commit: x')], remote: null })!, /was there before this task/);
  assert.match(notMadeByTask('feature/mine', me, { local: [e(-900, 'x'), e(5, 'Branch: renamed refs/heads/other to refs/heads/feature/mine')], remote: null })!, /was there before/);
  assert.match(notMadeByTask('feature/x', me, { local: [], remote: null })!, /no reflog/);
  assert.match(notMadeByTask('feature/x', me, { local: null, remote: [e(5, 'update by push')] })!, /not a local branch/);
  assert.match(notMadeByTask('feature/x', me, { local: [e(5, 'x')], remote: [e(6, 'fetch: storing head')] })!, /origin\/feature\/x was not first pushed/);
  assert.match(notMadeByTask('feature/x', me, { local: [e(5, 'x')], remote: [e(-5, 'update by push')] })!, /not first pushed/);
  assert.match(notMadeByTask('feature/x', me, { local: [e(5, 'x')], remote: [] })!, /not first pushed/);
  assert.match(notMadeByTask('feature/x', { branch: null, createdAt: '' }, { local: [e(5, 'x')], remote: null })!, /no start time/);
  // A follow-up takes its parent's branch, and counts from its parent's start.
  const parent = { branch: 'feature/p', createdAt: '2026-12-22T09:00:00Z' };
  assert.equal(notMadeByTask('feature/p', me, { local: [e(-99_999, 'x')], remote: [e(-99_999, 'fetch')] }, parent), null);
  assert.equal(notMadeByTask('feature/q', me, { local: [e(-60, 'branch: Created from HEAD')], remote: null }, parent), null);
});
