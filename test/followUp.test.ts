import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followUpLine, followUpTask, followUpTitle, isCommit, isOver, lastWay } from '../src/shared/followUp';
import type { Task } from '../src/shared/types';

const now = Date.parse('2026-12-17T12:00:00Z');
const ago = (h: number) => new Date(now - h * 3600_000).toISOString();
const task = (x: Partial<Task>): Task => ({
  id: 'T-0412', title: 'Chip memory', prompt: 'Show memory on the chip', kind: 'code', repo: 'oh-my-agent-ide', workerId: 'W-22',
  status: 'done', branch: 'agent/t-0412', prUrl: null, prState: null, summary: 'Done.', files: [],
  createdAt: ago(30), updatedAt: ago(2), startedAt: ago(30), finishedAt: ago(2), reviewSyncedAt: null, seenCommentIds: [],
  afterTaskId: null, mergedAt: null, ...x,
});

test('followUp: a merged or closed PR makes new commits a follow-up, whatever its age', () => {
  assert.equal(lastWay(task({ prUrl: 'https://github.com/o/r/pull/1', prState: 'MERGED' }), now), 'followUp');
  assert.equal(lastWay(task({ status: 'pr_open', prUrl: 'https://github.com/o/r/pull/1', prState: 'CLOSED', finishedAt: ago(200) }), now), 'followUp');
});

test('followUp: a branch merged in a local-only repository makes new commits a follow-up, like a merged PR', () => {
  assert.equal(isOver(task({ mergeCommit: 'fcea9bcf' }), now), true);
  assert.equal(lastWay(task({ mergeCommit: 'fcea9bcf' }), now), 'followUp');
  assert.equal(isOver(task({ status: 'running', mergeCommit: 'fcea9bcf' }), now), false);
});

test('followUp: a PR still open and a task that just failed go on in place', () => {
  assert.equal(lastWay(task({ status: 'pr_open', prUrl: 'https://github.com/o/r/pull/1', prState: 'OPEN' }), now), 'reopen');
  assert.equal(lastWay(task({ status: 'failed', finishedAt: null, updatedAt: ago(1) }), now), 'reopen');
});

test('followUp: done with no PR reopens for 3 days, then new commits are a follow-up', () => {
  assert.equal(lastWay(task({}), now), 'reopen');
  assert.equal(lastWay(task({ finishedAt: ago(80) }), now), 'followUp');
});

test('followUp: a task that is no code change, or still open, is never over', () => {
  assert.equal(isOver(task({ kind: 'other', prState: 'MERGED' }), now), false);
  assert.equal(isOver(task({ status: 'running', prState: 'MERGED' }), now), false);
  assert.equal(isOver(task({ status: 'cancelled' }), now), false);
  assert.equal(lastWay(null, now), 'none');
});

test('followUp: a shell command that commits is told from one that does not', () => {
  assert.equal(isCommit('Bash', '$ git add -A && git commit -m "Fix chip"'), true);
  assert.equal(isCommit('PowerShell', '$ git -C C:\\w commit -m x'), true);
  assert.equal(isCommit('Monitor', '$ npm test && git commit -am x && git push'), true);
  assert.equal(isCommit('Monitor', 'Monitor wss://host/git'), false);
  assert.equal(isCommit('Bash', '$ git log --oneline -3'), false);
  assert.equal(isCommit('Bash', '$ echo "git committee"'), false);
  assert.equal(isCommit('Read', 'git commit'), false);
  assert.equal(isCommit('PowerShell', '$ git -C "C:\\My Repo" commit -m x'), true);
  assert.equal(isCommit('Bash', '$ git push -u origin agent/t-0430'), true);
  assert.equal(isCommit('Bash', '$ git commit-tree abc'), false);
});

test('followUp: the title is the one given, else the first line of the instructions', () => {
  assert.equal(followUpTitle(' Chip memory reading ', 'x', 'Chip'), 'Chip memory reading');
  assert.equal(followUpTitle(null, '\n@fake commit x\nAdd memory to the chip popover\nmore', 'Chip'), 'Add memory to the chip popover');
  assert.equal(followUpTitle(null, '', 'Chip'), 'Follow-up: Chip');
  assert.equal(followUpTitle(null, 'x'.repeat(200), 'Chip').length, 80);
});

test('followUp: the follow-up runs on the parent Worker, linked to it, with no PR of its own yet', () => {
  const parent = task({ prUrl: 'https://github.com/o/r/pull/1', prState: 'MERGED', model: 'opus' });
  const f = followUpTask(parent, { id: 'T-0430', title: 'Memory', prompt: 'Add memory', now: ago(0) });
  assert.equal(f.parentId, 'T-0412');
  assert.equal(f.status, 'running');
  assert.equal(f.workerId, 'W-22');
  assert.equal(f.prUrl, null);
  assert.equal(f.branch, null, 'not the merged branch of its parent');
  assert.equal(f.model, 'opus');
  assert.deepEqual(f.history, [{ status: 'running', at: ago(0) }]);
});

test('followUp: the Worker is told where its commits go', () => {
  assert.match(followUpLine(task({ prState: 'MERGED' }), 'origin/main'), /^T-0412 is finished \(its PR is merged\)\. .*follow-up task.* new branch from origin\/main, not on agent\/t-0412\.$/);
  // A local-only repository has no origin.
  assert.match(followUpLine(task({ mergeCommit: 'fcea9bcf' }), 'main'), /^T-0412 is finished \(its branch is merged into main\)\. .* new branch from main, not on agent\/t-0412\.$/);
});

test('followUp: after a task done long ago and not merged, the commits go on a new branch too', () => {
  assert.match(followUpLine(task({ finishedAt: ago(80) }), 'main'), /^T-0412 is finished\. .* new branch from main \(from agent\/t-0412 when they build on its work, which may not be merged\), not on agent\/t-0412 itself\.$/);
});
