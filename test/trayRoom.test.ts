import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AT_END } from '../src/shared/jump';
import { followTop, following, roomFor, toEnd } from '../src/shared/trayRoom';

// 1000px of messages, a 400px view, and the tray's space under them.
const view = (scrollTop: number, room = 0, tray = room) => ({ scrollHeight: 1000 + room, scrollTop, clientHeight: 400, room, tray });

test('trayRoom: the distance to the end leaves the tray\'s space out', () => {
  assert.equal(toEnd(view(600)), 0);
  assert.equal(toEnd(view(600, 300)), 0);
  assert.equal(toEnd(view(900, 300)), -300);
  assert.equal(toEnd(view(500, 300)), 100);
});

test('trayRoom: a view at the end of the messages or inside the tray\'s space follows; one scrolled up does not', () => {
  assert.equal(following(view(600, 300)), true);
  assert.equal(following(view(900, 300)), true);
  assert.equal(following(view(600 - AT_END + 1, 300)), true);
  assert.equal(following(view(600 - AT_END, 300)), false);
});

test('trayRoom: the space is the tray\'s height', () => {
  assert.equal(roomFor(240), 240);
  assert.equal(roomFor(240.4), 240);
  assert.equal(roomFor(-14), 0);
});

test('trayRoom: a tray that folds or goes takes its space with it, leaving no empty space under the last message', () => {
  // The view at the very end with a 300px tray; the tray goes.
  assert.equal(roomFor(0), 0);
  // Folded to its 40px head: only the head's space stays.
  assert.equal(roomFor(40), 40);
});

test('trayRoom: something new at the end goes to the very end, the last message above the tray', () => {
  assert.equal(followTop(view(600, 300), { scrollHeight: 1400, clientHeight: 400, room: 300, tray: 300 }, true), 1000);
  // Folded to a 40px head: the last message just above it.
  assert.equal(followTop(view(600, 40), { scrollHeight: 1140, clientHeight: 400, room: 40, tray: 40 }, true), 740);
});

test('trayRoom: a redraw with nothing new keeps the view against the end of the messages', () => {
  // The tray just came over the end: the view stays where it was, the tray over the last message.
  assert.equal(followTop(view(600, 300), { scrollHeight: 1300, clientHeight: 400, room: 300, tray: 300 }, false), 600);
  // The last card grew by 50px: the view goes down with it.
  assert.equal(followTop(view(600, 300), { scrollHeight: 1350, clientHeight: 400, room: 300, tray: 300 }, false), 650);
  // Scrolled into the space by 120px: it stays as deep.
  assert.equal(followTop(view(720, 300), { scrollHeight: 1300, clientHeight: 400, room: 300, tray: 300 }, false), 720);
});

test('trayRoom: with no tray a following thread goes to its end as before', () => {
  assert.equal(followTop(view(560), { scrollHeight: 1100, clientHeight: 400, room: 0, tray: 0 }, false), 700);
  assert.equal(followTop(view(560), { scrollHeight: 300, clientHeight: 400, room: 0, tray: 0 }, false), 0);
});
