import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appendCapped, readTail } from '../src/main/log';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-log-'));

test('log: a log past its size moves to .1 and starts again; the one before goes (T-0322)', () => {
  const file = path.join(tmp, 'app.log');
  for (let i = 0; i < 10; i++) appendCapped(file, `line ${i}\n`, 20);
  assert.ok(fs.statSync(file).size <= 20);
  assert.ok(fs.statSync(`${file}.1`).size <= 20);
  assert.equal(fs.readFileSync(file, 'utf8'), 'line 8\nline 9\n');
  assert.equal(fs.readFileSync(`${file}.1`, 'utf8'), 'line 6\nline 7\n');
});

test('log: the end of a log is read from its first whole line, without reading it all (T-0322)', () => {
  const file = path.join(tmp, 'tail.log');
  fs.writeFileSync(file, 'first line\nsecond\nthird\n');
  assert.equal(readTail(file, 13), 'third\n');
  assert.equal(readTail(file, 1000), 'first line\nsecond\nthird\n');
});
