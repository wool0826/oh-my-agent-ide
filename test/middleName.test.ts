import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameParts } from '../src/shared/middleName';

test('nameParts: a long name keeps its extension and the 6 characters before it at the end', () => {
  assert.deepEqual(nameParts('KakaoTalk_20261126_154210123_attachment_button_wrap.png'), ['KakaoTalk_20261126_154210123_attachment_butto', 'n_wrap.png']);
});

test('nameParts: the two parts always make the whole name', () => {
  for (const n of ['execution-plan.md', '첨부버튼_두줄_깨짐_재현_화면_2026-11-26_오후_3시42분.png', 'a b c d e f g h.txt', '😀😀😀😀😀😀😀😀😀😀😀😀.md']) assert.equal(nameParts(n).join(''), n);
});

test('nameParts: a short name is not split', () => {
  assert.deepEqual(nameParts('plan.md'), ['plan.md', '']);
  assert.deepEqual(nameParts('notes-v2.md'), ['notes-v2.md', '']);
});

test('nameParts: a long tail after the last dot is not taken for an extension', () => {
  assert.deepEqual(nameParts('notes.this-is-not-an-extension'), ['notes.this-is-not-an-ext', 'ension']);
});

test('nameParts: a name without an extension keeps its last 6 characters', () => {
  assert.deepEqual(nameParts('a'.repeat(20)), ['a'.repeat(14), 'a'.repeat(6)]);
});

test('nameParts: a wide character is never split in half', () => {
  const [head, tail] = nameParts('😀😀😀😀😀😀😀😀😀😀😀😀.md');
  assert.equal([...head].length, 6);
  assert.equal(tail, '😀😀😀😀😀😀.md');
});
