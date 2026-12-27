import { test } from 'node:test';
import assert from 'node:assert/strict';
import { endedFromOutside, leftover, outsideExit, recoveredNote } from '../src/shared/crashRecovery';

test('crashRecovery: a process ended by the console closing, a kill or a signal is ended from outside; other errors are not', () => {
  for (const s of [
    'Claude Code process exited with code 3221225786',
    'Claude Code process exited with code -1073741510',
    'Claude Code process exited with code 143',
    'Claude Code process terminated by signal SIGTERM',
  ]) assert.equal(endedFromOutside(s), true, s);
  for (const s of [
    'Claude Code process exited with code 1',
    'Claude Code process exited with code 32212257860',
    'Claude Code native binary failed to launch',
    'API Error: 500',
    '',
  ]) assert.equal(endedFromOutside(s), false, s);
});

test('crashRecovery: an exit code alone says it too: none, or one of those codes', () => {
  assert.deepEqual([null, 0xC000013A, 137, 0, 1, 2].map(outsideExit), [true, true, true, false, false, false]);
});

test('crashRecovery: ended from outside, a Worker with no task is idle, one mid-task resumes once, then is interrupted', () => {
  const out = 'Claude Code process exited with code 3221225786';
  assert.equal(leftover(out, false, 0), 'idle');
  assert.equal(leftover(out, true, 0), 'resume');
  assert.equal(leftover(out, true, 1), 'interrupt');
  assert.equal(leftover('It broke.', true, 0), 'error');
  assert.equal(leftover('It broke.', false, 0), 'error');
});

test('crashRecovery: the Dispatcher hears what came back in one line, nothing when nothing did', () => {
  assert.equal(recoveredNote({ resumed: [], idle: [], interrupted: [] }, true), null);
  const note = recoveredNote({ resumed: ['W-1 T-1'], idle: ['W-2', 'W-3'], interrupted: ['W-4 T-4'] }, true)!;
  assert.match(note, /^After the app restart: W-1 continues T-1; W-2, W-3 are idle again/);
  assert.match(note, /T-4 is interrupted \(a message to W-4 continues it\)/);
  assert.equal(note.split('\n').length, 1);
});
