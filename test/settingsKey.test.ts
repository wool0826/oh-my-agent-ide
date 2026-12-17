import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardsKey, sheetKey } from '../src/shared/settingsKey';
import type { AccountView } from '../src/shared/types';

const acc = (o: Partial<AccountView> = {}): AccountView => ({
  id: 'a', label: 'Work', kind: 'token', plan: 'team', provider: 'claude', fiveHour: { utilization: 10, resetsAt: null }, sevenDay: { utilization: 20, resetsAt: null },
  usageUpdatedAt: '2026-12-16T00:00:00Z', usageSource: 'endpoint', usageBackoffUntil: null, limited: false, limitedUntil: null, lastError: null,
  paused: false, pausedUntil: null, ...o,
});

test('settingsKey: a usage reading changes the cards only, not the sheet', () => {
  const a = acc(), b = acc({ fiveHour: { utilization: 55, resetsAt: null }, usageUpdatedAt: '2026-12-16T00:05:00Z', limited: true, lastError: '429' });
  assert.equal(sheetKey([a], false), sheetKey([b], false));
  assert.notEqual(cardsKey([a]), cardsKey([b]));
});

test('settingsKey: a renamed, switched-off or added account draws the sheet again', () => {
  assert.notEqual(sheetKey([acc()], false), sheetKey([acc({ label: 'Home' })], false));
  assert.notEqual(sheetKey([acc()], false), sheetKey([acc({ paused: true })], false));
  assert.notEqual(sheetKey([acc()], false), sheetKey([acc(), acc({ id: 'b' })], false));
  assert.notEqual(sheetKey([acc()], false), sheetKey([acc()], true));
});
