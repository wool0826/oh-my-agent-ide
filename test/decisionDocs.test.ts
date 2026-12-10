import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Decisions live one file per task in docs/decisions (T-0325), so PRs running side by side never edit the same file.
// The numbered ones (1 to 399) moved there from docs/DECISIONS.md, one file per number.

const DIR = path.join(process.cwd(), 'docs', 'decisions');
const files = fs.readdirSync(DIR).filter(f => f !== 'README.md');
const firstLine = (f: string) => fs.readFileSync(path.join(DIR, f), 'utf8').split(/\r?\n/, 1)[0];
const NUMBERED = /^(\d{4})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;
const TASK = /^(T-\d{4,})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;

test('decisions: every file is NNNN-<slug>.md or T-xxxx-<slug>.md', () => {
  const bad = files.filter(f => !NUMBERED.test(f) && !TASK.test(f));
  assert.deepEqual(bad, []);
});

test('decisions: a numbered file holds the entry its name gives, and no number is used twice', () => {
  const seen = new Map<number, string>();
  for (const f of files) {
    const m = NUMBERED.exec(f);
    if (!m) continue;
    const n = Number(m[1]);
    assert.ok(!seen.has(n), `${f} and ${seen.get(n)} share number ${n}`);
    seen.set(n, f);
    assert.match(firstLine(f), new RegExp(`^${n}\\. \\*\\*`), f);
  }
  assert.ok(seen.size >= 398, `${seen.size} numbered decisions`);
});

test('decisions: a task file starts with "# T-xxxx: <topic>", and a task has one file', () => {
  const seen = new Map<string, string>();
  for (const f of files) {
    const m = TASK.exec(f);
    if (!m) continue;
    assert.ok(!seen.has(m[1]), `${f} and ${seen.get(m[1])} are both for ${m[1]}`);
    seen.set(m[1], f);
    assert.match(firstLine(f), new RegExp(`^# ${m[1]}: \\S`), f);
  }
});

test('decisions: docs/DECISIONS.md is only a pointer and gets no new entries', () => {
  const text = fs.readFileSync(path.join(process.cwd(), 'docs', 'DECISIONS.md'), 'utf8');
  assert.doesNotMatch(text, /^\d+\. /m);
  assert.match(text, /decisions\//);
});
