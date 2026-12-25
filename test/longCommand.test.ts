import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LONG_COMMAND_MS, commandNote, moveIn, ranFor, startedAt, waitsForShell } from '../src/shared/longCommand';

test('long command: only a shell command the turn waits for can be in the way of a message', () => {
  assert.equal(waitsForShell('Bash', { command: 'npm test' }), true);
  assert.equal(waitsForShell('PowerShell', { command: 'npm test' }), true);
  assert.equal(waitsForShell('Bash', { command: 'npm test', run_in_background: true }), false);
  assert.equal(waitsForShell('Agent', { prompt: 'npm test' }), false);
  assert.equal(waitsForShell('Monitor', { command: 'tail -f x.log' }), false, 'in the background from the start');
  assert.equal(waitsForShell('Bash', null), true);
});

test('long command: a command is moved at the limit, not before', () => {
  assert.equal(moveIn(0), LONG_COMMAND_MS);
  assert.equal(moveIn(LONG_COMMAND_MS - 1), 1);
  assert.equal(moveIn(LONG_COMMAND_MS), 0);
  assert.equal(moveIn(LONG_COMMAND_MS * 9), 0);
});

test('long command: the wait for an approval is not running time', () => {
  assert.equal(startedAt(1_000, 4_000), 1_000);
  assert.equal(startedAt(1_000, 600_000), 597_000);
});

test('long command: the running time is said in the largest units that fit', () => {
  assert.deepEqual([400, 59_400, 60_000, 185_000, 3_600_000, 3_900_000].map(ranFor), ['0 s', '59 s', '1 min', '3 min', '1 h', '1 h 5 min']);
});

test('long command: the answer names the command, its time and when the message is read', () => {
  const command = 'npm run  e2e';
  assert.equal(commandNote('W-1', []), '');
  assert.equal(commandNote('W-1', [{ command, ms: 180_000, way: 'moved' }]),
    'The app moved "npm run e2e" (running for 3 min) to the background, so W-1 reads the message without waiting for it; it goes on, and W-1 hears when it ends.');
  assert.equal(commandNote('W-1', [{ command, ms: 12_000, way: 'soon' }]),
    'W-1 reads the message when "npm run e2e" (running for 12 s) ends, or once it has run for 30 s: the app then moves it to the background.');
  assert.equal(commandNote('W-1', [{ command, ms: 180_000, way: 'stays' }]),
    'W-1 reads the message only when "npm run e2e" (running for 3 min) ends: the app could not move it to the background.');
});

test('long command: one of two commands still in the way is not said to be read now', () => {
  const note = commandNote('W-1', [{ command: 'npm test', ms: 60_000, way: 'moved' }, { command: 'npm run lint', ms: null, way: 'soon' }]);
  assert.doesNotMatch(note, /without waiting/);
  assert.match(note, /moved "npm test" .*W-1 reads the message when "npm run lint" \(not seen running yet\) ends/);
});

test('long command: a long command line is cut', () => {
  const note = commandNote('W-1', [{ command: 'x'.repeat(500), ms: 60_000, way: 'moved' }]);
  assert.ok(note.includes(`"${'x'.repeat(119)}…"`));
});
