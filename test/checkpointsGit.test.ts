import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { listCheckpoints, restoreCheckpoint, saveCheckpoint } from '../src/main/checkpoints';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-ckpt-'));
process.env.OMA_DATA_DIR = tmp;
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ home: path.join(tmp, 'home'), language: 'en' }));

/** A repository with one commit, a.txt changed to "two" and that state saved as a checkpoint. */
async function worktree(name: string) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const write = (file: string, text: string) => fs.writeFileSync(path.join(dir, file), text);
  const read = (file: string) => fs.readFileSync(path.join(dir, file), 'utf8').trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 't');
  git('config', 'user.email', 't@example.invalid');
  write('a.txt', 'one\n');
  git('add', '-A');
  git('commit', '-qm', 'init');
  write('a.txt', 'two\n');
  const ref = await saveCheckpoint(dir, 'W-1', 'first turn');
  assert.ok(ref);
  return { dir, git, write, read, ref };
}

test('checkpoints: going back saves the state before, so it can be undone', async () => {
  const w = await worktree('undo');
  w.write('a.txt', 'an hour of work\n');
  w.write('new.txt', 'new\n');
  await restoreCheckpoint(w.dir, 'W-1', w.ref);
  assert.equal(w.read('a.txt'), 'two');
  assert.ok(!fs.existsSync(path.join(w.dir, 'new.txt')));
  const before = (await listCheckpoints(w.dir, 'W-1')).find((c) => c.label.startsWith('Before going back'))!;
  await restoreCheckpoint(w.dir, 'W-1', before.ref);
  assert.equal(w.read('a.txt'), 'an hour of work');
  assert.equal(w.read('new.txt'), 'new');
});

test('checkpoints: an unchanged state is not saved twice, and is no failure', async () => {
  const w = await worktree('same');
  assert.equal(await saveCheckpoint(w.dir, 'W-1', 'second turn'), null);
  await restoreCheckpoint(w.dir, 'W-1', w.ref);
  assert.equal(w.read('a.txt'), 'two');
});

test('checkpoints: when the state before cannot be saved, nothing is changed and the reason is thrown (T-0602)', async () => {
  const w = await worktree('unsaved');
  w.write('a.txt', 'an hour of work\n');
  w.write('new.txt', 'new\n');
  // Git refuses to add a repository without a commit.
  fs.mkdirSync(path.join(w.dir, 'inner'));
  execFileSync('git', ['init', '-q'], { cwd: path.join(w.dir, 'inner') });
  await assert.rejects(saveCheckpoint(w.dir, 'W-1', 'second turn'), /^Error: (error|fatal): .*inner/);
  await assert.rejects(restoreCheckpoint(w.dir, 'W-1', w.ref), /Did not go back: .*inner/);
  assert.equal(w.read('a.txt'), 'an hour of work');
  assert.equal(w.read('new.txt'), 'new');
  assert.equal((await listCheckpoints(w.dir, 'W-1')).length, 1);
});

test('checkpoints: a file named nul does not fail the save, and stays on going back (T-0602)', { skip: process.platform !== 'win32' && 'only Windows has device names' }, async () => {
  const w = await worktree('device');
  // The \\?\ form is the only way to such a file from Node; Git Bash makes one of `2>nul`.
  const nul = `\\\\?\\${path.join(w.dir, 'nul')}`;
  fs.writeFileSync(nul, 'ls: no such file\n');
  w.write('a.txt', 'an hour of work\n');
  w.write('new.txt', 'new\n');
  try {
    await restoreCheckpoint(w.dir, 'W-1', w.ref);
    assert.equal(w.read('a.txt'), 'two');
    assert.ok(!fs.existsSync(path.join(w.dir, 'new.txt')));
    assert.ok(fs.readdirSync(w.dir).includes('nul'));
    const before = (await listCheckpoints(w.dir, 'W-1')).find((c) => c.label.startsWith('Before going back'))!;
    assert.equal(w.git('show', `${before.ref}:a.txt`).trim(), 'an hour of work');
    assert.equal(w.git('show', `${before.ref}:new.txt`).trim(), 'new');
  } finally {
    fs.unlinkSync(nul);
  }
});
