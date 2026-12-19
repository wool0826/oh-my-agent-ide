import { test } from 'node:test';
import assert from 'node:assert/strict';
import { showsInRightSidebar, viewTabTarget } from '../src/shared/viewTabs';

test('viewTabs: the Worker tab pressed in a Worker\'s conversation goes back to the Worker list', () => {
  assert.deepEqual(viewTabTarget({ view: 'worker', wOpen: true }, 'worker'), { view: 'worker', wOpen: false });
  assert.deepEqual(viewTabTarget({ view: 'worker', wOpen: false }, 'worker'), { view: 'worker' });
});

test('viewTabs: from another view a tab only shows its view, as it was left', () => {
  assert.deepEqual(viewTabTarget({ view: 'chat', wOpen: true }, 'worker'), { view: 'worker' });
  assert.deepEqual(viewTabTarget({ view: 'worker', wOpen: true }, 'repo'), { view: 'repo' });
});

test('viewTabs: a repository, a memory file, the add form and a waiting task open the right sidebar; other rows do not', () => {
  for (const a of ['repo-select', 'repo-add-open', 'mem-select', 'open-queued']) assert.equal(showsInRightSidebar(a), true, a);
  for (const a of ['select-worker', 'open-worker', 'view', 'repo-remove']) assert.equal(showsInRightSidebar(a), false, a);
});
