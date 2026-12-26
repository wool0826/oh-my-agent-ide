import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AT_END, AT_END_DOCK, endTop, following, toEnd } from '../src/shared/trayRoom';

// 1000px of messages in a 400px view.
const view = (scrollTop: number) => ({ scrollHeight: 1000, scrollTop, clientHeight: 400 });

test('trayRoom: the distance to the end is what is left under the view', () => {
  assert.equal(toEnd(view(600)), 0);
  assert.equal(toEnd(view(500)), 100);
  assert.equal(toEnd(view(0)), 600);
});

test('trayRoom: a view near the end follows it; one scrolled further up does not', () => {
  assert.equal(following(view(600)), true);
  assert.equal(following(view(600 - AT_END + 1)), true);
  assert.equal(following(view(600 - AT_END)), false);
});

test('trayRoom: a small panel follows its end from closer by', () => {
  assert.equal(following(view(600 - AT_END_DOCK + 1), AT_END_DOCK), true);
  assert.equal(following(view(600 - AT_END_DOCK), AT_END_DOCK), false);
  assert.equal(following(view(600 - AT_END_DOCK)), true);
});

test('trayRoom: the end is the last message just above the composer, with no room kept for a tray (T-0330)', () => {
  assert.equal(endTop({ scrollHeight: 1000, clientHeight: 400 }), 600);
  assert.equal(endTop({ scrollHeight: 300, clientHeight: 400 }), 0);
});
