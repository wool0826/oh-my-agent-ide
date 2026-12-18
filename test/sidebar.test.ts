import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupByRepo } from '../src/shared/sidebar';

const w = (id: string, repo: string | null) => ({ id, repo });

test('running Workers are grouped by repository in the order the repositories first appear', () => {
  const groups = groupByRepo([w('W-1', 'ide'), w('W-2', 'memory'), w('W-3', 'ide')], (x) => x.repo);
  assert.deepEqual(groups.map((g) => [g.repo, g.items.map((x) => x.id)]), [['ide', ['W-1', 'W-3']], ['memory', ['W-2']]]);
});

test('work outside a repository is one group, listed last', () => {
  const groups = groupByRepo([w('W-1', null), w('W-2', 'ide'), w('W-3', ''), w('W-4', 'ide')], (x) => x.repo);
  assert.deepEqual(groups.map((g) => [g.repo, g.items.map((x) => x.id)]), [['ide', ['W-2', 'W-4']], [null, ['W-1', 'W-3']]]);
});

test('no items, no groups', () => {
  assert.deepEqual(groupByRepo([], () => 'x'), []);
});
