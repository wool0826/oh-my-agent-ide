import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerLocked, cardsSig, LOCK_MS, shownSince } from '../src/shared/decisionLock';

const card = (id: string, open = false, sends = false) => ({ id, open, sends });

test('decisionLock: a card just shown takes no answer for its first half second, then does', () => {
  const s = shownSince(null, cardsSig([card('a', true)]), 1000);
  assert.equal(LOCK_MS, 500);
  assert.equal(answerLocked(s, 1000), true);
  assert.equal(answerLocked(s, 1499), true);
  assert.equal(answerLocked(s, 1500), false);
});

test('decisionLock: a press begun before the card was shown is dropped, however late it ends', () => {
  assert.equal(answerLocked(shownSince(null, 'a*', 5000), 100), true);
});

test('decisionLock: the same cards drawn again keep their time', () => {
  const s = shownSince(null, 'a* b', 1000);
  assert.equal(shownSince(s, 'a* b', 9000), s);
});

test('decisionLock: another open card, a card that goes or comes, and the step that sends start it again', () => {
  const was = shownSince(null, cardsSig([card('a', true), card('b')]), 1000);
  for (const cards of [[card('a'), card('b', true)], [card('b', true)], [card('a', true), card('b'), card('c')], [card('a', true, true), card('b')]]) {
    assert.equal(answerLocked(shownSince(was, cardsSig(cards), 9000), 9100), true, cardsSig(cards));
  }
});

test('decisionLock: cards out of sight are forgotten, so they lock again when they come back', () => {
  const was = shownSince(null, 'a*', 1000);
  const gone = shownSince(was, cardsSig([]), 2000);
  assert.equal(gone, null);
  assert.equal(answerLocked(gone, 2000), false);
  assert.equal(answerLocked(shownSince(gone, 'a*', 3000), 3100), true);
});
