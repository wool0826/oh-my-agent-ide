import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resultView, taskReport, textPage } from '../src/shared/taskReport';
import { agentBranches, branchMerged, parseCommits, parseCounts, repoStatusText } from '../src/shared/repoStatus';
import { forecastOverlaps, forecastQuery, forecastText, repoRelative } from '../src/shared/overlapForecast';
import type { Task } from '../src/shared/types';

const task = (over: Partial<Task>): Task => ({
  id: 'T-1', title: 'One', prompt: '', kind: 'code', repo: 'r', workerId: 'W-1', status: 'running', branch: null, prUrl: null, prState: null,
  summary: null, files: [], createdAt: '', updatedAt: '', finishedAt: null, reviewSyncedAt: null, seenCommentIds: [], ...over,
});

test('read_result: the latest RESULT message of the task, not of the next task the Worker took', () => {
  const log = [
    { from: 'dispatcher' as const, text: '[Task T-1] One\n\nDo it.' },
    { from: 'worker' as const, text: 'RESULT: first\nlong body' },
    { from: 'dispatcher' as const, text: '[Review comments] fix' },
    { from: 'worker' as const, text: 'RESULT: second\nLINK: https://claude.ai/artifact/x' },
    { from: 'dispatcher' as const, text: '[Task T-2] Two' },
    { from: 'worker' as const, text: 'RESULT: other task' },
  ];
  assert.deepEqual(taskReport(log, 'T-1'), { text: 'RESULT: second\nLINK: https://claude.ai/artifact/x', count: 2 });
  assert.equal(taskReport(log, 'T-3'), null);
});

test('read_result: a long report is paged by offset at line ends, with nothing cut', () => {
  const text = Array.from({ length: 3000 }, (_, i) => `line ${i}`).join('\n');
  let off = 0;
  let joined = '';
  for (let n = 0; n < 10; n++) {
    const p = textPage(text, off);
    joined += p.text;
    if (p.next === null) break;
    assert.ok(p.text.endsWith('\n'));
    off = p.next;
  }
  assert.equal(joined, text);
  const v = resultView(task({ files: ['C:/out/a.md'] }), { text, count: 1 }, 0);
  assert.match(v.text, /^T-1 "One" \(running\)\n\nFILE: C:\/out\/a\.md\n\nReport \(characters 0–\d+ of \d+\):/);
  assert.match(v.text, /\(more: read_result with offset \d+\)$/);
  assert.equal(resultView(task({}), { text: 'RESULT: x', count: 1 }, 50).error, true);
});

test('repo_status: git output is read, merged PR branches are left out, and the text shows unmerged ones', () => {
  assert.deepEqual(parseCommits('abc1234def\x1fFix it\x1f2026-12-19T10:20:00+09:00\n'), [{ hash: 'abc1234def', subject: 'Fix it', date: '2026-12-19T10:20:00+09:00' }]);
  assert.deepEqual(parseCounts('2\t5\n'), { behind: 2, ahead: 5 });
  assert.deepEqual(agentBranches('refs/heads/agent/t-0001\nrefs/remotes/origin/agent/t-0001\nrefs/remotes/origin/agent/t-0002\nrefs/heads/main'), [
    { name: 'agent/t-0001', local: true, pushed: true }, { name: 'agent/t-0002', local: false, pushed: true },
  ]);
  // Branches a task recorded under the name its Worker gave them are listed too; the user's own are not (T-0557).
  assert.deepEqual(agentBranches('refs/heads/feature/x\nrefs/remotes/origin/feature/x\nrefs/heads/feature/mine\nrefs/remotes/origin/HEAD', new Set(['feature/x'])), [{ name: 'feature/x', local: true, pushed: true }]);
  assert.equal(branchMerged('agent/t-0002', 'r', [task({ id: 'T-0002', prState: 'MERGED' })]), true);
  assert.equal(branchMerged('agent/t-0002', 'r', [task({ id: 'T-0002', prState: 'OPEN' })]), false);
  const text = repoStatusText({
    repo: 'r', path: '/r', local: true, defaultBranch: 'main', base: 'main', commits: parseCommits('abc1234def\x1fMerge T-0001\x1f2026-12-19T10:20:00+09:00'),
    branches: [{ name: 'agent/t-0001', taskId: 'T-0001', taskStatus: 'done', ahead: 3, behind: 0, local: true, pushed: false }],
    mergedBranches: 1, tree: { branch: 'main', changes: [' M a.ts'] }, prs: null,
  });
  assert.match(text, /Head of main: abc1234 Merge T-0001 \(2026-12-19 10:20\)/);
  assert.match(text, /- agent\/t-0001 T-0001 done: 3 ahead, 0 behind\n/);
  assert.match(text, /Main checkout: on main, dirty, 1 changed path\(s\): M a\.ts/);
});

test('repo_status: a branch merged in a local-only repository is left out too, not shown as unmerged (T-0635)', () => {
  // The merge queue squashes it, so git still counts its commits as ahead.
  assert.equal(branchMerged('agent/t-0003', 'r', [task({ id: 'T-0003', branch: 'agent/t-0003', status: 'done', mergeCommit: 'abc1234def' })]), true);
  assert.equal(branchMerged('agent/t-0004', 'r', [task({ id: 'T-0004', branch: 'agent/t-0004', status: 'done' })]), false);
});

test('repo_status: a merged branch that a follow-up goes on with is still listed (T-0635)', () => {
  const parent = { branch: 'agent/t-0003', status: 'done' as const };
  const followUp = task({ id: 'T-0009', parentId: 'T-0003', branch: 'agent/t-0003', status: 'running' });
  for (const merged of [{ mergeCommit: 'abc1234def' }, { prState: 'MERGED' as const }]) {
    const tasks = [task({ id: 'T-0003', ...parent, ...merged }), followUp];
    assert.equal(branchMerged('agent/t-0003', 'r', tasks), false);
    assert.equal(branchMerged('agent/t-0003', 'r', [tasks[0], { ...followUp, ...merged }]), true);
    // Another repository's branch of the same name says nothing about this one.
    assert.equal(branchMerged('agent/t-0003', 'r', [tasks[0], { ...followUp, repo: 'other' }]), true);
  }
});

test('predict_overlap: changed files suggest a chain, prompt-named files are likely, other repositories do not count', () => {
  const tasks = [
    task({ id: 'T-1', changedFiles: ['src/shared/overlap.ts', 'package-lock.json'] }),
    task({ id: 'T-2', status: 'queued', workerId: null, prompt: 'Change src/main/agents/dispatcher.ts' }),
    task({ id: 'T-3', repo: 'other', changedFiles: ['src/shared/overlap.ts'] }),
    task({ id: 'T-4', status: 'done', changedFiles: ['src/shared/overlap.ts'] }),
  ];
  const q = forecastQuery('r', { description: 'Add a tool in dispatcher.ts using src/shared/overlap.ts', files: ['package-lock.json'] });
  const found = forecastOverlaps(q, tasks);
  assert.deepEqual(found.map((f) => [f.taskId, f.level]), [['T-1', 'files'], ['T-2', 'likely']]);
  assert.deepEqual(found[0].changed, ['src/shared/overlap.ts']);
  assert.match(forecastText(q, found, tasks), /Suggestion: chain it after T-1 \(create_task with after_task_id "T-1"\)/);
  const none = forecastQuery('r', { files: ['README.md'] });
  assert.match(forecastText(none, forecastOverlaps(none, tasks), tasks), /Suggestion: run in parallel\.$/);
});

test('predict_overlap: a paused task counts, as its branch goes on once it is resumed (T-0635)', () => {
  const tasks = [task({ id: 'T-1', status: 'paused', changedFiles: ['src/shared/overlap.ts'] })];
  const q = forecastQuery('r', { files: ['src/shared/overlap.ts'] });
  const found = forecastOverlaps(q, tasks);
  assert.deepEqual(found.map((f) => [f.taskId, f.level]), [['T-1', 'files']]);
  assert.match(forecastText(q, found, tasks), /- T-1 "One" \(W-1, paused\)/);
});

test('read_result: a follow-up task opened by an event line has its own report, apart from its parent', () => {
  const log = [
    { from: 'dispatcher' as const, text: '[Task T-1] One' },
    { from: 'worker' as const, text: 'RESULT: parent' },
    { from: 'event' as const, text: 'Follow-up T-5 opened', task: 'T-5' },
    { from: 'worker' as const, text: 'RESULT: follow-up' },
  ];
  assert.deepEqual(taskReport(log, 'T-1'), { text: 'RESULT: parent', count: 1 });
  assert.deepEqual(taskReport(log, 'T-5'), { text: 'RESULT: follow-up', count: 1 });
});

test('predict_overlap: a bare file name or an absolute path in the repository is likely, not a reason to chain', () => {
  const tasks = [task({ id: 'T-1', changedFiles: ['src/main/index.ts'] })];
  const bare = forecastQuery('r', { files: ['index.ts'] });
  assert.equal(forecastOverlaps(bare, tasks)[0].level, 'likely');
  assert.equal(repoRelative('C:\\repo\\src\\main\\index.ts', ['C:\\repo']), 'src/main/index.ts');
});
