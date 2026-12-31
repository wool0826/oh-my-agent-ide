import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  entryBody, entryShown, fileEntries, findEntry, findEntryIn, forgotReply, keepAdded, nearEntry, quotedFrom, sameEntry, savedReply, swapEntry,
  withdrawal, withdrawnLines, type Entry,
} from '../src/shared/memoryEdit';

const FILE = [
  '# Preferences and principles',
  '',
  'Preferences the user has stated.',
  '- Write reports in Korean. _(2026-11-20)_',
  '- Workers keep each change minimal and touch only the files the task names. _(2026-11-24)_',
  '- Merge a PR only after every CI check is green. _(2026-11-25, source: decision:ab12)_',
  '- UI mock-ups must be built on the actual UI,',
  '  reusing its markup and CSS. _(2026-12-11)_',
  '',
].join('\n');

/** The one entry a quote names. */
const found = (text: string, quote: string) => { const e = findEntry(text, quote); assert.ok(typeof e !== 'string', quote); return e as Entry; };

test('memoryEdit: entries are the bullet lines with their indented lines, title and intro left out', () => {
  const es = fileEntries(FILE);
  assert.equal(es.length, 4);
  assert.deepEqual([es[3].start, es[3].end], [6, 8]);
  assert.match(es[3].text, /reusing its markup/);
});

test('memoryEdit: a quote is read without bullet, date, source or the file:line recall puts in front', () => {
  assert.equal(entryBody('- Write reports in Korean. _(2026-11-20, source: T-1)_'), 'write reports in korean.');
  assert.equal(entryBody('[ide] preferences.md:4 - Write reports in Korean. _(2026-11-20)_'), 'write reports in korean.');
  assert.equal(entryShown('- UI mock-ups on the real UI,\n  reusing its CSS. _(2026-12-11)_'), 'UI mock-ups on the real UI, reusing its CSS.');
});

test('memoryEdit: the entry a quote names is found word for word, or by most of its words', () => {
  const exact = findEntry(FILE, 'Merge a PR only after every CI check is green.');
  assert.ok(typeof exact !== 'string' && exact.start === 5);
  const words = findEntry(FILE, 'workers keep changes minimal, touching only files the task names');
  assert.ok(typeof words !== 'string' && words.start === 4);
});

test('memoryEdit: a quote that fits no entry, is too short, or fits several finds none', () => {
  assert.equal(findEntry(FILE, 'Deploy on Fridays'), 'none');
  assert.equal(findEntry(FILE, 'PR'), 'none');
  assert.equal(findEntry('- Run the e2e tests on Windows. _(2026-12-01)_\n- Run the e2e tests on macOS. _(2026-12-01)_\n', 'Run the e2e tests'), 'many');
});

test('memoryEdit: forget takes the whole entry out, indented lines too, and keeps the rest as it was', () => {
  const e = found(FILE, 'UI mock-ups must be built on the actual UI');
  const text = swapEntry(FILE, e, null);
  assert.doesNotMatch(text, /mock-ups|reusing/);
  assert.match(text, /Merge a PR only after every CI check is green/);
  assert.match(e.text, /^- UI mock-ups/);
});

test('memoryEdit: replaces puts the new entry where the old one was, and keeps CRLF line ends', () => {
  const crlf = FILE.replace(/\n/g, '\r\n');
  const text = swapEntry(crlf, found(crlf, 'Workers keep each change minimal'), '- Workers may refactor nearby code when it helps. _(2026-12-16)_');
  const lines = text.split('\r\n');
  assert.equal(lines[4], '- Workers may refactor nearby code when it helps. _(2026-12-16)_');
  assert.ok(!text.replace(/\r\n/g, '').includes('\n'));
});

test('memoryEdit: a save that says what an entry says is a repeat; a related one is only near', () => {
  assert.match(sameEntry(FILE, 'Write the reports in Korean') ?? '', /Korean/);
  assert.equal(sameEntry(FILE, 'Write commit messages in English'), null);
  // A bot's records differ in numbers the word check leaves out: only the same text repeats there.
  const runs = '- Released 0.7.0 on 2026-12-01. _(2026-12-01)_\n';
  assert.notEqual(sameEntry(runs, 'Released 0.8.0 on 2026-12-08.'), null);
  assert.equal(sameEntry(runs, 'Released 0.8.0 on 2026-12-08.', true), null);
  assert.notEqual(sameEntry(runs, 'Released 0.7.0 on 2026-12-01.', true), null);
  assert.match(nearEntry(FILE, 'Merge a PR once its CI checks are green and the review is done') ?? '', /Merge a PR/);
  // A repeat is not "near": the card would then offer to replace an entry with itself.
  assert.equal(nearEntry(FILE, 'Write reports in Korean.'), null);
});

test('memoryEdit: an older entry a later withdrawal names is marked, the withdrawal itself is not', () => {
  const text = `${FILE}- REVOKED: Workers keep each change minimal no longer applies. _(2026-12-02)_\n`;
  assert.equal(withdrawal('- REVOKED: the rule is withdrawn'), true);
  assert.equal(withdrawal('- 최소 변경 규칙은 철회한다'), true);
  assert.equal(withdrawal('- Write reports in Korean.'), false);
  const gone = withdrawnLines(text);
  assert.deepEqual([...gone], [5]);
});

test('memoryEdit: the tool replies say what happened and fail when nothing changed', () => {
  assert.deepEqual(savedReply({ file: 'preferences.md' }), { ok: true, text: 'Saved to preferences.md.' });
  assert.equal(savedReply({ file: 'preferences.md', kept: '- a' }).ok, true);
  assert.match(savedReply({ file: 'preferences.md', kept: '- a' }).text, /nothing was added/);
  assert.equal(savedReply({ file: 'preferences.md', miss: 'many' }).ok, false);
  assert.equal(forgotReply({ file: 'repos/x.md', miss: 'none' }).ok, false);
  assert.match(forgotReply({ file: 'repos/x.md', removed: '- a' }).text, /Taken out of repos\/x\.md/);
});

test('memoryEdit: a refused save says why and what to do (T-0670)', () => {
  const full = savedReply({ file: 'preferences.md', refused: 'full' });
  assert.equal(full.ok, false);
  assert.match(full.text, /preferences\.md is full/);
  assert.match(savedReply({ file: 'preferences.md', refused: 'about', topics: ['ui'] }).text, /ui.*about/);
  assert.match(savedReply({ file: 'repos/a.md', replaced: '- a', from: 'repos/a/ui.md' }).text, /in place of the one in repos\/a\/ui\.md/);
});

test('memoryEdit: of two entries with the same words in one file a quote names the first, so a repeat can go (T-0877)', () => {
  const twice = '- Write reports in Korean. _(2026-12-01)_\n- Use pnpm here. _(2026-12-02)_\n- Write reports in Korean. _(2026-12-20)_\n';
  const e = findEntry(twice, 'Write reports in Korean.');
  assert.equal(typeof e !== 'string' && e.start, 0);
});

test('memoryEdit: a quote is looked up over several files, and one that fits two of them names none (T-0670)', () => {
  const ui = '# ui\n\n- Icons are SF style, never emoji. _(2026-12-01)_\n';
  const r = findEntryIn([FILE, ui], 'Icons are SF style, never emoji.');
  assert.ok(typeof r !== 'string' && r.at === 1);
  assert.equal(findEntryIn([FILE, FILE], 'Write reports in Korean.'), 'many');
  assert.equal(findEntryIn([FILE, ui], 'Deploy on Fridays'), 'none');
  assert.deepEqual(quotedFrom('[ide] preferences/ui.md:4 - Icons'), { file: 'preferences/ui.md', text: '- Icons' });
  assert.deepEqual(quotedFrom('- repos/app.md: Use pnpm'), { file: 'repos/app.md', text: 'Use pnpm' });
  assert.equal(quotedFrom('Use pnpm'), null);
  assert.equal(sameEntry('- README.md: write it in Korean _(2026-12-01)_\n', 'CHANGELOG.md: write it in Korean', true), null, 'an entry can begin with a file name');
});

const BASE = '# Preferences\n\n- Old rule _(2026-12-01)_\n- Second rule _(2026-12-02)_\n';
const NEW = '- Always write release notes in Korean _(2026-12-25)_\n';

test('memoryEdit: a save keeps an entry that came into the file during the edit, behind the entry it follows', () => {
  assert.equal(keepAdded(BASE, BASE + NEW, `${BASE}- My own line\n`), `${BASE}${NEW}- My own line\n`);
  // Also when the entry it follows was edited or taken out, and when the edit has no line end.
  assert.equal(keepAdded(BASE, BASE + NEW, '# Preferences\n\n- Old rule, changed'), `# Preferences\n\n${NEW}- Old rule, changed\n`);
  assert.equal(keepAdded('# Preferences\n', `# Preferences\n${NEW}`, '# Preferences\n\n'), `# Preferences\n\n${NEW}`);
  assert.equal(keepAdded('', NEW, '- Mine\n'), `- Mine\n${NEW}`);
  // An entry of several lines comes whole.
  const two = '- UI mock-ups are built on the actual UI,\n  reusing its CSS.\n';
  assert.equal(keepAdded(BASE, BASE + two, BASE.replace('Old', 'Older')), BASE.replace('Old', 'Older') + two);
});

test('memoryEdit: a save writes the editor as it is when the file did not change, and the file when the editor did not', () => {
  assert.equal(keepAdded(BASE, BASE, 'anything'), 'anything');
  assert.equal(keepAdded(BASE, BASE.replace(/\n/g, '\r\n'), '- Mine'), '- Mine');
  assert.equal(keepAdded(BASE, BASE + NEW, BASE), BASE + NEW);
  // An emptied file is filled again.
  assert.equal(keepAdded(BASE, '', `${BASE}- Mine\n`), `${BASE}- Mine\n`);
});

test('memoryEdit: a save does not bring back an entry taken out of the file meanwhile, nor write one twice', () => {
  const now = `# Preferences\n\n- Second rule _(2026-12-02)_\n${NEW}`;
  assert.equal(keepAdded(BASE, now, `${BASE}- Mine\n`), `# Preferences\n\n- Second rule _(2026-12-02)_\n${NEW}- Mine\n`);
  // Changed in the editor: the user's words stay.
  assert.match(keepAdded(BASE, now, BASE.replace('Old rule', 'Older rule')), /Older rule/);
  assert.equal(keepAdded(BASE, BASE + NEW, BASE + NEW), BASE + NEW);
  assert.equal(keepAdded(BASE, BASE + NEW, `${BASE}- Mine\n${NEW}`), `${BASE}- Mine\n${NEW}`);
});
