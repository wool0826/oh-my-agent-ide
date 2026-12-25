import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { localTestKey, runFacts, startLocalTests, stopMergeChecks, testResult } from '../src/main/mergeTests';
import { startVisual, visualError, visualFacts } from '../src/main/visualCheck';
import type { Repo } from '../src/shared/types';

// T-0606: quitting ends the merge queue's test run and its screen check. In a file of its own: the stop is for good.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-quit-'));
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const pidOf = (f: string) => { try { return Number(fs.readFileSync(path.join(tmp, f), 'utf8')); } catch { return 0; } };
async function until(ok: () => boolean, what: string, ms = 60_000) {
  for (const t0 = Date.now(); !ok(); await new Promise((r) => setTimeout(r, 25))) if (Date.now() - t0 > ms) assert.fail(`not in ${ms} ms: ${what}`);
}

test('quitChecks: quitting ends the queue\'s tests and screen check with no result, so they run again after the start', async () => {
  // A command that writes its process id and goes on for a minute.
  const wait = path.join(tmp, 'wait.js').replace(/\\/g, '/');
  fs.writeFileSync(wait, `require('fs').writeFileSync(require('path').join(__dirname, process.argv[2]), String(process.pid)); setTimeout(() => {}, 60000);`);
  const origin = path.join(tmp, 'origin.git');
  const dir = path.join(tmp, 'repo');
  git(tmp, 'init', '-q', '--bare', origin);
  git(tmp, 'init', '-q', '-b', 'main', dir);
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@localhost');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: `node ${wait} tests.pid`, 'e2e:visual': `node ${wait} visual.pid` } }));
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'Start');
  git(dir, 'remote', 'add', 'origin', origin);
  git(dir, 'push', '-q', 'origin', 'main');
  const baseSha = git(dir, 'rev-parse', 'main');
  git(dir, 'switch', '-q', '-c', 'agent/t-1');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'two\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'Change');
  const sha = git(dir, 'rev-parse', 'HEAD');
  git(dir, 'switch', '-q', 'main');
  const repo = { name: 'quit', url: '', path: dir, description: '', defaultBranch: 'main', addedAt: '', local: true } as Repo;

  let done = 0;
  const local = { branch: 'agent/t-1', sha, base: 'main', baseSha, message: 'Change\n' };
  const visual = { url: 'https://github.com/o/quit/pull/1', head: sha, base: 'main', num: 1, files: ['src/renderer/styles/chat.css'] };
  const key = localTestKey(repo.name, local.branch, sha, baseSha);
  const facts = () => [runFacts(key).state, visualFacts(repo, visual.url, visual.head, visual.files)?.state];
  startLocalTests(repo, local, () => done++);
  startVisual(repo, visual, () => done++);
  await until(() => pidOf('tests.pid') > 0 && pidOf('visual.pid') > 0, 'both commands run');
  assert.deepEqual(facts(), ['running', 'running']);

  stopMergeChecks();
  await until(() => !alive(pidOf('tests.pid')) && !alive(pidOf('visual.pid')), 'both commands ended');
  await until(() => facts().every((s) => s === 'todo'), 'both are to be run again');
  // Nothing says that they failed, which would take the PR out of the queue, and nothing starts any more.
  assert.equal(testResult(key), null);
  assert.equal(visualError(visual.url, visual.head), null);
  startLocalTests(repo, local, () => done++);
  startVisual(repo, visual, () => done++);
  assert.deepEqual(facts(), ['todo', 'todo']);
  assert.equal(done, 0);
});
