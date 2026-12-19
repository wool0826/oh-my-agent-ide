import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffPatchId, fastForwardMerge, localMergeCandidates, logSince, markLocalMerge, parseCommitTimes, parsePatchIds, squashMerge } from '../src/shared/localMerge';
import type { Task } from '../src/shared/types';

const NOW = new Date('2026-12-19T12:00:00Z');
const sha = (c: string) => c.repeat(40);

function task(id: string, patch: Partial<Task> = {}): Task {
  return {
    id, title: id, prompt: '', kind: 'code', repo: 'local', workerId: 'W-01', status: 'done', branch: `agent/${id.toLowerCase()}`,
    prUrl: null, prState: null, summary: null, files: [], createdAt: '2026-12-18T10:00:00Z', updatedAt: '2026-12-18T11:00:00Z',
    finishedAt: '2026-12-18T11:00:00Z', reviewSyncedAt: null, seenCommentIds: [], afterTaskId: null, ...patch,
  };
}
const REPOS = [{ name: 'local', local: true }, { name: 'gh', local: false }];

test('localMerge: only finished code tasks on a branch of a local-only repository, not merged yet and recent, are looked for', () => {
  const tasks = [
    task('T-1'),
    task('T-2', { repo: 'gh' }),
    task('T-3', { kind: 'other' }),
    task('T-4', { status: 'running' }),
    task('T-5', { branch: null }),
    task('T-6', { mergeCommit: sha('a') }),
    task('T-7', { finishedAt: '2026-10-01T00:00:00Z' }),
  ];
  assert.deepEqual(localMergeCandidates(tasks, REPOS, NOW).map((x) => x.id), ['T-1']);
});

test('localMerge: a squash is found by its patch-id; the same change landed twice is the older commit', () => {
  const ids = parsePatchIds(`${sha('1')} ${sha('a')}\n${sha('2')} ${sha('b')}\r\n${sha('1')} ${sha('c')}\njunk\n`);
  assert.equal(ids.get(sha('1')), sha('c'));
  const times = parseCommitTimes(`${sha('c')} 2026-12-18T12:00:00+09:00\n`);
  assert.deepEqual(squashMerge(diffPatchId(`${sha('1')} ${'0'.repeat(40)}\n`), ids, times), { commit: sha('c'), at: '2026-12-18T12:00:00+09:00' });
  assert.equal(squashMerge(diffPatchId(`${sha('9')} ${'0'.repeat(40)}`), ids, times), null);
  assert.equal(diffPatchId(''), null);
});

test('localMerge: a fast-forward is the branch tip on the default branch, made during the task', () => {
  const x = task('T-1');
  assert.equal(fastForwardMerge(x, true, sha('a'), '2026-12-18T10:30:00Z'), sha('a'));
  // A branch with no commit of its own sits on the commit it started from, made before the task.
  assert.equal(fastForwardMerge(x, true, sha('a'), '2026-12-17T10:30:00Z'), null);
  assert.equal(fastForwardMerge(x, false, sha('a'), '2026-12-18T10:30:00Z'), null);
  // Queued, it started from a commit made after it was created, and ended with no commit of its own.
  assert.equal(fastForwardMerge(task('T-2', { startedAt: '2026-12-18T10:40:00Z' }), true, sha('a'), '2026-12-18T10:30:00Z'), null);
});

test('localMerge: the log is read from a day before the oldest task; a merge is recorded once with its commit time', () => {
  assert.equal(logSince([task('T-1'), task('T-2', { createdAt: '2026-12-10T00:00:00Z' })]), '2026-12-09T00:00:00.000Z');
  assert.equal(logSince([]), null);
  const x = task('T-1');
  assert.equal(markLocalMerge(x, sha('c'), '2026-12-18T12:00:00+09:00', 'now'), true);
  assert.deepEqual([x.mergeCommit, x.mergedAt, x.updatedAt], [sha('c'), '2026-12-18T03:00:00.000Z', 'now']);
  assert.equal(markLocalMerge(x, sha('c'), null, 'later'), false);
});
