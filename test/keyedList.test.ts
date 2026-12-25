import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attrChanges, keptKeys, matchChildren, nodeKey, restingHtml, stayingIndexes } from '../src/shared/keyedList';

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

test('keyedList: children match by key first, then by tag in order', () => {
  const shown = [{ tag: 'div', key: 'a' }, { tag: '#text', key: null }, { tag: 'div', key: 'b' }, { tag: 'span', key: null }];
  const want = [{ tag: 'div', key: 'b' }, { tag: 'span', key: null }, { tag: 'div', key: 'c' }, { tag: '#text', key: null }, { tag: 'span', key: null }];
  assert.deepEqual(matchChildren(shown, want), [2, 3, -1, 1, -1]);
});

test('keyedList: a key given twice is a key only for its first element', () => {
  const shown = [{ tag: 'i', key: 'x' }, { tag: 'i', key: 'x' }];
  assert.deepEqual(matchChildren(shown, [{ tag: 'i', key: 'x' }, { tag: 'i', key: 'x' }]), [0, 1]);
});

/** The key of a field or element with these attributes. */
const key = (tag: string, a: Record<string, string>) => nodeKey(tag, (n) => a[n] ?? null);

test("keyedList: a repository's field is not the field of the next one, with the same id (T-0628)", () => {
  const desc = (repo: string) => ({ tag: 'TEXTAREA', key: key('TEXTAREA', { id: 'repo-desc', 'data-keep': `repo-desc-${repo}` }) });
  assert.deepEqual(matchChildren([desc('alpha')], [desc('beta')]), [-1], "beta's is a new field, with beta's text");
  assert.deepEqual(matchChildren([desc('alpha')], [desc('alpha')]), [0], 'a redraw of the same one keeps it, and what is typed');
});

test('keyedList: a field with no id is told apart by its kept text and its item', () => {
  const memo = (id: string) => key('TEXTAREA', { 'data-keep': `memo-${id}`, 'data-id': id });
  assert.notEqual(memo('1'), memo('2'));
  assert.notEqual(key('INPUT', { 'data-keep': 'repo-port-a' }), key('INPUT', { 'data-keep': 'repo-port-b' }));
  assert.notEqual(key('INPUT', { id: 'bs-val', 'data-id': 'bot-a' }), key('INPUT', { id: 'bs-val', 'data-id': 'bot-b' }));
});

test('keyedList: an element is keyed by data-key, its message, its id, or its item and action', () => {
  assert.equal(key('DIV', { 'data-key': 'k', id: 'i' }), 'k');
  assert.equal(key('DIV', { 'data-msg': 'm', id: 'i' }), 'm');
  assert.equal(key('DIV', { id: 'i', 'data-id': 'T-1' }), 'i');
  assert.equal(key('BUTTON', { 'data-id': 'T-1', 'data-action': 'open' }), 'T-1|open');
  assert.equal(key('DIV', { class: 'x' }), null);
  assert.equal(key('INPUT', { id: 'q' }), 'q');
  assert.equal(key('INPUT', { type: 'text' }), null);
});

test('keyedList: the longest run in order stays, the rest moves', () => {
  assert.deepEqual([...stayingIndexes([3, 0, 1, -1, 2])].sort(), [1, 2, 4]);
  assert.deepEqual([...stayingIndexes([0, 1, 2])].sort(), [0, 1, 2]);
  assert.deepEqual([...stayingIndexes([-1, -1])], []);
});

test('keyedList: a handler mark lasts while the markup does not change that attribute', () => {
  const base = { class: 'row', 'data-id': 'T-1' };
  const live = { class: 'row open', 'data-id': 'T-1', disabled: '' };
  assert.deepEqual(attrChanges(base, { class: 'row', 'data-id': 'T-1' }, live, false), { set: [], remove: [], add: [], drop: [] });
});

test('keyedList: after the user acted the markup wins, except what the app keeps on elements', () => {
  const base = { class: 'seg' };
  const live = { class: 'seg glide-on busy', disabled: '', 'data-glide': '1,2,3,4', style: '--gx: 1px' };
  assert.deepEqual(attrChanges(base, { class: 'seg' }, live, true), { set: [], remove: ['disabled'], add: [], drop: ['busy'] });
});

test('keyedList: what the markup changed is changed, with or without the user', () => {
  const base = { class: 'stp run', title: 'a' };
  const next = { class: 'stp done just', title: 'b', 'aria-current': 'step' };
  assert.deepEqual(attrChanges(base, next, base, false), { set: [['title', 'b'], ['aria-current', 'step']], remove: [], add: ['done', 'just'], drop: ['run'] });
});

test('keyedList: an element not drawn by a patch takes the markup whole', () => {
  assert.deepEqual(attrChanges(null, { class: 'a' }, { class: 'a old', hidden: '' }, false), { set: [], remove: ['hidden'], add: [], drop: ['old'] });
});

test('keyedList: thousands of unkeyed siblings match in order, in linear time', () => {
  const n = 200_000;
  const list = Array.from({ length: n }, (_, i) => ({ tag: i % 2 ? '#text' : 'SPAN', key: null }));
  const t0 = performance.now();
  const at = matchChildren(list, list);
  assert.ok(performance.now() - t0 < 1000, 'matched in under a second');
  assert.equal(at[n - 1], n - 1);
  assert.ok(at.every((v, i) => v === i));
});
