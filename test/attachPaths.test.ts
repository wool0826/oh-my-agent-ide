import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ATTACH_KEEP, attachKey, isKnownAttachment, keepAttached } from '../src/shared/attachPaths';

test('attachPaths: a Windows path matches whatever its case, slashes and trailing separator', () => {
  const known = ['C:\\Users\\me\\Docs\\Plan.pdf', 'D:\\shots\\'];
  assert.equal(isKnownAttachment('c:/users/ME/docs/plan.pdf', known, 'win32'), true);
  assert.equal(isKnownAttachment('D:\\shots', known, 'win32'), true);
  assert.equal(attachKey('C:\\', 'win32'), 'c:\\');
});

test('attachPaths: a path that was not attached is refused, even inside an attached folder', () => {
  const known = ['/Users/me/shots'];
  assert.equal(isKnownAttachment('/Users/me/shots/a.png', known, 'darwin'), false);
  assert.equal(isKnownAttachment('/etc/passwd', known, 'darwin'), false);
});

test('attachPaths: relative paths, ".." and non-strings are refused', () => {
  const known = ['/home/me/a.txt', 'a.txt'];
  assert.equal(isKnownAttachment('a.txt', known, 'linux'), false);
  assert.equal(isKnownAttachment('/home/me/x/../a.txt', ['/home/me/x/../a.txt'], 'linux'), false);
  assert.equal(isKnownAttachment(42, known, 'linux'), false);
  assert.equal(isKnownAttachment('', known, 'linux'), false);
});

test('attachPaths: case counts on Linux only', () => {
  assert.equal(isKnownAttachment('/home/me/A.txt', ['/home/me/a.txt'], 'linux'), false);
  assert.equal(isKnownAttachment('/Users/me/A.txt', ['/Users/me/a.txt'], 'darwin'), true);
});

test('attachPaths: keepAttached adds absolute paths once and keeps the newest ones', () => {
  assert.deepEqual(keepAttached(['C:\\a.txt'], ['c:/A.txt', 'rel.txt', 3, ' D:\\b.txt '], 'win32'), ['C:\\a.txt', 'D:\\b.txt']);
  const many = Array.from({ length: ATTACH_KEEP + 2 }, (_, i) => `/f/${i}`);
  const kept = keepAttached([], many, 'linux');
  assert.equal(kept.length, ATTACH_KEEP);
  assert.equal(kept[0], '/f/2');
});
