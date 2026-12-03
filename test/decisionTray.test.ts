import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatTrayDecisions, trayPager, trayPhase } from '../src/shared/decisionTray';
import type { Decision } from '../src/shared/types';

const dec = (id: string, status: Decision['status'] = 'pending') => ({ id, status }) as Decision;

test('decisionTray: cards open a closed tray', () => {
  assert.equal(trayPhase('closed', 'items'), 'open');
  assert.equal(trayPhase('open', 'items'), 'open');
});

test('decisionTray: with no cards left an open tray folds, a closed one stays closed', () => {
  assert.equal(trayPhase('open', 'empty'), 'closing');
  assert.equal(trayPhase('closing', 'empty'), 'closing');
  assert.equal(trayPhase('closed', 'empty'), 'closed');
});

test('decisionTray: a card that comes while it folds opens it again', () => {
  assert.equal(trayPhase('closing', 'items'), 'open');
});

test('decisionTray: the end of the fold closes only a folding tray', () => {
  assert.equal(trayPhase('closing', 'end'), 'closed');
  assert.equal(trayPhase('open', 'end'), 'open');
  assert.equal(trayPhase('closed', 'end'), 'closed');
});

test('decisionTray: the Dispatcher tray holds the waiting decisions in order', () => {
  const list = chatTrayDecisions([dec('a'), dec('b', 'answered'), dec('c')]);
  assert.deepEqual(list.map((d) => d.id), ['a', 'c']);
});

test('decisionTray: the pager shows the selected card of two or more', () => {
  assert.equal(trayPager([], null), null);
  assert.equal(trayPager(['a'], 'a'), null);
  assert.deepEqual(trayPager(['a', 'b', 'c'], 'b'), { at: 2, n: 3 });
  assert.deepEqual(trayPager(['a', 'b'], null), { at: 1, n: 2 });
  assert.deepEqual(trayPager(['a', 'b'], 'gone'), { at: 1, n: 2 });
});
