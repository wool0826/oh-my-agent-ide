// Ctrl/Cmd+W closes what has the focus (shared/closeKey.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeAction, closeKeyEffect, isCloseKey, type CloseFocus, type CloseInput } from '../src/shared/closeKey';

const key = (k: string, code: string, o: Partial<CloseInput> = {}): CloseInput =>
  ({ type: 'keyDown', key: k, code, shift: false, control: true, meta: false, alt: false, ...o });
const at = (o: Partial<CloseFocus> = {}): CloseFocus => ({ layer: false, where: 'other', split: false, tabs: 0, tabLive: false, ...o });

test('closeKey: Ctrl+W on Windows and Linux, Cmd+W on macOS', () => {
  assert.equal(isCloseKey(key('w', 'KeyW'), 'win32'), true);
  assert.equal(isCloseKey(key('w', 'KeyW'), 'linux'), true);
  assert.equal(isCloseKey(key('w', 'KeyW', { control: false, meta: true }), 'darwin'), true);
  assert.equal(isCloseKey(key('w', 'KeyW'), 'darwin'), false, 'Ctrl+W on the Mac stays with the page (the shell)');
  assert.equal(isCloseKey(key('w', 'KeyW', { control: false, meta: true }), 'win32'), false);
});

test('closeKey: with Shift, Alt or both modifiers, a key up or another key, it is not the close key', () => {
  assert.equal(isCloseKey(key('W', 'KeyW', { shift: true }), 'win32'), false);
  assert.equal(isCloseKey(key('w', 'KeyW', { alt: true }), 'win32'), false);
  assert.equal(isCloseKey(key('w', 'KeyW', { meta: true }), 'win32'), false);
  assert.equal(isCloseKey(key('w', 'KeyW', { type: 'keyUp' }), 'win32'), false);
  assert.equal(isCloseKey(key('q', 'KeyQ'), 'win32'), false);
  assert.equal(isCloseKey(key('w', 'KeyW', { control: false }), 'win32'), false);
});

test('closeKey: W by the character typed, and by its place only when the layout types no Latin letter there', () => {
  // AZERTY: W is where QWERTY has Z, and Z where it has W.
  assert.equal(isCloseKey(key('w', 'KeyZ'), 'win32'), true);
  assert.equal(isCloseKey(key('z', 'KeyW'), 'win32'), false);
  // Korean and Russian layouts.
  assert.equal(isCloseKey(key('ㅈ', 'KeyW'), 'win32'), true);
  assert.equal(isCloseKey(key('ц', 'KeyW'), 'linux'), true);
});

test('closeKey: the first press closes, its auto-repeat is eaten without closing', () => {
  assert.equal(closeKeyEffect(key('w', 'KeyW'), 'win32'), 'close');
  assert.equal(closeKeyEffect(key('w', 'KeyW', { repeat: true }), 'win32'), 'eat');
  assert.equal(closeKeyEffect(key('w', 'KeyW', { control: false, meta: true, repeat: true }), 'darwin'), 'eat');
});

test('closeKey: while an IME composes, or for another key, the press passes through', () => {
  assert.equal(closeKeyEffect(key('ㅈ', 'KeyW', { composing: true }), 'win32'), 'pass');
  assert.equal(closeKeyEffect(key('w', 'KeyW', { composing: true, repeat: true }), 'win32'), 'pass');
  assert.equal(closeKeyEffect(key('q', 'KeyQ', { repeat: true }), 'win32'), 'pass');
  assert.equal(closeKeyEffect(key('w', 'KeyW', { type: 'keyUp' }), 'win32'), 'pass');
});

test('closeKey: an open popover, menu or dialog closes first, wherever the focus is', () => {
  for (const where of ['side', 'terminal', 'inspector', 'session', 'other'] as const) {
    assert.deepEqual(closeAction(at({ layer: true, where, tabs: 2, tabLive: true })), { do: 'layer' }, where);
  }
});

test('closeKey: the side question and the right sidebar close', () => {
  assert.deepEqual(closeAction(at({ where: 'side' })), { do: 'side' });
  assert.deepEqual(closeAction(at({ where: 'inspector' })), { do: 'inspector' });
});

test('closeKey: a terminal tab closes, asking first while its shell runs; with no tab the panel closes', () => {
  assert.deepEqual(closeAction(at({ where: 'terminal', tabs: 2, tabLive: false })), { do: 'tab', ask: false });
  assert.deepEqual(closeAction(at({ where: 'terminal', tabs: 1, tabLive: true })), { do: 'tab', ask: true });
  assert.deepEqual(closeAction(at({ where: 'terminal', tabs: 0 })), { do: 'terminal' });
});

test('closeKey: in a Worker split the pane without the focus closes; with one pane nothing does', () => {
  assert.deepEqual(closeAction(at({ where: 'session', split: true })), { do: 'split', close: 'pair' });
  assert.deepEqual(closeAction(at({ where: 'pair', split: true })), { do: 'split', close: 'sel' });
  assert.deepEqual(closeAction(at({ where: 'session' })), { do: 'none' });
  assert.deepEqual(closeAction(at({ where: 'pair' })), { do: 'none' });
});

test('closeKey: in the chat, its composer or nowhere closable, nothing closes', () => {
  assert.deepEqual(closeAction(at()), { do: 'none' });
  assert.deepEqual(closeAction(at({ split: true, tabs: 3, tabLive: true })), { do: 'none' });
});
