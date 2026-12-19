import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { localTestKey, moveDefault, runFacts, startLocalTests, testResult } from '../src/main/mergeTests';
import type { Repo } from '../src/shared/types';

// The merge queue's local-only merge (T-0522) on a real repository: squashed onto main in a scratch worktree, tested
// there, then main moves to that commit.

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

function makeRepo(scripts: Record<string, string>): { repo: Repo; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-mq-'));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@localhost');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts }));
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'Start');
  return { dir, repo: { name: path.basename(dir), url: '', path: dir, description: '', defaultBranch: 'main', addedAt: '', local: true } as Repo };
}

/** A branch off main with one file changed, made in its own worktree (as a Worker's), which is then removed. */
function branch(dir: string, name: string, file: string, text: string) {
  const wt = `${dir}-${name.replace(/\W/g, '-')}`;
  git(dir, 'worktree', 'add', '-q', '-b', name, wt, 'main');
  fs.writeFileSync(path.join(wt, file), text);
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', `Change ${file}`);
  git(dir, 'worktree', 'remove', '--force', wt);
  return git(dir, 'rev-parse', name);
}

function squash(repo: Repo, name: string, sha: string) {
  const baseSha = git(repo.path, 'rev-parse', 'main');
  return new Promise<{ key: string; baseSha: string }>((resolve) => {
    startLocalTests(repo, { branch: name, sha, base: 'main', baseSha, message: `Change\n\nTask: T-1\n` }, () => resolve({ key: localTestKey(repo.name, name, sha, baseSha), baseSha }));
  });
}

test('mergeTests: a local branch is squashed and tested, then main moves to that one commit', async () => {
  const { repo, dir } = makeRepo({ test: 'node -e "process.exit(0)"' });
  const sha = branch(dir, 'agent/t-1', 'b.txt', 'two\n');
  // The main checkout is on main: it must move by fast-forward and keep its files in step.
  const { key, baseSha } = await squash(repo, 'agent/t-1', sha);
  assert.deepEqual(runFacts(key), { state: 'pass' });
  const r = testResult(key);
  assert.ok(r?.state === 'pass' && r.commit);
  assert.equal(await moveDefault(repo, { base: 'main', baseSha, commit: r.commit }), null);
  assert.equal(git(dir, 'rev-parse', 'main'), r.commit);
  assert.equal(git(dir, 'rev-list', '--count', 'main'), '2');
  assert.equal(git(dir, 'log', '-1', '--format=%s', 'main'), 'Change');
  assert.equal(fs.readFileSync(path.join(dir, 'b.txt'), 'utf8').replace(/\r\n/g, '\n'), 'two\n');
  // No scratch worktree is left.
  assert.equal(git(dir, 'worktree', 'list').split('\n').length, 1);
});

test('mergeTests: a failing test is the result, and nothing moves', async () => {
  const { repo, dir } = makeRepo({ test: 'node -e "console.log(\'boom\');process.exit(1)"', build: 'node -e ""' });
  const sha = branch(dir, 'agent/t-2', 'b.txt', 'two\n');
  const before = git(dir, 'rev-parse', 'main');
  const { key } = await squash(repo, 'agent/t-2', sha);
  const r = testResult(key);
  assert.equal(r?.state, 'fail');
  assert.ok(r?.state === 'fail' && r.cmd === 'npm test' && /boom/.test(r.tail));
  assert.equal(git(dir, 'rev-parse', 'main'), before);
});

test('mergeTests: a branch that conflicts with main names the files', async () => {
  const { repo, dir } = makeRepo({});
  const sha = branch(dir, 'agent/t-3', 'a.txt', 'branch\n');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'main\n');
  git(dir, 'commit', '-q', '-am', 'Main moves');
  const { key } = await squash(repo, 'agent/t-3', sha);
  assert.deepEqual(testResult(key), { state: 'conflict', files: ['a.txt'] });
  assert.deepEqual(runFacts(key), { state: 'conflict' });
});

test('mergeTests: main is not moved when it moved meanwhile, or its checkout has uncommitted changes', async () => {
  const { repo, dir } = makeRepo({});
  const sha = branch(dir, 'agent/t-4', 'b.txt', 'two\n');
  const { key, baseSha } = await squash(repo, 'agent/t-4', sha);
  const r = testResult(key);
  assert.ok(r?.state === 'pass' && r.commit);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'edited\n');
  assert.match(String(await moveDefault(repo, { base: 'main', baseSha, commit: r.commit })), /uncommitted changes on main/);
  git(dir, 'commit', '-q', '-am', 'Main moves');
  assert.equal(await moveDefault(repo, { base: 'main', baseSha, commit: r.commit }), 'moved');
  // Main checked out nowhere: the ref moves by itself, only from the commit that was tested on.
  const { repo: repo2, dir: dir2 } = makeRepo({});
  const sha2 = branch(dir2, 'agent/t-5', 'b.txt', 'two\n');
  git(dir2, 'switch', '-q', '--detach');
  const s2 = await squash(repo2, 'agent/t-5', sha2);
  const r2 = testResult(s2.key);
  assert.ok(r2?.state === 'pass' && r2.commit);
  assert.equal(await moveDefault(repo2, { base: 'main', baseSha: s2.baseSha, commit: r2.commit }), null);
  assert.equal(git(dir2, 'rev-parse', 'main'), r2.commit);
});
