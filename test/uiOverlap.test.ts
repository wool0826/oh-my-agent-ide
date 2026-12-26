import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOP_GROUP, addTold, uiOverlapLine, cssGroups, diffHunks, earlierOf, groupName, newOverlaps, partLabel, partsLine, screenOf, touchedGroups, uiOverlaps, uiParts, workerOverlapNote, dispatcherOverlapNote, mergedOverlapNote } from '../src/shared/uiOverlap';
import type { Task } from '../src/shared/types';

const CSS = [
  ':root { --a: 1px; }', //                         1
  '/* toolbar */', //                                2
  '.toolbar { display: flex; }', //                  3
  '/* Chevrons (I13): one square size; .chev-v points down. */', // 4
  '.chev { width: 1em; }', //                        5
  '@media (max-width: 900px) {', //                  6
  '/* not a group: inside @media */', //             7
  '  .chev { width: 2em; }', //                      8
  '}', //                                            9
  '/* Status glyphs: colored line icons', //         10
  '   a { } inside the comment */', //               11
  '.st { content: "}"; }', //                        12
  '/* The top strip. It runs across */', //          13
  '.strip { }', //                                   14
].join('\n');

test('uiOverlap: a group is named by its comment\'s first words', () => {
  assert.equal(groupName('/* toolbar */'), 'toolbar');
  assert.equal(groupName('/* Chevrons (I13): one square size */'), 'Chevrons');
  assert.equal(groupName('/* Status glyphs: colored line icons'), 'Status glyphs');
  assert.equal(groupName('/* The top strip. It runs across */'), 'The top strip');
  assert.equal(groupName('/* */'), TOP_GROUP);
});

test('uiOverlap: groups start at top-level comments, not inside a rule, an @media block or a comment', () => {
  assert.deepEqual(cssGroups(CSS), [
    { name: 'toolbar', line: 2 }, { name: 'Chevrons', line: 4 }, { name: 'Status glyphs', line: 10 }, { name: 'The top strip', line: 13 },
  ]);
});

test('uiOverlap: a diff gives each file\'s changed lines on both sides', () => {
  const diff = [
    'diff --git a/src/a.css b/src/a.css', '--- a/src/a.css', '+++ b/src/a.css',
    '@@ -3 +3,2 @@', '-x', '+y', '+z', '@@ -8,2 +9,0 @@', '-p', '-q', '@@ -0,0 +14 @@', '+w',
    'diff --git a/old.css b/old.css', '--- a/old.css', '+++ /dev/null', '@@ -1,4 +0,0 @@',
  ].join('\n');
  const h = diffHunks(diff);
  assert.deepEqual(h.get('src/a.css'), { old: [[3, 3], [8, 9]], new: [[3, 4], [14, 14]] });
  assert.deepEqual(h.get('old.css'), { old: [[1, 4]], new: [] });
});

test('uiOverlap: changed lines fall in the groups they are in, and a range across a group comment in both', () => {
  assert.deepEqual(touchedGroups(CSS, [[3, 3]]), ['toolbar']);
  // A change inside @media belongs to the group the block is in.
  assert.deepEqual(touchedGroups(CSS, [[8, 8]]), ['Chevrons']);
  assert.deepEqual(touchedGroups(CSS, [[1, 1]]), [TOP_GROUP]);
  assert.deepEqual(touchedGroups(CSS, [[3, 5], [14, 14]]), ['Chevrons', 'The top strip', 'toolbar']);
  assert.deepEqual(touchedGroups(null, [[1, 1]]), []);
});

test('uiOverlap: a visual baseline is its screen, without the theme', () => {
  assert.equal(screenOf('test/e2e/visual/board-dark.png'), 'board');
  assert.equal(screenOf('test\\e2e\\visual\\bots-fold-light.png'), 'bots-fold');
  assert.equal(screenOf('docs/images/board-dark.png'), null);
  assert.equal(screenOf('test/e2e/visual.e2e.mjs'), null);
});

test('uiOverlap: a branch\'s parts are its stylesheet groups and its screens', () => {
  const parts = uiParts(['src/renderer/styles.css', 'test/e2e/visual/chat-dark.png', 'test/e2e/visual/chat-light.png', 'README.md'], { 'src/renderer/styles.css': ['toolbar', 'Chevrons'] });
  assert.deepEqual(parts, ['css:src/renderer/styles.css#Chevrons', 'css:src/renderer/styles.css#toolbar', 'screen:chat']);
  assert.equal(partLabel(parts[0]), 'styles.css "Chevrons"');
  assert.equal(partLabel('screen:chat'), 'screen chat');
  assert.equal(partsLine(['screen:a', 'screen:b', 'screen:c', 'screen:d', 'screen:e', 'screen:f', 'screen:g']), 'screen a, screen b, screen c, screen d, screen e, screen f +1');
});

const T0 = '2026-12-17T01:00:00.000Z';
const task = (id: string, parts: string[] | null, more: Partial<Task> = {}): Task => ({
  id, title: id, prompt: '', kind: 'code', repo: 'demo', status: 'running', createdAt: T0, updatedAt: T0,
  changedFiles: ['src/renderer/styles.css'], uiParts: parts, ...more,
} as Task);

test('uiOverlap: tasks in progress on the same repository that share a part overlap on those parts', () => {
  const me = task('T-2', ['css:s.css#toolbar', 'screen:chat']);
  const tasks = [
    me,
    task('T-1', ['css:s.css#toolbar', 'css:s.css#Chevrons']),
    task('T-3', ['screen:chat'], { status: 'pr_open', prState: 'OPEN' }),
    task('T-4', ['css:s.css#toolbar'], { repo: 'other' }),
    task('T-5', ['css:s.css#toolbar'], { status: 'done' }),
    task('T-6', ['screen:chat'], { status: 'pr_open', prState: 'MERGED' }),
    task('T-7', ['css:s.css#Chevrons']),
  ];
  assert.deepEqual(uiOverlaps(me, tasks), [{ taskId: 'T-1', parts: ['css:s.css#toolbar'] }, { taskId: 'T-3', parts: ['screen:chat'] }]);
  assert.deepEqual(uiOverlaps(task('T-8', null), tasks), []);
});

test('uiOverlap: the two attempts of a comparison do not overlap each other', () => {
  const a = task('T-1', ['screen:chat'], { compare: { group: 'g' } });
  const b = task('T-2', ['screen:chat'], { compare: { group: 'g' } });
  assert.deepEqual(uiOverlaps(a, [a, b]), []);
});

test('uiOverlap: an overlap is told once, and again only when it reaches another part', () => {
  const found = [{ taskId: 'T-1', parts: ['screen:chat'] }];
  assert.deepEqual(newOverlaps(null, found), found);
  const told = addTold(null, found);
  assert.deepEqual(newOverlaps(told, found), []);
  const more = [{ taskId: 'T-1', parts: ['screen:board', 'screen:chat'] }];
  assert.deepEqual(newOverlaps(told, more), more);
  assert.deepEqual(addTold(told, more), [{ taskId: 'T-1', parts: ['screen:board', 'screen:chat'] }]);
});

test('uiOverlap: the earlier of two is the one with a PR open, else the one made first', () => {
  const a = task('T-1', null, { createdAt: '2026-12-17T02:00:00.000Z' });
  const b = task('T-2', null, { createdAt: '2026-12-17T01:00:00.000Z' });
  assert.equal(earlierOf(a, b).id, 'T-2');
  assert.equal(earlierOf(a, { ...b, prUrl: null }).id, 'T-2');
  assert.equal(earlierOf({ ...a, prUrl: 'https://github.com/o/demo/pull/1' }, b).id, 'T-1');
  assert.equal(earlierOf(task('T-9', null), task('T-3', null)).id, 'T-3');
});

test('uiOverlap: the notes name the other task, the parts, and the order', () => {
  const first = { id: 'T-1', workerId: 'W-01', prUrl: 'https://github.com/o/demo/pull/1' };
  const later = { id: 'T-2', workerId: 'W-02', prUrl: null };
  assert.match(workerOverlapNote(first, ['screen:chat'], true), /^\[Overlap\] T-1 \(W-01, PR open\) already changes .*screen chat.*rebase/);
  assert.match(workerOverlapNote(later, ['screen:chat'], false), /^\[Overlap\] T-2 \(W-02\) also changes .*rebases after your PR merges/);
  assert.match(dispatcherOverlapNote(first, later, ['screen:chat']), /T-2 rebases after the PR of T-1 .*after_task_id "T-1"/);
  assert.match(mergedOverlapNote(first, ['screen:chat']), /PR of T-1 was merged .*Rebase on the default branch now/);
});

test('uiOverlap: in a repository without PRs the notes speak of the branch, and of no push', () => {
  const [a, b] = [{ id: 'T-1', workerId: 'W-01', prUrl: null }, { id: 'T-2', workerId: 'W-02', prUrl: null }];
  const parts = ['screen:chat'];
  const notes = [workerOverlapNote(a, parts, true, true), workerOverlapNote(b, parts, false, true), dispatcherOverlapNote(a, b, parts, true), mergedOverlapNote(a, parts)];
  for (const n of notes) assert.doesNotMatch(n, /\bPR\b|push/);
  assert.match(notes[3], /The branch of T-1 was merged .*Rebase on the default branch now/);
});

test('uiOverlap: the Workers view line lists the overlaps with tasks still in progress', () => {
  const me = task('T-2', ['screen:chat'], { uiOverlaps: [{ taskId: 'T-1', parts: ['css:s.css#toolbar', 'screen:chat'] }, { taskId: 'T-3', parts: ['screen:board'] }] });
  const tasks = [me, task('T-1', ['screen:chat']), task('T-3', ['screen:board'], { status: 'pr_open', prState: 'MERGED' })];
  assert.deepEqual(uiOverlapLine(me, tasks), { line: 'T-1 s.css "toolbar", screen chat', tip: 'T-1: s.css "toolbar", screen chat' });
  assert.deepEqual(uiOverlapLine({ ...me, status: 'done' }, tasks), { line: '', tip: '' });
});
