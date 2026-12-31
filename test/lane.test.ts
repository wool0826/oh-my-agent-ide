import assert from 'node:assert/strict';
import test from 'node:test';
import { Lane } from '../src/shared/lane';

/** Work that ends when told to. */
function work(started: string[], name: string) {
  let end!: (e?: Error) => void;
  const done = new Promise<string>((ok, no) => { end = (e) => (e ? no(e) : ok(name)); });
  return { fn: () => { started.push(name); return done; }, end };
}
const turn = () => new Promise((r) => setImmediate(r));

test('lane: runs so many at once, the rest in order as each ends', async () => {
  const lane = new Lane(2), started: string[] = [];
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((n) => work(started, n));
  const got = [a, b, c, d].map((w) => lane.run(w.fn));
  assert.deepEqual(started, ['a', 'b']);
  b.end();
  assert.equal(await got[1], 'b');
  await turn();
  assert.deepEqual(started, ['a', 'b', 'c']);
  a.end(); c.end();
  await turn();
  assert.deepEqual(started, ['a', 'b', 'c', 'd']);
  d.end();
});

test('lane: one that fails says so and lets the next go on', async () => {
  const lane = new Lane(1), started: string[] = [];
  const a = work(started, 'a'), b = work(started, 'b');
  const bad = lane.run(a.fn), good = lane.run(b.fn);
  a.end(new Error('no'));
  await assert.rejects(bad, /no/);
  b.end();
  assert.equal(await good, 'b');
});

test('lane: what is dropped while it waits never runs, what runs goes on', async () => {
  const lane = new Lane(1), started: string[] = [];
  const a = work(started, 'a'), b = work(started, 'b'), c = work(started, 'c');
  const first = lane.run(a.fn, 'a');
  void lane.run(b.fn, 'b');
  const last = lane.run(c.fn, 'c');
  assert.deepEqual([lane.has('a'), lane.has('b')], [false, true]);
  lane.drop('b');
  lane.drop('a');
  assert.equal(lane.has('b'), false);
  a.end();
  assert.equal(await first, 'a');
  c.end();
  assert.equal(await last, 'c');
  assert.deepEqual(started, ['a', 'c']);
});
