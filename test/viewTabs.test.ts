import { test } from 'node:test';
import assert from 'node:assert/strict';
import { showsInRightSidebar, tabIcons, viewTabTarget } from '../src/shared/viewTabs';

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

const row = [{ top: 10, right: 80 }, { top: 10, right: 160 }, { top: 10, right: 240 }];

test('viewTabs: tabs that fit on one line keep their names', () => {
  assert.equal(tabIcons(false, 240, row), false);
});

test('viewTabs: a narrow window shows icons even when the names would fit', () => {
  assert.equal(tabIcons(true, 240, row), true);
});

test('viewTabs: a tab past the right edge turns the tabs into icons, a fraction of a pixel not counting', () => {
  assert.equal(tabIcons(false, 239.8, row), false);
  assert.equal(tabIcons(false, 200, row), true);
});

test('viewTabs: a tab wrapped onto a second line turns the tabs into icons', () => {
  assert.equal(tabIcons(false, 240, [{ top: 10, right: 80 }, { top: 40, right: 60 }]), true);
});

test('viewTabs: no tabs measured keeps the names', () => {
  assert.equal(tabIcons(false, 0, []), false);
});
