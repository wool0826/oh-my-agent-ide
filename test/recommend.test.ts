import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askedLabel, rankOptions, recommendedOf, stripMark } from '../src/shared/recommend';
import { decisionKeys, keyAnswer } from '../src/shared/decisionView';

const opts = (...labels: string[]) => labels.map((label) => ({ label }));
const view = (o: { label: string; recommended?: boolean }[]) => o.map((x) => `${x.label}${x.recommended ? '*' : ''}`);

test('recommend: the named option goes first and is marked', () => {
  assert.deepEqual(view(rankOptions(opts('Split', 'Keep', 'Ask later'), 'Keep')), ['Keep*', 'Split', 'Ask later']);
});

test('recommend: the name matches without case or a mark, and a number names the 1-based option', () => {
  assert.deepEqual(view(rankOptions(opts('Split', 'Keep'), ' keep (Recommended)')), ['Keep*', 'Split']);
  assert.deepEqual(view(rankOptions(opts('Split', 'Keep', 'Later'), '3')), ['Later*', 'Split', 'Keep']);
});

test('recommend: a name that matches no option marks none and keeps the order', () => {
  assert.deepEqual(view(rankOptions(opts('Split', 'Keep'), 'Merge')), ['Split', 'Keep']);
  assert.deepEqual(view(rankOptions(opts('Split', 'Keep'), '7')), ['Split', 'Keep']);
});

test('recommend: no recommendation leaves options as they are', () => {
  const o = [{ label: 'A', description: 'first' }, { label: 'B' }];
  assert.deepEqual(rankOptions(o), o);
  assert.deepEqual(rankOptions(o, ''), o);
  assert.equal(recommendedOf(rankOptions(o)), null);
});

test('recommend: a "(Recommended)" or "(추천)" mark in a label leaves the label and marks the option', () => {
  assert.deepEqual(view(rankOptions(opts('Split', 'Keep as one (Recommended)'))), ['Keep as one*', 'Split']);
  assert.deepEqual(view(rankOptions(opts('분리', '[추천] 유지'))), ['유지*', '분리']);
  assert.deepEqual(view(rankOptions(opts('A (권장)', 'B'))), ['A*', 'B']);
});

test('recommend: the named option wins over a mark, and only one option is recommended', () => {
  assert.deepEqual(view(rankOptions(opts('A (Recommended)', 'B', 'C (Recommended)'), 'B')), ['B*', 'A', 'C']);
  assert.deepEqual(view(rankOptions(opts('A', 'B (Recommended)', 'C (Recommended)'))), ['B*', 'A', 'C']);
});

test('recommend: a mark whose removal would repeat another label stays in the label', () => {
  assert.deepEqual(view(rankOptions(opts('Keep', 'Keep (Recommended)'))), ['Keep (Recommended)*', 'Keep']);
});

test('recommend: two marks that would leave the same label both stay', () => {
  assert.deepEqual(view(rankOptions(opts('A (Recommended)', 'A (추천)', 'B'))), ['A (Recommended)*', 'A (추천)', 'B']);
});

test('recommend: other ways of writing it ("Recommended: X", "X - recommended") are not read as a mark', () => {
  assert.deepEqual(view(rankOptions(opts('A', 'Recommended: B', 'C - recommended'))), ['A', 'Recommended: B', 'C - recommended']);
});

test('recommend: an answer goes back with the label the asker wrote', () => {
  const asked = ['Split', 'Keep as one (Recommended)'];
  assert.equal(askedLabel(asked, 'Keep as one'), 'Keep as one (Recommended)');
  assert.equal(askedLabel(asked, 'Split'), 'Split');
  assert.equal(askedLabel(asked, 'my own answer'), 'my own answer');
});

test('recommend: the description goes along with its option, and ranking twice changes nothing', () => {
  const once = rankOptions([{ label: 'A', description: 'a' }, { label: 'B (Recommended)', description: 'b' }]);
  assert.deepEqual(once, [{ label: 'B', description: 'b', recommended: true }, { label: 'A', description: 'a' }]);
  assert.deepEqual(rankOptions(once), once);
});

test('recommend: a label that is only a mark, or has it in the middle, stays as it is', () => {
  assert.deepEqual(stripMark('(Recommended)'), { label: '(Recommended)', marked: false });
  assert.deepEqual(stripMark('Use the (recommended) default'), { label: 'Use the (recommended) default', marked: false });
});

test('recommend: key 1 and the first key hint answer with the recommended option', () => {
  const d = { source: 'question' as const, options: rankOptions(opts('Left', 'Right'), 'Right') };
  assert.equal(keyAnswer(d, { act: 'pick', n: 1 }), 'Right');
  assert.equal(decisionKeys(d).get('Right'), '1');
});
