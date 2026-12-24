import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error -- a plain script of the e2e runner, no types
import { MAX_JOBS, STALE_MS, badOptions, defaultJobs, flowCount, freeSlot, holderLive, jobCount, slotCount, pickFiles, readSummary, startOrder, total, withoutSummary } from './e2e/pool.mjs';

const ALL = ['chat.e2e.mjs', 'mergeQueue.e2e.mjs', 'visual.e2e.mjs', 'harness.mjs', 'pool.mjs'];

test('e2e pool: the number of files at a time comes from --jobs, then the environment, then the default', () => {
  assert.equal(jobCount([], {}), MAX_JOBS);
  assert.equal(jobCount(['--jobs', '1'], { OMA_E2E_JOBS: '4' }), 1);
  assert.equal(jobCount(['chat'], { OMA_E2E_JOBS: '4' }), 4);
  assert.equal(jobCount(['--jobs', '0'], {}), MAX_JOBS);
  assert.equal(jobCount(['--jobs'], { OMA_E2E_JOBS: 'many' }), MAX_JOBS);
  assert.equal(jobCount([], {}, 2), 2);
  assert.equal(jobCount(['--jobs=1'], { OMA_E2E_JOBS: '4' }), 1);
  // An option it does not know stops the run, so a mistyped one never runs with the default.
  assert.deepEqual(badOptions(['--jobs', '2', '--jobs=3', '--times', 'chat']), []);
  assert.deepEqual(badOptions(['--job', '1', '--jobs=x']), ['--job', '--jobs=x']);
  // A quarter of the machine's threads, between one and four.
  assert.deepEqual([1, 4, 8, 12, 16, 64, 0].map(defaultJobs), [1, 1, 2, 3, 4, 4, 1]);
});

test('e2e pool: a full run takes every flow file but the screen comparison; named files run alone', () => {
  assert.deepEqual(pickFiles(ALL, []), { files: ['chat.e2e.mjs', 'mergeQueue.e2e.mjs'], unknown: [] });
  assert.deepEqual(pickFiles(ALL, ['--jobs', '2', '--times']), { files: ['chat.e2e.mjs', 'mergeQueue.e2e.mjs'], unknown: [] });
  assert.deepEqual(pickFiles(ALL, ['chat', '--jobs', '2']).files, ['chat.e2e.mjs']);
  assert.deepEqual(pickFiles(ALL, ['test\\e2e\\mergeQueue.e2e.mjs', 'test/e2e/visual.e2e.mjs']).files, ['mergeQueue.e2e.mjs', 'visual.e2e.mjs']);
  // A name that is no file stops the run: nothing passes by running nothing.
  assert.deepEqual(pickFiles(ALL, ['chat', 'chta']), { files: ['chat.e2e.mjs'], unknown: ['chta.e2e.mjs'] });
});

test('e2e pool: the files with the most flows start first', () => {
  assert.equal(flowCount("flow('a', {}, async () => {});\n  flow('b', {}, fn);\n// flow('c')\nconst flowX = 1;"), 2);
  assert.deepEqual(startOrder([{ f: 'b', flows: 3 }, { f: 'c', flows: 9 }, { f: 'a', flows: 3 }]), ['c', 'a', 'b']);
});

test('e2e pool: runs on one PC share its slots, and a slot whose run ended is free again', () => {
  const live = (h: { pid: number; ageMs: number }) => holderLive(h, (pid: number) => pid !== 99);
  const h = (pid: number, ageMs = 0) => ({ pid, ageMs });
  assert.equal(freeSlot({}, 3, live), 1);
  assert.equal(freeSlot({ 1: h(10), 2: h(11) }, 3, live), 3);
  // All held, by this run or another Worker's: it waits.
  assert.equal(freeSlot({ 1: h(10), 2: h(11), 3: h(12) }, 3, live), null);
  assert.equal(freeSlot({ 1: h(10), 2: h(99), 3: h(12) }, 3, live), 2);
  // A run killed with no chance to give its slot back: its lock is no longer touched, even if its pid lives again.
  assert.equal(freeSlot({ 1: h(10), 2: h(11, STALE_MS), 3: h(12) }, 3, live), 2);
  assert.equal(freeSlot({ 1: h(0) }, 1, live), 1);
  // Every run looks at the machine's slots, whatever its own number at a time; one that asks for more gets more.
  assert.deepEqual([slotCount(1, 4), slotCount(4, 4), slotCount(8, 4)], [4, 4, 8]);
});

test('e2e pool: the run ends with one summary line over all files', () => {
  const ok = '✔ 8/8 passed, 0 failed in 33.2s\n';
  const bad = '✖ a flow (test/e2e/chat.e2e.mjs:3)\n    Error: no\n\n✖ 4/6 passed, 1 failed, 1 cancelled, 1 skipped in 9.0s\n';
  assert.deepEqual(readSummary(ok), { pass: 8, tests: 8, fail: 0, cancelled: 0, skipped: 0 });
  assert.deepEqual(readSummary(bad), { pass: 4, tests: 6, fail: 1, cancelled: 1, skipped: 1 });
  assert.equal(readSummary('node: bad option'), null);
  assert.equal(withoutSummary(bad), '✖ a flow (test/e2e/chat.e2e.mjs:3)\n    Error: no');
  const r = (f: string, out: string, code: number) => ({ f, code, out, summary: readSummary(out) });
  assert.deepEqual(total([r('a', ok, 0), r('b', ok, 0)], 41_000, 3), { ok: true, line: '✔ 16/16 passed, 0 failed in 41.0s (2 files, 3 at a time)' });
  assert.deepEqual(total([r('a', ok, 0), r('b', bad, 1)], 41_000, 2), { ok: false, line: '✖ 12/14 passed, 2 failed, 1 skipped in 41.0s (2 files, 2 at a time)' });
  // A file that ended badly and said nothing is a failure, not a pass of zero flows.
  assert.deepEqual(total([r('a', ok, 0), r('c.e2e.mjs', 'node: bad option', 9)], 1000, 2), { ok: false, line: '✖ 8/9 passed, 1 failed; no result from c.e2e.mjs in 1.0s (2 files, 2 at a time)' });
  // Nor is one that said nothing and ended well: its flows are not known to have run.
  assert.deepEqual(total([r('a', ok, 0), r('c.e2e.mjs', '', 0)], 1000, 2), { ok: false, line: '✖ 8/9 passed, 1 failed; no result from c.e2e.mjs in 1.0s (2 files, 2 at a time)' });
  // A summary of passes with a bad exit code is not a pass either.
  assert.equal(total([r('a', ok, 1)], 1000, 1).ok, false);
});
