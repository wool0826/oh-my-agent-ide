import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keptKeys, restingHtml } from '../src/shared/keyedList';

test('keyedList: an item with the same key and markup keeps its element', () => {
  const drawn = new Map([['a', '<b>A</b>'], ['b', '<b>B</b>']]);
  assert.deepEqual([...keptKeys(drawn, [{ key: 'b', html: '<b>B</b>' }, { key: 'a', html: '<b>A</b>' }])], ['b', 'a']);
});

test('keyedList: changed markup or a new key is drawn anew', () => {
  const drawn = new Map([['a', '<b>A</b>']]);
  assert.deepEqual([...keptKeys(drawn, [{ key: 'a', html: '<b>A2</b>' }, { key: 'c', html: '<b>A</b>' }])], []);
});

test('keyedList: a one-shot motion class is no change, so the element stays and its motion plays out', () => {
  const just = '<span class="s done just"><em>Build</em></span><span class="stp-in adv"></span>';
  const rest = '<span class="s done"><em>Build</em></span><span class="stp-in"></span>';
  assert.equal(restingHtml(just), rest);
  assert.deepEqual([...keptKeys(new Map([['a', restingHtml(just)]]), [{ key: 'a', html: rest }])], ['a']);
});

test('keyedList: a step that changed its state is a change, with no motion class on either side', () => {
  const before = '<span class="s cur"><em>Build</em></span>';
  const after = '<span class="s done"><em>Build</em></span>';
  assert.deepEqual([...keptKeys(new Map([['a', restingHtml(before)]]), [{ key: 'a', html: after }])], []);
});

test('keyedList: the words just and adv in text are kept', () => {
  const html = '<span class="s cur"><em>Fix just adv</em></span>';
  assert.equal(restingHtml(html), html);
});
