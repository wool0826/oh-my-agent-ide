import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { forgetPasses } from '../src/main/checkReuse';
import { localTestKey, prTestKey, startLocalTests, startPrTests, testForget, testResult } from '../src/main/mergeTests';
import type { RunMode } from '../src/shared/mergeQueue';
import type { Repo } from '../src/shared/types';

// The queue's own runs on real repositories (T-0880): the test script writes a line each time it runs, so a pass that
// was taken from an earlier run shows as no new line.

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const LOG = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'oma-reuse-log-')), 'runs.txt');
process.env.OMA_REUSE_LOG = LOG;
const runs = () => { try { return fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).length; } catch { return 0; } };

function makeRepo(remote = false): { repo: Repo; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-reuse-'));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@localhost');
  git(dir, 'config', 'core.autocrlf', 'false');
  // A t.txt that says "bad" fails.
  fs.writeFileSync(path.join(dir, 't.js'), "const fs = require('fs'); const go = fs.existsSync('hold.txt') && fs.readFileSync('hold.txt', 'utf8'); if (process.env.OMA_E2E_CARRY) fs.appendFileSync(process.env.OMA_REUSE_LOG + '.carry', process.env.OMA_E2E_CARRY + ' '); fs.appendFileSync(process.env.OMA_REUSE_LOG, 'run\\n'); while (go && !fs.existsSync(go)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); process.exitCode = fs.existsSync('t.txt') && fs.readFileSync('t.txt', 'utf8').includes('bad') ? 1 : 0;\n");
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node t.js', 'e2e:affected': 'node t.js' } }));
  fs.writeFileSync(path.join(dir, 'package-lock.json'), '{}');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'Start');
  if (remote) { const o = `${dir}-origin`; git(dir, 'clone', '-q', '--bare', dir, o); git(dir, 'remote', 'add', 'origin', o); git(dir, 'fetch', '-q', 'origin'); }
  return { dir, repo: { name: path.basename(dir), url: '', path: dir, description: '', defaultBranch: 'main', addedAt: '', ...(remote ? {} : { local: true }) } as Repo };
}

let n = 0;
/** A new branch off main with these files, as its own commit: the same files again are the same content, another commit. */
function branch(dir: string, files: Record<string, string>): string {
  const name = `agent/t-${++n}`, wt = `${dir}-wt${n}`;
  git(dir, 'worktree', 'add', '-q', '-b', name, wt, 'main');
  for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(wt, f), text);
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', `Change ${n}`);
  git(dir, 'worktree', 'remove', '--force', wt);
  return name;
}

/** Run the queue's checks of a local branch: what they found, and how many commands ran. */
async function check(repo: Repo, name: string, mode: RunMode = 'full') {
  const sha = git(repo.path, 'rev-parse', name), baseSha = git(repo.path, 'rev-parse', 'main'), before = runs();
  const key = localTestKey(repo.name, name, sha, baseSha, mode);
  // What a restart of the app does to the results in memory.
  testForget(key);
  await new Promise<void>((done) => startLocalTests(repo, { branch: name, sha, base: 'main', baseSha, message: `Change\n\nTask: ${name}\n`, mode }, done));
  const r = testResult(key)!;
  return { state: r.state, reused: r.state === 'pass' && !!r.reused, commit: r.state === 'pass' ? r.commit : undefined, ran: runs() - before };
}
const got = async (...a: Parameters<typeof check>) => { const r = await check(...a); return [r.state, r.reused, r.ran]; };

test('checkReuse run: the same content is not run twice, after a restart or as another commit, and its squash is still made', async () => {
  const { repo, dir } = makeRepo();
  const one = branch(dir, { 'b.txt': 'two\n' });
  assert.deepEqual(await got(repo, one), ['pass', false, 2]);
  assert.deepEqual(await got(repo, one), ['pass', true, 0]);
  const same = await check(repo, branch(dir, { 'b.txt': 'two\n' }));
  assert.deepEqual([same.state, same.reused, same.ran], ['pass', true, 0]);
  assert.equal(git(dir, 'show', `${same.commit}:b.txt`), 'two');
  assert.deepEqual(await got(repo, branch(dir, { 'b.txt': 'three\n' })), ['pass', false, 2]);
});

test('checkReuse run: a moved main, a changed lock file and newly installed packages each run the checks', async () => {
  const { repo, dir } = makeRepo();
  const one = branch(dir, { 'b.txt': 'two\n' });
  await check(repo, one);
  fs.writeFileSync(path.join(dir, 'c.txt'), 'main\n');
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'Main moves');
  assert.deepEqual(await got(repo, one), ['pass', false, 2]);
  assert.deepEqual(await got(repo, one), ['pass', true, 0]);
  assert.deepEqual(await got(repo, branch(dir, { 'b.txt': 'two\n', 'package-lock.json': '{"lockfileVersion":3}' })), ['pass', false, 2]);
  const modules = path.join(dir, 'node_modules');
  fs.mkdirSync(path.join(modules, 'a'), { recursive: true });
  fs.writeFileSync(path.join(modules, '.package-lock.json'), '{"packages":{}}');
  assert.deepEqual(await got(repo, one), ['pass', false, 2]);
  assert.deepEqual(await got(repo, one), ['pass', true, 0]);
  fs.writeFileSync(path.join(modules, '.package-lock.json'), '{"packages":{"node_modules/a":{}}}');
  assert.deepEqual(await got(repo, one), ['pass', false, 2]);
  // A package that is a link: its files are elsewhere, so it is never known to be the same.
  fs.symlinkSync(os.tmpdir(), path.join(modules, 'linked'), 'junction');
  assert.deepEqual(await got(repo, one), ['pass', false, 2]);
  assert.deepEqual(await got(repo, one), ['pass', false, 2]);
  fs.unlinkSync(path.join(modules, 'linked'));
});

test('checkReuse run: a failure is run again, and a pass without the e2e files or on the build alone is no full pass', async () => {
  const { repo, dir } = makeRepo();
  const bad = branch(dir, { 't.txt': 'bad\n' });
  assert.deepEqual(await got(repo, bad), ['fail', false, 1]);
  assert.deepEqual(await got(repo, bad), ['fail', false, 1]);
  const one = branch(dir, { 'b.txt': 'two\n' });
  assert.deepEqual(await got(repo, one, 'noE2e'), ['pass', false, 1]);
  assert.deepEqual(await got(repo, one, 'full'), ['pass', false, 2]);
  assert.deepEqual(await got(repo, one, 'noE2e'), ['pass', true, 0]);
});

test('checkReuse run: once the user asks for a new check, the kept passes are gone', async () => {
  const { repo, dir } = makeRepo(), other = makeRepo();
  const one = branch(dir, { 'b.txt': 'two\n' }), two = branch(other.dir, { 'b.txt': 'two\n' });
  await check(repo, one);
  await check(other.repo, two);
  forgetPasses(repo);
  assert.deepEqual(await got(repo, one), ['pass', false, 2]);
  assert.deepEqual(await got(other.repo, two), ['pass', true, 0]);
});

test('checkReuse run: a run that was going on when the user asked for a new check is not kept', async () => {
  const { repo, dir } = makeRepo(), go = path.join(dir, '..', `${path.basename(dir)}-go`);
  const one = branch(dir, { 'hold.txt': go }), before = runs();
  const first = check(repo, one);
  while (runs() === before) await new Promise((r) => setTimeout(r, 20));
  forgetPasses(repo);
  fs.writeFileSync(go, '');
  assert.equal((await first).state, 'pass');
  assert.deepEqual(await got(repo, one), ['pass', false, 2]);
  assert.deepEqual(await got(repo, one), ['pass', true, 0]);
});

test('checkReuse run: what passed of the e2e files is carried on only with the same packages, and not past a new check asked for', async () => {
  const { repo, dir } = makeRepo();
  const name = async () => {
    fs.rmSync(`${LOG}.carry`, { force: true });
    await check(repo, one);
    return fs.readFileSync(`${LOG}.carry`, 'utf8').trim();
  };
  const one = branch(dir, { 'b.txt': 'two\n' });
  const first = await name();
  assert.match(first, /^[0-9a-f]{64}$/);
  forgetPasses(repo);
  const asked = await name();
  assert.notEqual(asked, first);
  fs.mkdirSync(path.join(dir, 'node_modules', 'a'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'node_modules', '.package-lock.json'), '{}');
  assert.notEqual(await name(), asked);
});

test('checkReuse run: a PR takes the pass of the same content under another head', async () => {
  const { repo, dir } = makeRepo(true);
  const pr = async (name: string, num: number) => {
    const head = git(dir, 'rev-parse', name), url = `https://github.com/o/r/pull/${num}`, before = runs();
    await new Promise<void>((done) => startPrTests(repo, { url, head, num, base: 'main' }, done));
    const r = testResult(prTestKey(url, head))!;
    return [r.state, r.state === 'pass' && !!r.reused, runs() - before];
  };
  assert.deepEqual(await pr(branch(dir, { 'b.txt': 'two\n' }), 1), ['pass', false, 2]);
  assert.deepEqual(await pr(branch(dir, { 'b.txt': 'two\n' }), 2), ['pass', true, 0]);
  assert.deepEqual(await pr(branch(dir, { 'b.txt': 'other\n' }), 3), ['pass', false, 2]);
});
