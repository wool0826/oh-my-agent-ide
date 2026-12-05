// A Dispatcher reply of only NOOP (shared/noopReply.ts) is not shown in the chat.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNoopReply } from '../src/shared/noopReply';

test('noopReply: a reply of exactly NOOP is hidden', () => {
  assert.equal(isNoopReply('NOOP'), true);
});

test('noopReply: whitespace around NOOP is ignored', () => {
  assert.equal(isNoopReply('  NOOP\n'), true);
  assert.equal(isNoopReply('\n\tNOOP  '), true);
});

test('noopReply: NOOP in code marks or bold is still hidden', () => {
  assert.equal(isNoopReply('`NOOP`'), true);
  assert.equal(isNoopReply('**NOOP**'), true);
  assert.equal(isNoopReply('NOOP.'), true);
});

test('noopReply: a normal reply is shown', () => {
  assert.equal(isNoopReply('T-0289 finished; the PR is ready for review.'), false);
});

test('noopReply: a reply that mentions NOOP inside other text is shown', () => {
  assert.equal(isNoopReply('Nothing changed, so NOOP for now.'), false);
  assert.equal(isNoopReply('NOOP — but W-14 still waits for your answer.'), false);
});

test('noopReply: an empty reply is not treated as NOOP', () => {
  assert.equal(isNoopReply(''), false);
  assert.equal(isNoopReply('   '), false);
});
