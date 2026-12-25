import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canRevert, localRevertMergeLine, revertConflicts, revertPrompt, revertRefusal, revertTitle } from '../src/shared/revert';
import type { Task } from '../src/shared/types';

const task = (over: Partial<Task>): Task => ({
  id: 'T-1', title: 'Add the chip', prompt: '', kind: 'code', repo: 'app', workerId: 'W-1', status: 'done', branch: 'agent/t-1',
  prUrl: 'https://github.com/o/app/pull/7', prState: 'MERGED', summary: null, files: [], createdAt: '', updatedAt: '', finishedAt: null,
  reviewSyncedAt: null, seenCommentIds: [], ...over,
});
const gh = { name: 'app', defaultBranch: 'main', local: false };
const local = { name: 'zip', defaultBranch: 'master', local: true };
const SHA = 'a'.repeat(40);

test('revert: a merged GitHub task can be reverted; one not merged, not code, or already reverted is refused', () => {
  const x = task({});
  assert.equal(revertRefusal(x, gh, [x]), null);
  assert.equal(canRevert(x, gh, [x]), true);
  assert.match(revertRefusal(task({ prState: 'OPEN', status: 'pr_open' }), gh, [])!, /not merged \(its PR is open\)/);
  assert.match(revertRefusal(task({ prState: 'CLOSED' }), gh, [])!, /not merged/);
  assert.match(revertRefusal(task({ prUrl: null, prState: null }), gh, [])!, /has no PR/);
  assert.match(revertRefusal(task({ kind: 'other' }), gh, [])!, /not a code task/);
  assert.match(revertRefusal(x, null, [])!, /not registered/);
  assert.equal(revertRefusal(null, gh, []), 'No such task.');
  const r = task({ id: 'T-2', status: 'running', prUrl: null, prState: null, revertOf: 'T-1' });
  assert.match(revertRefusal(x, gh, [x, r])!, /already reverted by T-2 \(running\)/);
  assert.equal(canRevert(x, gh, [x, r]), false);
  // A revert that failed or whose PR was closed leaves the task revertable again.
  assert.equal(revertRefusal(x, gh, [x, { ...r, status: 'failed' }]), null);
  assert.equal(revertRefusal(x, gh, [x, { ...r, status: 'done', prState: 'CLOSED' }]), null);
});

test('revert: in a local-only repository a finished task with a branch can be reverted', () => {
  const x = task({ repo: 'zip', prUrl: null, prState: null });
  assert.equal(revertRefusal(x, local, [x]), null);
  assert.match(revertRefusal({ ...x, status: 'running' }, local, [])!, /only a finished task/);
  assert.match(revertRefusal({ ...x, branch: null }, local, [])!, /with no branch/);
  // Its revert merged into the local default branch is told as merged, as one with a merged PR is (T-0635).
  const r = task({ id: 'T-2', repo: 'zip', revertOf: x.id, prUrl: null, prState: null, status: 'done' });
  assert.match(revertRefusal(x, local, [x, r])!, /already reverted by T-2 \(done\)/);
  assert.match(revertRefusal(x, local, [x, { ...r, mergeCommit: 'abc1234def' }])!, /already reverted by T-2 \(done, merged\)/);
});

test('revert: the trial revert reads clean, conflicting files, or unknown from git merge-tree', () => {
  assert.deepEqual(revertConflicts(0, `${SHA}\n`), []);
  assert.deepEqual(revertConflicts(1, `${SHA}\nsrc/a.ts\nsrc/b.ts\nsrc/a.ts\n`), ['src/a.ts', 'src/b.ts']);
  assert.equal(revertConflicts(128, 'fatal: bad object'), null);
  assert.equal(revertConflicts(1, 'error: no tree'), null);
});

test('revert: the prompt names the commit, the conflicts to resolve or stop on, and the merge', () => {
  const p = revertPrompt({ task: task({}), repo: gh, commit: SHA, conflicts: ['src/a.ts'], reason: 'broke the board' });
  assert.match(p, /Revert the merged work of T-1 "Add the chip" \(PR https:\/\/github.com\/o\/app\/pull\/7\) on app/);
  assert.match(p, /Reason: broke the board/);
  assert.match(p, new RegExp(`git merge-base --is-ancestor ${SHA} origin/main`));
  assert.match(p, /git revert --no-edit <commit>.*-m 1/);
  assert.match(p, /conflicts in: src\/a\.ts/);
  assert.match(p, /git revert --abort`, do not open a PR or merge/);
  assert.match(p, /call request_merge once the tests and build pass/);
  assert.match(p, /rebase-merged .* revert each of its commits/);
  assert.match(p, /title "Revert T-1: Add the chip"/);
  assert.equal(revertTitle(task({})), 'Revert T-1: Add the chip');
  // Without a known commit the Worker finds it; a clean trial says so.
  const q = revertPrompt({ task: task({}), repo: gh, commit: null, conflicts: null, reason: '' });
  assert.match(q, /gh pr view https:\/\/github.com\/o\/app\/pull\/7 --json mergeCommit/);
  assert.match(q, /Reason: not given/);
  assert.match(revertPrompt({ task: task({}), repo: gh, commit: SHA, conflicts: [], reason: 'x' }), /trial revert against main was clean/);
});

test('revert: a local-only revert finds the commit by branch and asks the merge queue to merge its own branch', () => {
  const p = revertPrompt({ task: task({ prUrl: null, prState: null }), repo: local, commit: null, conflicts: null, reason: 'x' });
  assert.match(p, /branch agent\/t-1.*git log master --grep T-1/);
  assert.match(p, /do not merge, and report/);
  assert.doesNotMatch(p, /squash-merge|open a PR/);
  const line = localRevertMergeLine({ defaultBranch: 'master', path: 'D:/zip' }, 'agent/t-9');
  assert.match(line, /call request_merge: the app squash-merges agent\/t-9 into master \(in `D:\/zip`\)\. Do not merge it yourself/);
  assert.match(line, /no PR line/);
});
