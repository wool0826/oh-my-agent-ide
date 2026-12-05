// The page zoom keys (shared/zoomKeys.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextZoomLevel, zoomKey, type ZoomInput } from '../src/shared/zoomKeys';

const key = (k: string, code: string, o: Partial<ZoomInput> = {}): ZoomInput =>
  ({ type: 'keyDown', key: k, code, shift: false, control: true, meta: false, alt: false, ...o });

test('zoomKeys: Ctrl+=, Ctrl++ (Shift+=) and the number pad + zoom in', () => {
  assert.equal(zoomKey(key('=', 'Equal'), 'win32'), 'in');
  assert.equal(zoomKey(key('+', 'Equal', { shift: true }), 'win32'), 'in');
  assert.equal(zoomKey(key('+', 'NumpadAdd'), 'win32'), 'in');
  // A layout with + on its own key (German: BracketRight).
  assert.equal(zoomKey(key('+', 'BracketRight'), 'linux'), 'in');
});

test('zoomKeys: Ctrl+- and the number pad - zoom out', () => {
  assert.equal(zoomKey(key('-', 'Minus'), 'win32'), 'out');
  assert.equal(zoomKey(key('_', 'Minus', { shift: true }), 'win32'), 'out');
  assert.equal(zoomKey(key('-', 'NumpadSubtract'), 'win32'), 'out');
});

test('zoomKeys: Ctrl+0 resets, Ctrl+Shift+0 does not', () => {
  assert.equal(zoomKey(key('0', 'Digit0'), 'win32'), 'reset');
  assert.equal(zoomKey(key('0', 'Numpad0'), 'win32'), 'reset');
  assert.equal(zoomKey(key(')', 'Digit0', { shift: true }), 'win32'), null);
});

test('zoomKeys: macOS takes Cmd, the others Ctrl', () => {
  const cmd = { control: false, meta: true };
  assert.equal(zoomKey(key('=', 'Equal', cmd), 'darwin'), 'in');
  assert.equal(zoomKey(key('-', 'Minus', cmd), 'darwin'), 'out');
  assert.equal(zoomKey(key('0', 'Digit0', cmd), 'darwin'), 'reset');
  assert.equal(zoomKey(key('=', 'Equal'), 'darwin'), null);
  assert.equal(zoomKey(key('=', 'Equal', cmd), 'win32'), null);
});

test('zoomKeys: no modifier, Alt, a key up or another key is not a zoom key', () => {
  assert.equal(zoomKey(key('=', 'Equal', { control: false }), 'win32'), null);
  assert.equal(zoomKey(key('=', 'Equal', { alt: true }), 'win32'), null);
  assert.equal(zoomKey(key('=', 'Equal', { type: 'keyUp' }), 'win32'), null);
  assert.equal(zoomKey(key('k', 'KeyK'), 'win32'), null);
});

test('zoomKeys: another character on the US = or - place does not zoom (German: a dead accent and ß)', () => {
  assert.equal(zoomKey(key('Dead', 'Equal'), 'win32'), null);
  assert.equal(zoomKey(key('ß', 'Minus'), 'win32'), null);
});

test('zoomKeys: in and out step half a level, reset goes back to 0', () => {
  assert.equal(nextZoomLevel(0, 'in'), 0.5);
  assert.equal(nextZoomLevel(0.5, 'out'), 0);
  assert.equal(nextZoomLevel(0, 'out'), -0.5);
  assert.equal(nextZoomLevel(2, 'reset'), 0);
});
