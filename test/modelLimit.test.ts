import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fallbackModel, familyInLimitText, isAccountWeek, limitFamily, modelBlocked, modelOnlyRejection, ofFamily, pruneModelLimits } from '../src/shared/modelLimit';
import { chooseAccount, isExhausted, type RoutableAccount } from '../src/shared/usage';

const now = Date.parse('2026-12-06T09:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();
const week = iso(now + 3 * 86400_000);

const acc = (id: string, five: number | null, seven: number | null, extra: Partial<RoutableAccount> = {}): RoutableAccount => ({
  id,
  fiveHour: { utilization: five, resetsAt: iso(now + 2 * 3600_000) },
  sevenDay: { utilization: seven, resetsAt: week },
  limitedUntil: null,
  lastAssignedAt: null,
  ...extra,
});

test('modelLimit: a seven_day_<model> limit holds that model family only', () => {
  assert.equal(limitFamily('seven_day_fable'), 'fable');
  assert.equal(limitFamily('seven_day_opus'), 'opus');
  assert.equal(limitFamily('seven_day_sonnet'), 'sonnet');
});

test('modelLimit: the account-wide limit types hold no model', () => {
  for (const t of ['five_hour', 'seven_day', 'seven_day_overage_included', 'overage', '', undefined, null]) assert.equal(limitFamily(t), null, String(t));
});

test('modelLimit: only the account week reports into the 7-day window', () => {
  assert.equal(isAccountWeek('seven_day'), true);
  assert.equal(isAccountWeek('seven_day_overage_included'), true);
  assert.equal(isAccountWeek('seven_day_fable'), false);
  assert.equal(isAccountWeek('five_hour'), false);
});

test('modelLimit: a model id or alias is of the family it names', () => {
  assert.equal(ofFamily('claude-fable-5-2', 'fable'), true);
  assert.equal(ofFamily('fable', 'fable'), true);
  assert.equal(ofFamily('opus[1m]', 'opus'), true);
  assert.equal(ofFamily('claude-opus-5-5', 'fable'), false);
  assert.equal(ofFamily('gpt-5-codex', 'opus'), false);
  assert.equal(ofFamily(null, 'opus'), false);
});

test('modelLimit: a held model is blocked until its limit ends', () => {
  const limits = { fable: week };
  assert.equal(modelBlocked(limits, 'claude-fable-5-2', now), true);
  assert.equal(modelBlocked(limits, 'claude-opus-5-5', now), false);
  assert.equal(modelBlocked(limits, 'claude-fable-5-2', Date.parse(week) + 1), false);
  assert.equal(modelBlocked(undefined, 'claude-fable-5-2', now), false);
});

test('modelLimit: limits that ended are dropped', () => {
  assert.deepEqual(pruneModelLimits({ fable: week, opus: iso(now - 1) }, now), { fable: week });
});

test('modelLimit: only the model-specific weekly limit used up leaves the account usable', () => {
  const a = acc('a', 40, 60, { modelLimits: { fable: week } });
  assert.equal(modelOnlyRejection(a, 'claude-fable-5-2', now), true);
  assert.equal(isExhausted(a, now), false);
  // Another model still runs on it; the held model does not.
  assert.equal(chooseAccount([a], now, null, 'claude', 'claude-opus-5-5')?.id, 'a');
  assert.equal(chooseAccount([a], now)?.id, 'a');
  assert.equal(chooseAccount([a], now, null, 'claude', 'claude-fable-5-2'), null);
});

test('modelLimit: the held model goes to another account whose own limit has room', () => {
  const a = acc('a', 10, 10, { modelLimits: { fable: week } });
  const b = acc('b', 70, 70);
  assert.equal(chooseAccount([a, b], now, null, 'claude', 'claude-fable-5-2')?.id, 'b');
});

test('modelLimit: the all-models weekly window used up is an account limit', () => {
  const a = acc('a', 40, 100, { modelLimits: { fable: week } });
  assert.equal(modelOnlyRejection(a, 'claude-fable-5-2', now), false);
  assert.equal(chooseAccount([acc('b', 40, 60, { limitedUntil: week })], now, null, 'claude', 'claude-opus-5-5'), null);
});

test('modelLimit: the 5-hour window used up is an account limit', () => {
  const a = acc('a', 100, 30, { modelLimits: { fable: week } });
  assert.equal(modelOnlyRejection(a, 'claude-fable-5-2', now), false);
  const held = acc('b', 100, 30, { limitedUntil: iso(now + 2 * 3600_000) });
  assert.equal(isExhausted(held, now), true);
  assert.equal(chooseAccount([held], now, null, 'claude', 'claude-opus-5-5'), null);
});

test('modelLimit: a rejection of a model with no limit of its own is an account limit', () => {
  assert.equal(modelOnlyRejection(acc('a', 40, 60, { modelLimits: { fable: week } }), 'claude-opus-5-5', now), false);
});

test('modelLimit: a limit message names the model family it holds', () => {
  assert.equal(familyInLimitText("You've hit your Fable limit · resets Dec 9", 'claude-fable-5-2'), 'fable');
  assert.equal(familyInLimitText('Fable weekly limit reached', 'claude-fable-5-2'), 'fable');
  assert.equal(familyInLimitText('Weekly limit reached ∙ resets Mon', 'claude-fable-5-2'), null);
  assert.equal(familyInLimitText("You've hit your usage limit", 'claude-opus-5-5'), null);
  assert.equal(familyInLimitText('Claude AI usage limit reached', 'claude-opus-5-5'), null);
  assert.equal(familyInLimitText('Opus limit reached', 'claude-fable-5-2'), null);
});

test('modelLimit: a held model falls back to the first free candidate', () => {
  const blocked = (m: string) => m.includes('fable');
  assert.equal(fallbackModel('claude-fable-5-2', ['claude-fable-5-2', 'claude-opus-5-5'], blocked), 'claude-opus-5-5');
  assert.equal(fallbackModel('claude-opus-5-5', ['claude-sonnet-5-5'], blocked), 'claude-opus-5-5');
  assert.equal(fallbackModel('claude-fable-5-2', ['claude-fable-5-2'], blocked), 'claude-fable-5-2');
});
