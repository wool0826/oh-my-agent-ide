import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HISTORY_DEFAULT, HISTORY_EXCERPT_MAX, HISTORY_MAX, HISTORY_TEXT_MAX, age, chatTask, historyLimit, historyText, isOwn, taskAt, taskIn } from '../src/shared/historySearch';
import type { TextHit } from '../src/shared/textSearch';

const NOW = Date.parse('2026-11-29T12:00:00Z');
const hit = (patch: Partial<TextHit> = {}): TextHit => ({ where: 'W-03', id: '1', ts: '2026-11-21T09:00:00.000Z', snippet: 'flaky e2e fixed by waiting for the window', task: 'T-0140', ...patch });

test('history: the limit defaults, and is capped', () => {
  assert.equal(historyLimit(undefined), HISTORY_DEFAULT);
  assert.equal(historyLimit('5'), HISTORY_DEFAULT);
  assert.equal(historyLimit(0), HISTORY_DEFAULT);
  assert.equal(historyLimit(3.7), 3);
  assert.equal(historyLimit(500), HISTORY_MAX);
});

test('history: a chat item belongs to its result card or report task, else to the first task it names', () => {
  assert.equal(taskIn('see T-0146 and T-0147'), 'T-0146');
  assert.equal(taskIn('nothing here, T-1 is too short'), null);
  assert.equal(chatTask({ ref: 'T-0200', text: 'about T-0100' }), 'T-0200');
  assert.equal(chatTask({ replyTo: 'T-0201', text: '' }), 'T-0201');
  assert.equal(chatTask({ ref: 'auto-1', replyTo: 'c12', text: 'Fixing T-0102 now' }), 'T-0102');
  assert.equal(chatTask({ text: 'no task' }), null);
});

test("history: a Worker's log line belongs to the task it had started by then, not the one created last", () => {
  const tasks = [
    { id: 'T-1', createdAt: '2026-11-20T10:00:00Z', startedAt: '2026-11-20T10:00:05Z' },
    // Created while T-1 ran, started after it (a chained task).
    { id: 'T-2', createdAt: '2026-11-20T10:30:00Z', startedAt: '2026-11-20T11:00:00Z' },
    { id: 'T-3', createdAt: '2026-11-20T12:00:00Z' },
  ];
  assert.equal(taskAt('2026-11-20T10:45:00Z', tasks), 'T-1');
  assert.equal(taskAt('2026-11-20T11:30:00Z', tasks), 'T-2');
  assert.equal(taskAt('2026-11-20T12:10:00Z', tasks), 'T-3');
  assert.equal(taskAt('2026-11-19T00:00:00Z', tasks), null);
});

test('history: each line carries its date, age, task and source, newest first', () => {
  const text = historyText([hit(), hit({ where: 'chat', ts: '2026-11-29T08:00:00.000Z', task: null, snippet: 'use the window helper' })], 6, NOW);
  const lines = text.split('\n');
  assert.match(lines[0], /^2 excerpt\(s\) .*newest first.*check the current code/);
  assert.equal(lines[1], '- 2026-11-29 (today) Dispatcher chat: use the window helper');
  assert.equal(lines[2], '- 2026-11-21 (8d ago) T-0140 W-03: flaky e2e fixed by waiting for the window');
  assert.equal(age('2026-11-28T11:00:00Z', NOW), '1d ago');
  assert.equal(age('bad', NOW), 'today');
});

test("history: the caller's own task is left out of its own log only, and nothing found says so", () => {
  const own = { id: 'T-0140', workerId: 'W-03', createdAt: '2026-11-21T08:00:00.000Z' };
  assert.equal(historyText([hit()], 6, NOW, own), 'Nothing found in past conversations.');
  assert.equal(historyText([], 6, NOW), 'Nothing found in past conversations.');
  // Started again later: its early lines are given to the task before by taskAt, but they are still its own.
  assert.equal(isOwn(hit({ task: 'T-0139' }), own), true);
  assert.equal(isOwn(hit({ task: 'T-0139', ts: '2026-11-21T07:00:00.000Z' }), own), false);
  // The Dispatcher chat about the task, and another Worker's log, are not in its context.
  assert.equal(historyText([hit({ where: 'chat' }), hit({ where: 'W-04' })], 6, NOW, own).split('\n').length, 3);
});

test('history: hits, excerpts and the whole answer stay under their caps', () => {
  const many = Array.from({ length: 30 }, (_, i) => hit({ id: String(i), snippet: 'x'.repeat(1000) }));
  const capped = historyText(many, 50, NOW).split('\n');
  assert.ok(capped.length - 1 <= HISTORY_MAX);
  for (const l of capped.slice(1)) assert.ok(l.length < HISTORY_EXCERPT_MAX + 60, `${l.length}`);
  assert.ok(capped.join('\n').length <= HISTORY_TEXT_MAX);
  assert.equal(historyText(many, 2, NOW).split('\n').length, 3);
});

test('history: secrets in an excerpt are hidden', () => {
  const text = historyText([hit({ snippet: 'set token=abc123def456 and ghp_0123456789abcdefABCDEF then sk-ant-api03-SECRETSECRET' })], 6, NOW);
  assert.ok(!/abc123def456|0123456789abcdef|SECRETSECRET/.test(text), text);
  assert.match(text, /sk-ant-\*\*\*/);
});
