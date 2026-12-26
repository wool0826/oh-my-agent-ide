import test from 'node:test';
import assert from 'node:assert/strict';
import { lockContent } from '../src/shared/lockfile';

const lock = (o: { name?: string; version?: string; jsdom?: string; integrity?: string; dep?: string } = {}) => JSON.stringify({
  name: o.name ?? 'app', version: o.version ?? '0.1.0', lockfileVersion: 3, requires: true,
  packages: {
    '': { name: o.name ?? 'app', version: o.version ?? '0.1.0', devDependencies: { jsdom: o.dep ?? '^26.0.0' } },
    'node_modules/jsdom': { version: o.jsdom ?? '26.0.0', integrity: o.integrity ?? 'sha512-a' },
  },
}, null, 2);

test('lockfile: the project\'s own name and version are not part of what is installed', () => {
  assert.equal(lockContent(lock({ version: '0.1.1' })), lockContent(lock()));
  assert.equal(lockContent(lock({ name: 'renamed' })), lockContent(lock()));
  assert.equal(lockContent(lock().replace(/\n/g, '\r\n')), lockContent(lock()));
});

test('lockfile: another dependency, its version or its integrity still counts', () => {
  for (const other of [{ jsdom: '26.0.1' }, { integrity: 'sha512-b' }, { dep: '^27.0.0' }]) assert.notEqual(lockContent(lock(other)), lockContent(lock()));
});

test('lockfile: a file that is not a lock file is compared by its text', () => {
  assert.equal(lockContent('<<<<<<< HEAD\r\n{'), '<<<<<<< HEAD\n{');
  assert.equal(lockContent('["a"]'), '["a"]');
  assert.notEqual(lockContent('{ broken 1'), lockContent('{ broken 2'));
  // An old lock file without `packages`.
  assert.equal(lockContent('{"name":"a","version":"1.0.0","dependencies":{}}'), lockContent('{"name":"b","version":"2.0.0","dependencies":{}}'));
});
