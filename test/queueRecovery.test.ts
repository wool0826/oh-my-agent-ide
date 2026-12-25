import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOVE_MAX_MS, cutMerge, movingEntry, nameStatus, queueCommitOf, recoverStep, recovered, staleLock, statusPaths } from '../src/shared/queueRecovery';
import type { MergeQueueEntry } from '../src/shared/types';

const NOW = '2026-12-20T10:00:00.000Z';
const ms = (iso: string) => Date.parse(iso);
const entry = (more: Partial<MergeQueueEntry> = {}): MergeQueueEntry => ({ taskId: 'T-1', prUrl: '', branch: 'agent/t-1', repo: 'demo', requested: true, phase: 'testing', since: NOW, ...more });
const sha = (c: string) => c.repeat(40);
const rec = (h: string, at: string, body: string) => `${h}\x1f${at}\x1f${body}\x1e`;

test('queueRecovery: the queue\'s squash commit is found among the latest commits, not only the tip', () => {
  const out = [rec(sha('c'), NOW, 'Other work\n'), rec(sha('b'), NOW, 'Fix it\r\n\r\n* one\r\n\r\nTask: T-1\r\n'), rec(sha('a'), NOW, 'Start\n')].join('\n');
  assert.deepEqual(queueCommitOf(out, 'T-1', '2026-12-19T00:00:00.000Z'), { commit: sha('b'), at: NOW });
  // Another task's line, a longer id, or a commit older than the task do not count.
  assert.equal(queueCommitOf(out, 'T-2', '2026-12-19T00:00:00.000Z'), null);
  assert.equal(queueCommitOf(rec(sha('d'), NOW, 'x\n\nTask: T-10\n'), 'T-1', '2026-12-19T00:00:00.000Z'), null);
  assert.equal(queueCommitOf(out, 'T-1', '2026-12-21T00:00:00.000Z'), null);
});

test('queueRecovery: the move is noted on the entry before it starts, and cleared once looked into', () => {
  const going = movingEntry(entry(), sha('b'), NOW);
  assert.deepEqual([going.phase, going.since, going.moving], ['merging', NOW, { commit: sha('b'), at: NOW }]);
  const back = recovered(going, '2026-12-20T10:05:00.000Z');
  assert.deepEqual([back.phase, back.since, back.moving, back.requested], ['waiting', '2026-12-20T10:05:00.000Z', null, true]);
});

test('queueRecovery: an earlier app\'s move is looked into once a git it left could have ended', () => {
  const going = movingEntry(entry(), sha('b'), NOW);
  const started = ms(NOW) + 10_000;
  assert.equal(recoverStep(going, started, started + 1_000), 'wait');
  assert.equal(recoverStep(going, started, ms(NOW) + MOVE_MAX_MS), 'recover');
  // This app's own move, and an entry with nothing noted, are not recovered.
  assert.equal(recoverStep(going, ms(NOW), ms(NOW) + MOVE_MAX_MS), null);
  assert.equal(recoverStep(entry(), started, started), null);
});

test('queueRecovery: only a lock made between the move and this app\'s start is the stopped git\'s', () => {
  const started = ms(NOW) + 60_000;
  assert.equal(staleLock(ms(NOW) + 1_000, NOW, started), true);
  assert.equal(staleLock(ms(NOW) - 60_000, NOW, started), false);
  assert.equal(staleLock(started + 1, NOW, started), false);
  assert.equal(staleLock(ms(NOW), 'not a time', started), false);
});

test('queueRecovery: git status and diff lists are read with their paths', () => {
  assert.deepEqual(statusPaths(' M a.txt\0A  b c.txt\0?? notes.txt\0'), [
    { path: 'a.txt', tracked: true }, { path: 'b c.txt', tracked: true }, { path: 'notes.txt', tracked: false },
  ]);
  assert.deepEqual([...nameStatus('M\0a.txt\0A\0b c.txt\0D\0old.txt\0')], [['a.txt', 'M'], ['b c.txt', 'A'], ['old.txt', 'D']]);
});

test('queueRecovery: a fast-forward cut halfway is put back; the user\'s own changes stop it', () => {
  const ours = [
    { path: 'a.txt', tracked: true, change: 'M', asTarget: true },
    { path: 'b.txt', tracked: false, change: 'A', asTarget: true, fresh: true },
    // The same content, there before the move: the user's, left in place.
    { path: 'c.txt', tracked: false, change: 'A', asTarget: true, fresh: false },
    { path: 'old.txt', tracked: true, change: 'D', asTarget: true },
    { path: 'notes.txt', tracked: false, change: null, asTarget: false },
  ];
  assert.deepEqual(cutMerge(ours), { restore: ['a.txt', 'old.txt'], remove: ['b.txt'] });
  assert.equal(cutMerge([...ours, { path: 'pkg.json', tracked: true, change: null, asTarget: false }]), null);
  assert.equal(cutMerge([{ path: 'a.txt', tracked: true, change: 'M', asTarget: false }]), null);
  assert.deepEqual(cutMerge([]), { restore: [], remove: [] });
});
