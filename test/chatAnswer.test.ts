import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANSWER_MAX, OPEN_MAX, answeredNote, asksBack, cardForReply, chatWords, openCardsNote } from '../src/shared/chatAnswer';
import { withReply } from '../src/shared/reply';
import type { Decision } from '../src/shared/types';

const card = (id: string, msgs: string[], more: Partial<Decision> = {}): Decision => ({
  id, source: 'dispatcher', workerId: null, taskId: null, title: `Question ${id}?`, detail: '', code: null,
  options: [{ label: 'Yes' }, { label: 'No' }], questionKey: null, status: 'pending', answer: null,
  createdAt: '2026-12-03T00:00:00Z', answeredAt: null, msgs, ...more,
});
const reply = (text: string) => withReply({ who: 'Dispatcher', quote: 'Shall I split the PR?' }, text);

test('chatAnswer: a reply to the message a card was posted with answers that card', () => {
  assert.equal(cardForReply([card('d1', ['m1', 'm2']), card('d2', ['m3'])], 'm2', reply('Split it')), 'd1');
});

test('chatAnswer: a reply to another message, or no reply at all, answers no card', () => {
  const cards = [card('d1', ['m1'])];
  assert.equal(cardForReply(cards, 'm9', reply('Split it')), null);
  assert.equal(cardForReply(cards, null, 'Split it'), null);
  assert.equal(cardForReply([card('d1', [])], 'm1', reply('Split it')), null);
});

test('chatAnswer: two open cards from the same turn are ambiguous and stay open', () => {
  assert.equal(cardForReply([card('d1', ['m1']), card('d2', ['m1'])], 'm1', reply('Yes')), null);
  // One of them already answered: the other is the only one left.
  assert.equal(cardForReply([card('d1', ['m1'], { status: 'answered' }), card('d2', ['m1'])], 'm1', reply('Yes')), 'd2');
});

test('chatAnswer: only the Dispatcher\'s open cards are answered in the chat', () => {
  assert.equal(cardForReply([card('d1', ['m1'], { source: 'question' })], 'm1', reply('Yes')), null);
  assert.equal(cardForReply([card('d1', ['m1'], { status: 'answered' })], 'm1', reply('Yes')), null);
});

test('chatAnswer: a question back or an empty reply answers nothing', () => {
  const cards = [card('d1', ['m1'])];
  assert.equal(cardForReply(cards, 'm1', reply('What does splitting change?')), null);
  assert.equal(cardForReply(cards, 'm1', reply('나누면 뭐가 달라져？')), null);
  assert.equal(cardForReply(cards, 'm1', reply('   ')), null);
  assert.equal(cardForReply(cards, 'm1', reply('\n\n[Attached files]\nC:/a.png')), null);
  assert.equal(asksBack('Split it. Why not?'), true);
  assert.equal(asksBack('Split it'), false);
});

test('chatAnswer: the answer is the user\'s own words, without the quote, files or mentions, cut short', () => {
  assert.equal(chatWords(reply('Split  it\nplease\n\n[Attached files]\nC:/a.png')), 'Split it please');
  assert.equal(chatWords(reply('x'.repeat(ANSWER_MAX + 50))).length, ANSWER_MAX);
});

test('chatAnswer: the open cards note lists the Dispatcher\'s waiting cards newest first, at most OPEN_MAX', () => {
  assert.equal(openCardsNote([card('d1', [], { status: 'answered' }), card('q1', [], { source: 'question' })]), '');
  const many = Array.from({ length: OPEN_MAX + 2 }, (_, i) => card(`d${i}`, []));
  const lines = openCardsNote(many).split('\n');
  assert.equal(lines[0], '[Open decision cards]');
  assert.equal(lines.length, OPEN_MAX + 1);
  assert.equal(lines[1], `- d${OPEN_MAX + 1}: Question d${OPEN_MAX + 1}? (Yes / No)`);
});

test('chatAnswer: the note on an answering message names the card\'s question', () => {
  assert.match(answeredNote({ title: 'Split\nthe PR?' }), /^\[Decision answer\] .* Question: Split the PR\?$/);
});
