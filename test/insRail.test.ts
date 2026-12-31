import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INS_TABS, insTabOf, RAIL_GROUPS, railPress, TWICE_MS } from '../src/shared/insRail';

test('insRail: one press opens an item, and puts the panel away from the open one; Files waits a moment for a second (T-0874)', () => {
  assert.equal(railPress('files', null, null), 'open');
  assert.equal(railPress('files', 'memo', null), 'open');
  assert.equal(railPress('files', 'files', null), 'hold');
  assert.equal(railPress('files', 'files', TWICE_MS + 1), 'hold');
  assert.equal(railPress('memo', 'memo', null), 'close');
});

test('insRail: a second quick press on Files shows its first screen, with the panel open or just put away; other items toggle as before (T-0874)', () => {
  assert.equal(railPress('files', 'files', 150), 'first');
  assert.equal(railPress('files', null, TWICE_MS), 'first');
  assert.equal(railPress('memo', 'memo', 150), 'close');
  assert.equal(railPress('memo', null, 150), 'open');
});

test('insRail: every item is on the rail once, in its groups', () => {
  assert.deepEqual(RAIL_GROUPS.map((g) => [...g]), [['inbox'], ['memo', 'mark', 'files'], ['script']]);
  assert.deepEqual([...INS_TABS], ['inbox', 'memo', 'mark', 'files', 'script']);
  assert.equal(new Set(INS_TABS).size, INS_TABS.length);
});

test('insRail: an unknown item opens the inbox', () => {
  assert.equal(insTabOf('script'), 'script');
  for (const v of [undefined, null, '', 'memoSeg', 'Inbox', 'prompt', 'auto']) assert.equal(insTabOf(v), 'inbox', String(v));
});
