// The "[Memory updated]" note a running Dispatcher session gets instead of a new session (T-0393, T-0670).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MEMORY_NOTES_MAX, absorb, memoryNote, toldOf } from '../src/shared/memoryNews';
import type { MemText } from '../src/shared/memoryTopics';

const file = (rel: string, about: string | null, ...entries: string[]): MemText => ({ rel, text: `# ${rel}\n${about ? `> ${about}\n` : ''}\n${entries.map((e) => `- ${e}\n`).join('')}` });
const none = () => { throw new Error('the whole digest is not needed'); };

test('memoryNews: nothing changed, nothing to say', () => {
  const t = toldOf([file('preferences.md', null, 'a')]);
  assert.equal(memoryNote(t, t, [], none), '');
});

test('memoryNews: a core entry that came or went is told, and a new topic file with its index line', () => {
  const was = toldOf([file('preferences.md', null, 'Old rule', 'Kept rule')]);
  const now = toldOf([file('preferences.md', null, 'Kept rule', 'New rule'), file('preferences/ui.md', 'Screens.', 'x')]);
  assert.equal(memoryNote(was, now, [], none), '[Memory updated]\n- Taken out of preferences.md: Old rule\n- preferences.md: New rule\n- Index: preferences/ui.md: Screens.');
});

test('memoryNews: a topic file that changed is named; an entry a card saved is told itself', () => {
  const was = toldOf([file('preferences/ui.md', 'Screens.', 'x')]);
  const now = toldOf([file('preferences/ui.md', 'Screens.', 'x', 'y')]);
  assert.equal(memoryNote(was, now, [], none), '[Memory updated]\n- Changed: preferences/ui.md');
  assert.equal(memoryNote(was, now, ['preferences/ui.md: y'], none), '[Memory updated]\n- preferences/ui.md: y');
  const replaced = toldOf([file('preferences/ui.md', 'Screens.', 'y')]);
  assert.equal(memoryNote(was, replaced, ['preferences/ui.md: y'], none), '[Memory updated]\n- preferences/ui.md: y\n- Changed: preferences/ui.md');
});

test('memoryNews: a file that is gone and one described anew', () => {
  const was = toldOf([file('preferences/ui.md', 'Screens.', 'x'), file('notes.md', 'Notes.', 'n')]);
  const now = toldOf([file('notes.md', 'Other notes.', 'n')]);
  assert.equal(memoryNote(was, now, [], none), '[Memory updated]\n- No longer in the index: preferences/ui.md\n- Index: notes.md: Other notes.');
});

test('memoryNews: an entry that only went to a topic file is told as moved, not as taken out', () => {
  const was = toldOf([file('preferences.md', null, 'Icons only', 'Old rule')]);
  const now = toldOf([file('preferences.md', null), file('preferences/ui.md', 'Screens.', 'Icons only')]);
  assert.equal(memoryNote(was, now, [], none), '[Memory updated]\n- Moved from preferences.md to preferences/ui.md: Icons only\n- Taken out of preferences.md: Old rule\n- Index: preferences/ui.md: Screens.');
});

test('memoryNews: files whose index lines are folded into one are not told as gone', () => {
  const some = (n: number) => Array.from({ length: n }, (_, r) => ['code', 'tests', 'ui'].map((t) => file(`repos/repo-${r}/${t}.md`, 'What it holds and when to read it. '.repeat(4), 'x'))).flat();
  const was = toldOf(some(3)), now = toldOf(some(12));
  assert.ok(now.index.some((l) => l.includes('code, tests, ui (.md)')));
  assert.doesNotMatch(memoryNote(was, now, [], none), /No longer/);
  assert.doesNotMatch(memoryNote(now, was, [], () => ''), /repos\/repo-[012]\/\w+\.md\n- No longer|No longer in the index: repos\/repo-[012]\//);
});

test('memoryNews: a change too large to list sends the digest once', () => {
  const now = toldOf([file('preferences.md', null, ...Array.from({ length: MEMORY_NOTES_MAX + 1 }, (_, i) => `rule ${i}`))]);
  assert.match(memoryNote(toldOf([]), now, ['preferences/ui.md: y'], () => 'THE DIGEST'), /^\[Memory updated\]\n- preferences\/ui\.md: y\n.*in place of.*\nTHE DIGEST$/);
});

test("memoryNews: the session's own change is not told again, a change of someone else's before it still is", () => {
  const told = toldOf([file('preferences.md', null, 'a', 'b')]);
  // By hand: "hand" came. Then the session took out "a" and saved "own", in a new topic file too.
  const before = toldOf([file('preferences.md', null, 'a', 'b', 'hand')]);
  const after = toldOf([file('preferences.md', null, 'b', 'hand', 'own'), file('preferences/ui.md', 'Screens.', 'x')]);
  assert.equal(memoryNote(absorb(told, before, after), after, [], none), '[Memory updated]\n- preferences.md: hand\n- Index: preferences/ui.md: Screens.');
  const more = toldOf([file('preferences.md', null, 'b', 'hand', 'own'), file('preferences/ui.md', 'Screens.', 'x', 'own too')]);
  assert.equal(memoryNote(absorb(after, after, more), more, [], none), '');
});
