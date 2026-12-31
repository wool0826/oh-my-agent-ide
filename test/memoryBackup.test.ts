import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ideCardOf, startIdeSkill } from '../src/main/ideSkills';
import { backupMemory, newestBackup } from '../src/main/memoryBackup';
import { paths } from '../src/main/paths';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-membackup-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ home: path.join(tmp, 'home'), language: 'en', accounts: [] }));

const put = (rel: string, text: string) => {
  const f = path.join(paths().memory, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
};
const copies = () => { try { return fs.readdirSync(paths().backups).filter((n) => n.startsWith('memory-')); } catch { return []; } };
const tree = (dir: string) => (fs.readdirSync(dir, { recursive: true }) as string[]).filter((n) => fs.statSync(path.join(dir, n)).isFile()).map((n) => n.replace(/\\/g, '/')).sort();

test('memoryBackup: the whole folder is copied but for git\'s own, and the folder stays as it was', () => {
  put('preferences.md', '# Preferences\r\n\r\n- 한 줄 _(2026-12-01)_\r\n');
  put('tasks/2026-12.md', '# Tasks\n');
  put('.moved.md', 'moved\n');
  put('.git/HEAD', 'ref\n');
  const before = tree(paths().memory);
  const to = backupMemory('2026-12-31T10:00:00.000Z');
  assert.equal(to, path.join(paths().backups, 'memory-2026-12-31T10-00-00-000Z'));
  assert.deepEqual(tree(to), ['.moved.md', 'preferences.md', 'tasks/2026-12.md']);
  for (const f of tree(to)) assert.ok(fs.readFileSync(path.join(to, f)).equals(fs.readFileSync(path.join(paths().memory, f))), f);
  assert.deepEqual(tree(paths().memory), before);
});

test('memoryBackup: a copy already there is not written over', () => {
  const kept = path.join(paths().backups, 'memory-2026-12-31T10-00-00-000Z');
  const had = tree(kept);
  assert.throws(() => backupMemory('2026-12-31T10:00:00.000Z'));
  assert.deepEqual(tree(kept), had);
});

test('memoryBackup: a command that changes memory starts with a copy, the others without', () => {
  const n = copies().length;
  assert.equal(startIdeSkill('tidy my memory'), '');
  assert.match(startIdeSkill('/status'), /^\[IDE command \/status\]/);
  assert.equal(copies().length, n);
  const note = startIdeSkill('/memory-tidy only ui');
  assert.equal(copies().length, n + 1);
  // A card of the command keeps that copy; the app's copies of single files are not one.
  fs.writeFileSync(path.join(paths().backups, 'memory-preferences-2099.md'), 'x');
  assert.ok(note.includes(newestBackup()));
  assert.deepEqual(ideCardOf('memory-tidy'), { name: 'memory-tidy', backup: newestBackup() });
  assert.equal(ideCardOf(undefined), null);
});

test('memoryBackup: when a file cannot be copied the command does not start and no half copy stays', (t) => {
  const had = copies();
  t.mock.method(fs, 'writeFileSync', () => { throw new Error('disk full'); });
  assert.throws(() => startIdeSkill('/memory-compact'), /could not be backed up.*disk full/);
  t.mock.restoreAll();
  assert.deepEqual(copies(), had);
});
