import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildOnly, setMergeChecks } from '../src/main/ciGate';
import { answer } from '../src/main/decisions';
import { answerFullRunCard, fullRuns } from '../src/main/fullRun';
import { runMergeQueue } from '../src/main/prmonitor';
import { store } from '../src/main/store';
import { cards, fixture, now, press, rec, repairs, stand, task, until } from './fullRunFixtures';

// The full run after build-only merges when it does not finish (T-0675): one more try, then the card.
test('fullRunRetry: a run cut off by a restart is made once more, and cut off twice the user is asked', async () => {
  const g = fixture('demo');
  setMergeChecks('build', 'demo', 'dispatcher');
  const open = task('demo');
  await g.merge();
  fullRuns.stop();
  open.status = 'done';
  /** What the app left on disk when it closed during the run. */
  const cut = (unfinished?: number) => {
    store.data.fullRuns = { demo: { ...rec('demo')!, phase: 'testing', commit: g.tip(), taken: 1, since: '2026-01-01T00:00:00.000Z', ...(unfinished ? { unfinished } : {}) } };
    store.flush();
    store.load();
  };
  const saved = structuredClone(rec('demo')!);
  cut(1);
  fullRuns.start(stand);
  assert.equal(rec('demo')?.phase, 'asked');
  assert.match(cards()[0]!.detail, /The app closed during the checks/);
  assert.deepEqual([cards().length, cards()[0]!.userOnly, buildOnly('demo'), g.tested().length], [1, true, true, 0]);
  fullRuns.stop();
  store.data.decisions = [];

  store.data.fullRuns = { demo: saved };
  cut();
  fullRuns.start(stand);
  await until(() => !buildOnly('demo'), 'the checks are full again');
  assert.deepEqual(g.tested(), [g.tip()]);
  assert.deepEqual(cards(), []);
});

test('fullRunRetry: a run over the time limit is tried once more, then a card asks, and "Try again" runs it', async () => {
  const g = fixture('demo', ['hang', 'hang']);
  process.env.OMA_CHECK_LIMIT_MS = '3000';
  try {
    setMergeChecks('build', 'demo', 'dispatcher');
    await g.merge();
    await until(() => cards().length > 0, 'the card');
    assert.equal(g.tested().length, 2);
    assert.deepEqual(cards()[0]!.options.map((o) => o.label), ['Try again', 'Create a repair task']);
    assert.match(cards()[0]!.detail, /npm (run )?test did not finish/);
    assert.deepEqual([buildOnly('demo'), repairs.length, fullRuns.commands], [true, 0, 0]);
    assert.match(press('Try again').heard, /runs the full checks of demo again/);
    await until(() => !buildOnly('demo'), 'the checks are full again');
    assert.equal(g.tested().length, 3);
  } finally { delete process.env.OMA_CHECK_LIMIT_MS; }
});

test('fullRunRetry: the card can hand a run that never finished to a repair task instead', async () => {
  const g = fixture('demo', ['hang', 'hang']);
  process.env.OMA_CHECK_LIMIT_MS = '3000';
  try {
    setMergeChecks('build', 'demo', 'dispatcher');
    await g.merge();
    await until(() => cards().length > 0, 'the card');
    const d = cards()[0]!;
    press('Create a repair task');
    await until(() => repairs.length > 0, 'the repair task');
    assert.match(repairs[0]!.prompt, /What happened: npm (run )?test did not finish/);
    assert.equal(buildOnly('demo'), false);
    assert.match(answerFullRunCard(d, 'Try again').heard, /nothing was done/, 'a second press');
  } finally { delete process.env.OMA_CHECK_LIMIT_MS; }
});

test('fullRunRetry: a local merge an app that died never noted is noted when its entry goes', async () => {
  const g = fixture('demo');
  setMergeChecks('build', 'demo', 'dispatcher');
  task('demo');
  const x = task('demo', { status: 'done', mergeCommit: g.tip() });
  store.data.mergeQueue = [{ taskId: x.id, prUrl: '', branch: x.branch!, repo: 'demo', phase: 'merging', since: now(), moving: { commit: g.tip(), at: now(), buildOnly: true } }];
  await runMergeQueue();
  assert.deepEqual([store.data.mergeQueue, rec('demo')?.merges.map((m) => [m.taskId, m.commit])], [[], [[x.id, g.tip()]]]);
});

test('fullRunRetry: a merge that waits for the full run of another repository is not cut off with it', async () => {
  const [a, b] = [fixture('one', ['wait']), fixture('two')];
  setMergeChecks('build', 'one', 'dispatcher');
  await a.merge();
  await until(() => a.tested().length === 1, 'the full run is on');
  const merging = b.merge();
  await until(() => !!store.data.mergeQueue?.length, 'the other merge is in line');
  await runMergeQueue();
  assert.equal(store.data.mergeQueue![0]!.phase, 'waiting');
  a.go();
  await merging;
  assert.equal(b.tested().length, 1);
});

test('fullRunRetry: an answer with words starts nothing; build only set again starts the run over', async () => {
  const g = fixture('demo', ['hang', 'hang']);
  process.env.OMA_CHECK_LIMIT_MS = '3000';
  try {
    setMergeChecks('build', 'demo', 'dispatcher');
    await g.merge();
    await until(() => cards().length > 0, 'the card');
    const d = cards()[0]!;
    fullRuns.startOver('demo');
    assert.equal(rec('demo')?.phase, 'asked', 'the card still asks');
    answer(d.id, 'Try again');
    assert.match(answerFullRunCard(d, 'Try again', true).heard, /not done yet: the user wrote words/);
    assert.deepEqual([rec('demo')?.phase, repairs.length, g.tested().length], ['asked', 0, 2]);
    fullRuns.startOver('demo');
    await until(() => !buildOnly('demo'), 'the checks are full again');
    assert.equal(g.tested().length, 3);
  } finally { delete process.env.OMA_CHECK_LIMIT_MS; }
});
