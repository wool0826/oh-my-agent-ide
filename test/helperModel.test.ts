import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HELPER_MODELS, pickHelperModel } from '../src/shared/helperModel';
import type { ModelInfo } from '../src/shared/types';

const m = (id: string, created = '2026-01-01', provider?: ModelInfo['provider']): ModelInfo => ({ id, name: id, created, provider });
const ALL = [m('claude-opus-5-5'), m('claude-sonnet-5-5'), m('claude-haiku-5-5'), m('gpt-5.5-codex', '2026-01-01', 'chatgpt')];

test('helperModel: helpers run on Sonnet 5.5, a trivial job on Haiku 5.5, not on the Dispatcher model', () => {
  assert.equal(HELPER_MODELS.light, 'claude-sonnet-5-5');
  assert.equal(pickHelperModel('light', ALL, 'claude-opus-5-5'), 'claude-sonnet-5-5');
  assert.equal(pickHelperModel('trivial', ALL, 'claude-opus-5-5'), 'claude-haiku-5-5');
});

test('helperModel: with no model list read yet, the lighter model is used as it is', () => {
  assert.equal(pickHelperModel('light', [], 'claude-opus-5-5'), 'claude-sonnet-5-5');
  assert.equal(pickHelperModel('light', [m('gpt-5.5-codex', '2026-01-01', 'chatgpt')], 'claude-opus-5-5'), 'claude-sonnet-5-5');
});

test('helperModel: accounts without that id get the newest of its family, else the Claude model from the settings', () => {
  const older = [m('claude-opus-5-5'), m('claude-sonnet-4-5', '2025-09-01'), m('claude-sonnet-4-20250514', '2025-05-14')];
  assert.equal(pickHelperModel('light', older, 'claude-opus-5-5'), 'claude-sonnet-4-5');
  assert.equal(pickHelperModel('trivial', older, 'claude-opus-5-5'), 'claude-sonnet-4-5', 'no Haiku listed: Sonnet');
  assert.equal(pickHelperModel('trivial', [m('claude-opus-5-5')], 'claude-opus-5-5'), 'claude-opus-5-5');
  assert.equal(pickHelperModel('light', [m('claude-opus-5-5')], 'claude-opus-5-5'), 'claude-opus-5-5');
});
