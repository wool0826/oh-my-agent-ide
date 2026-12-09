import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AutoRuns, type AutoRun } from '../src/shared/autoRuns';

const run = (n: number): AutoRun => ({ id: `a${n}`, title: `Auto ${n}`, run: `c${n}`, at: '09:00' });

test('autoRuns: the turn that answers a run gives it back with what was said in it', () => {
  const r = new AutoRuns();
  r.deliver(run(1), false);
  assert.equal(r.active, true);
  r.text('First.');
  r.text('  ');
  r.text('Second.');
  assert.deepEqual(r.end(true, false), [{ ...run(1), ok: true, text: 'First.\n\nSecond.' }]);
  assert.equal(r.active, false);
  assert.deepEqual(r.end(true, false), []);
});

test('autoRuns: words outside a run are not kept', () => {
  const r = new AutoRuns();
  r.text('Not a run.');
  r.deliver(run(1), false);
  assert.deepEqual(r.end(true, false), [{ ...run(1), ok: true, text: '' }]);
});

test('autoRuns: a run sent during a turn is answered by the next one', () => {
  const r = new AutoRuns();
  r.deliver(null, false);
  r.deliver(run(1), true);
  assert.equal(r.active, false);
  r.text('About the user.');
  assert.deepEqual(r.end(true, true), []);
  assert.equal(r.active, true);
  r.text('Done.');
  assert.deepEqual(r.end(true, false), [{ ...run(1), ok: true, text: 'Done.' }]);
});

test('autoRuns: a held run goes with the next delivery', () => {
  const r = new AutoRuns();
  r.hold(run(1));
  assert.equal(r.active, false);
  r.deliver(null, false);
  assert.equal(r.active, true);
  assert.deepEqual(r.end(true, false).map((d) => d.id), ['a1']);
});

test('autoRuns: a stop or an error ends the turn and what was queued behind it as not ok', () => {
  const r = new AutoRuns();
  r.deliver(run(1), false);
  r.deliver(run(2), true);
  r.text('Half.');
  assert.deepEqual(r.end(false, false), [{ ...run(1), ok: false, text: 'Half.' }, { ...run(2), ok: false, text: '' }]);
  assert.equal(r.active, false);
});

test('autoRuns: a turn a usage limit cut off answers its runs in the turn after the reset', () => {
  const r = new AutoRuns();
  r.deliver(run(1), false);
  r.text('Cut.');
  r.park();
  assert.equal(r.active, false);
  r.deliver(null, false);
  r.text('Went on.');
  assert.deepEqual(r.end(true, false), [{ ...run(1), ok: true, text: 'Went on.' }]);
});

test('autoRuns: a closed session forgets every run', () => {
  const r = new AutoRuns();
  r.hold(run(1));
  r.deliver(run(2), false);
  r.clear();
  r.deliver(null, false);
  assert.deepEqual(r.end(true, false), []);
});

test('autoRuns: the bots of the turn are those of the runs it answers, not of the runs queued behind it', () => {
  const r = new AutoRuns();
  r.deliver({ ...run(1), bot: 'b1' }, false);
  r.deliver(run(2), false);
  r.deliver({ ...run(3), bot: 'b2' }, true);
  assert.deepEqual(r.bots(), ['b1']);
  r.end(true, true);
  assert.deepEqual(r.bots(), ['b2']);
});
