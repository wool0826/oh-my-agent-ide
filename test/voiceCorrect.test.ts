import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acceptFix, correctPrompt, offsetMarks, revertAll, revertMark, shiftMarks, worthCorrecting } from '../src/shared/voiceCorrect';

const TERMS = ['oh-my-agent-ide', 'chat.ts', 'planPaste', 'T-0202'];
const HEARD = '오마이 에이전트 IDE 저장소 챗.ts에서 플랜 페이스트가 줄바꿈을 잃어. 고치고 PR 올려 줘';
const FIXED = 'oh-my-agent-ide 저장소 chat.ts에서 planPaste가 줄바꿈을 잃어. 고치고 PR 올려 줘';

test('voice correct: names are fixed in place, the particles after them kept out of the mark', () => {
  const f = acceptFix(HEARD, FIXED, TERMS);
  assert.ok(f);
  assert.equal(f.text, FIXED);
  assert.deepEqual(f.marks.map((m) => [f.text.slice(m.start, m.end), m.from]), [
    ['oh-my-agent-ide', '오마이 에이전트 IDE'], ['chat.ts', '챗.ts'], ['planPaste', '플랜 페이스트'],
  ]);
});

test('voice correct: a change that is not a name, or drops or adds words, is left as heard', () => {
  const f = acceptFix('챗.ts 고쳐 줘 음', 'chat.ts 고쳐주세요', TERMS);
  assert.ok(f);
  assert.equal(f.text, 'chat.ts 고쳐 줘 음');
  assert.equal(acceptFix('PR 올려 줘', 'PR 올려 줘.', TERMS), null);
  assert.equal(acceptFix('PR 올려 줘', 'PR 올려 줘', TERMS), null);
  assert.equal(acceptFix('PR 올려 줘', '', TERMS), null);
});

test('voice correct: a rewritten text is dropped whole, even with code in it', () => {
  const heard = '챗.ts 파일 줄바꿈 버그를 고쳐 줘 그리고 PR 올려 줘';
  assert.equal(acceptFix(heard, 'Starting work. Investigating the line-break bug in chat.ts before making any changes.', TERMS), null);
});

test('voice correct: a fix to code that is not in the terms holds, a plain word does not', () => {
  assert.equal(acceptFix('인서트 스포큰 함수를 봐 줘', 'insertSpoken 함수를 봐 줘', [])?.text, 'insertSpoken 함수를 봐 줘');
  assert.equal(acceptFix('인서트 함수를 봐 줘', 'insert 함수를 봐 줘', []), null);
});

test('voice correct: an edit keeps the marks it does not touch, moved with the text', () => {
  const m = [{ start: 0, end: 7, from: '챗.ts' }, { start: 10, end: 19, from: '플랜 페이스트' }];
  const v = 'chat.ts 와 planPaste 봐';
  assert.deepEqual(shiftMarks(v, `${v} 줘`, m), m);
  assert.deepEqual(shiftMarks(v, `아 ${v}`, m), offsetMarks(m, 2));
  assert.deepEqual(shiftMarks(v, 'chat.tsx 와 planPaste 봐', m), [{ start: 11, end: 20, from: '플랜 페이스트' }]);
  assert.deepEqual(shiftMarks(v, '', m), []);
});

test('voice correct: deleting right before or after a mark keeps it', () => {
  const m = [{ start: 2, end: 9, from: '챗.ts' }];
  assert.deepEqual(shiftMarks('봐 chat.ts 줘', '봐chat.ts 줘', m), [{ start: 1, end: 8, from: '챗.ts' }]);
  assert.deepEqual(shiftMarks('봐 chat.ts 줘', '봐 chat.ts줘', m), m);
  assert.deepEqual(shiftMarks('봐 chat.ts 줘', '봐 chat.tsx 줘', m), []);
});

test('voice correct: one fixed word or all of them go back to what was heard', () => {
  const f = acceptFix(HEARD, FIXED, TERMS)!;
  const one = revertMark(f.text, f.marks, 1);
  assert.equal(one.value, 'oh-my-agent-ide 저장소 챗.ts에서 planPaste가 줄바꿈을 잃어. 고치고 PR 올려 줘');
  assert.equal(one.marks.length, 2);
  assert.equal(one.value.slice(one.marks[1].start, one.marks[1].end), 'planPaste');
  assert.equal(one.caret, one.value.indexOf('에서'));
  assert.equal(revertAll(f.text, f.marks), HEARD);
});

test('voice correct: a pass is worth it for a few characters, not for a whole speech', () => {
  assert.equal(worthCorrecting(' 네 '), false);
  assert.equal(worthCorrecting('챗.ts 봐'), true);
  assert.equal(worthCorrecting('가'.repeat(4001)), false);
});

test('voice correct: the dictation is wrapped as data after the terms and the recent messages', () => {
  const p = correctPrompt('챗.ts 봐', ['chat.ts'], ['first\nline']);
  assert.match(p, /^Terms: chat\.ts\n/);
  assert.match(p, /- first line\n/);
  assert.match(p, /<dictation>\n챗\.ts 봐\n<\/dictation>$/);
});
