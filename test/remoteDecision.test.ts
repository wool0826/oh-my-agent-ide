import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HELD_DROP, HELD_RUN, PHONE_CHOICES, answersByReply, choiceOf, decisionButtons, navButton, offersAnswers, pressData, readPress, remoteChoices, shownAnswer, wordsRunScript,
} from '../src/shared/remoteDecision';
import { fromOwner } from '../src/shared/remote';
import type { Say } from '../src/shared/askWhy';

const say: Say = (k) => k;
const opts = (...l: string[]) => l.map((label) => ({ label }));

/** What a button with this data answers on a card with these choices and title. */
const answerOf = (data: string | undefined, choices: { label: string; answer: string }[], title: string) => {
  const p = readPress(data);
  return p?.kind === 'decision' ? choiceOf(choices, title, p.key)?.answer : undefined;
};

test('remoteDecision: a permission is allowed or denied from the phone, never by a reply (T-0548)', () => {
  assert.deepEqual(remoteChoices(say, { source: 'permission', options: [{ label: 'allow' }, { label: 'deny' }, { label: 'allow-task', description: 'npm' }] }),
    [{ label: 'allow', answer: 'allow' }, { label: 'deny', answer: 'deny' }]);
  assert.deepEqual(remoteChoices(say, { source: 'bot', options: [] }), []);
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

test('remoteDecision: a question offers each of its options, the recommended one marked, as the card answers', () => {
  assert.deepEqual(remoteChoices(say, { source: 'question', options: opts('Left', 'Right') }), [{ label: 'Left', answer: 'Left' }, { label: 'Right', answer: 'Right' }]);
  assert.deepEqual(remoteChoices(say, { source: 'dispatcher', options: opts('A', 'B', 'C', 'D') }).map((c) => c.answer), ['A', 'B', 'C', 'D']);
  assert.deepEqual(remoteChoices(say, { source: 'dispatcher', options: [{ label: 'A', description: 'why' }, { label: 'B', recommended: true }] }),
    [{ label: 'A', answer: 'A' }, { label: 'B', answer: 'B', recommended: true }]);
});

test('remoteDecision: a question with none or too many options is answered by a reply', () => {
  assert.deepEqual(remoteChoices(say, { source: 'dispatcher', options: [] }), []);
  assert.deepEqual(remoteChoices(say, { source: 'question', options: opts(...Array.from({ length: PHONE_CHOICES + 1 }, (_, i) => `o${i}`)) }), []);
  assert.equal(remoteChoices(say, { source: 'question', options: opts(...Array.from({ length: PHONE_CHOICES }, (_, i) => `o${i}`)) }).length, PHONE_CHOICES);
});

test('remoteDecision: answers go as buttons only while on; at the title level only for options with nothing to read first', () => {
  const choices = [{ label: 'A', answer: 'A' }];
  const q = { source: 'dispatcher' as const, choices };
  assert.equal(offersAnswers(q, { buttons: true, level: 'summary' }), true);
  assert.equal(offersAnswers({ ...q, options: [{ label: 'A', description: 'why' }] }, { buttons: true, level: 'summary' }), true);
  assert.equal(offersAnswers({ ...q, options: [{ label: 'A', description: 'why' }] }, { buttons: true, level: 'title' }), false);
  assert.equal(offersAnswers(q, { buttons: true, level: 'title' }), true);
  assert.equal(offersAnswers(q, { buttons: false, level: 'summary' }), false);
  assert.equal(offersAnswers({ source: 'question', choices: [] }, { buttons: true, level: 'summary' }), false);
  const plan = { source: 'plan' as const, choices };
  assert.equal(offersAnswers({ ...plan, plan: 'Steps' }, { buttons: true, level: 'summary' }), true);
  assert.equal(offersAnswers({ ...plan, plan: 'Steps' }, { buttons: true, level: 'title' }), false);
  assert.equal(offersAnswers(plan, { buttons: true, level: 'summary' }), false);
  // A permission only where the phone shows what it would run.
  const perm = { source: 'permission' as const, choices, command: 'npm test' };
  assert.equal(offersAnswers(perm, { buttons: true, level: 'summary' }), true);
  assert.equal(offersAnswers(perm, { buttons: true, level: 'title' }), false);
  assert.equal(offersAnswers(perm, { buttons: false, level: 'summary' }), false);
  // No command to show whole (too long): answered on the computer.
  assert.equal(offersAnswers({ ...perm, command: undefined }, { buttons: true, level: 'summary' }), false);
});

test('remoteDecision: a saved script is run from the phone only under its whole command, and never by words (T-0605)', () => {
  const run = { source: 'dispatcher' as const, choices: [{ label: 'Run', answer: 'Run' }], script: true };
  assert.equal(offersAnswers({ ...run, command: 'npm test' }, { buttons: true, level: 'summary' }), true);
  assert.equal(offersAnswers({ ...run, command: 'npm test' }, { buttons: true, level: 'title' }), false);
  assert.equal(offersAnswers(run, { buttons: true, level: 'summary' }), false);
  const card = { options: opts('Run', 'Not now'), script: { id: 's', name: 'build', repo: '', cmd: 'npm test' } };
  assert.equal(wordsRunScript(card, ' Run '), true);
  assert.equal(wordsRunScript(card, 'Not now'), false);
  assert.equal(wordsRunScript({ ...card, script: null }, 'Run'), false);
});

test('remoteDecision: short options share a row, longer or more stack one a row, and the recommended one is starred', () => {
  const id = '6f1c2b0e-8d3a-4c1e-9f7a-0b1c2d3e4f5a';
  const short = decisionButtons(id, [{ label: 'Yes', answer: 'Yes', recommended: true }, { label: 'No', answer: 'No' }], 'Q');
  assert.deepEqual(short.map((r) => r.map((b) => b.text)), [['⭐ Yes', 'No']]);
  const long = decisionButtons(id, [{ label: 'Keep the old layout for now', answer: 'Keep the old layout for now' }, { label: 'B', answer: 'B' }], 'Q');
  assert.deepEqual(long.map((r) => r.length), [1, 1]);
  const many = decisionButtons(id, ['A', 'B', 'C', 'D'].map((l) => ({ label: l, answer: l })), 'Q');
  assert.deepEqual(many.map((r) => r.length), [1, 1, 1, 1]);
  const huge = decisionButtons(id, [{ label: 'x'.repeat(200), answer: 'x'.repeat(200) }], 'Q');
  assert.equal(huge[0][0].text.length, 60);
  for (const b of [...short, ...long, ...many, ...huge].flat()) assert.ok(Buffer.byteLength(b.data ?? '') <= 64);
});

test('remoteDecision: a long label is cut on the button without splitting an emoji', () => {
  const label = `${'x'.repeat(58)}😀 tail`;
  const text = decisionButtons('d1', [{ label, answer: label }], 'Q')[0][0].text;
  assert.ok(text.endsWith('…'));
  assert.doesNotMatch(text, /[\ud800-\udbff](?![\udc00-\udfff])/);
});

test('remoteDecision: an id that would not fit in 64 bytes, or not read back, gets no buttons rather than wrong ones', () => {
  assert.deepEqual(decisionButtons('x'.repeat(61), [{ label: 'A', answer: 'A' }], 'Q'), []);
  assert.deepEqual(decisionButtons('a:b', [{ label: 'A', answer: 'A' }], 'Q'), []);
  assert.equal(decisionButtons('x'.repeat(48), [{ label: 'A', answer: 'A' }], 'Q').length, 1);
});

test('remoteDecision: a button carries the decision and the choice in at most 64 bytes, and reads back', () => {
  const id = '6f1c2b0e-8d3a-4c1e-9f7a-0b1c2d3e4f5a';
  const rows = decisionButtons(id, [{ label: 'Yes', answer: 'Yes' }, { label: 'No', answer: 'No' }], 'Q');
  const choices = [{ label: 'Yes', answer: 'Yes' }, { label: 'No', answer: 'No' }];
  assert.deepEqual(rows[0].map((b) => answerOf(b.data, choices, 'Q')), ['Yes', 'No']);
  for (const b of [...rows[0], ...decisionButtons('x'.repeat(48), choices, 'Q')[0]]) assert.ok(Buffer.byteLength(b.data ?? '') <= 64);
  assert.deepEqual(decisionButtons(id, [], 'Q'), []);
  // A plan's Approve and Deny carry their marks; the answer they send stays the same.
  assert.deepEqual(decisionButtons(id, [{ label: 'Approve plan', answer: 'allow' }, { label: 'Deny', answer: 'deny' }], 'Q')[0].map((b) => b.text), ['✅ Approve plan', '✖ Deny']);
});

test('remoteDecision: a button answers what it says on the card as it is now, wherever that option stands, or nothing (T-0605)', () => {
  const list = (...l: string[]) => l.map((x) => ({ label: x, answer: x }));
  const [merge, wait] = decisionButtons('q1', list('Merge now', 'Wait'), 'Merge #7?')[0].map((b) => b.data);
  assert.equal(answerOf(merge, list('Wait', 'Merge now'), 'Merge #7?'), 'Merge now');
  assert.equal(answerOf(merge, list('Merge tomorrow', 'Wait'), 'Merge #7?'), undefined);
  assert.equal(answerOf(wait, list('Merge now', 'Wait'), 'Merge #8?'), undefined, 'another question');
  // The app's language names a permission's Allow differently; what it answers is the same.
  assert.deepEqual(decisionButtons('p', [{ label: 'Allow', answer: 'allow' }], 'x')[0][0].data, decisionButtons('p', [{ label: '허용', answer: 'allow' }], 'x')[0][0].data);
});

test('remoteDecision: a button of the version before (the place of its option) reads as a decision press that names no option (T-0605)', () => {
  const eight = Array.from({ length: PHONE_CHOICES }, (_, i) => ({ label: `o${i}`, answer: `o${i}` }));
  for (let i = 0; i < 12; i++) {
    assert.deepEqual(readPress(`d:q1:${i}`), { kind: 'decision', id: 'q1', key: `${i}` });
    assert.equal(answerOf(`d:q1:${i}`, eight, 'Q'), undefined);
  }
});

test('remoteDecision: held-message buttons read back; anything else is nothing', () => {
  assert.deepEqual(readPress(HELD_RUN), { kind: 'held', run: true });
  assert.deepEqual(readPress(HELD_DROP), { kind: 'held', run: false });
  for (const x of [undefined, '', 'd:', 'd:abc', 'd:abc:x', 'd:abc:123', 'd:abc:ABCDEFGH', 'd:a b:1', 'x:abc:1']) assert.equal(readPress(x), null);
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

test('remote decision: a loop\'s start card is not answered from the phone (T-0687)', () => {
  const d = { source: 'dispatcher' as const, options: opts('Start', 'Cancel'), loopStart: { title: 'Improve it', repo: 'demo', steps: ['Improve it'], limits: { rounds: 3 } } };
  assert.deepEqual(remoteChoices(say, d), []);
  assert.equal(answersByReply(d, { level: 'summary', stale: false }), false);
  assert.equal(answersByReply({ ...d, loopStart: null }, { level: 'summary', stale: false }), true);
});
