import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INS_TABS, insTabOf, RAIL_GROUPS } from '../src/shared/insRail';

test('insRail: every item is on the rail once, in its groups, with Prompts an item of its own', () => {
  assert.deepEqual(RAIL_GROUPS.map((g) => [...g]), [['inbox'], ['memo', 'mark', 'files'], ['prompt', 'script', 'auto']]);
  assert.deepEqual([...INS_TABS], ['inbox', 'memo', 'mark', 'files', 'prompt', 'script', 'auto']);
  assert.equal(new Set(INS_TABS).size, INS_TABS.length);
});

test('insRail: an unknown item opens the inbox', () => {
  assert.equal(insTabOf('prompt'), 'prompt');
  assert.equal(insTabOf('auto'), 'auto');
  for (const v of [undefined, null, '', 'memoSeg', 'Inbox']) assert.equal(insTabOf(v), 'inbox', String(v));
});
