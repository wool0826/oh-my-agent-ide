import { test } from 'node:test';
import assert from 'node:assert/strict';
import { namesAnswer, runSender, senderWords, turnSender } from '../src/shared/sender';
import { automationMessage } from '../src/shared/automations';

const bots = [{ id: 'b1', name: 'ci-watch' }];

test('sender: a bot\'s run is from the bot, by its name, or its id once it is gone', () => {
  assert.deepEqual(runSender({ title: 'ci-watch: Look.', bot: 'b1' }, bots), { kind: 'bot', name: 'ci-watch' });
  assert.deepEqual(runSender({ title: 'x', bot: 'b9' }, bots), { kind: 'bot', name: 'b9' });
});

test('sender: an automation has a name only when it was given one', () => {
  assert.deepEqual(runSender({ title: 'Morning check', named: true }, bots), { kind: 'auto', name: 'Morning check' });
  assert.deepEqual(runSender({ title: 'List the PRs', named: false }, bots), { kind: 'auto' });
  assert.deepEqual(runSender(null, bots), { kind: 'auto' });
});

test('sender: a turn speaks as the bot whose run it answers, else as the Dispatcher', () => {
  assert.deepEqual(turnSender(['b1'], bots), { kind: 'bot', name: 'ci-watch' });
  assert.equal(turnSender([], bots), null);
});

test('sender: the line shows what the message asks without the header, on one line when it is short', () => {
  assert.equal(senderWords(automationMessage({ title: 'Deps [weekly]', prompt: 'Check them.' })), 'Check them.');
  assert.equal(senderWords(automationMessage({ title: 'Notes', prompt: 'Update the notes.' }, 'PR #1 was merged.')), 'PR #1 was merged. · Update the notes.');
  assert.equal(senderWords(automationMessage({ title: 'Deps', prompt: 'Check them:\n- npm\n- pip' })), 'Check them:\n- npm\n- pip');
  assert.equal(senderWords('Analyse the change'), 'Analyse the change');
});

test('sender: the name goes over the first answer of a run of the same bot\'s, and never on a message without one', () => {
  const by = { kind: 'bot' as const, name: 'ci-watch' };
  const answer = { kind: 'dispatcher', by };
  assert.equal(namesAnswer(answer, { kind: 'user', by }), true);
  assert.equal(namesAnswer(answer, answer), false);
  assert.equal(namesAnswer(answer, { kind: 'dispatcher' }), true);
  assert.equal(namesAnswer({ kind: 'dispatcher' }, undefined), false);
  assert.equal(namesAnswer({ kind: 'user', by }, undefined), false);
});
