// The merge queue's screen check (T-0427, rules in shared/visualGate.ts): the repository's own visual e2e run locally
// on the PR merged over its base, in a worktree of its own beside the app's data, before the queue merges it. One
// run at a time; each head is checked once (kept in memory: after a restart it is checked again).

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { log } from './log';
import { run } from './util';
import { VISUAL_MAX_MS, VISUAL_OUT, VISUAL_SCRIPT, intentScreens, visualRelevant, visualVerdict, type VisualVerdict } from '../shared/visualGate';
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
    p.on('error', (e) => { clearTimeout(timer); resolve({ code: null, out: e.message }); });
    p.on('close', (code) => { clearTimeout(timer); resolve({ code, out }); });
  });
}

const GIT_USER = ['-c', 'user.name=Oh My Agent IDE', '-c', 'user.email=visual-check@localhost'];

/**
 * Check a PR head: a worktree at its base (fetched), the PR merged in (its head from GitHub, else the local branch),
 * the repository's node_modules linked, then `npm run e2e:visual`. `done` is called once it has a result.
 */
export function startVisual(repo: Repo, a: { url: string; head: string; base: string; num: number; branches: string[]; files: readonly string[] }, done: () => void) {
  const key = keyOf(a.url, a.head);
  if (running || results.has(key)) return;
  running = key;
  results.set(key, { state: 'running' });
  void (async (): Promise<Result> => {
    const dir = path.join(os.tmpdir(), 'oma-visual', `${repo.name}-${a.num}-${Date.now()}`);
    let added = false;
    const git = (args: string[], cwd = repo.path) => run('git', args, { cwd, timeoutMs: 120_000 });
    try {
      if ((await git(['fetch', '-q', 'origin', a.base])).code !== 0) return { state: 'error', detail: 'base not fetched' };
      let ref = '';
      if ((await git(['fetch', '-q', 'origin', `pull/${a.num}/head`])).code === 0) ref = (await git(['rev-parse', 'FETCH_HEAD'])).stdout.trim();
      for (const b of a.branches) {
        if (ref || !b) continue;
        if ((await git(['rev-parse', '--verify', '-q', `refs/heads/${b}`])).code === 0) ref = `refs/heads/${b}`;
      }
      if (!ref) return { state: 'error', detail: 'PR head not found' };
      fs.mkdirSync(path.dirname(dir), { recursive: true });
      if ((await git(['worktree', 'add', '-q', '--detach', dir, `origin/${a.base}`])).code !== 0) return { state: 'error', detail: 'worktree not made' };
      added = true;
      const merge = await git([...GIT_USER, 'merge', '-q', '--no-ff', '--no-edit', ref], dir);
      if (merge.code !== 0) return { state: 'error', detail: 'does not merge cleanly' };
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
      if (!pkg.scripts?.[VISUAL_SCRIPT]) return { state: 'skip' };
      const modules = path.join(repo.path, 'node_modules');
      if (fs.existsSync(modules) && !fs.existsSync(path.join(dir, 'node_modules'))) fs.symlinkSync(modules, path.join(dir, 'node_modules'), 'junction');
      const r = await shell(`npm run ${VISUAL_SCRIPT}`, dir, VISUAL_MAX_MS);
      const outDir = path.join(dir, VISUAL_OUT);
      const actual = fs.existsSync(outDir) ? fs.readdirSync(outDir) : [];
      const v = visualVerdict(r.code, actual, intentScreens(a.files));
      if (v.state === 'error') log.warn('visual check: no screen compared', a.url, r.out.slice(-600));
      return { ...v, detail: v.state === 'error' ? (r.code === null ? 'did not finish' : 'failed before comparing') : undefined };
    } catch (e) {
      return { state: 'error', detail: (e as Error).message.slice(0, 200) };
    } finally {
      if (added) {
        // The link first: removing the worktree must never reach into the repository's own node_modules.
        try { fs.unlinkSync(path.join(dir, 'node_modules')); } catch { /* not linked */ }
        await git(['worktree', 'remove', '--force', dir]);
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
