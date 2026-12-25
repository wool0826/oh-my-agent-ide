import { test } from 'node:test';
import assert from 'node:assert/strict';
import { updateChip } from '../src/shared/updateChip';
import type { UpdateView } from '../src/shared/update';

const view = (o: Partial<UpdateView>): UpdateView => ({ state: 'idle', version: null, url: null, percent: 0, blockers: null, ...o });
const free = { workers: 0, queued: 0, dispatcher: false, commands: 0 };

test('updateChip: nothing while no update is known or the check runs', () => {
  assert.equal(updateChip(null), null);
  assert.equal(updateChip(view({ state: 'idle' })), null);
  assert.equal(updateChip(view({ state: 'checking' })), null);
  assert.equal(updateChip(view({ state: 'link' })), null);
});

test('updateChip: main ahead shows its commits, a build its step, a download its percent', () => {
  assert.equal(updateChip(view({ state: 'behind', commits: 3, version: 'abc1234' }))?.label, 'main +3');
  assert.equal(updateChip(view({ state: 'behind', commits: null }))?.label, 'main');
  assert.equal(updateChip(view({ state: 'building', step: 2 }))?.label, '2/4');
  assert.equal(updateChip(view({ state: 'building', step: 9 }))?.label, '4/4');
  assert.equal(updateChip(view({ state: 'downloading', percent: 41.6 }))?.label, '42%');
  assert.equal(updateChip(view({ state: 'link', version: '1.2.0' }))?.label, 'v1.2.0');
});

test('updateChip: a ready update restarts from the chip only while nothing works', () => {
  const ready = updateChip(view({ state: 'ready', version: '1.0.500', blockers: free }));
  assert.deepEqual(ready, { icon: 's-refresh', label: 'v1.0.500', tone: 'accent', apply: true });
  assert.equal(updateChip(view({ state: 'ready', version: '1.0.500', blockers: { ...free, workers: 1 } }))?.apply, false);
  assert.equal(updateChip(view({ state: 'behind' }))?.apply, false);
});

test('updateChip: a check that failed shows, and goes once a check answers', () => {
  const problem = { reason: 'GitHub said 404', cause: 'http' as const, status: 404 };
  assert.deepEqual(updateChip(view({ state: 'idle', problem })), { icon: 's-alert', label: '', tone: 'danger', apply: false });
  assert.equal(updateChip(view({ state: 'idle', problem: null })), null);
  // While it checks again the chip is away; main known to be ahead keeps its own chip.
  assert.equal(updateChip(view({ state: 'checking', problem })), null);
  assert.equal(updateChip(view({ state: 'behind', commits: 2, problem }))?.label, 'main +2');
});

test('updateChip: a failed download or build is red', () => {
  assert.equal(updateChip(view({ state: 'failed', version: '1.2.0' }))?.tone, 'danger');
  assert.equal(updateChip(view({ state: 'failed', source: 'main' }))?.tone, 'danger');
  assert.equal(updateChip(view({ state: 'failed', source: 'release' })), null);
  assert.deepEqual(updateChip(view({ state: 'buildFailed', step: 3 })), { icon: 's-alert', label: '', tone: 'danger', apply: false });
});
