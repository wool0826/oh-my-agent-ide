import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error -- a plain script of the e2e runner, no types
import { FILE_PARTS, FILE_PARTS_ALONE, PART_FLOWS, cut, inPart, meanTime, nextPart, partOrder, readFlows, readTimes } from './e2e/parts.mjs';

/** Which part runs each flow, by asking every part as the harness does. */
const runs = (c: { parts: number }, names: string[]) => {
  const parts = Array.from({ length: c.parts }, (_, i) => { const mine = inPart(c, i); return names.filter((n) => mine(n)); });
  return names.map((n) => parts.filter((p) => p.includes(n)).length);
};

test('e2e parts: a file is cut into parts of about the same time', () => {
  const part = PART_FLOWS * 4000;
  const times = { long: part, a: part * 0.4, b: part * 0.35, c: part * 0.3, d: part * 0.2, e: part * 0.15 };
  const c = cut(times, 6, 4000);
  assert.equal(c.parts, 3);
  assert.ok(Math.max(...c.ms) <= part, JSON.stringify(c));
  assert.equal(Math.round(c.ms.reduce((n: number, x: number) => n + x, 0)), Math.round(part * 2.4));
  // Recorded on a busy PC, where all took three times as long: the same cut.
  assert.equal(cut(Object.fromEntries(Object.entries(times).map(([n, ms]) => [n, ms * 3])), 6, 12_000).parts, 3);
  // A short file stays whole, and no part is made for nothing.
  assert.equal(cut({ a: 1000 }, 1, 4000).parts, 1);
  assert.equal(cut({ a: 90_000 }, 1, 4000).parts, 1);
  assert.equal(cut({}, 0, 1).parts, 1);
});

test('e2e parts: every flow runs in exactly one part, on record or not', () => {
  const names = Array.from({ length: 12 }, (_, i) => `flow ${i}`);
  // The first run on a PC, all known, and some renamed since: the record then has names no flow has.
  for (const times of [{}, Object.fromEntries(names.map((n) => [n, 7000])), { 'flow 1': 9000, 'flow 2': 9000, 'an old name': 20_000, constructor: 1 }]) {
    for (const count of [12, 3]) assert.deepEqual(runs(cut(times, count, 5000), [...names, 'toString']), Array(13).fill(1), JSON.stringify([times, count]));
  }
  assert.equal(cut({}, 12, meanTime({})).parts, Math.ceil(12 / PART_FLOWS));
  assert.deepEqual([meanTime({}), meanTime({ a: { x: 2, y: 4 }, b: { z: 6 } })], [1, 4]);
});

test('e2e parts: the longest file starts first, its parts one after the other', () => {
  assert.deepEqual(partOrder([{ f: 'b', cut: { parts: 1, ms: [3] } }, { f: 'a', cut: { parts: 2, ms: [5, 4] } }]), [{ f: 'a', i: 0, of: 2 }, { f: 'a', i: 1, of: 2 }, { f: 'b', i: 0, of: 1 }]);
});

test('e2e parts: a missing or broken record of times is none', () => {
  for (const text of ['', '{', 'null', '[]', '3']) assert.deepEqual(readTimes(text), {}, text);
  assert.deepEqual(readTimes('{"a":{"x":5,"y":"no","z":-1},"b":7}'), { a: { x: 5 } });
  assert.deepEqual(readFlows('{"name":"x","ok":true,"ms":5}\n{"na'), [{ name: 'x', ok: true, ms: 5 }]);
});

test('e2e parts: a few parts of one file run at once, then the next file has its turn (T-0897)', () => {
  const order = [{ f: 'a', i: 4 }, { f: 'a', i: 5 }, { f: 'b', i: 0 }];
  assert.equal(nextPart(order, {}), 0);
  assert.equal(nextPart(order, { a: FILE_PARTS - 1 }), 0);
  assert.equal(nextPart(order, { a: FILE_PARTS }), 2);
  // No other file is left: more of it, but not as many as there are slots.
  assert.equal(nextPart(order, { a: FILE_PARTS, b: FILE_PARTS }), 0);
  assert.equal(nextPart(order, { a: FILE_PARTS_ALONE, b: FILE_PARTS }), 2);
  assert.equal(nextPart(order, { a: FILE_PARTS_ALONE, b: FILE_PARTS_ALONE }), -1);
});
