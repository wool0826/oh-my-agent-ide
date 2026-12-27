import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AutoRuns, afterTurn, botRunStarts, nextBotRun, otherWaits, ownTurn, type AutoRun } from '../src/shared/autoRuns';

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

test('autoRuns: a bot\'s run starts its own turn only with the Dispatcher idle and nothing held before it', () => {
  assert.equal(botRunStarts({ busy: false, botTurn: false, held: 0 }), true);
  assert.equal(botRunStarts({ busy: true, botTurn: false, held: 0 }), false);
  assert.equal(botRunStarts({ busy: false, botTurn: true, held: 0 }), false);
  assert.equal(botRunStarts({ busy: false, botTurn: false, held: 1 }), false);
});

test('autoRuns: input that is no bot\'s waits while a bot\'s turn is on, and joins any other turn as before', () => {
  assert.equal(otherWaits({ botTurn: true }), true);
  assert.equal(otherWaits({ botTurn: false }), false);
});

test('autoRuns: after a turn, what was held goes first, then one bot run; nothing while a bot\'s turn is cut off', () => {
  assert.equal(afterTurn({ botTurn: false, held: 2, botsWaiting: 1 }), 'held');
  assert.equal(afterTurn({ botTurn: false, held: 0, botsWaiting: 2 }), 'bot');
  assert.equal(afterTurn({ botTurn: false, held: 0, botsWaiting: 0 }), null);
  assert.equal(afterTurn({ botTurn: true, held: 1, botsWaiting: 1 }), null);
});

test('autoRuns: a waiting bot run whose bot was paused or removed is dropped, not run', () => {
  const w = (bot: string) => ({ run: { ...run(1), bot } });
  const waiting = [w('paused'), w('gone'), w('b1'), w('paused')];
  const r = nextBotRun(waiting, (id) => id !== 'b1');
  assert.equal(r.next, waiting[2]);
  assert.deepEqual(r.dropped, [waiting[0], waiting[1]]);
  assert.deepEqual(nextBotRun([w('paused')], () => true), { next: null, dropped: [w('paused')] });
});

test('autoRuns: the hold check hears whether a waiting run is a question the user asked the bot (T-0347)', () => {
  const asked = { run: { ...run(1), bot: 'paused', ask: true } };
  const fired = { run: { ...run(2), bot: 'paused' } };
  const seen: [string, boolean][] = [];
  const r = nextBotRun([fired, asked], (id, ask) => { seen.push([id, ask]); return !ask; });
  assert.equal(r.next, asked);
  assert.deepEqual(r.dropped, [fired]);
  assert.deepEqual(seen, [['paused', false], ['paused', true]]);
});

test('autoRuns: a bot\'s run started alone leaves held runs for the turn after it', () => {
  const r = new AutoRuns();
  r.hold(run(1));
  r.start({ ...run(2), bot: 'b1' });
  assert.deepEqual(r.bots(), ['b1']);
  assert.equal(r.botTurn, true);
  assert.deepEqual(r.end(true, false).map((d) => d.id), ['a2']);
  assert.equal(r.botTurn, false);
  r.deliver(null, false);
  assert.deepEqual(r.bots(), []);
  assert.deepEqual(r.end(true, false).map((d) => d.id), ['a1']);
});

test('autoRuns: a bot\'s turn cut off by a usage limit stays the bot\'s and goes on alone', () => {
  const r = new AutoRuns();
  r.start({ ...run(1), bot: 'b1' });
  r.hold(run(2));
  r.park();
  assert.equal(r.active, false);
  assert.equal(r.botTurn, true);
  r.resume();
  assert.deepEqual(r.bots(), ['b1']);
  assert.deepEqual(r.end(true, false).map((d) => d.id), ['a1']);
  r.deliver(null, false);
  assert.deepEqual(r.end(true, false).map((d) => d.id), ['a2']);
});

test('autoRuns: a loop\'s step gets a turn of its own, and its loop is known through the wait and the turn (T-0686)', () => {
  const step = { ...run(1), loop: true };
  assert.equal(ownTurn(step), true);
  assert.equal(ownTurn({ bot: 'b1' }), true);
  assert.equal(ownTurn(run(2)), false);
  const r = new AutoRuns();
  r.hold(step);
  assert.equal(r.hasLoop('a1'), true);
  assert.equal(r.loop, null);
  r.deliver(null, false);
  assert.equal(r.loop, 'a1');
  assert.equal(r.botTurn, true);
  r.end(true, false);
  assert.equal(r.hasLoop('a1'), false);
  assert.equal(r.loop, null);
});

test('autoRuns: a waiting step of a loop that no longer runs is dropped, not sent (T-0686)', () => {
  const waiting = [{ run: { ...run(1), loop: true } }, { run: { ...run(2), loop: true } }];
  const r = nextBotRun(waiting, () => false, (id) => id === 'a1');
  assert.equal(r.next, waiting[1]);
  assert.deepEqual(r.dropped, [waiting[0]]);
});
