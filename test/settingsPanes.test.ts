import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PANES, PANE_GROUPS, cleanPane, groupsShown, isPane, navGroups, searchHit } from '../src/shared/settingsPanes';
import { en, ko } from '../src/shared/i18n/settings';

test('settings panes: thirteen panes, each named once and under a known group', () => {
  assert.equal(PANES.length, 13);
  assert.equal(new Set(PANES.map((p) => p.id)).size, PANES.length);
  const groups = PANE_GROUPS.map((g) => g.id);
  for (const p of PANES) assert.ok(groups.includes(p.group), p.id);
});

test('settings panes: the sidebar lists the groups in order, each with its panes', () => {
  assert.deepEqual(navGroups().map((g) => [g.id, g.panes.map((p) => p.id)]), [
    ['ai', ['accounts', 'ollama', 'models']],
    ['work', ['workers', 'permissions', 'workspace']],
    ['app', ['general', 'display', 'alerts', 'voice']],
    ['links', ['memory', 'integrations']],
    ['info', ['about']],
  ]);
  // The panes read top to bottom as the groups do: no pane sits away from the rest of its group.
  assert.deepEqual(navGroups().flatMap((g) => g.panes.map((p) => p.id)), PANES.map((p) => p.id));
});

test('settings panes: every group but the last has a heading, and the last stands apart without one', () => {
  assert.deepEqual(navGroups().map((g) => g.key), ['set.grpAi', 'set.grpWork', 'set.grpApp', 'set.grpLinks', null]);
});

test('settings panes: every pane and heading has its words in both languages', () => {
  const keys = [...PANES.map((p) => p.key), ...PANE_GROUPS.flatMap((g) => (g.key ? [g.key] : []))];
  for (const k of keys) {
    assert.ok((en as Record<string, string>)[k], `en ${k}`);
    assert.ok((ko as Record<string, string>)[k], `ko ${k}`);
  }
  // A pane's name is its own: two panes with one name could not be told apart in the list or the palette.
  for (const dict of [en, ko] as Record<string, string>[]) assert.equal(new Set(PANES.map((p) => dict[p.key])).size, PANES.length);
});

test('settings panes: the Settings window has no pane named like its way back to the work screen', () => {
  for (const dict of [en, ko] as Record<string, string>[]) assert.ok(!PANES.some((p) => dict[p.key] === dict['set.back']));
});

test('settings panes: an unknown pane name opens the first pane', () => {
  assert.equal(cleanPane('integrations'), 'integrations');
  assert.equal(cleanPane('general'), 'general');
  assert.equal(cleanPane('nope'), 'accounts');
  assert.equal(cleanPane(undefined), 'accounts');
  assert.equal(isPane('about'), true);
  assert.equal(isPane(''), false);
});

test('settings panes: a search keeps only the groups with a pane still listed', () => {
  assert.deepEqual(groupsShown(['integrations']), ['links']);
  assert.deepEqual(groupsShown(['about', 'accounts']), ['ai', 'info']);
  assert.deepEqual(groupsShown([]), []);
  assert.deepEqual(groupsShown(PANES.map((p) => p.id)), PANE_GROUPS.map((g) => g.id));
});

test('settings panes: a search matches every word of the query, in any order and case', () => {
  assert.equal(searchHit('', 'Anything'), true);
  assert.equal(searchHit('  review SELF ', 'Self-review before the PR'), true);
  assert.equal(searchHit('review jira', 'Self-review before the PR'), false);
});
