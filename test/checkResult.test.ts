import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkText, checkValue, failed, found, mapCheck, none, refused, retryMinutes, unreachable, type Check } from '../src/shared/checkResult';
import { checkFailed, ghStatus, problemOf, releaseCheck, signedInHelps } from '../src/shared/update';

const release = { tag_name: 'v1.2.0', html_url: 'https://github.com/wool0826/oh-my-agent-ide/releases/tag/v1.2.0' };

test('checkResult: found carries its value, none nothing, failed its reason and cause', () => {
  assert.deepEqual(found(3), { kind: 'found', value: 3 });
  assert.deepEqual(none, { kind: 'none' });
  assert.deepEqual(failed('git said no', 'git'), { kind: 'failed', reason: 'git said no', cause: 'git' });
  assert.deepEqual(failed('  '), { kind: 'failed', reason: 'the check failed', cause: 'other' });
  assert.deepEqual(refused('GitHub', 404, 'private'), { kind: 'failed', reason: 'GitHub said 404 (private)', cause: 'http', status: 404 });
  assert.deepEqual(unreachable('GitHub'), { kind: 'failed', reason: 'GitHub could not be reached', cause: 'offline' });
});

test('checkResult: a failed check is never read as none', () => {
  const lost: Check<number> = refused('GitHub', 403);
  assert.equal(mapCheck(lost, (n: number) => n + 1), lost);
  assert.deepEqual(mapCheck(found(1), (n) => n + 1), found(2));
  assert.deepEqual(mapCheck(found(1), () => null), none);
  assert.equal(mapCheck(none as Check<number>, (n) => n + 1), none);
  assert.equal(checkValue(found(1), 0, () => -1), 1);
  assert.equal(checkValue(none as Check<number>, 0, () => -1), 0);
  assert.equal(checkValue(lost, 0, () => -1), -1);
});

test('checkResult: one line says what was found, none, or why it could not be checked', () => {
  const say = (n: number) => `${n} open`;
  assert.equal(checkText(found(2), say), '2 open');
  assert.equal(checkText(none as Check<number>, say), 'none');
  assert.equal(checkText(none as Check<number>, say, 'no PR'), 'no PR');
  assert.equal(checkText(unreachable('GitHub') as Check<number>, say), 'could not be checked: GitHub could not be reached');
});

test('checkResult: failed checks are tried again after 5, 15 and 60 minutes, then on the usual timer', () => {
  assert.deepEqual([1, 2, 3, 4, 0].map(retryMinutes), [5, 15, 60, null, null]);
});

test('update: the release check answers found for a newer release and none for the one running', () => {
  assert.deepEqual(releaseCheck(found(release), '1.1.0'), found({ version: '1.2.0', url: release.html_url }));
  assert.deepEqual(releaseCheck(found(release), '1.2.0'), none);
  assert.deepEqual(releaseCheck(found({ ...release, prerelease: true }), '1.1.0'), none);
});

test('update: a release check GitHub refused or that had no connection is failed, never none', () => {
  // A private repository asked without an account answers 404; a rate limit 403.
  for (const lost of [refused('GitHub', 404), refused('GitHub', 403), unreachable('GitHub')]) assert.equal(releaseCheck(lost, '1.0.0'), lost);
  // An answer that is no release (an error body with status 200 from a proxy) proves nothing.
  assert.equal(releaseCheck(found({ message: 'Not Found' }), '1.0.0').kind, 'failed');
  assert.equal(releaseCheck(found(null), '1.0.0').kind, 'failed');
});

test('update: GitHub is asked again signed in only where an account changes the answer', () => {
  assert.deepEqual([401, 403, 404, 429].map(signedInHelps), [true, true, true, true]);
  assert.deepEqual([500, 502, 200, undefined].map(signedInHelps), [false, false, false, false]);
  assert.equal(ghStatus('gh: Not Found (HTTP 404)'), 404);
  assert.equal(ghStatus('gh: API rate limit exceeded (HTTP 403)\n'), 403);
  assert.equal(ghStatus('To get started with GitHub CLI, please run:  gh auth login'), null);
});

test('update: a failed check shows only while nothing else is on the row, and goes with its problem', () => {
  const problem = problemOf(refused('GitHub', 404));
  assert.deepEqual(problem, { reason: 'GitHub said 404', cause: 'http', status: 404 });
  assert.equal(checkFailed({ state: 'idle', problem }), true);
  assert.equal(checkFailed({ state: 'idle', problem: null }), false);
  assert.equal(checkFailed({ state: 'idle' }), false);
  // Main known to be ahead, a check running: what is known stays on the row.
  assert.equal(checkFailed({ state: 'behind', problem }), false);
  assert.equal(checkFailed({ state: 'checking', problem }), false);
});
