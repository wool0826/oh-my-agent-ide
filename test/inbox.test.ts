import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blocksTurn, turnDecisions, withdrawnAtStart, workerDecisions } from '../src/shared/inbox';
import type { Decision } from '../src/shared/types';

function dec(id: string, patch: Partial<Decision> = {}): Decision {
  return {
    id, source: 'question', workerId: 'W-01', taskId: null, title: 'Which one?', detail: '', code: null, options: [],
    questionKey: null, status: 'pending', answer: null, createdAt: '', answeredAt: null, ...patch,
  };
}

test('inbox: a Worker\'s open decisions are its pending questions, permissions and plans, oldest first', () => {
  const all = [
    dec('a', { source: 'permission' }),
    dec('b', { workerId: 'W-02' }),
    dec('c', { status: 'answered', answer: 'x' }),
    dec('d', { source: 'dispatcher', workerId: 'W-01' }),
    dec('e', { source: 'plan' }),
    dec('f'),
  ];
  assert.deepEqual(workerDecisions(all, 'W-01').map((d) => d.id), ['a', 'e', 'f']);
  assert.deepEqual(workerDecisions(all, null), []);
  assert.deepEqual(workerDecisions([dec('g', { workerId: null, source: 'dispatcher' })], undefined), []);
});

test('inbox: only a permission, a plan or a Worker\'s own question holds up its turn; a bot proposal and a CI question do not (T-0322)', () => {
  assert.equal(blocksTurn(dec('a', { source: 'permission' })), true);
  assert.equal(blocksTurn(dec('b', { source: 'plan' })), true);
  assert.equal(blocksTurn(dec('c')), true);
  assert.equal(blocksTurn(dec('d', { kind: 'ci' })), false);
  assert.equal(blocksTurn(dec('e', { source: 'bot' })), false);
  const open = [dec('q'), dec('ci', { kind: 'ci' }), dec('bot', { source: 'bot' }), dec('other', { workerId: 'W-02' })];
  assert.deepEqual(turnDecisions(open, 'W-01').map((d) => d.id), ['q']);
  assert.deepEqual(turnDecisions(open.slice(1), 'W-01'), []);
});

test('inbox: at start the last run\'s Worker cards are withdrawn; the Dispatcher\'s and bot proposals stay (T-0322)', () => {
  assert.equal(withdrawnAtStart(dec('q')), true);
  assert.equal(withdrawnAtStart(dec('p', { source: 'permission' })), true);
  assert.equal(withdrawnAtStart(dec('d', { source: 'dispatcher' })), false);
  assert.equal(withdrawnAtStart(dec('b', { source: 'bot' })), false);
  assert.equal(withdrawnAtStart(dec('done', { status: 'answered' })), false);
});
