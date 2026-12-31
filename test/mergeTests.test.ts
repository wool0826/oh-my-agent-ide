import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { endFullRun, localTestKey, moveDefault, runFacts, startLocalTests, startedMs, testResult, undoMove } from '../src/main/mergeTests';
import type { RunMode } from '../src/shared/mergeQueue';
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

function squash(repo: Repo, name: string, sha: string, mode: RunMode = 'full') {
  const baseSha = git(repo.path, 'rev-parse', 'main');
  return new Promise<{ key: string; baseSha: string }>((resolve) => {
    startLocalTests(repo, { branch: name, sha, base: 'main', baseSha, message: `Change\n\nTask: T-1\n`, mode }, () => resolve({ key: localTestKey(repo.name, name, sha, baseSha, mode), baseSha }));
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

test('mergeTests: a failing test is named though the last lines do not hold it (T-0857)', async () => {
  const { repo, dir } = makeRepo({ test: 'node t.js' });
  const sha = branch(dir, 'agent/t-2', 't.js', "console.log('\\u2716 a: b (test/a.test.ts:3)\\n' + 'more\\n'.repeat(3000)); process.exitCode = 1;\n");
  const { key } = await squash(repo, 'agent/t-2', sha);
  const r = testResult(key);
  assert.ok(r?.state === 'fail' && !r.tail.includes('a: b'));
  assert.deepEqual(r.tests, ['a: b']);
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

// ── an app stopped in the middle of the move (T-0543) ──

/** main squashed with a branch that changes a.txt and adds b.txt; nothing moved yet. */
async function readyToMove(name: string) {
  const { repo, dir } = makeRepo({});
  const wt = `${dir}-wt`;
  git(dir, 'worktree', 'add', '-q', '-b', name, wt, 'main');
  fs.writeFileSync(path.join(wt, 'a.txt'), 'merged\n');
  fs.writeFileSync(path.join(wt, 'b.txt'), 'two\n');
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', 'Change a and b');
  git(dir, 'worktree', 'remove', '--force', wt);
  const s = await squash(repo, name, git(dir, 'rev-parse', name));
  const r = testResult(s.key);
  assert.ok(r?.state === 'pass' && r.commit);
  // The move began a minute before this process started; its git left its locks half a minute later.
  const moving = { commit: r.commit, at: new Date(startedMs() - 60_000).toISOString() };
  const lock = (file: string, at = startedMs() - 30_000) => { fs.writeFileSync(file, ''); fs.utimesSync(file, at / 1000, at / 1000); };
  return { repo, dir, baseSha: s.baseSha, moving, lock };
}

test('mergeTests: a fast-forward cut halfway is put back, its locks go, and main then moves', async () => {
  const { repo, dir, baseSha, moving, lock } = await readyToMove('agent/t-6');
  // Its files written, part of them in the index already, the index and the ref still locked.
  fs.writeFileSync(path.join(dir, 'a.txt'), 'merged\n');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'two\n');
  git(dir, 'add', 'b.txt');
  lock(path.join(dir, '.git', 'index.lock'));
  lock(path.join(dir, '.git', 'refs', 'heads', 'main.lock'));
  // An untracked file of the user's is not the merge's and stays.
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'mine\n');
  const done = await undoMove(repo, { base: 'main', moving });
  assert.equal(done.failed, null);
  assert.equal(done.done.length, 3, done.done.join('; '));
  assert.equal(fs.existsSync(path.join(dir, '.git', 'index.lock')), false);
  assert.equal(fs.existsSync(path.join(dir, '.git', 'refs', 'heads', 'main.lock')), false);
  assert.equal(git(dir, 'status', '--porcelain', '--untracked-files=all'), '?? notes.txt');
  assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8').replace(/\r\n/g, '\n'), 'one\n');
  assert.equal(await moveDefault(repo, { base: 'main', baseSha, commit: moving.commit }), null);
  assert.equal(git(dir, 'rev-parse', 'main'), moving.commit);
});

test('mergeTests: a change that is not the cut merge\'s, or a lock made since this app started, is left alone', async () => {
  const { repo, dir, moving, lock } = await readyToMove('agent/t-7');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'two\n');
  fs.writeFileSync(path.join(dir, 'package.json'), '{}');
  lock(path.join(dir, '.git', 'refs', 'heads', 'main.lock'), Date.now());
  const done = await undoMove(repo, { base: 'main', moving });
  assert.deepEqual(done.done, []);
  assert.match(String(done.failed), /not the merge's/);
  assert.ok(fs.existsSync(path.join(dir, '.git', 'refs', 'heads', 'main.lock')));
  assert.ok(fs.existsSync(path.join(dir, 'b.txt')));
});

// ── dependencies and build only (T-0659) ──

const lockFile = (version: string, dep: string) => JSON.stringify({ name: 'app', version, lockfileVersion: 3, packages: { '': { name: 'app', version, dependencies: { dep: '*' } }, 'node_modules/dep': { version: dep, integrity: `sha512-${dep}` } } }, null, 2);

/** A repository with a lock file on main, and a branch that changes it. */
function withLock(test: string, version: string, dep: string) {
  const { repo, dir } = makeRepo({ test });
  fs.writeFileSync(path.join(dir, 'package-lock.json'), lockFile('0.1.0', '1.0.0'));
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'Lock');
  return { repo, sha: branch(dir, 'agent/t-lock', 'package-lock.json', lockFile(version, dep)) };
}
const BOOM = 'node -e "console.log(\'boom\');process.exit(1)"';

test('mergeTests: a failing test on a branch that only raises its own version is the branch\'s failure, with the output', async () => {
  const { repo, sha } = withLock(BOOM, '0.1.1', '1.0.0');
  const r = testResult((await squash(repo, 'agent/t-lock', sha)).key);
  assert.ok(r?.state === 'fail' && r.cmd === 'npm test' && /boom/.test(r.tail), JSON.stringify(r));
});

test('mergeTests: a failing test on a branch with other dependencies could not be judged, and its output is kept', async () => {
  const { repo, sha } = withLock(BOOM, '0.1.0', '1.0.1');
  const r = testResult((await squash(repo, 'agent/t-lock', sha)).key);
  assert.ok(r?.state === 'error' && /^npm test failed, and its dependencies differ/.test(r.detail) && /boom/.test(r.tail ?? ''), JSON.stringify(r));
});

test('mergeTests: a version bump whose tests pass passes', async () => {
  const { repo, sha } = withLock('node -e "process.exit(0)"', '0.1.1', '1.0.0');
  assert.equal(testResult((await squash(repo, 'agent/t-lock', sha)).key)?.state, 'pass');
});

test('mergeTests: build only runs the build and not the tests, and its result never stands for a full run', async () => {
  const { repo, dir } = makeRepo({ test: BOOM, 'e2e:affected': BOOM, build: 'node -e "process.exit(0)"' });
  const sha = branch(dir, 'agent/t-8', 'b.txt', 'two\n');
  const { key, baseSha } = await squash(repo, 'agent/t-8', sha, 'build');
  assert.equal(testResult(key)?.state, 'pass');
  assert.deepEqual(runFacts(localTestKey(repo.name, 'agent/t-8', sha, baseSha)), { state: 'todo' });
  const full = testResult((await squash(repo, 'agent/t-8', sha)).key);
  assert.ok(full?.state === 'fail' && full.cmd === 'npm test');
  // A failing build still holds the merge.
  const bad = makeRepo({ test: 'node -e ""', build: BOOM });
  const r = testResult((await squash(bad.repo, 'agent/t-9', branch(bad.dir, 'agent/t-9', 'b.txt', 'two\n'), 'build')).key);
  assert.ok(r?.state === 'fail' && r.cmd === 'npm run build');
});

test('mergeTests: a full run going on is ended once its repository is build only, and leaves no result', async () => {
  const { repo, dir } = makeRepo({ test: 'node -e "require(\'fs\').writeFileSync(process.env.OMA_T0659_MARK,\'x\');setTimeout(()=>{},120000)"' });
  const mark = `${dir}-started`;
  process.env.OMA_T0659_MARK = mark;
  try {
    const sha = branch(dir, 'agent/t-10', 'b.txt', 'two\n');
    const run = squash(repo, 'agent/t-10', sha);
    for (let i = 0; i < 600 && !fs.existsSync(mark); i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(fs.existsSync(mark), 'the tests started');
    endFullRun(() => false);
    endFullRun((name) => name === repo.name);
    const { key } = await run;
    assert.equal(testResult(key), null);
    assert.deepEqual(runFacts(key), { state: 'todo' });
  } finally {
    delete process.env.OMA_T0659_MARK;
    fs.rmSync(mark, { force: true });
  }
});

test('mergeTests: a command over its time limit is an unfinished run, not a failure', async () => {
  const { repo, dir } = makeRepo({ test: 'node -e "console.log(\'slow.test.js still running\');setTimeout(()=>{},120000)"' });
  process.env.OMA_CHECK_LIMIT_MS = '3000';
  try {
    const r = testResult((await squash(repo, 'agent/t-11', branch(dir, 'agent/t-11', 'b.txt', 'two\n'))).key);
    assert.ok(r?.state === 'error');
    assert.deepEqual([r.unfinished?.by, r.unfinished?.cmd, r.unfinished?.file], ['limit', 'npm test', 'slow.test.js']);
  } finally {
    delete process.env.OMA_CHECK_LIMIT_MS;
  }
});
