import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyStep, makeParts, onSummary, partKey, partsAnswer, partsNote, partsShown, recommendedAnswer, stepOf } from '../src/shared/decisionParts';
import { readPress, shownAnswer, stepButtons } from '../src/shared/remoteDecision';
import { awayVerdict } from '../src/shared/awayMode';
import { editedCard } from '../src/shared/boardAsks';
import { rankOptions } from '../src/shared/recommend';
import type { DecisionPart } from '../src/shared/types';

const say = (k: string) => k;
const asks = [
  { key: 'L3', question: 'Chip gap', options: ['A 4px', 'B 6px'], recommended: 'B 6px' },
  { key: 'L4', question: 'Button text', options: ['A icon', 'B icon+text'], recommended: 'A icon' },
  { key: 'L6', question: 'Contrast', options: ['A', 'B'] },
];
const card = (step = 0, parts: DecisionPart[] = makeParts(asks).parts) => ({ parts, step });

test('decisionParts: keys are unique and the recommendation goes first', () => {
  const { parts } = makeParts([{ key: 'L3', question: 'a', options: ['x', 'y'], recommended: 'y' }, { key: 'L3', question: 'b', options: ['x', 'y'] }, { question: 'c', options: ['x', 'y'] }]);
  assert.deepEqual(parts.map((p) => p.key), ['L3', 'Q2', 'Q3']);
  assert.deepEqual(parts[0].options.map((o) => o.label), ['y', 'x']);
  assert.equal(parts[0].options[0].recommended, true);
});

test('decisionParts: a ref goes to the question its key or option names, the rest stay on the card', () => {
  const ref = (url: string, option?: string) => ({ url, ...(option ? { option } : {}) });
  const { parts, refs } = makeParts(asks, [{ ref: ref('u1'), question: 'L4' }, { ref: ref('u2', 'B 6px') }, { ref: ref('u3') }]);
  assert.deepEqual(parts[1].refs, [{ url: 'u1', option: undefined }]);
  assert.deepEqual(parts[0].refs, [{ url: 'u2', option: 'B 6px' }]);
  assert.deepEqual(refs, [{ url: 'u3' }]);
});

test('decisionParts: a pick goes on to the next unanswered question, then to the summary', () => {
  let d = card();
  d = applyStep(d, { act: 'pick', q: 0, label: 'A 4px' })!;
  assert.equal(d.step, 1);
  d = applyStep(d, { act: 'pick', q: 1, label: 'B icon+text' })!;
  d = applyStep(d, { act: 'pick', q: 2, label: 'B' })!;
  assert.equal(onSummary(d), true);
  // Back to the first and picked again: every later one is answered, so straight back to the summary.
  d = applyStep(applyStep(applyStep(d, { act: 'back' })!, { act: 'go', step: 0 })!, { act: 'pick', q: 0, label: 'B 6px' })!;
  assert.equal(d.step, 3);
  assert.equal(applyStep(d, { act: 'pick', q: 0, label: 'nope' }), null);
  assert.equal(applyStep(d, { act: 'pick', q: 9, label: 'A' }), null);
});

test('decisionParts: an answer in words is that question\'s only, keeps the picks and goes on like a pick (T-0629)', () => {
  let d = applyStep(card(), { act: 'pick', q: 0, label: 'A 4px' })!;
  d = applyStep(d, { act: 'say', q: 1, text: '  An icon,\n  then a word ' })!;
  assert.deepEqual(d.parts.map((p) => [p.answer, p.say]), [['A 4px', undefined], [null, 'An icon,\n  then a word'], [null, undefined]]);
  assert.equal(d.step, 2);
  d = applyStep(d, { act: 'pick', q: 2, label: 'B' })!;
  assert.equal(onSummary(d), true);
  assert.equal(partsAnswer(d.parts), 'L3 Chip gap: A 4px (recommended: B 6px)\nL4 Button text: (no option picked) (recommended: A icon)\n  The user\'s own words: An icon,\n    then a word\nL6 Contrast: B');
  assert.equal(partsShown(d.parts), 'L3 A 4px · L4 An icon, then a word · L6 B');
  assert.equal(applyStep(d, { act: 'say', q: 1, text: '  ' }), null);
  assert.equal(applyStep(d, { act: 'say', q: 9, text: 'x' }), null);
});

test('decisionParts: a note on the summary goes with every answer and is read back (T-0629)', () => {
  const d = applyStep(applyStep(card(), { act: 'rec' })!, { act: 'pick', q: 2, label: 'B' })!;
  const list = partsAnswer(d.parts);
  const ans = partsAnswer(d.parts, ' Ship it\nafter lunch ');
  assert.equal(ans, `${list}\nNote: Ship it\n  after lunch`);
  assert.deepEqual([partsNote(d.parts, list), partsNote(d.parts, ans), partsNote(d.parts, 'Neither'), partsNote([], '')], ['', 'Ship it\n  after lunch', null, null]);
  assert.equal(shownAnswer(say, { source: 'dispatcher', parts: d.parts }, ans), 'L3 B 6px · L4 A icon · L6 B · Ship it after lunch');
});

test('decisionParts: back, skip and the step stay inside the card', () => {
  assert.equal(applyStep(card(0), { act: 'back' })!.step, 0);
  assert.equal(applyStep(card(3), { act: 'next' })!.step, 3);
  assert.equal(stepOf({ parts: card().parts, step: 42 }), 3);
  assert.equal(stepOf({ parts: card().parts }), 0);
});

test('decisionParts: the rest recommended leaves a question with no recommendation unanswered', () => {
  const d = applyStep(applyStep(card(), { act: 'pick', q: 0, label: 'A 4px' })!, { act: 'rec' })!;
  assert.deepEqual(d.parts.map((p) => p.answer), ['A 4px', 'A icon', null]);
  assert.equal(d.step, 3);
});

test('decisionParts: the answer lists each question with its answer', () => {
  const d = applyStep(applyStep(card(), { act: 'pick', q: 0, label: 'A 4px' })!, { act: 'rec' })!;
  assert.equal(partsAnswer(d.parts), 'L3 Chip gap: A 4px (recommended: B 6px)\nL4 Button text: A icon\nL6 Contrast: (no answer)');
  assert.equal(partsShown(d.parts), 'L3 A 4px · L4 A icon · L6 —');
});

test('decisionParts: away takes every recommendation only when each question has one', () => {
  assert.equal(recommendedAnswer(card().parts), null);
  assert.equal(recommendedAnswer(makeParts(asks.slice(0, 2)).parts), 'L3 Chip gap: B 6px\nL4 Button text: A icon');
});

test('decisionParts: number keys pick on the step shown, Enter sends from the summary', () => {
  assert.deepEqual(partKey(card(1), { act: 'pick', n: 2 }), { action: 'dec-pick', val: 'B icon+text' });
  assert.equal(partKey(card(1), { act: 'enter' }), null);
  assert.deepEqual(partKey(card(3), { act: 'enter' }), { action: 'dec-send' });
  assert.equal(partKey({ parts: [], step: 0 }, { act: 'pick', n: 1 }), null);
});

test('remoteDecision: step buttons carry presses that read back', () => {
  const id = '0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b';
  const rows = stepButtons(say, id, card(1));
  const all = rows.flat();
  assert.ok(all.every((b) => b.data && new TextEncoder().encode(b.data).length <= 64));
  assert.deepEqual(all.map((b) => b.text), ['⭐ A icon', 'B icon+text', '◀ tg.b.back', '▶ tg.b.next', '⭐ tg.b.recRest']);
  assert.deepEqual(readPress(all[1].data), { kind: 'step', id, press: { act: 'pick', q: 1, n: 1 } });
  assert.deepEqual(readPress(all[2].data), { kind: 'step', id, press: { act: 'back' } });
  const sum = stepButtons(say, id, card(3)).flat();
  assert.deepEqual(sum.map((b) => readPress(b.data)), [{ kind: 'step', id, press: { act: 'back' } }, { kind: 'step', id, press: { act: 'send' } }]);
  assert.equal(readPress(`q:${id}:x`), null);
});

test('awayMode: a card with several questions settles with each recommendation, or waits for one without', () => {
  const x = { limited: false, rules: {}, act: null };
  const two = makeParts(asks.slice(0, 2)).parts;
  assert.deepEqual(awayVerdict({ source: 'dispatcher', title: 'Audit', options: [], userOnly: false, parts: two }, x),
    { kind: 'auto', answer: 'L3 Chip gap: B 6px\nL4 Button text: A icon', by: 'dispatcher', reason: 'recommended' });
  assert.deepEqual(awayVerdict({ source: 'dispatcher', title: 'Audit', options: [], userOnly: false, parts: card().parts }, x), { kind: 'wait', why: 'user' });
  // A pick made before going away stays.
  const picked = applyStep(card(), { act: 'pick', q: 2, label: 'B' })!.parts;
  assert.equal(recommendedAnswer(picked), 'L3 Chip gap: B 6px\nL4 Button text: A icon\nL6 Contrast: B');
});

test('boardAsks: update_decision changes only the title and background of a card with several questions', () => {
  const d = { title: 'Audit', detail: '', options: [], parts: card().parts };
  assert.deepEqual(editedCard(d, { question: 'Audit 2', context: 'more' }, rankOptions), { title: 'Audit 2', detail: 'more', options: [] });
  assert.ok('error' in editedCard(d, { options: ['A', 'B'] }, rankOptions));
});
