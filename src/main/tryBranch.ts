import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { store } from './store';
import { paths } from './paths';
import { ghEnv } from './repos';
import { dataDir, loadSettings } from './settings';
import { kill } from './runs';
import { t } from './i18n';
import { log } from './log';
import { run, runOk } from './util';
import { isAppRepo, overlaps, previewEnv, previewSettings, tryRef, type TryRef, type TryView } from '../shared/tryBranch';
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

class Tries {
  private live = new Map<string, { view: TryView; proc: ChildProcess | null; abort: AbortController; repo: Repo }>();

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
      await this.remove(repo, d);
      const sha = await this.commit(repo, ref, abort.signal);
      await runOk('git', ['-C', repo.path, 'worktree', 'add', '--detach', d.app, sha]);
      await this.packages(repo, x.workerId, d.app, abort.signal);
      const electron = electronIn(d.app);
      if (!electron) throw new Error(t('try.err.noElectron'));
      const built = await run(electron, ['build.mjs'], { cwd: d.app, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, signal: abort.signal, timeoutMs: 10 * 60_000 });
      if (built.code !== 0) throw new Error(t('try.err.build', { msg: (built.stderr || built.stdout).trim().slice(-600) }));
      if (abort.signal.aborted) throw new Error('stopped');
      fs.mkdirSync(d.data, { recursive: true });
      fs.mkdirSync(path.join(d.home, 'data'), { recursive: true });
      fs.writeFileSync(path.join(d.data, 'settings.json'), JSON.stringify(previewSettings(loadSettings() as unknown as Record<string, unknown>, d.home), null, 2));
      this.launch(taskId, electron, d);
    } catch (e) {
      this.live.delete(taskId);
      this.push();
      await this.remove(repo, d);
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
      const r = await run('gh', ['pr', 'view', ref.prUrl, '--json', 'mergeCommit', '--jq', '.mergeCommit.oid'], { env: ghEnv(), signal });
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
   * The checkout's packages: linked from the task's worktree, the clone or another worktree of the repository whose
   * lockfile is the same (a junction on Windows), else installed with `npm ci`.
   */
  private async packages(repo: Repo, workerId: string | null, app: string, signal: AbortSignal) {
    const lock = read(path.join(app, 'package-lock.json'));
    const w = workerId ? store.worker(workerId) : null;
    const base = path.join(paths().worktrees, repo.name);
    let others: string[] = [];
    try { others = fs.readdirSync(base).filter((n) => n !== '.try').map((n) => path.join(base, n)); } catch { /* none yet */ }
    const from = [...(w?.cwd ? [w.cwd] : []), repo.path, ...others].find((dir) => electronIn(dir) && lock !== null && read(path.join(dir, 'package-lock.json')) === lock);
    if (from) {
      fs.symlinkSync(path.join(from, 'node_modules'), path.join(app, 'node_modules'), 'junction');
      return;
    }
    const win = process.platform === 'win32';
    const r = await run(win ? 'cmd.exe' : 'npm', win ? ['/d', '/s', '/c', 'npm ci --no-audit --no-fund'] : ['ci', '--no-audit', '--no-fund'], { cwd: app, signal, timeoutMs: 20 * 60_000 });
    if (r.code !== 0) throw new Error(t('try.err.install', { msg: (r.stderr || r.stdout).trim().slice(-600) }));
  }

  private launch(taskId: string, electron: string, d: ReturnType<typeof dirsOf>) {
    const entry = this.live.get(taskId)!;
    const out = fs.openSync(path.join(d.root, 'app.log'), 'a');
    const proc = spawn(electron, ['.'], { cwd: d.app, env: previewEnv(process.env, d.data, taskId), stdio: ['ignore', out, out], windowsHide: false });
    entry.proc = proc;
    entry.view = { taskId, phase: 'running' };
    this.push();
    const done = () => {
      try { fs.closeSync(out); } catch { /* closed */ }
      if (this.live.get(taskId)?.proc !== proc) return;
      this.live.delete(taskId);
      this.push();
      void this.remove(entry.repo, d);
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

  /** Removes a preview's checkout and folders. The package link goes first, so nothing behind it is touched. */
  private async remove(repo: Repo, d: ReturnType<typeof dirsOf>) {
    const link = path.join(d.app, 'node_modules');
    try { if (fs.lstatSync(link).isSymbolicLink()) fs.unlinkSync(link); } catch { /* no link */ }
    if (fs.existsSync(d.app)) await run('git', ['-C', repo.path, 'worktree', 'remove', '--force', d.app]);
    try { fs.rmSync(d.root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { log.warn('try cleanup', d.root, e); }
    await run('git', ['-C', repo.path, 'worktree', 'prune']);
  }

  /** At launch: what previews left behind when this app did not get to remove them. */
  async sweep() {
    for (const repo of store.data.repos.filter(isAppRepo)) {
      let ids: string[];
      try { ids = fs.readdirSync(path.join(paths().worktrees, repo.name, '.try')); } catch { continue; }
      for (const id of ids) if (!this.live.has(id)) await this.remove(repo, dirsOf(repo.name, id));
    }
  }
}

export const tries = new Tries();
