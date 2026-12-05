import { test } from 'node:test';
import assert from 'node:assert/strict';
import { centreOf, wpTabOf, wpTabsFor } from '../src/shared/workerTabs';

test('workerTabs: the pane leads with Overview, Changes only on a repository', () => {
  assert.deepEqual(wpTabsFor(true), ['overview', 'activity', 'changes', 'files']);
  assert.deepEqual(wpTabsFor(false), ['overview', 'activity', 'files']);
});

test('workerTabs: an unknown or missing tab falls back to Overview', () => {
  assert.equal(wpTabOf('files', true), 'files');
  assert.equal(wpTabOf('steps', true), 'overview');
  assert.equal(wpTabOf('changes', false), 'overview');
  assert.equal(wpTabOf(undefined, true), 'overview');
});

test('workerTabs: the centre shows Changes only for a Worker on a repository', () => {
  assert.equal(centreOf('changes', true), 'changes');
  assert.equal(centreOf('changes', false), 'chat');
  assert.equal(centreOf('summary', false), 'summary');
});
