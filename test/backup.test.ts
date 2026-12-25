import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backupDay, backupName, backupsNewestFirst, backupsToDrop, settingsFrom, stateText } from '../src/shared/backup';

test('a backup is named for its local day', () => {
  assert.equal(backupName(new Date(2026, 10, 2, 23, 59)), 'state-2026-11-02.json');
  assert.equal(backupName(new Date(2026, 10, 2), 'chat'), 'chat-2026-11-02.jsonl');
  assert.equal(backupName(new Date(2026, 10, 2), 'tasks-done'), 'tasks-done-2026-11-02.jsonl');
  assert.equal(backupName(new Date(2026, 10, 2), 'bookmarks'), 'bookmarks-2026-11-02.jsonl');
  assert.equal(backupDay('tasks-done-2026-11-02.jsonl'), '2026-11-02');
});

test('each of the backed-up files keeps its own newest backups', () => {
  const names = [
    'state-2026-11-20.json', 'state-2026-11-21.json', 'state-2026-11-22.json',
    'chat-2026-11-21.jsonl', 'chat-2026-11-22.jsonl', 'chat-broken-1700000000000.jsonl', 'chat.jsonl',
    'tasks-done-2026-11-19.jsonl', 'tasks-done-2026-11-20.jsonl', 'tasks-done-2026-11-22.jsonl', 'tasks-done-2026-11-22.json',
    'bookmarks-2026-11-18.jsonl', 'bookmarks-2026-11-22.jsonl', 'bookmarks.jsonl',
  ];
  assert.deepEqual(backupsNewestFirst(names, 'chat'), ['chat-2026-11-22.jsonl', 'chat-2026-11-21.jsonl']);
  assert.deepEqual(backupsNewestFirst(names, 'tasks-done'), ['tasks-done-2026-11-22.jsonl', 'tasks-done-2026-11-20.jsonl', 'tasks-done-2026-11-19.jsonl']);
  assert.deepEqual(backupsNewestFirst(names, 'bookmarks'), ['bookmarks-2026-11-22.jsonl', 'bookmarks-2026-11-18.jsonl']);
  assert.deepEqual(backupsToDrop(names, 1), ['state-2026-11-21.json', 'state-2026-11-20.json', 'chat-2026-11-21.jsonl', 'tasks-done-2026-11-20.jsonl', 'tasks-done-2026-11-19.jsonl', 'bookmarks-2026-11-18.jsonl']);
  assert.deepEqual(backupsToDrop(names, 2), ['state-2026-11-20.json', 'tasks-done-2026-11-19.jsonl']);
  assert.deepEqual(backupsToDrop(names), []);
});

test('only the newest backups are kept, and other files are not touched', () => {
  const names = ['state-2026-11-20.json', 'state.json', 'state-2026-11-22.json', 'notes.txt', 'state-2026-11-21.json', 'state-broken-2026-11-22.json'];
  assert.deepEqual(backupsNewestFirst(names), ['state-2026-11-22.json', 'state-2026-11-21.json', 'state-2026-11-20.json']);
  assert.deepEqual(backupsToDrop(names, 2), ['state-2026-11-20.json']);
  assert.deepEqual(backupsToDrop(names), []);
});

test('a state file is broken only when it holds something that is not a JSON object', () => {
  assert.equal(stateText('{"tasks":[]}'), 'ok');
  assert.equal(stateText('\uFEFF{"tasks":[]}'), 'ok');
  assert.equal(stateText(null), 'empty');
  assert.equal(stateText('  \n'), 'empty');
  assert.equal(stateText('{"tasks":['), 'broken');
  assert.equal(stateText('[]'), 'broken');
  assert.equal(stateText('null'), 'broken');
});

test('an unreadable settings file gives way to its last good copy, or to defaults that are not written', () => {
  assert.equal(settingsFrom('ok', 'broken'), 'file');
  assert.equal(settingsFrom('missing', 'ok'), 'defaults');
  assert.equal(settingsFrom('empty', 'ok'), 'copy');
  assert.equal(settingsFrom('empty', 'empty'), 'defaults');
  assert.equal(settingsFrom('broken', 'ok'), 'copy');
  assert.equal(settingsFrom('broken', 'empty'), 'readOnly');
  assert.equal(settingsFrom('broken', 'broken'), 'readOnly');
});

test('a settings file that could not be opened is never written over, with or without a good copy', () => {
  assert.equal(settingsFrom('locked', 'ok'), 'copyReadOnly');
  for (const copy of ['empty', 'broken', 'locked'] as const) assert.equal(settingsFrom('locked', copy), 'readOnly');
  assert.equal(settingsFrom('empty', 'locked'), 'readOnly', 'the copy may be all there is');
  assert.equal(settingsFrom('broken', 'locked'), 'readOnly');
});
