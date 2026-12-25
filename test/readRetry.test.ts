import { test } from 'node:test';
import assert from 'node:assert/strict';
import { READ_WAITS, START_WAITS, readWithRetry } from '../src/shared/readRetry';

const fails = (code: string) => Object.assign(new Error(code), { code });

test('read retry: only a file that does not exist reads as none, and at once', () => {
  let tries = 0;
  assert.equal(readWithRetry(() => { tries++; throw fails('ENOENT'); }, () => assert.fail('no wait')), null);
  assert.equal(tries, 1);
  assert.equal(readWithRetry(() => '', () => {}), '', 'an empty file is there');
});

test('read retry: a file held by another program is read again after short waits', () => {
  const waits: number[] = [];
  let tries = 0;
  assert.equal(readWithRetry(() => { if (++tries < 4) throw fails('EBUSY'); return 'kept'; }, (ms) => waits.push(ms), START_WAITS), 'kept');
  assert.deepEqual(waits, START_WAITS.slice(0, 3));
});

test('read retry: a file that stays unreadable throws, whatever the error', () => {
  for (const code of ['EBUSY', 'EPERM', 'EACCES', 'UNKNOWN']) {
    let tries = 0;
    assert.throws(() => readWithRetry(() => { tries++; throw fails(code); }, () => {}), new RegExp(code));
    assert.equal(tries, READ_WAITS.length + 1);
  }
});
