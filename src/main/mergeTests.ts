// The merge queue's own test run (T-0522, rules in shared/mergeQueue.ts): the repository's tests and build on what
// would merge, in a scratch worktree with the repository's node_modules linked. A PR is tested at the head the queue
// read (its base already in it); a local-only branch is squashed onto its default branch there first, and that commit
// is what the queue then moves the default branch to. One run at a time; results are kept in memory by head (and base).
// A pass is also kept on disk by its content (main/checkReuse.ts, T-0880), so the same content is not run twice.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { passOnce } from './checkReuse';
import { checkMs, runCheck } from './cpuLimit';
import { log } from './log';
import { run } from './util';
import { failedTests } from '../shared/ciBaseline';
import { outsideExit } from '../shared/crashRecovery';
import { lockContent } from '../shared/lockfile';
import { E2E_COMMAND, E2E_MS, checkCommands, e2eEnd, installsPackages, outputTail, type RunMode, type TestState } from '../shared/mergeQueue';
import { cutMerge, nameStatus, staleLock, statusPaths } from '../shared/queueRecovery';
import { unfinishedRun, unfinishedText } from '../shared/mergeRetry';
import type { FullRunResult } from '../shared/fullRun';
import type { Repo, UnfinishedCheck } from '../shared/types';

/** `tests`: the failing tests by name. `reused`: not run, the same content passed then (T-0880). */
type Result =
  | { state: 'running' }
  | { state: 'skip' }
  | { state: 'pass'; commit?: string; reused?: string }
  | { state: 'fail'; cmd: string; tail: string; tests?: string[] }
  | { state: 'conflict'; files: string[] }
  /**
   * `tail`: the output of a command that failed, where the failure is not handed to the Worker (other dependencies).
   * `unfinished`: a command did not end by itself, so the run is tried once more (T-0674, shared/mergeRetry.ts).
   */
  | { state: 'error'; detail: string; cmd?: string; tail?: string; tests?: string[]; unfinished?: UnfinishedCheck }
  /** The tests and the build passed; the e2e files of what it changes could not be run (T-0570). */
  | { state: 'e2eError'; detail: string; tail?: string; unfinished?: UnfinishedCheck };

/** git in the repository, or in the folder given. */
export type CheckGit = (args: string[], cwd?: string) => ReturnType<typeof run>;

const results = new Map<string, Result>();
const MAX_KEPT = 100;
let running: string | null = null;
/** The run going on: its repository, what it runs, and how to end it early (endFullRun), which one of `keep` is not. */
let current: { repo: string; mode: RunMode; keep: boolean; cut: AbortController } | null = null;
/** Called each time a run has ended: the next one may start (main/fullRun.ts). */
let idle: (() => void) | null = null;
export const onChecksIdle = (fn: () => void) => { idle = fn; };
export const checksBusy = () => !!running;
/** The run going on is that one, not another one it waits for. */
export const checksOn = (key: string) => running === key;
/** Each process has its own folder, so a sweep never reaches a run of another app or test process. */
const BASE = path.join(os.tmpdir(), 'oma-mergetest');
const ROOT = path.join(BASE, String(process.pid));
/** Aborted when the app quits: the runs here and the screen check's (main/visualCheck.ts) end with it (T-0606). */
const quit = new AbortController();
export const quitSignal = quit.signal;

/**
 * The app is quitting: what runs is ended, whole process tree, and nothing more starts. A run cut off this way has no
 * result, so the queue entry stays as it is on disk and is tested again after the start.
 */
export const stopMergeChecks = () => quit.abort();

/** Longest one command may take. */
const COMMAND_MS = 20 * 60_000;
/** A command's time limit; a test sets a short one for all of them. */
const limitMs = (ms: number) => Number(process.env.OMA_CHECK_LIMIT_MS) || checkMs(ms);

/** A run whose command did not end by itself. */
function unfinished(cmd: string, r: { timedOut: boolean; out: string }, ms: number): { detail: string; unfinished: UnfinishedCheck } {
  const u = unfinishedRun(cmd, r, ms);
  return { detail: unfinishedText(u), unfinished: u };
}

/**
 * A run that leaves checks out (without the e2e files, or build only) is another run of the same head: what it found
 * never stands for a full one, nor the other way round.
 */
const modeKey = (mode: RunMode) => (mode === 'full' ? '' : `:${mode.toLowerCase()}`);
export const prTestKey = (url: string, head: string, mode: RunMode = 'full') => `${url.toLowerCase()}#${head}${modeKey(mode)}`;
export const fullRunKey = (repo: string, commit: string) => `full:${repo}#${commit}`;
export const localTestKey = (repo: string, branch: string, sha: string, base: string, mode: RunMode = 'full') => `local:${repo}/${branch}#${sha}:${base}${modeKey(mode)}`;

/** The scripts in a checkout's package.json, or null. */
export function scriptsIn(dir: string): Record<string, unknown> | null {
  try {
    return (JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as { scripts?: Record<string, unknown> }).scripts ?? null;
  } catch { return null; }
}

/**
 * What the queue knows of a test run: null when there is nothing to run (the repository's main checkout has no script
 * that `mode` runs, or the run found none); `todo` to start it.
 */
export function testFacts(repo: Repo | null, key: string, mode: RunMode = 'full'): { state: TestState } | null {
  if (!repo || !checkCommands(scriptsIn(repo.path), mode).length) return null;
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

/** Forget every pass in memory: a head put to the queue is looked at again (the user asked for a new run, T-0880). */
export function testForgetPasses() {
  for (const [key, r] of results) if (r.state === 'pass') results.delete(key);
}

/**
 * End the run going on when it runs tests that `buildOnly` says its repository no longer needs (T-0659): it has no
 * result, and the queue starts the shorter one in its place. The full run after build-only merges is not one of them.
 */
export function endFullRun(buildOnly: (repo: string) => boolean) {
  if (current && !current.keep && current.mode !== 'build' && buildOnly(current.repo)) current.cut.abort();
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

export const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; } };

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

/** What the checkout's package-lock.json installs (shared/lockfile.ts), or null. */
function lock(dir: string): string | null {
  try { return lockContent(fs.readFileSync(path.join(dir, 'package-lock.json'), 'utf8')); } catch { return null; }
}

/**
 * A command that failed: the branch's failure, with its output, or an error when its dependencies differ from those of
 * the main checkout. The linked node_modules is that checkout's, so the failure may be the link's, not the branch's: it
 * is not handed to the Worker, and the output is kept for the Dispatcher (T-0659). `all`: its output as far as it is
 * kept, for the failing tests by name; `lines`: that many last lines of it are handed on, not only those of `out`.
 */
function failed(repo: Repo, dir: string, cmd: string, out: string, all: string, lines?: number): Extract<Result, { state: 'fail' }> | { state: 'error'; detail: string; cmd: string; tail: string; tests?: string[] } {
  const more = { tests: failedTests(all).get('') ?? [] };
  const tail = lines === undefined ? outputTail(out) : outputTail(all, lines);
  if (lock(dir) === lock(repo.path)) return { state: 'fail', cmd, tail, ...more };
  return { state: 'error', detail: `${cmd} failed, and its dependencies differ from the main checkout's node_modules`, cmd, tail, ...more };
}

/** What is kept of a command's output, in characters, and what a full run by itself hands on of it, in lines. */
const KEPT_OUT = 200_000;
const FULL_TAIL = 100;

/**
 * The checkout's tests and build, one command after another until one fails; last, the e2e files of what it changes
 * since `e2e.base` (T-0570, with a time limit of its own). `e2e.hold`: a run of them that could not happen is told
 * apart (`e2eError`: a card asks the user); without it, it is an error like any other. `e2e.lines`: how
 * much of a failure's output is handed on (`failed`). `e2e.carry`: the name of all this run hangs on, under which the e2e files
 * that passed are not run again by the next try ('': none are, T-0880). `mode`: which of them run.
 */
async function runChecks(repo: Repo, dir: string, mode: RunMode, e2e: { base: string; hold: boolean; lines?: number; carry?: string }, signal: AbortSignal): Promise<Result> {
  const scripts = scriptsIn(dir);
  const cmds = checkCommands(scripts, mode);
  if (!cmds.length) return { state: 'skip' };
  const modules = path.join(repo.path, 'node_modules');
  // Scripts that install packages get no link: they would install into the main checkout's node_modules.
  if (!installsPackages(scripts, mode) && fs.existsSync(modules) && !fs.existsSync(path.join(dir, 'node_modules'))) fs.symlinkSync(modules, path.join(dir, 'node_modules'), 'junction');
  for (const cmd of cmds) {
    if (signal.aborted) return { state: 'error', detail: 'stopped' };
    let all = '';
    const out = (s: string) => { all = `${all}${s}`.slice(-KEPT_OUT); };
    const ms = limitMs(cmd === E2E_COMMAND ? E2E_MS : COMMAND_MS);
    if (cmd === E2E_COMMAND) {
      const r = await runCheck(cmd, dir, ms, { out, env: { CI: '1', OMA_E2E_BASE: e2e.base, ...(e2e.carry === undefined ? {} : { OMA_E2E_CARRY: e2e.carry }) }, signal, atQuit: quitSignal });
      const end = e2eEnd(r);
      if (end === 'pass') continue;
      const error = e2e.hold ? 'e2eError' : 'error';
      if (end === 'fail') {
        const f = failed(repo, dir, cmd, r.out, all, e2e.lines);
        return f.state === 'fail' ? f : { ...f, state: error };
      }
      if (r.timedOut || outsideExit(r.code)) return { state: error, ...unfinished(cmd, r, ms) };
      const detail = `${cmd} could not run its files (exit ${r.code}): ${outputTail(r.out).split('\n').filter((l) => l.trim()).pop()?.slice(0, 160) ?? ''}`;
      return { state: error, detail };
    }
    const r = await runCheck(cmd, dir, ms, { out, signal, atQuit: quitSignal });
    if (r.timedOut || outsideExit(r.code)) return { state: 'error', ...unfinished(cmd, r, ms) };
    if (r.code !== 0) return failed(repo, dir, cmd, r.out, all, e2e.lines);
  }
  return { state: 'pass' };
}

/**
 * The queue's checks of what would merge, taken from a run of the same content when one passed (T-0880). A repository
 * whose scripts install packages gets them anew each time, so nothing says that two runs had the same.
 */
async function checksOnce(repo: Repo, dir: string, mode: RunMode, e2e: { base: string; hold: boolean }, git: CheckGit, signal: AbortSignal): Promise<Result> {
  const run = (carry: string) => runChecks(repo, dir, mode, { ...e2e, carry }, signal);
  const scripts = scriptsIn(dir);
  const cmds = checkCommands(scripts, mode);
  if (!cmds.length || installsPackages(scripts, mode)) return run('');
  return passOnce<Result>(repo, dir, { kind: mode, cmds, base: e2e.base }, git, signal, run);
}

/** Run `body` in a new detached worktree at `at`; the worktree goes afterwards whatever happens. `keep`: endFullRun leaves it. */
function start(repo: Repo, key: string, mode: RunMode, name: string, at: () => Promise<string | null>, body: (dir: string, git: CheckGit, signal: AbortSignal) => Promise<Result>, done: () => void, keep = false) {
  if (quitSignal.aborted || running || results.has(key)) return;
  running = key;
  const cut = new AbortController();
  current = { repo: repo.name, mode, keep, cut };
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
      return await body(dir, git, AbortSignal.any([quitSignal, cut.signal]));
    } catch (e) {
      return { state: 'error', detail: (e as Error).message.slice(0, 200) };
    } finally {
      if (added && unlinked(dir)) await git(['worktree', 'remove', '--force', dir]);
    }
  })().then((r) => {
    current = null;
    if (quitSignal.aborted) { results.delete(key); running = null; return; }
    if (cut.signal.aborted) {
      results.delete(key);
      running = null;
      log.info('merge tests', key, 'ended: the merge policy is build only');
      done();
      idle?.();
      return;
    }
    results.set(key, r);
    while (results.size > MAX_KEPT) results.delete(results.keys().next().value!);
    running = null;
    log.info('merge tests', key, r.state, r.state === 'fail' ? r.cmd : r.state === 'error' || r.state === 'e2eError' ? r.detail : r.state === 'pass' && r.reused ? `reused: the same content passed at ${r.reused}` : '');
    done();
    idle?.();
  });
}

/**
 * Every check of the default branch at `commit`, by itself (main/fullRun.ts, T-0675): the e2e files are those of what
 * changed since `base`. `extra` is a last check in the same worktree, once the others passed; null when it finds nothing
 * to say. False when no run can start now. An older result of the commit is not looked at: the caller knows it.
 */
export function startFullRun(repo: Repo, a: { commit: string; base: string; extra?: (dir: string, git: CheckGit, signal: AbortSignal) => Promise<FullRunResult | null> }, done: () => void): boolean {
  if (quitSignal.aborted || running) return false;
  const key = fullRunKey(repo.name, a.commit);
  results.delete(key);
  start(repo, key, 'full', 'full', async () => a.commit, async (dir, git, signal) => {
    const r = await runChecks(repo, dir, 'full', { base: a.base, hold: false, lines: FULL_TAIL }, signal);
    if (r.state !== 'pass' && r.state !== 'skip') return r;
    return (await a.extra?.(dir, git, signal)) ?? r;
  }, done, true);
  return true;
}

/** Test a PR at the head the queue read: GitHub says its base is in it, so the head is what would merge. */
export function startPrTests(repo: Repo, a: { url: string; head: string; num: number; base: string; mode?: RunMode }, done: () => void) {
  const mode = a.mode ?? 'full';
  start(repo, prTestKey(a.url, a.head, mode), mode, `pr${a.num}`, async () => {
    const git = (args: string[]) => run('git', args, { cwd: repo.path, timeoutMs: 120_000 });
    const have = async () => (await git(['cat-file', '-e', `${a.head}^{commit}`])).code === 0;
    if (!(await have())) await git(['fetch', '-q', 'origin', `pull/${a.num}/head`]);
    if (!(await have())) await git(['fetch', '-q', 'origin', a.head]);
    // The base as GitHub has it now: the head holds it, so against an older `origin/<base>` the commits the PR took
    // in would count as its own changes and call for e2e files it never touched. Not fetched: the older one serves.
    if (mode === 'full') await git(['fetch', '-q', 'origin', a.base]);
    return (await have()) ? a.head : null;
  }, (dir, git, signal) => checksOnce(repo, dir, mode, { base: `origin/${a.base}`, hold: true }, git, signal), done);
}

/**
 * Squash a local-only branch onto the default branch's tip in a scratch worktree, test it there, and commit it with
 * the repository's own identity. The commit is the result; nothing in the repository's branches moves here.
 */
export function startLocalTests(repo: Repo, a: { branch: string; sha: string; base: string; baseSha: string; message: string; mode?: RunMode }, done: () => void) {
  const mode = a.mode ?? 'full';
  start(repo, localTestKey(repo.name, a.branch, a.sha, a.baseSha, mode), mode, a.branch, async () => a.baseSha, async (dir, git, signal) => {
    const squash = await git(['merge', '--squash', '-q', a.sha], dir);
    if (squash.code !== 0) {
      const u = await git(['diff', '--name-only', '--diff-filter=U'], dir);
      const files = u.stdout.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      return files.length ? { state: 'conflict', files } : { state: 'error', detail: (squash.stderr || squash.stdout).trim().split('\n')[0]?.slice(0, 200) || 'squash failed' };
    }
    if ((await git(['diff', '--cached', '--quiet'], dir)).code === 0) return { state: 'error', detail: `nothing to merge: its changes are on ${a.base} already` };
    // The squash is staged on the base's tip: the e2e files of what is staged. No card for a local branch.
    const checked = await checksOnce(repo, dir, mode, { base: a.baseSha, hold: false }, git, signal);
    if (checked.state !== 'pass' && checked.state !== 'skip') return checked;
    // Build output the checks wrote must not go into the commit: only what the squash staged does.
    const commit = await run('git', ['commit', '-q', '--no-verify', '-F', '-'], { cwd: dir, timeoutMs: 120_000, input: a.message });
    if (commit.code !== 0) return { state: 'error', detail: `commit failed: ${(commit.stderr || commit.stdout).trim().split('\n')[0]?.slice(0, 200)}` };
    const sha = (await git(['rev-parse', 'HEAD'], dir)).stdout.trim();
    return sha ? { state: 'pass', commit: sha, ...(checked.state === 'pass' && checked.reused ? { reused: checked.reused } : {}) } : { state: 'error', detail: 'commit not read' };
  }, done);
}

/** The checkout that has `ref` checked out, null when none has, false when git could not say. */
async function checkoutOf(repo: Repo, ref: string): Promise<string | null | false> {
  const list = await run('git', ['worktree', 'list', '--porcelain'], { cwd: repo.path, timeoutMs: 120_000 });
  if (list.code !== 0) return false;
  let where: string | null = null;
  let dir: string | null = null;
  for (const line of list.stdout.split(/\r?\n/)) {
    if (line.startsWith('worktree ')) dir = line.slice(9).trim();
    else if (line.trim() === `branch ${ref}`) where = dir;
  }
  return where;
}

/** When this app process started: a lock file older than that is not held by one of its own git commands. */
const STARTED_MS = Date.now() - process.uptime() * 1000;
export const startedMs = () => STARTED_MS;

/**
 * After an app that stopped while it moved the default branch to `moving.commit` (T-0543), with the default branch
 * not moved: the lock files its git left (the branch's ref, the checkout's index) go, and a fast-forward cut halfway
 * through the checkout's files is put back to HEAD. Nothing is put back when a change there is not the merge's.
 * `done`: what was done, for the log; `failed`: why the checkout could not be put back, or null.
 */
export async function undoMove(repo: Repo, a: { base: string; moving: { commit: string; at: string } }): Promise<{ done: string[]; failed: string | null }> {
  const done: string[] = [];
  const fail = (why: string) => ({ done, failed: why });
  const ok = () => ({ done, failed: null });
  const git = (args: string[], cwd = repo.path, input?: string) => run('git', args, { cwd, timeoutMs: 120_000, input });
  const dropLock = (file: string) => {
    let mtime: number;
    try { mtime = fs.statSync(file).mtimeMs; } catch { return; }
    if (!staleLock(mtime, a.moving.at, STARTED_MS)) return;
    try { fs.rmSync(file, { force: true }); done.push(`removed ${file}`); } catch (e) { done.push(`${file} not removed: ${(e as Error).message}`); }
  };
  const ref = `refs/heads/${a.base}`;
  const common = (await git(['rev-parse', '--git-common-dir'])).stdout.trim();
  if (common) dropLock(path.join(path.resolve(repo.path, common), ...ref.split('/')) + '.lock');
  const where = await checkoutOf(repo, ref);
  if (!where) return ok();
  const gitDir = (await git(['rev-parse', '--git-dir'], where)).stdout.trim();
  if (gitDir) dropLock(path.join(path.resolve(where, gitDir), 'index.lock'));
  const status = await git(['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all'], where);
  if (status.code !== 0) return fail(`git status failed in ${where}`);
  const dirty = statusPaths(status.stdout);
  if (!dirty.length) return ok();
  const diff = await git(['diff', '--name-status', '-z', '--no-renames', 'HEAD', a.moving.commit, '--'], where);
  const tree = await git(['ls-tree', '-r', '-z', a.moving.commit], where);
  if (diff.code !== 0 || tree.code !== 0) return fail(`${a.moving.commit} not read`);
  const changes = nameStatus(diff.stdout);
  const target = new Map<string, string>();
  for (const rec of tree.stdout.split('\0')) {
    const m = /^\S+ \S+ ([0-9a-f]{40,64})\t(.+)$/s.exec(rec);
    if (m) target.set(m[2], m[1]);
  }
  const mine = dirty.filter((p) => changes.has(p.path));
  const present = mine.filter((p) => fs.existsSync(path.join(where, p.path)));
  const hashed = present.length ? await git(['hash-object', '--stdin-paths'], where, present.map((p) => p.path).join('\n') + '\n') : null;
  if (hashed && hashed.code !== 0) return fail(`hash-object failed in ${where}`);
  const have = new Map(present.map((p, i) => [p.path, hashed!.stdout.split(/\r?\n/)[i]?.trim() ?? '']));
  // A file is the cut merge's only when written since the move began: one the user had there already is left.
  const fresh = (file: string) => { try { return fs.statSync(path.join(where, file)).mtimeMs >= Date.parse(a.moving.at) - 2_000; } catch { return false; } };
  const plan = cutMerge(dirty.map((p) => ({ ...p, change: changes.get(p.path) ?? null, asTarget: (have.get(p.path) ?? '') === (target.get(p.path) ?? ''), fresh: have.has(p.path) && fresh(p.path) })));
  if (!plan) return fail(`${where} has changes that are not the merge's`);
  const paths = [...plan.restore, ...plan.remove];
  if (!paths.length) return ok();
  // The index back to HEAD for these paths (the cut merge may have written it), then their files.
  const spec = (list: string[]) => list.join('\0') + '\0';
  const reset = await git(['--literal-pathspecs', 'reset', '-q', '--pathspec-from-file=-', '--pathspec-file-nul'], where, spec(paths));
  if (reset.code !== 0) return fail(`git reset failed in ${where}: ${(reset.stderr || reset.stdout).trim().slice(0, 200)}`);
  if (plan.restore.length) {
    const co = await git(['--literal-pathspecs', 'checkout', '-q', '--pathspec-from-file=-', '--pathspec-file-nul'], where, spec(plan.restore));
    if (co.code !== 0) return fail(`git checkout failed in ${where}: ${(co.stderr || co.stdout).trim().slice(0, 200)}`);
  }
  for (const p of plan.remove) try { fs.rmSync(path.join(where, p), { force: true }); } catch { /* left */ }
  done.push(`put back ${paths.length} file(s) of a cut fast-forward in ${where}`);
  return ok();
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
  const where = await checkoutOf(repo, ref);
  if (where === false) return 'git worktree list failed';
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
