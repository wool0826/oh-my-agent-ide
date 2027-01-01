import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error -- a plain script of the e2e runner, no types
import { BUSY, CARRY_MS, FIRST_MS, MAX_JOBS, STALE_MS, UNIT_WAIT_MS, badOptions, busyShare, carriedOver, carryFile, carryRecord, defaultJobs, givesWay, hasRoom, lockName, markerLive, markerPid, passedWhole, queueFlags, standsBack, flowCount, freeSlot, holderLive, jobCount, jobsAsked, slotCount, pickFiles, readSummary, total, withoutSummary } from './e2e/pool.mjs';

const ALL = ['chat.e2e.mjs', 'mergeQueue.e2e.mjs', 'visual.e2e.mjs', 'harness.mjs', 'pool.mjs'];

test('e2e pool: the number of parts at a time comes from --jobs, then the environment, then the default', () => {
  assert.equal(jobCount([], {}), MAX_JOBS);
  assert.equal(jobCount(['--jobs', '1'], { OMA_E2E_JOBS: '4' }), 1);
  assert.equal(jobCount(['chat'], { OMA_E2E_JOBS: '4' }), 4);
  assert.equal(jobCount(['--jobs', '0'], {}), MAX_JOBS);
  assert.equal(jobCount(['--jobs'], { OMA_E2E_JOBS: 'many' }), MAX_JOBS);
  assert.equal(jobCount([], {}, 2), 2);
  assert.equal(jobCount(['--jobs=1'], { OMA_E2E_JOBS: '4' }), 1);
  // An option it does not know stops the run, so a mistyped one never runs with the default.
  assert.deepEqual(badOptions(['--jobs', '2', '--jobs=3', '--times', '--reverse', 'chat']), []);
  assert.deepEqual(badOptions(['--job', '1', '--jobs=x']), ['--job', '--jobs=x']);
  assert.deepEqual([jobsAsked([], {}), jobsAsked(['--jobs', '2'], {}), jobsAsked([], { OMA_E2E_JOBS: '3' })], [null, 2, 3]);
  // Three quarters of the machine's threads, between one and twelve.
  assert.deepEqual([1, 4, 8, 12, 16, 64, 0].map(defaultJobs), [1, 3, 6, 9, 12, 12, 1]);
});

test('e2e pool: a full run takes every flow file but the screen comparison; named files run alone', () => {
  assert.deepEqual(pickFiles(ALL, []), { files: ['chat.e2e.mjs', 'mergeQueue.e2e.mjs'], unknown: [] });
  assert.deepEqual(pickFiles(ALL, ['--jobs', '2', '--times']), { files: ['chat.e2e.mjs', 'mergeQueue.e2e.mjs'], unknown: [] });
  assert.deepEqual(pickFiles(ALL, ['chat', '--jobs', '2']).files, ['chat.e2e.mjs']);
  assert.deepEqual(pickFiles(ALL, ['test\\e2e\\mergeQueue.e2e.mjs', 'test/e2e/visual.e2e.mjs']).files, ['mergeQueue.e2e.mjs', 'visual.e2e.mjs']);
  // A name that is no file stops the run: nothing passes by running nothing.
  assert.deepEqual(pickFiles(ALL, ['chat', 'chta']), { files: ['chat.e2e.mjs'], unknown: ['chta.e2e.mjs'] });
});

test('e2e pool: on a busy PC a run takes a quarter of the slots, on one with room all of them (T-0896)', () => {
  const room = (held: number, busy: number | null, asked = false) => hasRoom({ held, total: 8, busy, asked });
  assert.deepEqual([room(1, 1), room(2, 1), room(2, BUSY), room(2, 0.5), room(7, 0.5)], [true, false, false, true, true]);
  // Not known yet, at the start of a run: as on a busy one.
  assert.deepEqual([room(1, null), room(2, null)], [true, false]);
  // A number the user asked for is taken as said, and a PC with one slot always has it.
  assert.equal(room(7, 1, true), true);
  assert.equal(hasRoom({ held: 0, total: 1, busy: 1, asked: false }), true);
  const cpu = (user: number, idle: number) => ({ times: { user, nice: 0, sys: 0, idle, irq: 0 } });
  assert.equal(busyShare([cpu(100, 100), cpu(0, 0)], [cpu(150, 150), cpu(100, 0)]), 0.75);
  // Kept to the last processor: only that one counts.
  assert.equal(busyShare([cpu(0, 0), cpu(0, 0)], [cpu(0, 100), cpu(100, 0)], 1), 1);
  assert.equal(busyShare([cpu(1, 1)], [cpu(1, 1)]), null);
});

test('e2e pool: the flows of a file are counted from its text', () => {
  assert.equal(flowCount("flow('a', {}, async () => {});\n  flow('b', {}, fn);\n// flow('c')\nconst flowX = 1;"), 2);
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
  assert.deepEqual(total([r('a', ok, 0), r('b', ok, 0)], 41_000, 3), { ok: true, line: '✔ 16/16 passed, 0 failed in 41.0s (2 files in 2 parts, 3 at a time)' });
  assert.deepEqual(total([r('a', ok, 0), r('b', bad, 1)], 41_000, 2), { ok: false, line: '✖ 12/14 passed, 2 failed, 1 skipped in 41.0s (2 files in 2 parts, 2 at a time)' });
  // A file that ended badly and said nothing is a failure, not a pass of zero flows.
  assert.deepEqual(total([r('a', ok, 0), r('c.e2e.mjs', 'node: bad option', 9)], 1000, 2), { ok: false, line: '✖ 8/9 passed, 1 failed; no result from c.e2e.mjs in 1.0s (2 files in 2 parts, 2 at a time)' });
  // Two parts of a file are one file.
  assert.match(total([r('a', ok, 0), r('a', ok, 0)], 1000, 2).line, /16\/16 passed.*\(1 files in 2 parts/);
  // Nor is one that said nothing and ended well: its flows are not known to have run.
  assert.deepEqual(total([r('a', ok, 0), r('c.e2e.mjs', '', 0)], 1000, 2), { ok: false, line: '✖ 8/9 passed, 1 failed; no result from c.e2e.mjs in 1.0s (2 files in 2 parts, 2 at a time)' });
  // A summary of passes with a bad exit code is not a pass either.
  assert.equal(total([r('a', ok, 1)], 1000, 1).ok, false);
});

test('e2e pool: the run of the merge queue goes first: the other runs start no new file, and it has slots of its own (T-0699)', () => {
  // While a run that goes first has files left to start, the others start none.
  assert.equal(standsBack(false, { e2e: 1, unit: 0 }), true);
  assert.equal(standsBack(false, { e2e: 0, unit: 0 }), false);
  assert.equal(standsBack(true, { e2e: 1, unit: 1 }), false);
  // For an npm test too, but not for ever when one follows the other (T-0896).
  assert.equal(standsBack(false, { e2e: 0, unit: 1 }, UNIT_WAIT_MS - 1), true);
  assert.equal(standsBack(false, { e2e: 0, unit: 1 }, UNIT_WAIT_MS), false);
  assert.equal(standsBack(false, { e2e: 1, unit: 1 }, UNIT_WAIT_MS), true);
  // It has slots of its own, so it never waits for a run that does not know it goes first.
  assert.deepEqual([lockName(false, 2), lockName(true, 2)], ['2.lock', 'first2.lock']);
});

test('e2e pool: a run pauses for one that waits, and two runs that go first share their slots (T-0699)', () => {
  assert.equal(givesWay(false, true, 0), true);
  assert.equal(givesWay(false, false, 1), false);
  // A run that goes first does not pause for the Workers' runs, only for another that goes first.
  assert.equal(givesWay(true, true, 0), false);
  assert.equal(givesWay(true, false, 1), true);
});

test('e2e pool: the marker of a run that was killed holds nobody back (T-0699)', () => {
  const alive = (pid: number) => pid !== 99;
  assert.equal(markerLive({ pid: 10, ageMs: 0 }, alive), true);
  assert.equal(markerLive({ pid: 10, ageMs: FIRST_MS }, alive), false);
  assert.equal(markerLive({ pid: 99, ageMs: 0 }, alive), false);
  assert.deepEqual(['first-123', 'wait-7', '3.lock', 'guard', 'first-x'].map(markerPid), [123, 7, 0, 0, 0]);
});

test('e2e pool: only the run of the merge queue goes first and is carried on, and only for a tree with nothing uncommitted (T-0699)', () => {
  const tree = '0123456789abcdef0123456789abcdef01234567';
  assert.deepEqual(queueFlags({ CI: '1', OMA_E2E_BASE: 'origin/main' }, tree), ['--first', `--carry=${tree}`]);
  assert.deepEqual(queueFlags({ CI: '1', OMA_E2E_BASE: 'origin/main' }, ''), ['--first']);
  // A Worker's own run, with or without a base of its own.
  // The queue's own name for all that the run hangs on, or that it is not known (T-0880).
  assert.deepEqual(queueFlags({ CI: '1', OMA_E2E_BASE: 'origin/main', OMA_E2E_CARRY: 'a'.repeat(64) }, tree), ['--first', `--carry=${'a'.repeat(64)}`]);
  assert.deepEqual(queueFlags({ CI: '1', OMA_E2E_BASE: 'origin/main', OMA_E2E_CARRY: 'a'.repeat(64) }, ''), ['--first']);
  assert.deepEqual(queueFlags({ CI: '1', OMA_E2E_BASE: 'origin/main', OMA_E2E_CARRY: '' }, tree), ['--first']);
  assert.deepEqual(queueFlags({}, tree), []);
  assert.deepEqual(queueFlags({ OMA_E2E_BASE: 'origin/main' }, tree), []);
  assert.deepEqual(queueFlags({ CI: '1' }, tree), []);
  // The runner knows both options, and they are no file names.
  assert.deepEqual(badOptions(['--first', '--carry=0123abc', '--times']), []);
  assert.deepEqual(badOptions(['--carry=../x', '--carry']), ['--carry=../x', '--carry']);
  assert.deepEqual(pickFiles(ALL, ['--first', '--carry=0123abc', 'chat']).files, ['chat.e2e.mjs']);
});

test('e2e pool: only a file that passed whole is not run again (T-0699)', () => {
  const s = { pass: 3, tests: 3, fail: 0, cancelled: 0, skipped: 0 };
  assert.equal(passedWhole({ code: 0, summary: s }), true);
  assert.equal(passedWhole({ code: 1, summary: s }), false);
  assert.equal(passedWhole({ code: 0, summary: null }), false);
  assert.equal(passedWhole({ code: 0, summary: { ...s, pass: 2, fail: 1 } }), false);
  assert.equal(passedWhole({ code: 0, summary: { ...s, pass: 2, cancelled: 1 } }), false);
});

test('e2e pool: a run that was cut off is carried on with the files that did not pass yet (T-0699)', () => {
  const now = 1_000_000_000;
  const files = ['a.e2e.mjs', 'b.e2e.mjs', 'c.e2e.mjs'];
  const rec = carryRecord(['a.e2e.mjs', 'c.e2e.mjs', 'a.e2e.mjs', 'gone.e2e.mjs'], now);
  assert.deepEqual(JSON.parse(rec), { at: now, passed: ['a.e2e.mjs', 'c.e2e.mjs', 'gone.e2e.mjs'] });
  assert.deepEqual(carriedOver(rec, files, now + 60_000), ['a.e2e.mjs', 'c.e2e.mjs']);
  // Too old, from a clock that went back, missing or broken: every file runs.
  assert.deepEqual(carriedOver(rec, files, now + CARRY_MS), []);
  assert.deepEqual(carriedOver(rec, files, now - 1), []);
  for (const text of ['', '{', 'null', '{"at":1}', '{"passed":["a.e2e.mjs"]}']) assert.deepEqual(carriedOver(text, files, now), [], text);
  // The record is named by the tree it is of, as git names it, and by nothing else.
  assert.equal(carryFile('0123456789abcdef0123456789abcdef01234567'), '0123456789abcdef0123456789abcdef01234567.json');
  for (const key of ['', 'main', '../../x', '0123 abc']) assert.equal(carryFile(key), null, key);
});
