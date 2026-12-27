import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canSkip, leftUnfinished, stuckFile, triedAgain, triesOver, unfinishedBody, unfinishedIn, unfinishedNote, unfinishedRun, unfinishedText, unfinishedWhy } from '../src/shared/mergeRetry';
import { E2E_COMMAND, leave, type QueueStep } from '../src/shared/mergeQueue';
import type { MergeQueueEntry, UnfinishedCheck } from '../src/shared/types';

const NOW = '2026-12-27T10:00:00.000Z';
const started = Date.parse(NOW) - 60_000;
const entry = (more: Partial<MergeQueueEntry> = {}): MergeQueueEntry => ({ taskId: 'T-1', prUrl: 'https://github.com/o/demo/pull/1', phase: 'testing', since: NOW, ...more });
const limit: UnfinishedCheck = { by: 'limit', cmd: 'npm test', minutes: 20, out: 'last line' };
const out = (why: string) => ({ do: 'leave', why }) as QueueStep;

test('merge retry: a command over its limit or ended from outside is unfinished, with the file that hung when the output names it', () => {
  const u = unfinishedRun('npm test', { timedOut: true, out: 'ok 1\ntest/hang.test.mjs did not end in 120 s\nmore' }, 20 * 60_000);
  assert.deepEqual([u.by, u.minutes, u.file], ['limit', 20, 'test/hang.test.mjs']);
  assert.match(u.out!, /ok 1/);
  const ended = unfinishedRun('npm test', { timedOut: false, out: 'ok 1 a.test.ts passed' }, 20 * 60_000);
  assert.deepEqual([ended.by, 'file' in ended], ['ended', false]);
});

test('merge retry: the last file said not to end is named, a file that only failed is not', () => {
  assert.equal(stuckFile('a.test.ts timed out\nstill running: src\\b.spec.tsx'), 'src\\b.spec.tsx');
  assert.equal(stuckFile('FAIL a.test.ts'), undefined);
});

test('merge retry: only a check that did not finish is tried again, not a failure or a merge that is over', () => {
  const tested = { state: 'error', unfinished: limit };
  assert.deepEqual(unfinishedIn(out('testsError'), entry(), tested, started), limit);
  assert.deepEqual(unfinishedIn(out('e2eError'), entry(), tested, started), limit);
  assert.deepEqual(unfinishedIn(out('timeout'), entry({ phase: 'checks' }), null, started), { by: 'ci' });
  assert.equal(unfinishedIn(out('tests'), entry(), { state: 'fail' }, started), null);
  assert.equal(unfinishedIn(out('ciFailed'), entry({ phase: 'checks' }), null, started), null);
  assert.equal(unfinishedIn(out('testsError'), entry(), { state: 'error' }, started), null, 'a run that could not start is no unfinished one');
  assert.equal(unfinishedIn({ do: 'done' } as QueueStep, entry(), tested, started), null);
});

test('merge retry: a run cut off by an app restart is unfinished, one of this start or a merge waiting in line is not', () => {
  const later = Date.parse(NOW) + 60_000;
  const go = { do: 'test' } as unknown as QueueStep;
  assert.deepEqual(unfinishedIn(go, entry(), null, later), { by: 'restart' });
  assert.equal(unfinishedIn(go, entry(), null, started), null);
  assert.equal(unfinishedIn(go, entry({ phase: 'waiting' }), null, later), null);
  assert.equal(unfinishedIn(out('conflict'), entry(), null, later), null, 'a conflict is one whatever was cut off');
});

test('merge retry: the second try is the last, and the count is on the saved entry', () => {
  const once = JSON.parse(JSON.stringify(triedAgain(entry(), NOW))) as MergeQueueEntry;
  assert.deepEqual([once.phase, once.unfinished, triesOver(once)], ['waiting', 1, false]);
  const twice = triedAgain(once, NOW);
  assert.equal(triesOver(twice), true);
  const [left] = leave([twice], 'T-1', unfinishedWhy(out('testsError'), 'testing'), NOW);
  assert.equal(leftUnfinished(left!), true);
  assert.match(unfinishedNote(left!)!, /did not finish, 2 times/);
  assert.equal(unfinishedNote({ ...left!, unfinished: 1 }), undefined);
});

test('merge retry: a run cut off leaves for the check it was in', () => {
  const go = { do: 'test' } as unknown as QueueStep;
  assert.deepEqual((['testing', 'building', 'visual'] as const).map((p) => unfinishedWhy(go, p)), ['testsError', 'buildError', 'visualError']);
});

test('merge retry: the Worker is told what stopped, the file and the last output', () => {
  const body = unfinishedBody({ ...limit, file: 'test/a.test.ts' }, { base: 'main', local: true });
  assert.match(body, /^\[Merge queue\] .*npm test did not finish in 20 minutes\. The file that did not end: test\/a\.test\.ts\./);
  assert.match(body, /last line/);
  assert.match(body, /request_merge/);
  assert.equal(unfinishedText({ by: 'restart' }), 'the app closed while the checks ran');
});

test('merge retry: only a PR stopped at its e2e files can go on without them', () => {
  assert.equal(canSkip({ by: 'limit', cmd: E2E_COMMAND }, false), true);
  assert.equal(canSkip({ by: 'limit', cmd: E2E_COMMAND }, true), false);
  assert.equal(canSkip(limit, false), false);
});
