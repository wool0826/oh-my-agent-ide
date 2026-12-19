import { test } from 'node:test';
import assert from 'node:assert/strict';
import { branchVerdict, cherryAllIn, cleanupText, deletable, localAgentBranches, worktreeBranches, type BranchFacts } from '../src/shared/localBranches';
import type { Task } from '../src/shared/types';

const SHA = 'a'.repeat(40);
const facts = (name: string, o: Partial<BranchFacts> = {}): BranchFacts => ({ name, sha: SHA, ahead: 0, cherryIn: false, squashed: false, ...o });
const task = (id: string, branch: string, status: Task['status']) => ({ id, branch, status });
const ctx = (o: { current?: string | null; inWorktree?: string[]; tasks?: ReturnType<typeof task>[] } = {}) => ({ current: o.current ?? 'main', inWorktree: new Set(o.inWorktree ?? []), tasks: o.tasks ?? [] });

test('merge_local_branches: reads the agent branches, the worktrees\' branches and git cherry', () => {
  assert.deepEqual(localAgentBranches(`agent/t-0001 ${SHA}\nagent/t-0002 ${'b'.repeat(40)}\nmain ${SHA}\n`), [{ name: 'agent/t-0001', sha: SHA }, { name: 'agent/t-0002', sha: 'b'.repeat(40) }]);
  const wt = 'worktree C:/r\nHEAD 1\nbranch refs/heads/main\n\nworktree C:/w/W-01\nHEAD 2\nbranch refs/heads/agent/t-0003\n\nworktree C:/w/x\nHEAD 3\ndetached\n';
  assert.deepEqual([...worktreeBranches(wt)], ['main', 'agent/t-0003']);
  assert.equal(cherryAllIn('- 111\n- 222\n'), true);
  assert.equal(cherryAllIn('- 111\n+ 222\n'), false);
  assert.equal(cherryAllIn(''), true);
});

test('merge_local_branches: only branches whose work is all on the default branch are deleted', () => {
  assert.equal(branchVerdict(facts('agent/t-0001'), ctx()).state, 'merged');
  assert.equal(branchVerdict(facts('agent/t-0002', { ahead: 2, cherryIn: true }), ctx()).state, 'merged');
  assert.equal(branchVerdict(facts('agent/t-0003', { ahead: 3, squashed: true }), ctx()).state, 'squashed');
  const open = branchVerdict(facts('agent/t-0004', { ahead: 1 }), ctx());
  assert.equal(open.state, 'unmerged');
  assert.equal(deletable(open), false);
  assert.equal(open.task, 'T-0004');
});

test('merge_local_branches: a branch checked out or with an open task is kept even when merged', () => {
  assert.equal(branchVerdict(facts('agent/t-0005'), ctx({ current: 'agent/t-0005' })).state, 'current');
  assert.equal(branchVerdict(facts('agent/t-0006'), ctx({ inWorktree: ['agent/t-0006'] })).state, 'worktree');
  assert.equal(branchVerdict(facts('agent/x'), ctx({ tasks: [task('T-0007', 'agent/x', 'queued')] })).state, 'active');
  const done = branchVerdict(facts('agent/x'), ctx({ tasks: [task('T-0007', 'agent/x', 'done')] }));
  assert.deepEqual([done.state, done.task], ['merged', 'T-0007']);
});

test('merge_local_branches: the answer lists deleted, would-delete and kept branches with why', () => {
  const vs = [
    branchVerdict(facts('agent/t-0001'), ctx()),
    branchVerdict(facts('agent/t-0002', { ahead: 2, squashed: true }), ctx()),
    branchVerdict(facts('agent/t-0003', { ahead: 1 }), ctx()),
    branchVerdict(facts('agent/t-0004'), ctx({ inWorktree: ['agent/t-0004'] })),
  ];
  const dry = cleanupText({ repo: 'hfs', base: 'main', apply: false, dirty: false, verdicts: vs, deleted: [], failed: [] });
  assert.match(dry, /^Would delete 2 \(all their work is on main\):\n- agent\/t-0001 \(T-0001\): merged\n- agent\/t-0002 \(T-0002\): squash-merged\nKept 2:\n- agent\/t-0003 \(T-0003\): 1 commit not on the default branch\n- agent\/t-0004 \(T-0004\): checked out in a worktree\nA dry run/);
  const done = cleanupText({ repo: 'hfs', base: 'main', apply: true, dirty: false, verdicts: vs, deleted: ['agent/t-0001'], failed: [{ name: 'agent/t-0002', why: 'cannot lock ref' }] });
  assert.match(done, /^Deleted 1 \(all their work is on main\):\n- agent\/t-0001 \(T-0001\): merged, was aaaaaaaa\nFailed 1:\n- agent\/t-0002: cannot lock ref\nKept 2:/);
  assert.doesNotMatch(done, /dry run/);
  const dirty = cleanupText({ repo: 'hfs', base: 'main', apply: true, dirty: true, verdicts: vs, deleted: [], failed: [] });
  assert.match(dirty, /^hfs: the main checkout has uncommitted changes, so nothing was deleted\..*\nNot deleted 2/);
  assert.equal(cleanupText({ repo: 'hfs', base: 'main', apply: false, dirty: false, verdicts: [], deleted: [], failed: [] }), 'hfs: no agent/* branches.');
});
