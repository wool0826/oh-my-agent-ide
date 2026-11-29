import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HELD_DROP, HELD_RUN, answersByReply, decisionButtons, navButton, pressData, readPress, remoteChoices, shownAnswer,
} from '../src/shared/remoteDecision';
import { fromOwner } from '../src/shared/remote';
import type { Say } from '../src/shared/askWhy';

const say: Say = (k) => k;
const opts = (...l: string[]) => l.map((label) => ({ label }));

test('remoteDecision: a permission has no buttons and is not answered by a reply', () => {
  assert.deepEqual(remoteChoices(say, { source: 'permission', options: [] }), []);
  assert.equal(answersByReply({ source: 'permission' }, { level: 'summary', stale: false }), false);
  assert.equal(answersByReply({ source: 'question' }, { level: 'summary', stale: false }), true);
});

test('remoteDecision: a reply answers nothing the phone never showed, nor one written while the chat went unread', () => {
  assert.equal(answersByReply({ source: 'plan' }, { level: 'title', stale: false }), false);
  assert.equal(answersByReply({ source: 'question' }, { level: 'summary', stale: true }), false);
});

test('remoteDecision: a plan is approved or denied', () => {
  assert.deepEqual(remoteChoices(say, { source: 'plan', options: opts('allow') }), [{ label: 'plan.approve', answer: 'allow' }, { label: 'deny', answer: 'deny' }]);
});

test('remoteDecision: a question offers its options as the OS notification would: few, short, nothing to read first', () => {
  assert.deepEqual(remoteChoices(say, { source: 'question', options: opts('Left', 'Right') }), [{ label: 'Left', answer: 'Left' }, { label: 'Right', answer: 'Right' }]);
  assert.deepEqual(remoteChoices(say, { source: 'dispatcher', options: opts('A', 'B', 'C', 'D') }), []);
  assert.deepEqual(remoteChoices(say, { source: 'question', options: [{ label: 'A', description: 'why' }, { label: 'B' }] }), []);
});

test('remoteDecision: a button carries the decision and the choice in at most 64 bytes, and reads back', () => {
  const id = '6f1c2b0e-8d3a-4c1e-9f7a-0b1c2d3e4f5a';
  const rows = decisionButtons(id, [{ label: 'Yes', answer: 'Yes' }, { label: 'No', answer: 'No' }]);
  assert.deepEqual(rows[0].map((b) => b.data), [`d:${id}:0`, `d:${id}:1`]);
  for (const b of rows[0]) assert.ok(Buffer.byteLength(b.data ?? '') <= 64);
  assert.deepEqual(readPress(rows[0][1].data), { kind: 'decision', id, n: 1 });
  assert.deepEqual(decisionButtons(id, []), []);
  // A plan's Approve and Deny carry their marks; the answer they send stays the same.
  assert.deepEqual(decisionButtons(id, [{ label: 'Approve plan', answer: 'allow' }, { label: 'Deny', answer: 'deny' }])[0].map((b) => b.text), ['✅ Approve plan', '✖ Deny']);
});

test('remoteDecision: held-message buttons read back; anything else is nothing', () => {
  assert.deepEqual(readPress(HELD_RUN), { kind: 'held', run: true });
  assert.deepEqual(readPress(HELD_DROP), { kind: 'held', run: false });
  for (const x of [undefined, '', 'd:', 'd:abc', 'd:abc:x', 'd:a b:1', 'x:abc:1']) assert.equal(readPress(x), null);
});

test('remoteDecision: answers read as the app names them', () => {
  assert.equal(shownAnswer(say, { source: 'plan' }, 'allow'), 'plan.approve');
  assert.equal(shownAnswer(say, { source: 'permission' }, 'allow'), 'allow');
  assert.equal(shownAnswer(say, { source: 'permission' }, 'allow-task'), 'allowTask');
  assert.equal(shownAnswer(say, { source: 'question' }, 'deny'), 'deny');
  assert.equal(shownAnswer(say, { source: 'question' }, 'Postgres'), 'Postgres');
});

test('remoteDecision: only the owner pressing in their private chat counts', () => {
  const cb = (from: number, chat: number, type = 'private') => ({ update_id: 1, callback_query: { id: 'c', from: { id: from }, message: { message_id: 5, chat: { id: chat, type } }, data: 'd:x:0' } });
  assert.equal(fromOwner(cb(42, 42), 42), true);
  assert.equal(fromOwner(cb(777, 42), 42), false);
  assert.equal(fromOwner(cb(42, -42, 'group'), 42), false);
  assert.equal(fromOwner({ update_id: 1, callback_query: { id: 'c', from: { id: 42 } } }, 42), false);
  assert.equal(fromOwner(cb(42, 42), null), false);
});

test('remoteDecision: the second row\'s buttons read back as what they do', () => {
  assert.deepEqual(readPress(pressData.open('T-0199')), { kind: 'open', ref: 'T-0199' });
  assert.deepEqual(readPress(pressData.open('d:abc')), { kind: 'open', ref: 'd:abc' });
  assert.deepEqual(readPress(pressData.open(null)), { kind: 'open', ref: null });
  assert.deepEqual(readPress(pressData.write('T-0199')), { kind: 'write', ref: 'T-0199' });
  assert.deepEqual(readPress(pressData.write('d:abc')), { kind: 'write', ref: 'd:abc' });
  assert.deepEqual(readPress(pressData.retry('T-0199')), { kind: 'retry', task: 'T-0199' });
  assert.deepEqual(readPress(pressData.show('abc')), { kind: 'show', id: 'abc' });
  assert.deepEqual(readPress(pressData.autoOff('abc')), { kind: 'autoOff', id: 'abc' });
  for (const name of ['status', 'inbox', 'help', 'stop', 'refresh'] as const) assert.deepEqual(readPress(pressData.command(name)), { kind: 'command', name });
});

test('remoteDecision: data the app did not send is no press', () => {
  for (const d of ['c:lock', 'c:run', 'o:', 'o:a/b', 'w:', 'w:d:', 'r:d:x', 'i:', 'a:', 'a:d:x', `o:${'x'.repeat(49)}`, 'z:1', undefined]) assert.equal(readPress(d), null, String(d));
});

test('remoteDecision: a second-row button carries its icon and fits in 64 bytes with a uuid', () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const all = [navButton.open(say, `d:${id}`), navButton.follow(say, 'T-0199'), navButton.reply(say, id), navButton.revise(say, id), navButton.retry(say, 'T-0199'),
    navButton.refresh(say), navButton.decisions(say, 3), navButton.stop(say), navButton.status(say), navButton.inbox(say), navButton.help(say), navButton.result(say), navButton.autoOff(say, id)];
  assert.deepEqual(all.map((b) => b.text.split(' ')[0]), ['🖥', '💬', '💬', '💬', '🔁', '🔄', '📥', '⏹', '📊', '📥', '❔', '📄', '⏸']);
  for (const b of all) assert.ok(Buffer.byteLength(b.data!) <= 64, b.data);
  assert.deepEqual(readPress(navButton.reply(say, id).data), { kind: 'write', ref: `d:${id}` });
});
