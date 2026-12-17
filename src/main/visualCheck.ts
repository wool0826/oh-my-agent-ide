// The merge queue's screen check (T-0427, rules in shared/visualGate.ts): the repository's own visual e2e run locally
// on the PR merged over its base, in a worktree of its own beside the app's data, before the queue merges it. One
// run at a time; each head is checked once (kept in memory: after a restart it is checked again).

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { log } from './log';
import { run } from './util';
import { VISUAL_MAX_FILES, VISUAL_MAX_MS, VISUAL_OUT, VISUAL_SCRIPT, intentScreens, visualRelevant, visualVerdict, type VisualVerdict } from '../shared/visualGate';
import type { Repo } from '../shared/types';

type Result = { state: 'running' } | { state: VisualVerdict['state'] | 'skip'; detail?: string; screens?: string[]; outside?: string[] };

/** By PR and head: `<url>#<sha>`. A head checked once keeps its result; a new head (the base taken in) is checked again. */
const results = new Map<string, Result>();
const MAX_KEPT = 100;
let running: string | null = null;

const keyOf = (url: string, head: string) => `${url.toLowerCase()}#${head}`;

/** What the queue knows of a PR head's check: null when it is not checked; `todo` to start it. */
export function visualFacts(repo: Repo | null, url: string, head: string, files: readonly string[]): { state: 'todo' | 'running' | 'pass' | 'diff' | 'error' } | null {
  if (!repo || !head || !visualRelevant(files)) return null;
  const r = results.get(keyOf(url, head));
  if (!r) return running ? { state: 'running' } : { state: 'todo' };
  if (r.state === 'skip') return null;
  return { state: r.state };
}

/** Forget a head's result, so that the PR put back in the queue is compared again (on the base it then has). */
export function visualForget(url: string, head: string) {
  const key = keyOf(url, head);
  if (running !== key) results.delete(key);
}

/** The screens a finished check found outside the PR's intent, for the queue's note. */
export function visualOutside(url: string, head: string): string[] {
  const r = results.get(keyOf(url, head));
  return r && r.state !== 'running' ? r.outside ?? [] : [];
}

/** Run a command line through the system's shell, its whole process tree stopped after `ms`. */
function shell(line: string, cwd: string, ms: number): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const win = process.platform === 'win32';
    const env: NodeJS.ProcessEnv = { ...process.env, CI: '1' };
    delete env.ELECTRON_RUN_AS_NODE;
    const p = spawn(win ? 'cmd.exe' : '/bin/sh', win ? ['/d', '/s', '/c', line] : ['-c', line], { cwd, env, windowsHide: true, detached: !win });
    let out = '';
    const keep = (b: Buffer) => { out = (out + b.toString()).slice(-4000); };
    p.stdout?.on('data', keep);
    p.stderr?.on('data', keep);
    const timer = setTimeout(() => {
      if (win) spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }).on('error', () => {});
      else try { process.kill(-p.pid!, 'SIGKILL'); } catch { /* already gone */ }
    }, ms);
    // A process the kill did not reach (one that left the group) can keep the output open, so 'close' never comes:
    // shortly after the exit, or after the kill, it is given up on.
    let ended = false;
    const end = (code: number | null) => { if (ended) return; ended = true; clearTimeout(timer); clearTimeout(grace); resolve({ code, out }); };
    let grace: NodeJS.Timeout | undefined;
    const giveUp = (code: number | null, after: number) => { clearTimeout(grace); grace = setTimeout(() => end(code), after); };
    timer.unref?.();
    p.on('error', (e) => { out = e.message; end(null); });
    p.on('exit', (code) => giveUp(code, 10_000));
    p.on('close', (code) => end(code));
    setTimeout(() => giveUp(null, 10_000), ms).unref?.();
  });
}

const GIT_USER = ['-c', 'user.name=Oh My Agent IDE', '-c', 'user.email=visual-check@localhost'];
const ROOT = path.join(os.tmpdir(), 'oma-visual');

/**
 * Take the repository's node_modules link out of a check's worktree. Whether the folder can now be removed: never
 * while the link is still there, or removing it would reach into the repository's own node_modules.
 */
function unlinked(dir: string): boolean {
  const link = path.join(dir, 'node_modules');
  const isLink = () => { try { return fs.lstatSync(link).isSymbolicLink(); } catch { return false; } };
  if (!isLink()) return true;
  try { fs.unlinkSync(link); } catch { /* checked below */ }
  if (!isLink()) return true;
  log.warn('visual check: node_modules link not removed; worktree kept', dir);
  return false;
}

/** Whether the checkout has the screen check's npm script. */
function hasScript(dir: string): boolean {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
    return !!pkg.scripts?.[VISUAL_SCRIPT];
  } catch { return false; }
}

/** Worktrees an earlier run left (the app closed during it): their links taken out, then the folders and git's note of them. */
async function sweep(repo: Repo) {
  let names: string[];
  try { names = fs.readdirSync(ROOT); } catch { return; }
  for (const n of names) {
    const dir = path.join(ROOT, n);
    if (unlinked(dir)) try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* in use */ }
  }
  await run('git', ['worktree', 'prune'], { cwd: repo.path, timeoutMs: 60_000 });
}

/**
 * Check a PR head: a worktree at its base (fetched), the PR merged in (the head the queue read, from GitHub or already here),
 * the repository's node_modules linked, then `npm run e2e:visual`. `done` is called once it has a result.
 */
export function startVisual(repo: Repo, a: { url: string; head: string; base: string; num: number; files: readonly string[] }, done: () => void) {
  const key = keyOf(a.url, a.head);
  if (running || results.has(key)) return;
  running = key;
  results.set(key, { state: 'running' });
  void (async (): Promise<Result> => {
    const dir = path.join(ROOT, `${repo.name}-${a.num}-${Date.now()}`);
    let added = false;
    const git = (args: string[], cwd = repo.path) => run('git', args, { cwd, timeoutMs: 120_000 });
    try {
      await sweep(repo);
      if (a.files.length >= VISUAL_MAX_FILES) return { state: 'error', detail: 'too many files to read what it changes' };
      if ((await git(['fetch', '-q', 'origin', a.base])).code !== 0) return { state: 'error', detail: 'base not fetched' };
      // The very commit the queue read: fetched by its PR (or by itself), else already here (a local branch).
      const have = async () => (await git(['cat-file', '-e', `${a.head}^{commit}`])).code === 0;
      if (!(await have())) await git(['fetch', '-q', 'origin', `pull/${a.num}/head`]);
      if (!(await have())) await git(['fetch', '-q', 'origin', a.head]);
      if (!(await have())) return { state: 'error', detail: 'PR head not found' };
      const ref = a.head;
      fs.mkdirSync(path.dirname(dir), { recursive: true });
      if ((await git(['worktree', 'add', '-q', '--detach', dir, `origin/${a.base}`])).code !== 0) return { state: 'error', detail: 'worktree not made' };
      added = true;
      const merge = await git([...GIT_USER, 'merge', '-q', '--no-ff', '--no-edit', ref], dir);
      if (merge.code !== 0) return { state: 'error', detail: 'does not merge cleanly' };
      if (!hasScript(dir)) return { state: 'skip' };
      const modules = path.join(repo.path, 'node_modules');
      if (fs.existsSync(modules) && !fs.existsSync(path.join(dir, 'node_modules'))) fs.symlinkSync(modules, path.join(dir, 'node_modules'), 'junction');
      const outDir = path.join(dir, VISUAL_OUT);
      const shots = () => fs.existsSync(outDir) ? fs.readdirSync(outDir) : [];
      const r = await shell(`npm run ${VISUAL_SCRIPT}`, dir, VISUAL_MAX_MS);
      const actual = shots();
      let v = visualVerdict(r.code, actual, intentScreens(a.files));
      if (v.state === 'diff') {
        // Run once more on the base alone: a screen that differs there too is not this PR's doing.
        fs.rmSync(outDir, { recursive: true, force: true });
        if ((await git(['reset', '-q', '--hard', `origin/${a.base}`], dir)).code === 0) {
          if (hasScript(dir)) {
            const b = await shell(`npm run ${VISUAL_SCRIPT}`, dir, VISUAL_MAX_MS);
            v = visualVerdict(r.code, actual, intentScreens(a.files), b.code === 0 ? [] : shots());
          }
        }
      }
      if (v.state === 'error') log.warn('visual check: no screen compared', a.url, r.out.slice(-600));
      return { ...v, detail: v.state === 'error' ? (r.code === null ? 'did not finish' : 'failed before comparing') : undefined };
    } catch (e) {
      return { state: 'error', detail: (e as Error).message.slice(0, 200) };
    } finally {
      if (added) {
        // The link first: removing the worktree must never reach into the repository's own node_modules.
        if (unlinked(dir)) await git(['worktree', 'remove', '--force', dir]);
      }
    }
  })().then((r) => {
    results.set(key, r);
    while (results.size > MAX_KEPT) results.delete(results.keys().next().value!);
    running = null;
    log.info('visual check', a.url, r.state, 'detail' in r && r.detail ? r.detail : '', 'outside' in r && r.outside?.length ? r.outside.join(',') : '');
    done();
  });
}

/** A result's reason when the check could not say anything (shown to the Dispatcher). */
export function visualError(url: string, head: string): string | null {
  const r = results.get(keyOf(url, head));
  return r && r.state === 'error' ? r.detail ?? 'failed' : null;
}
