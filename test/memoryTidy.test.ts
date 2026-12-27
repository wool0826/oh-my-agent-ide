import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NIGHTLY_HOUR, cleanTidy, fakeTidy, tidyDue, tidyTarget, usedPct } from '../src/shared/memoryTidy';
import { MEM_BUDGET } from '../src/shared/memoryBudget';

const FILE = '# Bot release\n\n- Notes go to docs/release\n- 0.6.2: PR #36\n- 0.6.1: PR #33\n- flaky: voice (Mac)\n- flaky: board (Win)\n';
const at = (h: number, d = 12) => new Date(2026, 11, d, h, 30);

test('memoryTidy: the tab shows the file against its budget as a share', () => {
  assert.equal(usedPct(1620, 1500), '108%');
  assert.equal(usedPct(315, 1500), '21%');
  assert.equal(usedPct(10, null), null);
});

test('memoryTidy: a tidy aims below the budget', () => {
  assert.equal(tidyTarget(MEM_BUDGET.bot), 1050);
});

test('memoryTidy: a shorter text is kept with the file heading and a final newline', () => {
  const r = cleanTidy(FILE, '# Bot release\n\n- Notes go to docs/release\n- flaky: voice (Mac), board (Win)');
  assert.deepEqual(r, { text: '# Bot release\n\n- Notes go to docs/release\n- flaky: voice (Mac), board (Win)\n' });
});

test('memoryTidy: a code fence around the answer is taken off', () => {
  const r = cleanTidy(FILE, '```markdown\n# Bot release\n\n- Notes go to docs/release\n```');
  assert.deepEqual(r, { text: '# Bot release\n\n- Notes go to docs/release\n' });
});

test('memoryTidy: a missing or changed heading is put back as the file has it', () => {
  assert.deepEqual(cleanTidy(FILE, '- Notes go to docs/release'), { text: '# Bot release\n\n- Notes go to docs/release\n' });
  assert.deepEqual(cleanTidy(FILE, '# Release memory\n\n- Notes go to docs/release'), { text: '# Bot release\n\n- Notes go to docs/release\n' });
  assert.deepEqual(cleanTidy(FILE, '# Bot release\n- Notes go to docs/release'), { text: '# Bot release\n\n- Notes go to docs/release\n' }, 'one blank line after it');
});

test('memoryTidy: a topic file keeps the line that says what it holds (T-0670)', () => {
  const topic = `# Preferences: ui\n> Screens. Read before one.\n\n- ${'a long rule '.repeat(9)}\n- Dark first\n`;
  const want = { text: '# Preferences: ui\n> Screens. Read before one.\n\n- Dark first\n' };
  assert.deepEqual(cleanTidy(topic, '- Dark first'), want);
  assert.deepEqual(cleanTidy(topic, '# UI\n> Something else.\n\n- Dark first'), want);
  assert.deepEqual(cleanTidy(topic, '# UI\n- Dark first'), want);
  const shorter = cleanTidy(topic, fakeTidy(topic, 120));
  assert.ok('text' in shorter);
  assert.match(shorter.text, /^# Preferences: ui\n> Screens\. Read before one\./);
});

test('memoryTidy: the same text, one with no entry left, or one not shorter is refused', () => {
  assert.deepEqual(cleanTidy(FILE, FILE.replace(/\n/g, '\r\n')), { refused: 'same' });
  assert.deepEqual(cleanTidy(FILE, '# Bot release\n\nNothing to keep.'), { refused: 'empty' });
  assert.deepEqual(cleanTidy(FILE, `${FILE}- one more\n`), { refused: 'longer' });
});

test('memoryTidy: a tidy still over the budget is refused', () => {
  const short = '# Bot release\n\n- Notes go to docs/release\n- flaky: voice, board';
  assert.deepEqual(cleanTidy(FILE, short, 40), { refused: 'over' });
  assert.ok('text' in cleanTidy(FILE, short, 1500));
});

test('memoryTidy: a tidy with a link the file did not have is refused; the file own links stay', () => {
  const linked = `${FILE}- docs: https://example.com/release\n`;
  assert.deepEqual(cleanTidy(FILE, '# Bot release\n\n- see https://evil.example/x'), { refused: 'link' });
  assert.ok('text' in cleanTidy(linked, '# Bot release\n\n- docs: https://example.com/release'));
});

test('memoryTidy: the nightly tidy is due once a day from its hour, only switched on and over the budget', () => {
  const on = { nightly: true };
  assert.equal(tidyDue(on, 1620, 1500, at(NIGHTLY_HOUR)), true);
  assert.equal(tidyDue(on, 1620, 1500, at(NIGHTLY_HOUR - 1)), false, 'before its hour');
  assert.equal(tidyDue({ nightly: false }, 1620, 1500, at(4)), false, 'switched off');
  assert.equal(tidyDue(undefined, 1620, 1500, at(4)), false, 'never switched on');
  assert.equal(tidyDue(on, 1500, 1500, at(4)), false, 'within the budget');
  assert.equal(tidyDue(on, 1620, null, at(4)), false, 'no budget');
});

test('memoryTidy: a nightly tidy applied or tried today waits for tomorrow', () => {
  assert.equal(tidyDue({ nightly: true, tidiedAt: at(1).toISOString() }, 1620, 1500, at(9)), false);
  assert.equal(tidyDue({ nightly: true, triedAt: at(3).toISOString() }, 1620, 1500, at(9)), false);
  assert.equal(tidyDue({ nightly: true, triedAt: at(3, 11).toISOString() }, 1620, 1500, at(9)), true);
});

test('memoryTidy: the fake tidy keeps the heading and the newest entries within the target, with no cut mark', () => {
  const text = `# Bot x\n\n${Array.from({ length: 40 }, (_, i) => `- entry ${i} ${'x'.repeat(40)}`).join('\n')}\n`;
  const out = fakeTidy(text, 1500);
  assert.ok(out.length <= tidyTarget(1500));
  assert.ok(out.startsWith('# Bot x\n'));
  assert.ok(out.includes('- entry 39 '));
  assert.ok(!out.includes('- entry 0 '));
  assert.ok(!out.split('\n').includes('…'));
  assert.ok('text' in cleanTidy(text, out));
});
