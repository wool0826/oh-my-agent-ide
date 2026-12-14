import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffTotals, hasLineNumbers, isDiffLang, isDiffPath, parseDiffText } from '../src/shared/diffText';

const GIT = [
  'diff --git a/src/main/queue.ts b/src/main/queue.ts',
  'index 1a2b3c4..5d6e7f8 100644',
  '--- a/src/main/queue.ts',
  '+++ b/src/main/queue.ts',
  '@@ -10,3 +10,4 @@ export class Queue {',
  ' const a = 1;',
  '-const b = 2;',
  '+const b = 3;',
  '+const c = 4;',
  ' return a;',
  'diff --git a/docs/new.md b/docs/new.md',
  'new file mode 100644',
  'index 0000000..1111111',
  '--- /dev/null',
  '+++ b/docs/new.md',
  '@@ -0,0 +1,2 @@',
  '+# New',
  '+Text',
  'diff --git a/old.txt b/old.txt',
  'deleted file mode 100644',
  '--- a/old.txt',
  '+++ /dev/null',
  '@@ -1 +0,0 @@',
  '-gone',
].join('\n');

test('diffText: .diff and .patch files and diff fences are patches', () => {
  assert.ok(isDiffPath('C:\\out\\retry.diff'));
  assert.ok(isDiffPath('/tmp/x.PATCH '));
  assert.ok(!isDiffPath('/tmp/diff.txt'));
  assert.ok(isDiffLang('diff') && isDiffLang('Patch'));
  assert.ok(!isDiffLang('ts'));
});

test('diffText: git headers give each file its path, status, counts and hunks', () => {
  const files = parseDiffText(GIT);
  assert.deepEqual(files.map((f) => [f.path, f.status, f.added, f.removed]), [
    ['src/main/queue.ts', 'M', 2, 1], ['docs/new.md', 'A', 2, 0], ['old.txt', 'D', 0, 1],
  ]);
  assert.equal(files[0].patch.split('\n')[0], '@@ -10,3 +10,4 @@ export class Queue {');
  assert.equal(files[0].patch.split('\n').length, 6);
  assert.equal(files[0].bytes, files[0].patch.length);
  assert.deepEqual(diffTotals(files), { added: 4, removed: 2 });
});

test('diffText: a counted hunk keeps lines that look like headers, and CRLF reads the same', () => {
  const text = '--- a/x.md\n+++ b/x.md\n@@ -1,2 +1,2 @@\n--- old rule\n+++ new rule\n-a\n+b\n';
  const [f] = parseDiffText(text.replace(/\n/g, '\r\n'));
  assert.equal(parseDiffText(text).length, 1);
  assert.deepEqual([f.path, f.added, f.removed], ['x.md', 2, 2]);
});

test('diffText: plain diff -u pairs start files, with the date after a tab left out', () => {
  const files = parseDiffText('--- a.txt\t2026-12-01 10:00\n+++ a.txt\t2026-12-02 10:00\n@@ -1 +1 @@\n-x\n+y\n--- b.txt\n+++ b.txt\n@@ -1 +1 @@\n-p\n+q\n');
  assert.deepEqual(files.map((f) => [f.path, f.added, f.removed]), [['a.txt', 1, 1], ['b.txt', 1, 1]]);
});

test('diffText: renames and binary files', () => {
  const files = parseDiffText('diff --git a/a.ts b/b.ts\nsimilarity index 90%\nrename from a.ts\nrename to b.ts\n@@ -1 +1 @@\n-x\n+y\ndiff --git a/i.png b/i.png\nBinary files a/i.png and b/i.png differ\n');
  assert.deepEqual(files.map((f) => [f.path, f.status, !!f.patch]), [['b.ts', 'R', true], ['i.png', 'M', false]]);
});

test('diffText: a hunk written by hand with wrong or no counts keeps all its lines', () => {
  const [a] = parseDiffText('--- a/x\n+++ b/x\n@@ -1,1 +1,1 @@\n-a\n+b\n+c\n context\n');
  assert.deepEqual([a.added, a.removed, a.patch.split('\n').length], [2, 1, 5]);
  const [b] = parseDiffText('@@ @@\n-a\n+b\n');
  assert.deepEqual([b.path, b.added, b.removed], ['', 1, 1]);
  assert.ok(!hasLineNumbers(b.patch));
  assert.ok(hasLineNumbers(a.patch));
});

test('diffText: lines under a ---/+++ pair with no hunk header are the file\'s, without line numbers', () => {
  const [f] = parseDiffText('--- a/x.ts\n+++ b/x.ts\n-old\n+new\n same\n');
  assert.deepEqual([f.path, f.added, f.removed, f.patch], ['x.ts', 1, 1, '-old\n+new\n same']);
  assert.ok(!hasLineNumbers(f.patch));
});

test('diffText: a change of mode only is a file with no lines', () => {
  const files = parseDiffText('diff --git a/run.sh b/run.sh\nold mode 100644\nnew mode 100755\ndiff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-x\n+y\n');
  assert.deepEqual(files.map((f) => [f.path, f.added, f.removed, f.patch.length > 0]), [['run.sh', 0, 0, false], ['a.ts', 1, 1, true]]);
});

test('diffText: patch lines with no header are one file; a mail before git headers is not', () => {
  assert.deepEqual(parseDiffText('-old\n+new\n').map((f) => [f.path, f.added, f.removed]), [['', 1, 1]]);
  const mail = 'Subject: [PATCH] Fix\n\n- one\n- two\n---\n x.ts | 2 +-\n\ndiff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-a\n+b\n-- \n2.43.0\n';
  assert.deepEqual(parseDiffText(mail).map((f) => [f.path, f.added, f.removed]), [['x.ts', 1, 1]]);
});

test('diffText: text without a patch gives no files', () => {
  assert.deepEqual(parseDiffText('just words\nand more'), []);
  assert.deepEqual(parseDiffText(''), []);
});
