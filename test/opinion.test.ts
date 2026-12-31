import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answered, answerWithWords, applyDraft, heldByWords, optionPress, ownWords, partSaid, toldAnswer, withWords } from '../src/shared/opinion';
import { applyStep, makeParts, onSummary, partsAnswer, partsShown } from '../src/shared/decisionParts';
import { deadlineNote } from '../src/shared/decisionDeadline';
import { lateAnswer } from '../src/shared/awayMode';
import { shownAnswer } from '../src/shared/remoteDecision';
import { worthRemembering } from '../src/shared/decisionMemory';
import type { Decision } from '../src/shared/types';

const options = [{ label: 'Merge now' }, { label: 'Wait' }];
const asks = [
  { key: 'L1', question: 'Gap', options: ['4px', '6px'], recommended: '6px' },
  { key: 'L2', question: 'Text', options: ['Icon', 'Word'] },
  { key: 'L3', question: 'Tone', options: ['Calm', 'Loud'], recommended: 'Calm' },
];
const card = () => ({ parts: makeParts(asks).parts, step: 0 });

test('opinion: the Dispatcher hears the option as written and the words marked as the user\'s, each on its own line', () => {
  assert.equal(toldAnswer(options, 'Merge now', 'Merge now', ''), 'Merge now');
  assert.equal(toldAnswer(options, 'Merge now', 'Merge now', ' but only\n after lunch '), 'Merge now\nThe user\'s own words: but only\n  after lunch');
  assert.equal(toldAnswer(options, 'Neither', 'Neither', ''), '(no option picked)\nThe user\'s own words: Neither');
  // A question with no options is answered in words anyway.
  assert.equal(toldAnswer([], 'Neither', 'Neither', ''), 'Neither');
  assert.equal(toldAnswer(options, 'Later', 'Later (declined)', ''), '(no option picked) (declined)\nThe user\'s own words: Later');
});

test('opinion: a question takes an option, words or both, and each reads apart in the answer', () => {
  let d = applyStep(card(), { act: 'pick', q: 0, label: '4px' })!;
  d = applyStep(d, { act: 'say', q: 1, text: 'An icon,\nthen a word' })!;
  d = applyStep(d, { act: 'pick', q: 2, label: 'Loud', stay: true })!;
  assert.equal(d.step, 2);
  d = applyStep(d, { act: 'say', q: 2, text: 'on errors only' })!;
  assert.equal(onSummary(d), true);
  assert.equal(partsAnswer(d.parts, 'Thanks'), [
    'L1 Gap: 4px (recommended: 6px)',
    'L2 Text: (no option picked)',
    '  The user\'s own words: An icon,',
    '    then a word',
    'L3 Tone: Loud (recommended: Calm)',
    '  The user\'s own words: on errors only',
    'Note: Thanks',
  ].join('\n'));
  assert.equal(partsShown(d.parts), 'L1 4px · L2 An icon, then a word · L3 Loud “on errors only”');
});

test('opinion: words being written stay on their step and are kept as typed over a move', () => {
  let d = applyStep(card(), { act: 'say', q: 0, text: 'wider ', stay: true })!;
  assert.deepEqual([d.step, d.parts[0].say, answered(d.parts[0])], [0, 'wider ', true]);
  d = applyStep(applyStep(d, { act: 'next' })!, { act: 'back' })!;
  assert.equal(d.parts[0].say, 'wider ');
  d = applyStep(d, { act: 'pick', q: 0, label: '6px' })!;
  assert.deepEqual([d.step, partSaid(d.parts[0])], [1, '6px “wider”']);
  // Emptied again they are gone, and the pick stands.
  d = applyStep(d, { act: 'say', q: 0, text: '', stay: true })!;
  assert.deepEqual([d.parts[0].say, d.parts[0].answer, answered(d.parts[0])], [undefined, '6px', true]);
});

test('opinion: a pick taken off leaves the words, and a question with neither is not answered', () => {
  let d = applyStep(card(), { act: 'pick', q: 0, label: '6px', stay: true })!;
  d = applyStep(d, { act: 'pick', q: 0, label: null, stay: true })!;
  assert.equal(answered(d.parts[0]), false);
  assert.equal(applyStep(d, { act: 'say', q: 0, text: '  ' }), null);
});

test('opinion: the rest recommended leaves a question answered in words as it is', () => {
  const d = applyStep(applyStep(card(), { act: 'say', q: 0, text: 'neither' })!, { act: 'rec' })!;
  assert.deepEqual(d.parts.map(partSaid), ['neither', '', 'Calm']);
});

test('opinion: an answer written before T-0682 in the option\'s place still reads as words', () => {
  const [p] = makeParts(asks).parts;
  assert.deepEqual([answered({ ...p, answer: 'neither' }), partSaid({ ...p, answer: 'neither' })], [true, 'neither']);
});

test('opinion: an option pressed answers at once, and is only marked while words are being written', () => {
  assert.equal(optionPress({ words: '', picked: false, clicks: 1 }), 'go');
  // Blank words are none, also on an option marked before they were erased (T-0850).
  assert.equal(optionPress({ words: ' \n', picked: true, clicks: 1 }), 'go');
  assert.equal(optionPress({ words: 'but', picked: false, clicks: 1 }), 'mark');
  assert.equal(optionPress({ words: 'but', picked: true, clicks: 1 }), 'unmark');
  // The second click of a double click does not take the mark off again.
  assert.equal(optionPress({ words: 'but', picked: true, clicks: 2 }), 'none');
});

test('opinion: a draft keeps the option marked and the words of a card with one question', () => {
  assert.deepEqual(applyDraft({ options }, { act: 'mark', label: 'Wait' }), { pick: 'Wait' });
  assert.deepEqual(applyDraft({ options }, { act: 'mark', label: null }), { pick: undefined });
  assert.equal(applyDraft({ options }, { act: 'mark', label: 'Gone' }), null);
  assert.deepEqual(applyDraft({ options }, { act: 'note', text: 'a ' }), { say: 'a ' });
  assert.equal(applyDraft({ options }, { act: 'next' }), null);
});

test('opinion: a card the app acts on is held back when words came with its yes', () => {
  const script = { name: 'deploy', command: 'x' } as unknown as Decision['script'];
  assert.equal(heldByWords({ options, script }, 'Merge now', 'after lunch'), true);
  assert.equal(heldByWords({ options, script }, 'Merge now', ' '), false);
  assert.equal(heldByWords({ options, script }, 'Wait', 'after lunch'), false);
  assert.equal(heldByWords({ options }, 'Merge now', 'after lunch'), false);
  const loopStart = { title: 'Improve it', repo: 'demo', steps: ['Improve it'], limits: { rounds: 3 } };
  assert.equal(heldByWords({ options, loopStart }, 'Merge now', 'after lunch'), true, 'a loop does not start');
  // Every option of a merge whose checks did not finish acts, not only the first (T-0674).
  const stuck = { options: ['Try again', 'To its Worker', 'Merge anyway'].map((label) => ({ label })), mergeHold: { taskId: 'T-1', prUrl: 'x', kind: 'unfinished' as const } };
  for (const o of stuck.options) assert.equal(heldByWords(stuck, o.label, 'after lunch'), true, o.label);
  assert.equal(heldByWords({ options, mergeHold: { taskId: 'T-1', prUrl: 'x' } }, 'Wait', 'after lunch'), false);
  // Both options of a full run that did not finish act too (T-0675).
  for (const o of options) assert.equal(heldByWords({ options, fullRun: { repo: 'demo', commit: 'c' } }, o.label, 'after lunch'), true, o.label);
});

test('opinion: a Worker reads the option, then the words that win over it', () => {
  assert.equal(answerWithWords('Wait', ''), 'Wait');
  assert.match(answerWithWords('Wait', 'until Monday'), /^Wait\nThe user's own words: until Monday\n\(Where these words change or limit the option, follow them\.\)$/);
  const late = lateAnswer({ title: 'Merge?', answer: 'Wait', say: 'until Monday' } as Parameters<typeof lateAnswer>[0]);
  assert.match(late.text, /^\[User answer\] Question: Merge\?\nAnswer: Wait\nThe user's own words: until Monday/);
});

test('opinion: people read the words in quotes beside the option', () => {
  assert.equal(withWords('Wait', ' until Monday '), 'Wait “until Monday”');
  assert.equal(withWords(null, 'neither'), 'neither');
  assert.equal(shownAnswer((k) => k, { source: 'dispatcher', say: 'until Monday' }, 'Wait'), 'Wait “until Monday”');
});

test('opinion: a deadline\'s note tells the words left on the card as not sent', () => {
  assert.doesNotMatch(deadlineNote('Merge?', 'Wait', false), /own words/);
  assert.match(deadlineNote('Merge?', 'Wait', false, { say: 'maybe Monday' }), /not the user's own answer\.\)\nWritten on the card but not sent\. The user's own words: maybe Monday$/);
  // Words about the option marked must not read as words about the one it settled with.
  assert.match(deadlineNote('Merge?', 'Wait', false, { pick: 'Merge now', say: 'only the header' }), /\nWritten on the card but not sent\. Option marked: Merge now\. The user's own words: only the header$/);
  assert.match(deadlineNote('Merge?', 'Wait', false, { pick: 'Merge now' }), /not sent\. Option marked: Merge now\.$/);
});

test('opinion: a bare yes with words is worth remembering', () => {
  const d = { source: 'dispatcher', title: 'Merge?', answer: 'Yes', options: [{ label: 'Yes' }, { label: 'No' }], say: 'only on weekdays' } as Decision;
  assert.equal(worthRemembering(d), true);
});

test('opinion: no words, no line', () => {
  assert.equal(ownWords('  '), '');
  assert.equal(ownWords(undefined), '');
});
