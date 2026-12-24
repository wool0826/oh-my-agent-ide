import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FILE_DAYS_KEY, datedFiles, fileDays, fileDaysToStore, storedFileDays, fileEntries, filesOrder, filterFiles, groupFiles, type FileDaysView } from '../src/shared/fileList';

const task = (id: string, files: string[], at: string, workerId: string | null = 'W-01', title = `Task ${id}`) =>
  ({ id, title, workerId, files, finishedAt: at, updatedAt: at });

test('fileList: every task\'s files in one list, newest first', () => {
  const list = fileEntries([
    task('T-1', ['C:\\out\\T-1\\a.md'], '2026-12-01T10:00:00Z'),
    task('T-2', ['/home/u/T-2/shot-after.png', '/home/u/T-2/notes.md'], '2026-12-02T10:00:00Z', 'W-02'),
  ]);
  assert.deepEqual(list.map((f) => f.name), ['notes.md', 'shot-after.png', 'a.md']);
  assert.deepEqual(list[0], { path: '/home/u/T-2/notes.md', name: 'notes.md', taskId: 'T-2', taskTitle: 'Task T-2', workerId: 'W-02', at: '2026-12-02T10:00:00Z' });
});

test('fileList: a file two tasks reported is one row, under the newer task', () => {
  const list = fileEntries([
    task('T-1', ['C:\\out\\report.md'], '2026-12-01T10:00:00Z'),
    task('T-2', ['c:/out/Report.md', '  '], '2026-12-02T10:00:00Z'),
  ]);
  assert.equal(list.length, 1);
  assert.equal(list[0].taskId, 'T-2');
});

test('fileList: a task still open counts from its last change', () => {
  const [f] = fileEntries([{ id: 'T-3', title: 't', workerId: null, files: ['/a/b.txt'], finishedAt: null, updatedAt: '2026-12-03T08:00:00Z' }]);
  assert.equal(f.at, '2026-12-03T08:00:00Z');
  assert.equal(f.workerId, null);
});

test('fileList: the search keeps files whose name, task or Worker hold every word', () => {
  const list = fileEntries([
    task('T-10', ['/x/voice-after.png'], '2026-12-02T10:00:00Z', 'W-14', 'Voice tab'),
    task('T-11', ['/x/plan.md'], '2026-12-01T10:00:00Z', 'W-06', 'Release plan'),
  ]);
  assert.deepEqual(filterFiles(list, 'VOICE').map((f) => f.name), ['voice-after.png']);
  assert.deepEqual(filterFiles(list, 'release w-06').map((f) => f.name), ['plan.md']);
  assert.deepEqual(filterFiles(list, 't-1').length, 2);
  assert.deepEqual(filterFiles(list, '  '), list);
  assert.deepEqual(filterFiles(list, 'nothing'), []);
});

test('fileList: a group a task, newest first, with its title', () => {
  const list = fileEntries([
    task('T-1', ['/a/old.md'], new Date(2026, 10, 1).toISOString(), 'W-01', 'Old'),
    task('T-2', ['/a/y.md'], new Date(2026, 11, 2, 10).toISOString(), null, 'Yesterday'),
    task('T-3', ['/a/t1.md', '/a/t2.md'], new Date(2026, 11, 3, 10).toISOString(), 'W-01', 'Today'),
  ]);
  assert.deepEqual(groupFiles(list).map((g) => [g.key, g.title, g.items.map((f) => f.name)]), [['T-3', 'Today', ['t1.md', 't2.md']], ['T-2', 'Yesterday', ['y.md']], ['T-1', 'Old', ['old.md']]]);
  assert.deepEqual(groupFiles([]), []);
});

/** A local time of December 2026, as the ISO text a task or the disk gives. */
const at = (day: number, h = 12, m = 0) => new Date(2026, 11, day, h, m).toISOString();
const NOW = new Date(2026, 11, 22, 15);
const view = (over: Partial<FileDaysView> = {}): FileDaysView => ({ now: NOW, picked: new Map(), folded: null, shown: () => 60, ...over });
const many = (n: number, day: number, id: string) => Array.from({ length: n }, (_, i) => ({ path: `/${id}/${String(i).padStart(3, '0')}.md`, name: `${String(i).padStart(3, '0')}.md`, taskId: id, taskTitle: id, workerId: null, at: at(day) }));
const outline = (v: ReturnType<typeof fileDays>) => v.days.map((d) => [d.key, d.n, d.open, d.groups.map((g) => [g.key, g.items.map((f) => f.name)])]);

test('fileList: files are dated by when they were made; one with no such time stays at its task\'s finish', () => {
  const list = fileEntries([task('T-1', ['/a/old.md', '/a/gone.md', '/a/unread.md'], at(21))]);
  const dated = datedFiles(list, new Map([['/a/old.md', at(19)], ['/a/gone.md', null]]));
  assert.deepEqual(dated.map((f) => [f.name, f.at]), [['gone.md', at(21)], ['unread.md', at(21)], ['old.md', at(19)]]);
});

test('fileList: a task whose files were made on two days is under both, each with that day\'s files, newest first', () => {
  const list = datedFiles(fileEntries([task('T-1', ['/a/1.md', '/a/2.md', '/a/3.md'], at(22, 14)), task('T-2', ['/b/4.md'], at(22, 13))]),
    new Map([['/a/1.md', at(21, 9)], ['/a/2.md', at(22, 10)], ['/a/3.md', at(22, 14)], ['/b/4.md', at(22, 12)]]));
  assert.deepEqual(outline(fileDays(list, view())), [
    ['2026-12-22', 3, true, [['T-1', ['3.md', '2.md']], ['T-2', ['4.md']]]],
    ['2026-12-21', 1, true, [['T-1', ['1.md']]]],
  ]);
});

test('fileList: days are local, from midnight to midnight', () => {
  const list = datedFiles(fileEntries([task('T-1', ['/a/late.md', '/a/early.md'], at(22))]), new Map([['/a/late.md', at(21, 23, 59)], ['/a/early.md', at(22, 0, 0)]]));
  assert.deepEqual(fileDays(list, view()).days.map((d) => [d.key, d.n]), [['2026-12-22', 1], ['2026-12-21', 1]]);
});

test('fileList: today and yesterday start open, older days folded, and that moves on at midnight', () => {
  const list = [...many(1, 22, 'T-3'), ...many(1, 21, 'T-2'), ...many(1, 20, 'T-1')];
  assert.deepEqual(fileDays(list, view()).days.map((d) => d.open), [true, true, false]);
  assert.deepEqual(fileDays(list, view({ now: new Date(2026, 11, 22, 23, 59) })).days.map((d) => d.open), [true, true, false]);
  assert.deepEqual(fileDays(list, view({ now: new Date(2026, 11, 23, 0, 0) })).days.map((d) => d.open), [true, false, false]);
});

test('fileList: a day the user opened or folded stays so', () => {
  const list = [...many(1, 22, 'T-3'), ...many(1, 20, 'T-1')];
  const picked = new Map([['2026-12-22', false], ['2026-12-20', true]]);
  assert.deepEqual(outline(fileDays(list, view({ picked }))), [['2026-12-22', 1, false, []], ['2026-12-20', 1, true, [['T-1', ['000.md']]]]]);
});

test('fileList: a folded day has its full count and takes nothing from the other days\' pages', () => {
  const list = [...many(5, 22, 'T-4'), ...many(140, 20, 'T-3'), ...many(70, 19, 'T-2'), ...many(3, 18, 'T-1')];
  const picked = new Map([['2026-12-19', true], ['2026-12-18', true]]);
  const { days, left } = fileDays(list, view({ picked }));
  assert.deepEqual(days.map((d) => [d.n, d.groups.flatMap((g) => g.items).length, d.left]), [[5, 5, 0], [140, 0, 0], [70, 60, 10], [3, 3, 0]]);
  assert.equal(left, 0);
});

test('fileList: "Show more" of a day loads more of that day only', () => {
  const list = [...many(100, 22, 'T-2'), ...many(100, 21, 'T-1')];
  const { days } = fileDays(list, view({ shown: (d) => (d === '2026-12-21' ? 120 : 60) }));
  assert.deepEqual(days.map((d) => [d.groups[0].items.length, d.left]), [[60, 40], [100, 0]]);
});

test('fileList: a search opens every day with a match, but for the days folded since', () => {
  const list = [...many(2, 22, 'T-2'), ...many(2, 10, 'T-1')];
  const picked = new Map([['2026-12-22', false]]);
  assert.deepEqual(fileDays(list, view({ picked, folded: new Set() })).days.map((d) => d.open), [true, true]);
  assert.deepEqual(fileDays(list, view({ picked, folded: new Set(['2026-12-10']) })).days.map((d) => d.open), [true, false]);
});

test('fileList: a search loads one page over all its matches, and the rest waits behind the list\'s own button', () => {
  const list = [...many(40, 22, 'T-3'), ...many(40, 12, 'T-2'), ...many(40, 10, 'T-1')];
  const shown = (n: number) => (d: string | null) => { assert.equal(d, null); return n; };
  const one = fileDays(list, view({ folded: new Set(), shown: shown(60) }));
  assert.deepEqual([one.days.map((d) => [d.n, d.groups[0].items.length, d.left]), one.left], [[[40, 40, 0], [40, 20, 0]], 60]);
  const two = fileDays(list, view({ folded: new Set(['2026-12-22']), shown: shown(60) }));
  assert.deepEqual([two.days.map((d) => d.groups.flatMap((g) => g.items).length), two.left], [[0, 40, 20], 20]);
});

test('fileList: the viewer\'s order holds every file as drawn, folded days and files past a page too', () => {
  const list = datedFiles(fileEntries([task('T-1', ['/a/1.md', '/a/2.md'], at(22, 14)), task('T-2', ['/b/3.md'], at(22, 13)), task('T-0', ['/c/4.md'], at(18))]),
    new Map([['/a/1.md', at(22, 9)], ['/a/2.md', at(20, 10)], ['/b/3.md', at(22, 12)]]));
  assert.deepEqual(fileDays(list, view({ shown: () => 1 })).days.map((d) => d.open), [true, false, false]);
  assert.deepEqual(filesOrder(list, NOW), ['/b/3.md', '/a/1.md', '/a/2.md', '/c/4.md']);
});

// The days kept across restarts (T-0581).
test('fileList: the kept days are only those the user pressed, so a day open by the rule folds once it is older', () => {
  const list = [...many(1, 22, 'T-3'), ...many(1, 21, 'T-2'), ...many(1, 19, 'T-1')];
  const now = new Date(2026, 11, 22, 12);
  // Today and yesterday are open by the rule; only the older day was pressed.
  const picked = new Map([['2026-12-19', true]]);
  assert.deepEqual(fileDays(list, view({ now, picked })).days.map((d) => d.open), [true, true, true]);
  const kept = fileDaysToStore(picked, list);
  assert.equal(kept, '{"2026-12-19":true}');
  // Two days later, read back: the days that were open by the rule are folded, the pressed one is as it was left.
  const later = new Date(2026, 11, 24, 12);
  assert.deepEqual(fileDays(list, view({ now: later, picked: storedFileDays(kept) })).days.map((d) => d.open), [false, false, true]);
  // Today, pressed open and folded again, is kept as the user left it.
  assert.deepEqual([...storedFileDays(fileDaysToStore(new Map([['2026-12-22', true]]), list))], [['2026-12-22', true]]);
});

test('fileList: a kept day that is no longer in the list is dropped', () => {
  const list = [...many(1, 22, 'T-2'), ...many(1, 20, 'T-1')];
  const picked = new Map([['2026-12-22', false], ['2026-12-10', true], ['2026-12-20', true]]);
  assert.equal(fileDaysToStore(picked, list), '{"2026-12-20":true,"2026-12-22":false}');
  assert.equal(fileDaysToStore(picked, []), '{}');
  // While the files' days are not all known, nothing is dropped.
  assert.equal(fileDaysToStore(picked, null), '{"2026-12-10":true,"2026-12-20":true,"2026-12-22":false}');
});

test('fileList: a stored value that is missing, broken or of another shape gives no kept days, so the rule stands in', () => {
  for (const raw of [null, undefined, '', '{broken', 'null', '[]', '"2026-12-20"', '5', '["2026-12-20"]']) assert.equal(storedFileDays(raw).size, 0, String(raw));
  assert.deepEqual([...storedFileDays('{"2026-12-20":true,"2026-12-19":"yes","yesterday":false,"2026-12-18":false,"2026-12-17":1}')], [['2026-12-20', true], ['2026-12-18', false]]);
  assert.equal(FILE_DAYS_KEY, 'oma.fileDays');
});
