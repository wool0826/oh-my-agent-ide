import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RENAME_WAITS, renameRetryable, renameWithRetry } from '../src/shared/atomicWrite';

const fails = (code: string) => Object.assign(new Error(code), { code });

test('atomic write: a rename held up by a scanner is tried again after a short wait', () => {
  const waits: number[] = [];
  let tries = 0;
  renameWithRetry(() => { if (++tries < 3) throw fails('EPERM'); }, (ms) => waits.push(ms));
  assert.equal(tries, 3);
  assert.deepEqual(waits, RENAME_WAITS.slice(0, 2));
});

test('atomic write: a rename that keeps failing throws after the last wait', () => {
  let tries = 0;
  assert.throws(() => renameWithRetry(() => { tries++; throw fails('EBUSY'); }, () => {}), /EBUSY/);
  assert.equal(tries, RENAME_WAITS.length + 1);
});

test('atomic write: other errors are thrown at once', () => {
  let tries = 0;
  assert.throws(() => renameWithRetry(() => { tries++; throw fails('ENOSPC'); }, () => {}), /ENOSPC/);
  assert.equal(tries, 1);
  assert.equal(renameRetryable('EACCES'), true);
  assert.equal(renameRetryable(undefined), false);
});
