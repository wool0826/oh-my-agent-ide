import test from 'node:test';
import assert from 'node:assert/strict';
import { editCommands, type EditField } from '../src/shared/editMenu';

const field = (m: Partial<EditField> = {}): EditField => ({ type: 'text', readOnly: false, disabled: false, selected: true, ...m });

test('editMenu: a text field with a selection cuts, copies and pastes', () => {
  assert.deepEqual(editCommands(field()), { cut: true, copy: true, paste: true });
  assert.deepEqual(editCommands(field({ type: 'textarea' })), { cut: true, copy: true, paste: true });
});

test('editMenu: with nothing selected it can only paste', () => {
  assert.deepEqual(editCommands(field({ selected: false })), { cut: false, copy: false, paste: true });
});

test('editMenu: a read-only field only copies', () => {
  assert.deepEqual(editCommands(field({ readOnly: true })), { cut: false, copy: true, paste: false });
});

test('editMenu: a password is pasted, never copied out', () => {
  assert.deepEqual(editCommands(field({ type: 'password' })), { cut: false, copy: false, paste: true });
});

test('editMenu: a slider, a colour, a file or a field that is off has no menu', () => {
  for (const type of ['range', 'color', 'file', 'button', 'submit']) assert.equal(editCommands(field({ type })), null, type);
  assert.equal(editCommands(field({ disabled: true })), null);
});
