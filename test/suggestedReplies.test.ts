import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OPEN_REPLIES_MAX, REPLIES_TTL_MS, REPLY_LABEL_MAX, answeringMessage, cleanReplies, openRepliesNote, outdatedReplies, repliesKey, repliesOpen } from '../src/shared/suggestedReplies';
import { parseFakeScript } from '../src/shared/fakeScript';
import { withReply } from '../src/shared/reply';
import type { ChatItem } from '../src/shared/types';

const NOW = Date.parse('2026-12-31T12:00:00Z');
const item = (id: string, kind: ChatItem['kind'], text: string, more: Partial<ChatItem> = {}): ChatItem => ({ id, kind, text, ts: new Date(NOW - 60_000).toISOString(), ...more });
const asks = (id: string, labels: string[], more: Partial<ChatItem> = {}) => item(id, 'dispatcher', `Question ${id}`, { replies: labels.map((label) => ({ label })), ...more });
const ids = (l: ChatItem[]) => l.map((c) => c.id);

test('suggestedReplies: labels and texts are one line each, repeats and empty ones go, and a text equal to its label is none', () => {
  assert.deepEqual(cleanReplies([{ label: ' Logged\n in ' }, { label: 'Logged in' }, { label: ' ' }, { label: 'Later', text: 'Later' }, { label: 'No', text: 'No,\n\n[Attached files]\n- C:/x' }]),
    [{ label: 'Logged in' }, { label: 'Later' }, { label: 'No', text: 'No, [Attached files] - C:/x' }]);
});

test('suggestedReplies: too long, too many or none is refused with the reason', () => {
  assert.match(cleanReplies([{ label: 'x'.repeat(REPLY_LABEL_MAX + 1) }]) as string, /longer than/);
  assert.match(cleanReplies(['a', 'b', 'c', 'd'].map((label) => ({ label }))) as string, /At most 3/);
  assert.match(cleanReplies([{ label: '' }]) as string, /No reply/);
});

test('suggestedReplies: only a Dispatcher message with buttons is open, for a day', () => {
  assert.equal(repliesOpen(asks('a', ['Yes']), NOW), true);
  assert.equal(repliesOpen(item('b', 'dispatcher', 'Hi'), NOW), false);
  assert.equal(repliesOpen(asks('c', ['Yes'], { kind: 'user' }), NOW), false);
  assert.equal(repliesOpen(asks('d', ['Yes'], { ts: new Date(NOW - REPLIES_TTL_MS).toISOString() }), NOW), false);
});

test('suggestedReplies: the old one of two with the same buttons goes, and the oldest past the limit', () => {
  assert.deepEqual(ids(outdatedReplies([asks('a', ['Done']), asks('b', ['Yes', 'No']), asks('c', ['Done'])], NOW)), ['a']);
  const many = Array.from({ length: OPEN_REPLIES_MAX + 1 }, (_, i) => asks(`m${i}`, [`Pick ${i}`]));
  assert.deepEqual(ids(outdatedReplies(many, NOW)), ['m0']);
});

test('suggestedReplies: the note lists the open ones newest first, and is empty with none', () => {
  assert.equal(openRepliesNote([item('x', 'dispatcher', 'Hi')], NOW), '');
  assert.equal(openRepliesNote([asks('a', ['Logged in']), asks('b', ['Yes', 'No'])], NOW), '[Open reply buttons]\n- b: Question b (Yes / No)\n- a: Question a (Logged in)');
});

test('suggestedReplies: the answer is the newest user message after the buttons with the turn\'s words', () => {
  const chat = [item('u0', 'user', 'done'), asks('a', ['Logged in']), item('u1', 'user', 'done'), item('auto', 'user', 'done', { by: { kind: 'auto', name: 'Daily' } as never }), item('u2', 'user', 'something else')];
  assert.equal(answeringMessage(chat, 'a', 'done')?.id, 'u1');
  assert.equal(answeringMessage(chat, 'a', 'never said'), null);
  assert.equal(answeringMessage(chat, 'a', ''), null);
  assert.equal(answeringMessage(chat.slice(0, 2), 'a', 'done'), null, 'sent before the buttons');
  assert.equal(answeringMessage([asks('a', ['x']), item('q', 'user', withReply({ who: 'W-01', quote: 'hm' }, 'done'))], 'a', 'done')?.id, 'q');
});

test('suggestedReplies: the chat is drawn again when buttons close or a message becomes a reply', () => {
  const user = item('u', 'user', 'done');
  const keys = [[asks('a', ['Yes']), user], [item('a', 'dispatcher', 'Question a'), user], [item('a', 'dispatcher', 'Question a'), { ...user, replyTo: 'a' }]].map((c) => repliesKey(c, NOW));
  assert.equal(new Set(keys).size, 3);
});

test('fakeScript: suggest names the buttons and what they send; settle closes the last ones', () => {
  assert.deepEqual(parseFakeScript('@fake suggest Done | Later ## Not now, tomorrow\n@fake settle answered\n@fake settle moot\n@fake settle x'), [
    { do: 'suggest', replies: [{ label: 'Done' }, { label: 'Later', text: 'Not now, tomorrow' }] }, { do: 'settle', answered: true }, { do: 'settle', answered: false },
  ]);
});
