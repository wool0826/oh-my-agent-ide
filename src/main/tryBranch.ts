import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { store } from './store';
import { paths } from './paths';
import { ghEnv } from './repos';
import { dataDir, loadSettings } from './settings';
import { t } from './i18n';
import { log } from './log';
import { resources } from './resources';
import { kill, whenEnded } from './procs';
import { run, runOk } from './util';
import { isAppRepo, overlaps, previewEnv, previewSettings, tryRef, type TryRef, type TryView } from '../shared/tryBranch';
import { lockContent } from '../shared/lockfile';
import type { Repo } from '../shared/types';

/**
 * A task's branch of this app started as a preview (T-0497, shared/tryBranch.ts): a detached worktree of the
 * repository under `<worktrees>/<repo>/.try/<task>`, its packages linked from a checkout with the same lockfile (or
 * installed), built, and run by its own Electron with its own data folder. The preview closing removes all of it;
 * quitting this app closes the previews, and what a crash left behind goes at the next launch.
 */

const dirsOf = (repo: string, taskId: string) => {
  const root = path.join(paths().worktrees, repo, '.try', taskId);
  return { root, app: path.join(root, 'app'), data: path.join(root, 'data'), home: path.join(root, 'home') };
};

const read = (f: string) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };

/** Electron as the checkout's packages hold it (node_modules/electron/path.txt names the program under dist). */
function electronIn(dir: string): string | null {
  const rel = read(path.join(dir, 'node_modules', 'electron', 'path.txt'))?.trim();
  const exe = rel ? path.join(dir, 'node_modules', 'electron', 'dist', rel) : null;
  return exe && fs.existsSync(exe) ? exe : null;
}

/** Whether a process with this id still runs (a preview a crashed app left open). */
function alive(pid: number) {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}

/**
 * Runs a step of the build (install, build) as a process of its own. Stopping or a timeout ends its whole tree:
 * on Windows a signal would end only `cmd.exe` and leave npm writing into the folder being removed.
 */
function runTree(cmd: string, args: string[], o: { cwd: string; env?: NodeJS.ProcessEnv; signal: AbortSignal; timeoutMs: number }): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    if (o.signal.aborted) return resolve({ code: 1, out: '' });
    let out = '';
    const proc = spawn(cmd, args, { cwd: o.cwd, env: o.env ?? process.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' });
    const add = (b: Buffer) => { out = (out + b.toString()).slice(-4000); };
    proc.stdout?.on('data', add);
    proc.stderr?.on('data', add);
    const end = () => kill(proc);
    const timer = setTimeout(end, o.timeoutMs);
    o.signal.addEventListener('abort', end, { once: true });
    whenEnded(proc, (code, error) => {
      clearTimeout(timer);
      o.signal.removeEventListener('abort', end);
      resolve({ code: code ?? 1, out: out + (error ?? '') });
    });
  });
}

type Dirs = ReturnType<typeof dirsOf>;

class Tries {
  private live = new Map<string, { view: TryView; proc: ChildProcess | null; abort: AbortController; repo: Repo }>();
  /** A preview's folders being removed, by task: a new start of the same task waits for it (they share the folder). */
  private cleaning = new Map<string, Promise<void>>();
  /** The launch's sweep of what a crash left; starts wait for it. */
  private swept: Promise<void> = Promise.resolve();

  views(): TryView[] {
    return [...this.live.values()].map((x) => x.view);
  }

  private push() { store.emit('changed'); }

  async start(taskId: string): Promise<void> {
    const x = store.task(taskId);
    const ref = x ? tryRef(x, store.data.repos) : null;
    const repo = x?.repo ? store.repo(x.repo) : null;
    if (!x || !ref || !repo) throw new Error(t('try.err.none'));
    if (this.live.has(taskId)) return;
    const d = dirsOf(repo.name, taskId);
    // Never the user's own data: the preview writes only under its own folder.
    if ([d.data, d.home].some((p) => overlaps(p, dataDir()) || overlaps(p, paths().data))) throw new Error(t('try.err.none'));
    const abort = new AbortController();
    this.live.set(taskId, { view: { taskId, phase: 'building' }, proc: null, abort, repo });
    this.push();
    try {
      await this.swept;
      await this.cleanup(taskId, repo, d);
      if (fs.existsSync(d.root)) throw new Error(t('try.err.busy'));
      const sha = await this.commit(repo, ref, abort.signal);
      if (abort.signal.aborted) throw new Error('stopped');
      await runOk('git', ['-C', repo.path, 'worktree', 'add', '--detach', d.app, sha]);
      await this.packages(repo, x.workerId, d.app, abort.signal);
      const electron = electronIn(d.app);
      if (!electron) throw new Error(t('try.err.noElectron'));
      const built = await runTree(electron, ['build.mjs'], { cwd: d.app, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, signal: abort.signal, timeoutMs: 10 * 60_000 });
      if (abort.signal.aborted) throw new Error('stopped');
      if (built.code !== 0) throw new Error(t('try.err.build', { msg: built.out.trim().slice(-600) }));
      fs.mkdirSync(d.data, { recursive: true });
      fs.mkdirSync(path.join(d.home, 'data'), { recursive: true });
      fs.writeFileSync(path.join(d.data, 'settings.json'), JSON.stringify(previewSettings(loadSettings() as unknown as Record<string, unknown>, d.home), null, 2));
      this.launch(taskId, electron, d);
    } catch (e) {
      this.live.delete(taskId);
      this.push();
      void this.cleanup(taskId, repo, d);
      if (abort.signal.aborted) return;
      log.warn('try failed', taskId, e);
      throw e;
    }
  }

  /** The commit to check out: the PR's merge commit once merged (the branch when gh cannot say), else the branch's tip. */
  private async commit(repo: Repo, ref: TryRef, signal: AbortSignal): Promise<string> {
    const has = async (sha: string) => (await run('git', ['-C', repo.path, 'cat-file', '-e', `${sha}^{commit}`])).code === 0;
    const fetch = (what: string) => run('git', ['-C', repo.path, 'fetch', '--quiet', 'origin', what], { env: ghEnv(), signal, timeoutMs: 5 * 60_000 });
    if (ref.kind === 'merged') {
      const r = await run('gh', ['pr', 'view', ref.prUrl, '--json', 'mergeCommit', '--jq', '.mergeCommit.oid'], { env: ghEnv(repo), signal });
      const sha = r.code === 0 ? r.stdout.trim() : '';
      if (/^[0-9a-f]{40}$/.test(sha)) {
        if (!(await has(sha))) await fetch(sha);
        if (await has(sha)) return sha;
      }
      if (!ref.branch) throw new Error(t('try.err.noCommit'));
    }
    const branch = ref.branch!;
    const local = await run('git', ['-C', repo.path, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}^{commit}`]);
    if (local.code === 0 && local.stdout.trim()) return local.stdout.trim();
    if (!repo.local && (await fetch(branch)).code === 0) {
      const head = await run('git', ['-C', repo.path, 'rev-parse', 'FETCH_HEAD^{commit}']);
      if (head.code === 0) return head.stdout.trim();
    }
    throw new Error(t('try.err.noCommit'));
  }

  /**
   * The checkout's packages: linked from the clone, the task's worktree or another worktree of the repository whose
   * lockfile installs the same (a junction on Windows), else installed with `npm ci`. The clone comes first: a Worker's
   * worktree goes when it is archived.
   */
  private async packages(repo: Repo, workerId: string | null, app: string, signal: AbortSignal) {
    const lockOf = (dir: string) => { const s = read(path.join(dir, 'package-lock.json')); return s === null ? null : lockContent(s); };
    const lock = lockOf(app);
    const w = workerId ? store.worker(workerId) : null;
    const base = path.join(paths().worktrees, repo.name);
    let others: string[] = [];
    try { others = fs.readdirSync(base).filter((n) => n !== '.try').map((n) => path.join(base, n)); } catch { /* none yet */ }
    const from = [repo.path, ...(w?.cwd ? [w.cwd] : []), ...others].find((dir) => electronIn(dir) && lock !== null && lockOf(dir) === lock);
    if (from) {
      fs.symlinkSync(path.join(from, 'node_modules'), path.join(app, 'node_modules'), 'junction');
      return;
    }
    const win = process.platform === 'win32';
    const r = await runTree(win ? 'cmd.exe' : 'npm', win ? ['/d', '/s', '/c', 'npm ci --no-audit --no-fund'] : ['ci', '--no-audit', '--no-fund'], { cwd: app, signal, timeoutMs: 20 * 60_000 });
    if (signal.aborted) throw new Error('stopped');
    if (r.code !== 0) throw new Error(t('try.err.install', { msg: r.out.trim().slice(-600) }));
  }

  private launch(taskId: string, electron: string, d: Dirs) {
    const entry = this.live.get(taskId)!;
    const out = fs.openSync(path.join(d.root, 'app.log'), 'a');
    // Its own gh and Claude settings folders: nothing it does signs in as the user (shared/tryBranch.ts previewEnv).
    const own = { data: d.data, gh: path.join(d.home, 'gh'), claude: path.join(d.home, 'claude') };
    fs.mkdirSync(own.gh, { recursive: true });
    fs.mkdirSync(own.claude, { recursive: true });
    const proc = spawn(electron, ['.'], { cwd: d.app, env: previewEnv(process.env, own, taskId), stdio: ['ignore', out, out], windowsHide: false });
    // Another copy of the app, with a monitor of its own: not in this one's CPU and memory (T-0663).
    resources.track(proc.pid, null);
    entry.proc = proc;
    entry.view = { taskId, phase: 'running' };
    // A sweep after a crash of this app leaves the folder of a preview still open.
    if (proc.pid) fs.writeFileSync(path.join(d.root, 'pid'), String(proc.pid));
    this.push();
    const done = () => {
      try { fs.closeSync(out); } catch { /* closed */ }
      if (this.live.get(taskId)?.proc !== proc) return;
      this.live.delete(taskId);
      this.push();
      void this.cleanup(taskId, entry.repo, d);
    };
    proc.on('exit', done);
    proc.on('error', (e) => { log.warn('try launch', taskId, e); done(); });
  }

  /** Closes a preview, or stops one still being built. Its folders go when it has ended. */
  stop(taskId: string) {
    const x = this.live.get(taskId);
    if (!x) return;
    x.abort.abort();
    if (x.proc) kill(x.proc);
  }

  stopAll() {
    for (const id of this.live.keys()) this.stop(id);
  }

  /** Removes a task's preview folders, after any removal already under way for it. */
  private cleanup(taskId: string, repo: Repo, d: Dirs): Promise<void> {
    const next = (this.cleaning.get(taskId) ?? Promise.resolve()).then(() => this.remove(repo, d)).catch((e) => log.warn('try cleanup', d.root, e));
    this.cleaning.set(taskId, next);
    void next.then(() => { if (this.cleaning.get(taskId) === next) this.cleaning.delete(taskId); });
    return next;
  }

  /**
   * Removes a preview's checkout and folders. The package link goes first; when it cannot, nothing else is removed
   * (a removal through it would reach the packages it points at), and the next launch tries again.
   */
  private async remove(repo: Repo, d: Dirs) {
    const link = path.join(d.app, 'node_modules');
    let isLink = false;
    try { isLink = fs.lstatSync(link).isSymbolicLink(); } catch { /* no link */ }
    if (isLink) {
      try { fs.unlinkSync(link); } catch (e) { log.warn('try cleanup: package link kept', link, e); return; }
    }
    if (fs.existsSync(d.app)) await run('git', ['-C', repo.path, 'worktree', 'remove', '--force', d.app]);
    try { fs.rmSync(d.root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { log.warn('try cleanup', d.root, e); }
    await run('git', ['-C', repo.path, 'worktree', 'prune']);
  }

  /** At launch: what previews left behind when this app did not get to remove them, except one still open. */
  sweep(): Promise<void> {
    this.swept = (async () => {
      for (const repo of store.data.repos.filter(isAppRepo)) {
        let ids: string[];
        try { ids = fs.readdirSync(path.join(paths().worktrees, repo.name, '.try')); } catch { continue; }
        for (const id of ids) {
          const d = dirsOf(repo.name, id);
          const pid = Number(read(path.join(d.root, 'pid')));
          if (this.live.has(id) || (pid > 0 && alive(pid))) continue;
          await this.cleanup(id, repo, d);
        }
      }
    })().catch((e) => log.warn('try sweep', e));
    return this.swept;
  }
}

export const tries = new Tries();
