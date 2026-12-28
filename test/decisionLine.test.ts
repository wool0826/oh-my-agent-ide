import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionSaid } from '../src/shared/decisionLine';
import type { Decision } from '../src/shared/types';

const card = (d: Partial<Decision>) => ({ id: 'd1', source: 'dispatcher', title: 'Which one?', options: [], ...d }) as Decision;
const picked = (d: Partial<Decision>, ans: string) => decisionSaid((k) => `<${k}>`, card(d), ans).a[0].pick;

test('decisionLine: allow, allow for the task and deny are kept in the app\'s words, not as their keys', () => {
  const options = [{ label: 'allow' }, { label: 'deny' }, { label: 'allow-task', description: 'npm' }];
  assert.equal(picked({ source: 'permission', options }, 'allow'), '<allow>');
  assert.equal(picked({ source: 'permission', options }, 'deny'), '<deny>');
  assert.equal(picked({ source: 'permission', options }, 'allow-task'), '<allowTask>');
  assert.equal(picked({ source: 'plan', options: [{ label: 'allow' }] }, 'allow'), '<plan.approve>');
});

test('decisionLine: an option keeps its label, a bare letter takes its description, and words go with either', () => {
  const options = [{ label: 'Merge now' }, { label: 'B', description: 'Wait for the tests' }];
  assert.equal(picked({ options }, 'Merge now'), 'Merge now');
  assert.equal(picked({ options }, 'B'), 'B · Wait for the tests');
  assert.equal(picked({ options, say: 'after lunch' }, 'Merge now'), 'Merge now “after lunch”');
  assert.equal(picked({ options }, 'Neither'), 'Neither');
});
