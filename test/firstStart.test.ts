import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gettingStarted, setupSteps } from '../src/shared/firstStart';

const cur = (steps: ReturnType<typeof setupSteps>) => steps.find((x) => x.cur)?.id;

test('first start: only without an account and with nothing said', () => {
  assert.equal(gettingStarted(true, 0), true);
  assert.equal(gettingStarted(false, 0), false, 'an account, an empty chat');
  assert.equal(gettingStarted(true, 3), false, 'the account removed later, the chat kept');
  assert.equal(gettingStarted(false, 3), false);
});

test('first start: the first open step is the one to take', () => {
  assert.equal(cur(setupSteps({ setupNeeded: true, toolsFailed: 1, repos: 0 })), 'tools');
  assert.equal(cur(setupSteps({ setupNeeded: true, toolsFailed: 0, repos: 0 })), 'account');
  assert.equal(cur(setupSteps({ setupNeeded: false, toolsFailed: 0, repos: 0 })), 'repo');
  assert.equal(cur(setupSteps({ setupNeeded: false, toolsFailed: 0, repos: 1 })), undefined);
});

test('first start: checks still running are neither done nor the step to take', () => {
  const steps = setupSteps({ setupNeeded: true, toolsFailed: undefined, repos: 0 });
  assert.deepEqual([steps[0]!.done, steps[0]!.checking], [false, true]);
  assert.equal(cur(steps), 'account');
});
