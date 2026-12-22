import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adoptedBranch, branchHolder, branchRefusal, defaultTaskBranch, isTaskBranch, protectedBranchWhy, recordedBranches, validBranchName } from '../src/shared/taskBranch';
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
