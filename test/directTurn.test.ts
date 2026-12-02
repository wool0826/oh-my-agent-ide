import { test } from 'node:test';
import assert from 'node:assert/strict';
import { directAfter, directNote, directPrefix, replaceNote } from '../src/shared/directTurn';
import { eventBlocks, isDirectResult, isEventLine } from '../src/shared/chatEvents';
import { isReport } from '../src/shared/thread';

test('directTurn: a user message to an idle Worker makes the turn its own', () => {
  assert.equal(directAfter({ from: 'user', forward: false, busy: false, already: false }), true);
});

test('directTurn: a user message into a turn already going on keeps whose turn it is', () => {
  assert.equal(directAfter({ from: 'user', forward: false, busy: true, already: false }), false);
  assert.equal(directAfter({ from: 'user', forward: false, busy: true, already: true }), true);
});

test('directTurn: forwarding, or a Dispatcher message, puts the Dispatcher back in', () => {
  assert.equal(directAfter({ from: 'user', forward: true, busy: false, already: true }), false);
  assert.equal(directAfter({ from: 'dispatcher', forward: false, busy: false, already: true }), false);
});

test('directTurn: the line for the Dispatcher replaces the same Worker\'s earlier one and keeps the rest', () => {
  const a = directNote('W-06', 'T-1 "A" done: first');
  const b = directNote('W-06', 'T-1 "A" follow-up done: second');
  const other = directNote('W-07', 'T-2 "B" done: other');
  assert.ok(a.startsWith(directPrefix('W-06')));
  assert.deepEqual(replaceNote(['news', a, other], directPrefix('W-06'), b), ['news', other, b]);
  // W-06 is not a prefix of W-060's line.
  assert.deepEqual(replaceNote([directNote('W-060', 'x')], directPrefix('W-06'), b), [directNote('W-060', 'x'), b]);
});

test('directTurn: its result is an event row in the chat and no report card', () => {
  const direct = { id: 'c1', ts: '2026-12-02T10:00:00Z', kind: 'result', ref: 'T-1', ev: { k: 'direct' as const, task: 'T-1' } };
  const card = { id: 'c2', ts: '2026-12-02T10:00:01Z', kind: 'result', ref: 'T-2' };
  assert.equal(isDirectResult(direct), true);
  assert.equal(isEventLine(direct), true);
  assert.equal(isEventLine(card), false);
  assert.equal(isReport(direct), false);
  assert.equal(isReport(card), true);
  assert.deepEqual([...eventBlocks([direct, card]).keys()], ['c1']);
});
