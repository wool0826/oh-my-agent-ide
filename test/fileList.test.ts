import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileEntries, filterFiles, groupFiles } from '../src/shared/fileList';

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
