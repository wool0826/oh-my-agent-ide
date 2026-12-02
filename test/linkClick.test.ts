import assert from 'node:assert/strict';
import test from 'node:test';
import { DRAG_PX, copiesSelection, opensLink } from '../src/shared/linkClick';

const none = { text: '', at: '' };
const words = { text: 'Published notes', at: 'a:0-b:15' };
const press = (m: { text: string; at: string }, x = 100, y = 100) => ({ ...m, x, y });

test('linkClick: a click with nothing selected opens the link', () => {
  assert.equal(opensLink(press(none), { ...none, x: 100, y: 100 }), true);
});

test('linkClick: words selected before the press do not stop the link from opening', () => {
  assert.equal(opensLink(press(words), { ...words, x: 100, y: 100 }), true);
  // Even when the hand moved, the selection is the one from before: nothing was selected by this press.
  assert.equal(opensLink(press(words), { ...words, x: 140, y: 100 }), true);
});

test('linkClick: a press that slips a few pixels and catches a letter is still a click', () => {
  assert.equal(opensLink(press(none), { text: 'h', at: 'a:3-a:4', x: 100 + DRAG_PX, y: 100 }), true);
});

test('linkClick: a drag that selected words does not open the link', () => {
  assert.equal(opensLink(press(none), { text: 'claude.ai/art', at: 'a:8-a:21', x: 160, y: 100 }), false);
  assert.equal(opensLink(press(words), { text: 'claude.ai/art', at: 'a:8-a:21', x: 100, y: 130 }), false);
});

test('linkClick: with no press known, as from the keyboard, the link opens', () => {
  assert.equal(opensLink(null, { ...words, x: 0, y: 0 }), true);
});

test('linkClick: only words this press selected are copied', () => {
  assert.equal(copiesSelection(press(none), words), true);
  assert.equal(copiesSelection(press(words), words), false, 'left from before');
  assert.equal(copiesSelection(press(words), none), false, 'nothing selected');
  assert.equal(copiesSelection(press(none), { text: '  \n', at: 'a:0-a:3' }), false, 'only blanks');
  // The same words selected again somewhere else (a double click on another "ok") are a new selection.
  assert.equal(copiesSelection(press({ text: 'ok', at: 'a:0-a:2' }), { text: 'ok', at: 'b:0-b:2' }), true);
  assert.equal(copiesSelection(null, words), true);
});
