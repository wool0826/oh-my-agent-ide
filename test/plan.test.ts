import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planDoc, planFallback, planItems, planSize, planSteps, planSummary } from '../src/shared/plan';

test('planSummary: the three lines at the top of the plan', () => {
  assert.deepEqual(planSummary('WHAT: Add a toggle.\nHOW: Edit `app.ts`.\nOUTPUT: A PR with the toggle.\n\n## Details\nMore.'), {
    what: 'Add a toggle.', how: 'Edit `app.ts`.', output: 'A PR with the toggle.',
  });
});

test('planSummary: a heading first, bold labels, list markers, any case and CRLF', () => {
  const plan = '# Plan: dark mode\r\n\r\n- **WHAT:** Add a dark theme.\r\n* **How**: Swap the CSS variables.\r\n1. output: **A themed app.**\r\n\r\n## Steps\r\n1. Do it.';
  assert.deepEqual(planSummary(plan), { what: 'Add a dark theme.', how: 'Swap the CSS variables.', output: 'A themed app.' });
  assert.deepEqual(planSummary('## WHAT: A\n> HOW: B\n__OUTPUT:__ C'), { what: 'A', how: 'B', output: 'C' });
});

test('planSummary: Korean labels and full-width colons', () => {
  assert.deepEqual(planSummary('무엇을: 토글을 추가한다.\n어떻게： 설정에 항목을 둔다.\n결과: 토글이 있는 PR.'), {
    what: '토글을 추가한다.', how: '설정에 항목을 둔다.', output: '토글이 있는 PR.',
  });
  assert.equal(planSummary('무엇: 가\n어떻게: 나\n결과물: 다')?.output, '다');
});

test('planSummary: the sentence may sit on the line below its label', () => {
  assert.deepEqual(planSummary('**WHAT:**\nAdd it.\n**HOW:**\nLike so.\n**OUTPUT:**\nA PR.'), { what: 'Add it.', how: 'Like so.', output: 'A PR.' });
});

test('planSummary: null unless all three are there near the top, outside code blocks', () => {
  assert.equal(planSummary(''), null);
  assert.equal(planSummary('# Plan\nWHAT: Add it.\nHOW: Like so.'), null);
  assert.equal(planSummary('WHAT: a\nHOW: b\n```\nOUTPUT: c\n```'), null);
  // Not a label: "Whatever:", "Output files:", and RESULT (the final-report line).
  assert.equal(planSummary('Whatever: a\nHOW: b\nOUTPUT: c'), null);
  assert.equal(planSummary('WHAT: a\nHOW: b\nOutput files: c'), null);
  assert.equal(planSummary('WHAT: a\nHOW: b\nRESULT: c'), null);
  const deep = ['# Plan', ...Array.from({ length: 25 }, (_, i) => `Line ${i}.`), 'WHAT: a', 'HOW: b', 'OUTPUT: c'].join('\n');
  assert.equal(planSummary(deep), null);
  // An empty value with no sentence below it does not count.
  assert.equal(planSummary('WHAT:\nHOW: b\nOUTPUT: c'), null);
});

test('planSummary: the first of each label wins, and long lines are clipped', () => {
  const s = planSummary(`WHAT: first\nWHAT: second\nHOW: ${'x'.repeat(400)}\nOUTPUT: c`)!;
  assert.equal(s.what, 'first');
  assert.equal(s.how.length, 240);
  assert.ok(s.how.endsWith('…'));
});

test('planFallback: title heading, then the first sentence under approach and result headings', () => {
  const plan = '# Plan: Add dark mode\n\n## Context\nThe app is dark only.\n\n## Approach\n1. Add a **theme** setting. Then swap variables.\n\n## Verification\n- Run [the tests](https://x). Check both.';
  assert.deepEqual(planFallback(plan), { what: 'Add dark mode', how: 'Add a theme setting.', output: 'Run the tests.', auto: true });
});

test('planFallback: Korean headings', () => {
  const plan = '# 계획: 다크 모드\n\n## 구현 방법\n설정을 추가합니다. 그다음 변수를 바꿉니다.\n\n## 결과\n두 테마가 있는 PR입니다.';
  assert.deepEqual(planFallback(plan), { what: '다크 모드', how: '설정을 추가합니다.', output: '두 테마가 있는 PR입니다.', auto: true });
});

test('planFallback: no headings takes the first sentences in order; nothing to take is null', () => {
  assert.deepEqual(planFallback('I will add it.\nBy editing app.ts.\nYou get a PR.'), { what: 'I will add it.', how: 'By editing app.ts.', output: 'You get a PR.', auto: true });
  assert.deepEqual(planFallback('Just one line'), { what: 'Just one line', how: '', output: '', auto: true });
  assert.equal(planFallback(''), null);
  assert.equal(planFallback('```\ncode only\n```'), null);
});

test('planFallback: keeps the lines the Worker did write, and skips a title that only says "Plan"', () => {
  assert.deepEqual(planFallback('# Plan\n\nWHAT: Add dark mode.\n\n## Approach\nSwap the variables.\n\n## Notes\nNothing else.'), {
    what: 'Add dark mode.', how: 'Swap the variables.', output: 'Nothing else.', auto: true,
  });
  assert.equal(planFallback('# Implementation plan\n\nAdd the toggle. Then test.\n\n## Steps\nEdit it.')!.what, 'Add the toggle.');
  assert.equal(planFallback('# 계획\n\n토글을 추가합니다.')!.what, '토글을 추가합니다.');
  assert.equal(planFallback('# Plan for dark mode\n\nText.')!.what, 'Plan for dark mode');
});

test('planFallback: one section that is both approach and result is not used twice', () => {
  const s = planFallback('# Change and test\n\n## Implementation and tests\nEdit the file.\nRun the tests.')!;
  assert.equal(s.how, 'Edit the file.');
  assert.equal(s.output, 'Run the tests.');
});

test('planSummary: an optional RISK line is kept with the three', () => {
  assert.deepEqual(planSummary('WHAT: One column\nHOW: Drop the split\nRISK: Visual baselines change\nOUTPUT: A merged PR'), {
    what: 'One column', how: 'Drop the split', output: 'A merged PR', risk: 'Visual baselines change',
  });
  assert.equal(planSummary('WHAT: A\nRISK: R\nOUTPUT: C'), null);
});

test('planSteps: the ordered list under a steps heading, with "Name: note" and bold names', () => {
  const plan = '# Plan: dark mode\nWHAT: A\nHOW: B\nOUTPUT: C\n\n## Context\n1. Old flaw\n2. Other flaw\n\n## Steps\n1. **Tokens** — add dark values\n2. Toggle: in Settings\n   1. nested, not a step\n3. Tests\n\n## Notes\n1. later';
  assert.deepEqual(planSteps(plan), [
    { title: 'Tokens', note: 'add dark values' },
    { title: 'Toggle', note: 'in Settings' },
    { title: 'Tests', note: '' },
  ]);
});

test('planSteps: sub-headings under a steps heading, with the line below as the note', () => {
  const plan = '## Implementation\n### 1. Parser\nRead the plan.\n### 2. Card\n- Draw it.\n## Risks\nNone.';
  assert.deepEqual(planSteps(plan), [{ title: 'Parser', note: 'Read the plan.' }, { title: 'Card', note: 'Draw it.' }]);
});

test('planSteps: bold-led lines under a steps heading, skipping WHAT/HOW labels', () => {
  const plan = '## PRs (each: tests, shots)\n**PR1 · Recording UI**\n- What: the mic button.\n**PR2 · Engine**\n- What: whisper.\n\n## Size\n1. a\n2. b';
  assert.deepEqual(planSteps(plan), [{ title: 'PR1 · Recording UI', note: 'What: the mic button.' }, { title: 'PR2 · Engine', note: 'What: whisper.' }]);
});

test('planSteps: with no steps heading, the first ordered list; a steps heading with none blocks other lists', () => {
  assert.deepEqual(planSteps('Intro.\n1. One\n2. Two\n## Later\n1. x\n2. y').map((s) => s.title), ['One', 'Two']);
  assert.deepEqual(planSteps('## Context\n1. Flaw\n2. Flaw\n## Approach\nJust do it.'), []);
});

test('planSteps: a title heading under the summary lines is not taken for the steps heading', () => {
  const plan = 'WHAT: A\nHOW: B\nOUTPUT: C\n\n# T-0146: bind waiting tasks\n## Context\nWhy.\n## Rule\n- one\n## Tests\n1. Unit\n2. E2e';
  assert.deepEqual(planSteps(plan).map((s) => s.title), ['Unit', 'E2e']);
});

test('planSteps: the declared task steps when the plan lists none, and none with neither', () => {
  assert.deepEqual(planSteps('Just a sentence.', ['Read code', '**Write** it']), [{ title: 'Read code', note: '' }, { title: 'Write it', note: '' }]);
  assert.deepEqual(planSteps('', []), []);
  assert.deepEqual(planSteps('```\n1. code\n2. code\n```'), []);
});

const DOC = [
  'WHAT: Bind waiting tasks late', 'HOW: Unbound queue', 'OUTPUT: A PR', '',
  '## Steps',
  '### 1. Rule: `bindNow`',
  '- Files: `src/shared/routing.ts`',
  '- Change: a pure rule',
  '- Why: idle Workers reserved',
  '- Test: routing.test.ts',
  '- Size: +80',
  '### 2. Bind at start',
  '- **Files:** workers/queue.ts, workers/cancel.ts (new), src/shared/routing.ts',
  '- **Change:** `assign` → `enqueue` + `bind`;',
  '  binds in `fillSlots`',
  '- Size: +180 −60',
  '## Verification',
  '- `npm test`',
  '- e2e',
  '  - nested, not an item',
  '## Out of scope',
  'None.',
  '## Open questions',
  '1. Show the W-xx on an unbound row?',
  '## Details',
  'Anything else.',
].join('\n');

test('planDoc: steps with their fields, the lists under them, files once each and the size added up', () => {
  assert.deepEqual(planDoc(DOC), {
    steps: [
      { title: 'Rule: `bindNow`', files: ['src/shared/routing.ts'], change: 'a pure rule', why: 'idle Workers reserved', test: 'routing.test.ts', size: { add: 80, del: 0 } },
      { title: 'Bind at start', files: ['workers/queue.ts', 'workers/cancel.ts', 'src/shared/routing.ts'], change: '`assign` → `enqueue` + `bind`; binds in `fillSlots`', why: '', test: '', size: { add: 180, del: 60 } },
    ],
    verify: ['`npm test`', 'e2e'],
    outOfScope: [],
    questions: ['Show the W-xx on an unbound row?'],
    files: ['src/shared/routing.ts', 'workers/queue.ts', 'workers/cancel.ts'],
    size: { add: 260, del: 60 },
  });
});

test('planDoc: Korean labels, "Step N:" titles, CRLF, and no size when no step gives one', () => {
  const doc = planDoc('## 단계\r\n### Step 1: 파서\r\n- 파일: a.ts\r\n- 변경: 읽기\r\n### 2) 카드\r\n- 이유: 보기\r\n## 검증\r\n- 테스트\r\n## 질문\r\n- 없음');
  assert.deepEqual(doc?.steps.map((s) => [s.title, s.files, s.change, s.why]), [['파서', ['a.ts'], '읽기', ''], ['카드', [], '', '보기']]);
  assert.deepEqual(doc?.verify, ['테스트']);
  assert.deepEqual(doc?.questions, []);
  assert.equal(doc?.size, null);
});

test('planDoc: null without a steps section, or when no step has a field (the older forms)', () => {
  assert.equal(planDoc('WHAT: a\nHOW: b\nOUTPUT: c\n\n## Steps\n1. Edit it.'), null);
  assert.equal(planDoc('## Steps\n### 1. Parser\nRead the plan.\n### 2. Card\n- Draw it.'), null);
  assert.equal(planDoc('## Approach\n### 1. a\n- Files: a.ts'), null);
  assert.equal(planDoc('```\n## Steps\n### 1. a\n- Files: a.ts\n```'), null);
  assert.equal(planDoc(''), null);
});

test('planSize: added and removed lines in the usual spellings', () => {
  assert.deepEqual(planSize('+120 -30'), { add: 120, del: 30 });
  assert.deepEqual(planSize('+1,200 / −30 lines'), { add: 1200, del: 30 });
  assert.deepEqual(planSize('~80'), { add: 80, del: 0 });
  assert.deepEqual(planSize('-15'), { add: 0, del: 15 });
  assert.equal(planSize('small'), null);
});

test('planSize: a range without a "+" is not read as removed lines', () => {
  assert.deepEqual(planSize('3-5 files, ~40 lines'), { add: 3, del: 0 });
  assert.deepEqual(planSize('10–20'), { add: 10, del: 0 });
  assert.deepEqual(planSize('+40 -10'), { add: 40, del: 10 });
});

test('planDoc: files listed one per line below their label, and numbered or qualified section headings', () => {
  const doc = planDoc('## 2. Steps\n### 1. Parser\n- **Files:**\n  - `src/a.ts` (new)\n  - src/b.ts\n- **Change:** read it\n## 3. Open questions (if any)\n- Keep the old card?');
  assert.deepEqual(doc?.steps[0].files, ['src/a.ts', 'src/b.ts']);
  assert.equal(doc?.steps[0].change, 'read it');
  assert.deepEqual(doc?.questions, ['Keep the old card?']);
});

test('planItems: splits a RISK or OUTPUT line, never inside brackets, code or a number', () => {
  assert.deepEqual(planItems('mic by send, live text; marked fixes · Voice settings'), ['mic by send', 'live text', 'marked fixes · Voice settings']);
  // A RISK line splits at ";" only: "·" joins words and a risk's commas are inside one clause.
  assert.deepEqual(planItems('실제 마이크·macOS 확인 불가; 첫 사용 때 0.6 GB, 느림', false), ['실제 마이크·macOS 확인 불가', '첫 사용 때 0.6 GB, 느림']);
  assert.deepEqual(planItems('a PR (tests, shots), `a,b` and 1,000 rows'), ['a PR (tests, shots)', '`a,b` and 1,000 rows']);
  assert.deepEqual(planItems('마이크 버튼，설정、교정'), ['마이크 버튼', '설정', '교정']);
  assert.deepEqual(planItems(undefined), []);
  assert.deepEqual(planItems(' ; '), []);
  // "RISK: none" is no risk, not one risk called "none" (T-0547).
  for (const none of ['none', 'None.', '없음', '-', 'n/a', 'No risks']) assert.deepEqual(planItems(none, false), [], none);
  assert.deepEqual(planItems('none; data loss on retry', false), ['data loss on retry']);
});
