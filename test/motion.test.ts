import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { durationMs, motionGaps } from '../src/shared/motion';

test('motion: a duration token reads as milliseconds', () => {
  assert.equal(durationMs('180ms'), 180);
  assert.equal(durationMs(' .3s'), 300);
  assert.equal(durationMs('0ms'), 0);
  assert.equal(durationMs(''), 0);
  assert.equal(durationMs('auto'), 0);
});

test('motion: a token duration without a token easing is a gap', () => {
  assert.deepEqual(motionGaps('.a { transition: opacity var(--dur-fast); }'), ['1: opacity var(--dur-fast)']);
  assert.deepEqual(motionGaps('.a { transition: opacity var(--dur-fast) var(--ease-standard), visibility 0s var(--dur-slow); }'), []);
});

test('motion: literal durations and easings are gaps; linear spins and 0s switches are fine', () => {
  assert.deepEqual(motionGaps('.a { animation: vpulse 1.2s var(--ease-standard) infinite; }'), ['1: vpulse 1.2s var(--ease-standard) infinite']);
  assert.deepEqual(motionGaps('.a { transition: height var(--dur-slow) ease; }'), ['1: height var(--dur-slow) ease']);
  assert.deepEqual(motionGaps('.a { animation-delay: .2s; }'), ['1: .2s']);
  assert.deepEqual(motionGaps('.a { animation: spin var(--dur-spin) linear infinite; } .b { animation-delay: calc(var(--dur-attention) / 6); }'), []);
});

test('motion: every transition and animation in the renderer CSS uses the motion tokens', () => {
  // The area files of the stylesheet (T-0586) and any other sheet beside tokens.css.
  const dir = path.join(process.cwd(), 'src', 'renderer');
  const sheets = (sub: string) => fs.readdirSync(path.join(dir, sub)).filter((f) => f.endsWith('.css')).map((f) => path.join(sub, f));
  const files = [...sheets('').filter((f) => f !== 'tokens.css'), ...sheets('styles').filter((f) => path.basename(f) !== 'index.css')];
  assert.ok(files.length > 20, 'the area files of the stylesheet are read');
  const gaps = files.flatMap((f) => motionGaps(fs.readFileSync(path.join(dir, f), 'utf8')).map((g) => `${f}:${g}`));
  assert.deepEqual(gaps, []);
});
