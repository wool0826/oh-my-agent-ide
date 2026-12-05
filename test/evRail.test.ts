import { test } from 'node:test';
import assert from 'node:assert/strict';
import { railDetails, railShowsId, type RailTask } from '../src/shared/evRail';

const x: RailTask = { id: 'T-1', title: 'Add search', repo: 'demo', branch: 'agent/t-1', workerId: 'W-02', status: 'running', afterTaskId: null };

test('evRail: a start names its Worker, repository, branch and the task it waited on', () => {
  assert.deepEqual(railDetails({ k: 'started', task: 'T-1', worker: 'W-02', dep: 'T-0' }, x), [{ text: 'W-02' }, { text: 'demo' }, { text: 'agent/t-1' }, { key: 'rail.after', vars: { id: 'T-0' } }]);
  assert.deepEqual(railDetails({ k: 'started', task: 'T-1' }, { ...x, repo: null, branch: null, workerId: null }), []);
});

test('evRail: a CI fix names the failing checks and the attempt', () => {
  assert.deepEqual(railDetails({ k: 'ci', task: 'T-1', pr: 5, n: 1, max: 3, note: 'e2e (windows)' }, x), [{ text: 'e2e (windows)' }, { key: 'rail.attempt', vars: { n: 1, max: 3 } }]);
});

test('evRail: review comments say how many and who is fixing them while the task runs', () => {
  assert.deepEqual(railDetails({ k: 'review', task: 'T-1', n: 2 }, x), [{ key: 'rail.comments', vars: { n: 2 } }, { key: 'rail.fixing', vars: { id: 'W-02' } }]);
  assert.deepEqual(railDetails({ k: 'review', task: 'T-1', n: 2 }, { ...x, status: 'pr_open' }), [{ key: 'rail.comments', vars: { n: 2 } }]);
});

test('evRail: a merge shows what it changed, then the task and its Worker; its id leaves the first line', () => {
  const e = { k: 'merged' as const, task: 'T-1', pr: 5, add: 412, del: 88, files: 9 };
  assert.deepEqual(railDetails(e, x), [{ add: 412, del: 88 }, { key: 'rail.files', vars: { n: 9 } }, { text: 'T-1' }, { text: 'W-02' }]);
  assert.equal(railShowsId(e), false);
  assert.equal(railShowsId({ k: 'started', task: 'T-1' }), true);
});
