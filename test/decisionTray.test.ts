import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRAY_FOLD_UNDER, TRAY_GAP_MAX, TRAY_KEEP, TRAY_MIN, TRAY_STEP, chatTrayDecisions, trayDrag, trayGap, trayKey, trayMax, trayPager, trayPhase, traySizeOf } from '../src/shared/decisionTray';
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

test('decisionTray: a drag keeps the tray between its lowest height and its cap, and folds it far enough under', () => {
  assert.equal(trayMax(700), 700 - TRAY_KEEP);
  assert.equal(trayMax(150), TRAY_MIN);
  assert.deepEqual(trayDrag(250, 400), { h: 250, fold: false });
  assert.deepEqual(trayDrag(900, 400), { h: 400, fold: false });
  assert.deepEqual(trayDrag(TRAY_MIN - 10, 400), { h: TRAY_MIN, fold: false });
  assert.deepEqual(trayDrag(TRAY_MIN - TRAY_FOLD_UNDER - 1, 400), { h: TRAY_MIN, fold: true });
});

test('decisionTray: keys on the handle step, go to the ends, fold and open', () => {
  const s = { h: 200, fold: false };
  assert.deepEqual(trayKey(s, 'ArrowUp', 200, 400), { h: 200 + TRAY_STEP, fold: false });
  assert.deepEqual(trayKey(s, 'ArrowUp', 395, 400), { h: 400, fold: false });
  assert.deepEqual(trayKey(s, 'ArrowDown', 200, 400), { h: 200 - TRAY_STEP, fold: false });
  assert.deepEqual(trayKey(s, 'ArrowDown', TRAY_MIN + 4, 400), { h: 200, fold: true });
  assert.deepEqual(trayKey({ h: 200, fold: true }, 'ArrowUp', 30, 400), { h: TRAY_MIN, fold: false });
  assert.deepEqual(trayKey(s, 'Home', 200, 400), { h: TRAY_MIN, fold: false });
  assert.deepEqual(trayKey(s, 'End', 200, 400), { h: 400, fold: false });
  assert.deepEqual(trayKey(s, 'Enter', 200, 400), { h: 200, fold: true });
  assert.equal(trayKey(s, 'a', 200, 400), null);
});

test('decisionTray: a stored size is read back, anything odd as the default', () => {
  assert.deepEqual(traySizeOf({ h: 240.4, fold: true }), { h: 240, fold: true });
  assert.deepEqual(traySizeOf({ h: 10 }), { h: null, fold: false });
  assert.deepEqual(traySizeOf('x'), { h: null, fold: false });
  assert.deepEqual(traySizeOf(null), { h: null, fold: false });
});

test('decisionTray: a sized card spreads what is left over its gaps, up to the most', () => {
  assert.equal(trayGap(0, 4, 8), 8);
  assert.equal(trayGap(-30, 4, 8), 8);
  assert.equal(trayGap(10, 4, 8), 10);
  assert.equal(trayGap(400, 4, 8), TRAY_GAP_MAX);
  assert.equal(trayGap(50, 0, 8), 8);
});
