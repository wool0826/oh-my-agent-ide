import { test } from 'node:test';
import assert from 'node:assert/strict';
import { branchVerdict, cherryAllIn, cleanupText, deletable, localAgentBranches, worktreeBranches, type BranchFacts } from '../src/shared/localBranches';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanLocalBranches } from '../src/main/localBranches';
import type { Repo, Task } from '../src/shared/types';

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
  assert.equal(cleanupText({ repo: 'hfs', base: 'main', apply: false, dirty: false, verdicts: [], deleted: [], failed: [] }), 'hfs: no task branches (agent/* or recorded for a task).');
});

test('merge_local_branches: an uncounted branch is kept, and so is a branch any of whose tasks is still open', () => {
  assert.equal(branchVerdict(facts('agent/t-0008', { ahead: null }), ctx()).state, 'unread');
  const shared = ctx({ tasks: [task('T-0010', 'agent/shared', 'done'), task('T-0011', 'agent/shared', 'running')] });
  assert.equal(branchVerdict(facts('agent/shared'), shared).state, 'active');
  assert.match(cleanupText({ repo: 'r', base: 'main', apply: false, dirty: false, verdicts: [branchVerdict(facts('agent/t-0008', { ahead: null }), ctx())], deleted: [], failed: [] }), /git could not count its commits/);
});

test('merge_local_branches: with git, merged and squash-merged branches go, others stay, and a dirty checkout deletes nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-lbr-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const commit = (file: string, text: string) => { fs.writeFileSync(path.join(dir, file), text); git('add', '.'); git('commit', '-qm', `${file} ${text}`); };
  git('init', '-q', '-b', 'main'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't'); git('config', 'core.autocrlf', 'false');
  commit('a.txt', 'a');
  git('switch', '-qc', 'agent/t-0001'); commit('b.txt', 'b'); git('switch', '-q', 'main'); git('merge', '-q', '--ff-only', 'agent/t-0001');
  git('switch', '-qc', 'agent/t-0002'); commit('c.txt', 'c'); commit('c.txt', 'c2'); git('switch', '-q', 'main'); git('merge', '-q', '--squash', 'agent/t-0002'); git('commit', '-qm', 'squash');
  git('switch', '-qc', 'agent/t-0003'); commit('d.txt', 'd'); git('switch', '-q', 'main');
  const repo = { name: 'lbr', path: dir, defaultBranch: 'main', local: true } as Repo;
  fs.writeFileSync(path.join(dir, 'a.txt'), 'changed');
  assert.match(await cleanLocalBranches(repo, [], true), /^lbr: the main checkout has uncommitted changes/);
  assert.match(git('branch', '--list', 'agent/*'), /t-0001[\s\S]*t-0002[\s\S]*t-0003/);
  git('checkout', '-q', '--', 'a.txt');
  const out = await cleanLocalBranches(repo, [], true);
  assert.match(out, /^Deleted 2 .*\n- agent\/t-0001 \(T-0001\): merged, was [0-9a-f]{8}\n- agent\/t-0002 \(T-0002\): squash-merged, was [0-9a-f]{8}\nKept 1:\n- agent\/t-0003 \(T-0003\): 1 commit not on the default branch$/);
  assert.equal(git('branch', '--list', 'agent/*').trim(), 'agent/t-0003');
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});

test('merge_local_branches: a merged branch recorded for a task goes, a merged branch of the user\'s own stays (T-0557)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-lbr-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const commit = (file: string, text: string) => { fs.writeFileSync(path.join(dir, file), text); git('add', '.'); git('commit', '-qm', `${file} ${text}`); };
  git('init', '-q', '-b', 'main'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't'); git('config', 'core.autocrlf', 'false');
  commit('a.txt', 'a');
  git('switch', '-qc', 'feature/login'); commit('b.txt', 'b'); git('switch', '-q', 'main'); git('merge', '-q', '--ff-only', 'feature/login');
  git('switch', '-qc', 'feature/mine'); commit('c.txt', 'c'); git('switch', '-q', 'main'); git('merge', '-q', '--ff-only', 'feature/mine');
  const repo = { name: 'lbr', path: dir, defaultBranch: 'main', local: true } as Repo;
  const tasks = [{ id: 'T-0020', kind: 'code', repo: 'lbr', branch: 'feature/login', status: 'done' } as Task];
  const out = await cleanLocalBranches(repo, tasks, true);
  assert.match(out, /^Deleted 1 .*\n- feature\/login \(T-0020\): merged/);
  assert.doesNotMatch(out, /feature\/mine/);
  assert.equal(git('branch', '--list', 'feature/*').trim(), 'feature/mine');
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});

test('merge_local_branches: recorded task branches are read besides agent/*, never the user\'s own (T-0557)', () => {
  const out = `agent/t-0001 ${SHA}\nfeature/x ${SHA}\nfeature/mine ${SHA}\nmain ${SHA}\n`;
  assert.deepEqual(localAgentBranches(out, new Set(['feature/x'])).map((b) => b.name), ['agent/t-0001', 'feature/x']);
  assert.deepEqual(localAgentBranches(out).map((b) => b.name), ['agent/t-0001']);
});
