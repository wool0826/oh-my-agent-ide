import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkKey, compareToMain, failedTests, failingList, mainBaseline, redStreak, repairOffer, runFailures, type RunFacts } from '../src/shared/ciBaseline';

// `gh run view --log-failed` as it prints: job, step and a timestamped line, tab-separated.
const line = (job: string, text: string) => `${job}\tEnd-to-end flows\t2026-12-17T03:12:44.1234567Z ${text}`;
const LOG = [
  line('e2e (windows-latest, 2/4)', 'Shard 2/4: 68 flows in bots.e2e.mjs'),
  line('e2e (windows-latest, 2/4)', '✖ the folded Bots dots: colour by time (T-0408) (3675.548833ms)'),
  line('e2e (windows-latest, 2/4)', '✔ Esc throws a recording away; ✗ does too (4605.66ms)'),
  line('e2e (windows-latest, 2/4)', '✖ failing tests:'),
  line('e2e (windows-latest, 2/4)', '✖ the folded Bots dots: colour by time (T-0408) (3675.548833ms)'),
  line('e2e (windows-latest, 4/4)', '\x1b[31m✖ the chip and its popover show the readings (25622.2222ms)\x1b[39m'),
  line('check (windows-latest)', 'not ok 3 - sysMem: Windows keeps total − free # time=2ms'),
].join('\n');

const job = (name: string, conclusion: string, failedStep = conclusion === 'failure') => ({ name, conclusion, steps: failedStep ? [{ name: 'End-to-end flows', conclusion: 'failure' }] : [] });

const run = (id: string, conclusion: string, jobs: RunFacts['jobs'] = [], log: string | null = LOG, workflow = 'CI'): RunFacts => ({ id, sha: `sha${id}`, workflow, conclusion, title: `commit ${id}`, jobs, log });

const RED = [job('e2e (windows-latest, 2/4)', 'failure'), job('e2e (windows-latest, 4/4)', 'failure'), job('check (windows-latest)', 'failure'), job('e2e (macos-latest, 1/4)', 'cancelled', false), job('visual (windows-latest)', 'success')];

test('ciBaseline: a check is named without its shard', () => {
  assert.equal(checkKey('CI / e2e (windows-latest, 2/4)'), 'CI / e2e (windows-latest)');
  assert.equal(checkKey('CI / check (macos-latest)'), 'CI / check (macos-latest)');
});

test('ciBaseline: the failing tests of each job, from node:test and TAP, each once and without colour', () => {
  const t = failedTests(LOG);
  assert.deepEqual(t.get('e2e (windows-latest, 2/4)'), ['the folded Bots dots: colour by time (T-0408)']);
  assert.deepEqual(t.get('e2e (windows-latest, 4/4)'), ['the chip and its popover show the readings']);
  assert.deepEqual(t.get('check (windows-latest)'), ['sysMem: Windows keeps total − free']);
});

test('ciBaseline: a run fails by its tests, a job cancelled with no runner by "cancelled", and anything else by nothing', () => {
  const f = runFailures(run('1', 'failure', [...RED, job('check (macos-latest)', 'failure')]));
  assert.deepEqual(f['CI / e2e (windows-latest)'], ['test:the chip and its popover show the readings', 'test:the folded Bots dots: colour by time (T-0408)']);
  assert.deepEqual(f['CI / e2e (macos-latest)'], ['cancelled']);
  // A failed step with no test names (a build, a lint) cannot be told apart from another failure there.
  assert.deepEqual(f['CI / check (macos-latest)'], []);
  assert.equal(f['CI / visual (windows-latest)'], undefined);
  // The log not read: nothing is known of what failed.
  assert.deepEqual(runFailures(run('1', 'failure', RED, null))['CI / e2e (windows-latest)'], []);
});

test('ciBaseline: main fails what its last two runs both failed, so a failure seen once is not counted', () => {
  const once = LOG.split('\n').filter((l) => !l.includes('chip and its popover')).join('\n');
  const base = mainBaseline([run('2', 'failure', RED), run('1', 'failure', RED, once)])!;
  assert.equal(base.sha, 'sha2');
  assert.deepEqual(base.failing['CI / e2e (windows-latest)'], ['test:the folded Bots dots: colour by time (T-0408)']);
  assert.deepEqual(base.failing['CI / e2e (macos-latest)'], ['cancelled']);
});

test('ciBaseline: a passing newest run fails nothing; a cancelled run is skipped; no run is no baseline', () => {
  assert.deepEqual(mainBaseline([run('3', 'success'), run('2', 'failure', RED)])!.failing, {});
  const base = mainBaseline([run('4', 'cancelled'), run('2', 'failure', RED)])!;
  assert.equal(base.sha, 'sha2');
  assert.ok(base.failing['CI / check (windows-latest)']);
  assert.equal(mainBaseline([run('4', 'cancelled')]), null);
  assert.equal(mainBaseline([]), null);
  // Just broken (the run before passed): nothing counts as main's yet.
  assert.deepEqual(mainBaseline([run('2', 'failure', RED), run('1', 'success')])!.failing, {});
});

test('ciBaseline: each workflow keeps its own baseline', () => {
  const base = mainBaseline([run('5', 'success', [], null, 'Docs'), run('2', 'failure', RED), run('1', 'failure', RED)])!;
  assert.ok(base.failing['CI / e2e (windows-latest)']);
  assert.equal(Object.keys(base.failing).some((k) => k.startsWith('Docs')), false);
});

test('ciBaseline: a PR check is main\'s only when everything that failed in it fails on main too', () => {
  const base = mainBaseline([run('2', 'failure', RED), run('1', 'failure', RED)]);
  const c = compareToMain({
    // Another shard than main's: the same flow still counts.
    'CI / e2e (windows-latest, 3/4)': ['test:the folded Bots dots: colour by time (T-0408)'],
    'CI / e2e (windows-latest, 1/4)': ['test:the folded Bots dots: colour by time (T-0408)', 'test:a new flow'],
    'CI / e2e (macos-latest, 2/4)': ['cancelled'],
    'CI / check (macos-latest)': [],
    'CI / check (windows-latest)': null,
  }, base);
  assert.deepEqual(c.onMain, ['CI / e2e (windows-latest, 3/4)', 'CI / e2e (macos-latest, 2/4)']);
  assert.deepEqual(c.fresh, ['CI / e2e (windows-latest, 1/4)', 'CI / check (macos-latest)']);
  assert.deepEqual(c.reading, ['CI / check (windows-latest)']);
});

test('ciBaseline: with no baseline every failure is new', () => {
  assert.deepEqual(compareToMain({ 'CI / x': ['test:a'] }, null), { onMain: [], fresh: ['CI / x'], reading: [] });
});

test('ciBaseline: main is red from the first failing run after the last pass', () => {
  const s = redStreak([run('4', 'failure'), run('3', 'cancelled'), run('2', 'failure'), run('1', 'success')])!;
  assert.deepEqual(s, { sha: 'sha2', title: 'commit 2', runs: 2, known: true });
  assert.equal(redStreak([run('2', 'success'), run('1', 'failure')]), null);
  assert.equal(redStreak([]), null);
  // No pass in the list: the streak started earlier than what was read.
  assert.equal(redStreak([run('2', 'failure'), run('1', 'failure')])!.known, false);
  assert.equal(redStreak([run('2', 'failure', [], null, 'Docs'), run('1', 'success')], 'CI'), null);
});

test('ciBaseline: the failing list names each test with its check, and is cut at a limit', () => {
  const base = mainBaseline([run('2', 'failure', RED), run('1', 'failure', RED)])!;
  const all = failingList(base.failing);
  assert.ok(all.includes('CI / e2e (windows-latest): the folded Bots dots: colour by time (T-0408)'));
  assert.ok(all.includes('CI / e2e (macos-latest) (cancelled)'));
  assert.deepEqual(failingList(base.failing, 1).slice(1), [`… ${all.length - 1} more`]);
});

test('ciBaseline: a red spell is offered for repair once, and a later one again', () => {
  const red = (sha: string, known = true) => ({ sha, title: '', runs: 2, known });
  assert.equal(repairOffer(null, red('a')), 'offer');
  assert.equal(repairOffer({ sha: 'a', known: true }, red('a')), 'same');
  // Its start out of the runs read: the first commit read moves, the spell is the same.
  assert.equal(repairOffer({ sha: 'a', known: false }, red('b', false)), 'same');
  assert.equal(repairOffer({ sha: 'a', known: false }, red('b')), 'same');
  assert.equal(repairOffer({ sha: 'a', known: true }, red('b', false)), 'same');
  // Another known start: main was green between them, unseen.
  assert.equal(repairOffer({ sha: 'a', known: true }, red('b')), 'offer');
});
