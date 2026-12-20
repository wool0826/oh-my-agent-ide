// The merge queue's own test run (T-0522, rules in shared/mergeQueue.ts): the repository's tests and build on what
// would merge, in a scratch worktree with the repository's node_modules linked. A PR is tested at the head the queue
// read (its base already in it); a local-only branch is squashed onto its default branch there first, and that commit
// is what the queue then moves the default branch to. One run at a time; results are kept in memory by head (and base),
// so after a restart a head is tested again.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runLine } from './cmdLine';
import { log } from './log';
import { run } from './util';
import { checkCommands, installsPackages, outputTail, type TestState } from '../shared/mergeQueue';
import type { Repo } from '../shared/types';

type Result =
  | { state: 'running' }
  | { state: 'skip' }
  | { state: 'pass'; commit?: string }
  | { state: 'fail'; cmd: string; tail: string }
  | { state: 'conflict'; files: string[] }
  | { state: 'error'; detail: string };

const results = new Map<string, Result>();
const MAX_KEPT = 100;
let running: string | null = null;
/** Each process has its own folder, so a sweep never reaches a run of another app or test process. */
const BASE = path.join(os.tmpdir(), 'oma-mergetest');
const ROOT = path.join(BASE, String(process.pid));
/** Longest one command may take. */
const COMMAND_MS = 20 * 60_000;

export const prTestKey = (url: string, head: string) => `${url.toLowerCase()}#${head}`;
export const localTestKey = (repo: string, branch: string, sha: string, base: string) => `local:${repo}/${branch}#${sha}:${base}`;

/** The scripts in a checkout's package.json, or null. */
function scriptsIn(dir: string): Record<string, unknown> | null {
  try {
    return (JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as { scripts?: Record<string, unknown> }).scripts ?? null;
  } catch { return null; }
}

/**
 * What the queue knows of a test run: null when there is nothing to run (the repository's main checkout has no test
 * or build script, or the run found none); `todo` to start it.
 */
export function testFacts(repo: Repo | null, key: string): { state: TestState } | null {
  if (!repo || !checkCommands(scriptsIn(repo.path)).length) return null;
  return results.get(key)?.state === 'skip' ? null : runFacts(key);
}

/** The same for a local-only branch, which is always squashed and committed here, with or without tests to run. */
export function runFacts(key: string): { state: TestState } {
  const r = results.get(key);
  if (!r) return running ? { state: 'running' } : { state: 'todo' };
  return { state: r.state === 'skip' ? 'pass' : r.state };
}

/** A finished run, for the hand-back and the merge. */
export function testResult(key: string): Exclude<Result, { state: 'running' }> | null {
  const r = results.get(key);
  return r && r.state !== 'running' ? r : null;
}

/** Forget a result, so that the same head put back in the queue is tested again. */
export function testForget(key: string) {
  if (running !== key) results.delete(key);
}

/** Take the node_modules link out first: removing the worktree must never reach into the repository's own. */
function unlinked(dir: string): boolean {
  const link = path.join(dir, 'node_modules');
  const isLink = () => { try { return fs.lstatSync(link).isSymbolicLink(); } catch { return false; } };
  if (!isLink()) return true;
  try { fs.unlinkSync(link); } catch { /* checked below */ }
  if (!isLink()) return true;
  log.warn('merge tests: node_modules link not removed; worktree kept', dir);
  return false;
}

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; } };

/**
 * Folders an earlier run left (the app closed during it), then git's note of them: this process's own (one run at a
 * time, so none is in use) and those of processes that ended. Another live process's folders are left alone.
 */
async function sweep(repo: Repo) {
  let pids: string[];
  try { pids = fs.readdirSync(BASE); } catch { return; }
  for (const p of pids) {
    if (p !== String(process.pid) && (!/^\d+$/.test(p) || alive(Number(p)))) continue;
    let names: string[];
    try { names = fs.readdirSync(path.join(BASE, p)); } catch { continue; }
    for (const n of names) {
      const dir = path.join(BASE, p, n);
      if (unlinked(dir)) try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* in use */ }
    }
  }
  await run('git', ['worktree', 'prune'], { cwd: repo.path, timeoutMs: 60_000 });
}

/** The checkout's package-lock.json, or null. */
function lock(dir: string): string | null {
  try { return fs.readFileSync(path.join(dir, 'package-lock.json'), 'utf8').replace(/\r\n/g, '\n'); } catch { return null; }
}

/** The checkout's tests and build, one command after another until one fails. */
async function runChecks(repo: Repo, dir: string): Promise<Result> {
  const scripts = scriptsIn(dir);
  const cmds = checkCommands(scripts);
  if (!cmds.length) return { state: 'skip' };
  const modules = path.join(repo.path, 'node_modules');
  // Scripts that install packages get no link: they would install into the main checkout's node_modules.
  if (!installsPackages(scripts) && fs.existsSync(modules) && !fs.existsSync(path.join(dir, 'node_modules'))) fs.symlinkSync(modules, path.join(dir, 'node_modules'), 'junction');
  for (const cmd of cmds) {
    const r = await runLine(cmd, dir, COMMAND_MS);
    if (r.timedOut || r.code === null) return { state: 'error', detail: `${cmd} did not finish in ${COMMAND_MS / 60_000} minutes` };
    if (r.code !== 0) {
      // The linked node_modules is the main checkout's: with other dependencies the failure may be the link's, not
      // the branch's, so it is not handed to the Worker.
      if (lock(dir) !== lock(repo.path)) return { state: 'error', detail: `${cmd} failed, and its dependencies differ from the main checkout's node_modules` };
      return { state: 'fail', cmd, tail: outputTail(r.out) };
    }
  }
  return { state: 'pass' };
}

/** Run `body` in a new detached worktree at `at`; the worktree goes afterwards whatever happens. */
function start(repo: Repo, key: string, name: string, at: () => Promise<string | null>, body: (dir: string, git: (args: string[], cwd?: string) => ReturnType<typeof run>) => Promise<Result>, done: () => void) {
  if (running || results.has(key)) return;
  running = key;
  results.set(key, { state: 'running' });
  void (async (): Promise<Result> => {
    const dir = path.join(ROOT, `${repo.name}-${name.replace(/[^\w.-]+/g, '-')}-${Date.now()}`);
    let added = false;
    const git = (args: string[], cwd = repo.path) => run('git', args, { cwd, timeoutMs: 120_000 });
    try {
      await sweep(repo);
      const ref = await at();
      if (!ref) return { state: 'error', detail: 'commit not found' };
      fs.mkdirSync(ROOT, { recursive: true });
      if ((await git(['worktree', 'add', '-q', '--detach', dir, ref])).code !== 0) return { state: 'error', detail: 'worktree not made' };
      added = true;
      return await body(dir, git);
    } catch (e) {
      return { state: 'error', detail: (e as Error).message.slice(0, 200) };
    } finally {
      if (added && unlinked(dir)) await git(['worktree', 'remove', '--force', dir]);
    }
  })().then((r) => {
    results.set(key, r);
    while (results.size > MAX_KEPT) results.delete(results.keys().next().value!);
    running = null;
    log.info('merge tests', key, r.state, r.state === 'fail' ? r.cmd : r.state === 'error' ? r.detail : '');
    done();
  });
}

/** Test a PR at the head the queue read: GitHub says its base is in it, so the head is what would merge. */
export function startPrTests(repo: Repo, a: { url: string; head: string; num: number }, done: () => void) {
  start(repo, prTestKey(a.url, a.head), `pr${a.num}`, async () => {
    const git = (args: string[]) => run('git', args, { cwd: repo.path, timeoutMs: 120_000 });
    const have = async () => (await git(['cat-file', '-e', `${a.head}^{commit}`])).code === 0;
    if (!(await have())) await git(['fetch', '-q', 'origin', `pull/${a.num}/head`]);
    if (!(await have())) await git(['fetch', '-q', 'origin', a.head]);
    return (await have()) ? a.head : null;
  }, (dir) => runChecks(repo, dir), done);
}

/**
 * Squash a local-only branch onto the default branch's tip in a scratch worktree, test it there, and commit it with
 * the repository's own identity. The commit is the result; nothing in the repository's branches moves here.
 */
export function startLocalTests(repo: Repo, a: { branch: string; sha: string; base: string; baseSha: string; message: string }, done: () => void) {
  start(repo, localTestKey(repo.name, a.branch, a.sha, a.baseSha), a.branch, async () => a.baseSha, async (dir, git) => {
    const squash = await git(['merge', '--squash', '-q', a.sha], dir);
    if (squash.code !== 0) {
      const u = await git(['diff', '--name-only', '--diff-filter=U'], dir);
      const files = u.stdout.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      return files.length ? { state: 'conflict', files } : { state: 'error', detail: (squash.stderr || squash.stdout).trim().split('\n')[0]?.slice(0, 200) || 'squash failed' };
    }
    if ((await git(['diff', '--cached', '--quiet'], dir)).code === 0) return { state: 'error', detail: `nothing to merge: its changes are on ${a.base} already` };
    const checked = await runChecks(repo, dir);
    if (checked.state !== 'pass' && checked.state !== 'skip') return checked;
    // Build output the checks wrote must not go into the commit: only what the squash staged does.
    const commit = await run('git', ['commit', '-q', '--no-verify', '-F', '-'], { cwd: dir, timeoutMs: 120_000, input: a.message });
    if (commit.code !== 0) return { state: 'error', detail: `commit failed: ${(commit.stderr || commit.stdout).trim().split('\n')[0]?.slice(0, 200)}` };
    const sha = (await git(['rev-parse', 'HEAD'], dir)).stdout.trim();
    return sha ? { state: 'pass', commit: sha } : { state: 'error', detail: 'commit not read' };
  }, done);
}

/**
 * Move a local-only repository's default branch from `baseSha` to the tested `commit`: in the checkout that has it
 * checked out (clean only, and by fast-forward), or as a ref when none has. 'moved': the default branch is not at
 * `baseSha` any more. Null when done, else why not.
 */
export async function moveDefault(repo: Repo, a: { base: string; baseSha: string; commit: string }): Promise<string | null | 'moved'> {
  const git = (args: string[], cwd = repo.path) => run('git', args, { cwd, timeoutMs: 120_000 });
  const ref = `refs/heads/${a.base}`;
  if ((await git(['rev-parse', '--verify', '-q', ref])).stdout.trim() !== a.baseSha) return 'moved';
  const list = await git(['worktree', 'list', '--porcelain']);
  if (list.code !== 0) return 'git worktree list failed';
  let where: string | null = null;
  let dir: string | null = null;
  for (const line of list.stdout.split(/\r?\n/)) {
    if (line.startsWith('worktree ')) dir = line.slice(9).trim();
    else if (line.trim() === `branch ${ref}`) where = dir;
  }
  if (!where) {
    const r = await git(['update-ref', '-m', 'merge queue', ref, a.commit, a.baseSha]);
    return r.code === 0 ? null : (r.stderr || r.stdout).trim().split('\n')[0]?.slice(0, 200) || 'update-ref failed';
  }
  const status = await git(['status', '--porcelain', '--untracked-files=no'], where);
  if (status.code !== 0) return `git status failed in ${where}`;
  if (status.stdout.trim()) return `${where} has uncommitted changes on ${a.base}`;
  const r = await git(['merge', '--ff-only', '-q', a.commit], where);
  return r.code === 0 ? null : (r.stderr || r.stdout).trim().split('\n')[0]?.slice(0, 200) || 'fast-forward failed';
}
