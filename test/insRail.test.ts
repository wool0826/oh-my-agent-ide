import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INS_TABS, insTabOf, RAIL_GROUPS } from '../src/shared/insRail';

test('insRail: every item is on the rail once, in its groups, with Prompts an item of its own', () => {
  assert.deepEqual(RAIL_GROUPS.map((g) => [...g]), [['tasks', 'results', 'events', 'answers'], ['memo', 'mark', 'files'], ['prompt', 'script', 'auto']]);
  assert.deepEqual([...INS_TABS], ['tasks', 'results', 'events', 'answers', 'memo', 'mark', 'files', 'prompt', 'script', 'auto']);
  assert.equal(new Set(INS_TABS).size, INS_TABS.length);
});

test('insRail: an unknown item, or the inbox of before, opens the results', () => {
  assert.equal(insTabOf('prompt'), 'prompt');
  assert.equal(insTabOf('auto'), 'auto');
  for (const v of [undefined, null, '', 'memoSeg', 'Inbox', 'inbox']) assert.equal(insTabOf(v), 'results', String(v));
});
