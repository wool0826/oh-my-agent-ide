import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { flushNow, store } from './store';
import { newRun, shell, shellCwd } from './shell';
import { ghEnv } from './repos';
import { needPress } from './userPress';
import { log } from './log';
import { nowIso, run } from './util';
import {
  AM_FILE_BYTES, amChange, amCounted, amDecide, amEnded, amLimit, amOffered, amSaid, amSeen, amToday, filesChanged, namedPaths,
  type AmChange, type AmMerge, type AmNotRun,
} from '../shared/afterMerge';
import type { AfterMerge, AfterMergeFile, ChatItem, Repo, ShellRun } from '../shared/types';

/**
 * Each repository's after-merge script (shared/afterMerge.ts): the approval, kept as a copy of what the user saw, and
 * the run after a merge the queue made.
 *
 * What turns it on or lets it run again (approve, resume, a new limit) takes a UserPress, which only a call from the
 * app window carries (main/userPress.ts): no board tool, Worker, automation, bot, Telegram message or away mode has
 * one, so none of them can do it. Turning it off needs one as well, as it is the same setting.
 */

const rec = (repo: string): AfterMerge | null => store.data.afterMerge?.[repo] ?? null;

function put(repo: string, a: AfterMerge | null) {
  const all = { ...(store.data.afterMerge ?? {}) };
  if (a) all[repo] = a; else delete all[repo];
  store.data.afterMerge = all;
  store.changed();
}

/** A file's content as a hash; null when it is not a file. One too large to read is told by its size. */
function hashFile(file: string): string | null {
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return null;
    if (st.size > AM_FILE_BYTES) return `size:${st.size}`;
    return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  } catch {
    return null;
  }
}

/** Where the merged state of a repository is read: its default branch on origin, or the local one when it has no remote. */
const mergedRef = (r: Repo) => (r.local ? r.defaultBranch : `origin/${r.defaultBranch}`);

/**
 * The files `cmd` names, as they are in `cwd` now and, for those inside `repo`, in its default branch as merged
 * (a folder there counts by its tree). `repo` is the repository whose merges run the script.
 */
export async function readNamed(cmd: string, cwd: string, repo: Repo): Promise<AfterMergeFile[]> {
  const out: AfterMergeFile[] = [];
  for (const p of namedPaths(cmd)) {
    const abs = path.resolve(cwd, p);
    const rel = path.relative(repo.path, abs);
    const inside = !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
    let merged: string | null = null;
    if (inside) {
      const r = await run('git', ['rev-parse', '--verify', '-q', `${mergedRef(repo)}:${rel.replace(/\\/g, '/')}`], { cwd: repo.path, timeoutMs: 10_000 });
      merged = r.code === 0 ? r.stdout.trim() || null : null;
    }
    out.push({ path: p, tree: hashFile(abs), merged });
  }
  return out;
}

/** The merged state from the remote, so the files are read as the merge left them. A fetch that fails leaves what was fetched last. */
async function fetchMerged(repo: Repo) {
  if (repo.local) return;
  const r = await run('git', ['fetch', 'origin', repo.defaultBranch], { cwd: repo.path, env: ghEnv(), timeoutMs: 60_000 });
  if (r.code !== 0) log.warn('after-merge: fetch failed, reading what was fetched last', repo.name, r.stderr.slice(0, 200));
}

const cwdOf = (folder: string): string | null => {
  try { return shellCwd(folder || null).cwd; } catch { return null; }
};

class AfterMergeRuns {
  /** Merges waiting for their turn, by repository; in memory only, so none is left for the next start. */
  private waiting = new Map<string, AmMerge[]>();
  private busy = new Set<string>();
  private pumps = new Set<Promise<void>>();

  /**
   * The user approved `scriptId` for `repo` in the window, with `shown` in view: the script must still be what the
   * window showed, and what is kept is that copy with the named files as they are now.
   */
  async approve(press: unknown, repoName: string, scriptId: string, shown: { cmd?: unknown; folder?: unknown }, limit: unknown) {
    needPress(press);
    const repo = store.repo(String(repoName));
    if (!repo || !amOffered(repo)) throw new Error('No after-merge script for this repository.');
    const s = store.data.scripts?.find((x) => x.id === scriptId);
    if (!s || s.cmd !== shown?.cmd || s.repo !== shown?.folder) throw new Error('The script changed. Look at it again.');
    const cwd = shellCwd(s.repo || null).cwd;
    await fetchMerged(repo);
    const files = await readNamed(s.cmd, cwd, repo);
    // The script as it is after the wait: an edit meanwhile is not what was shown.
    const now = store.data.scripts?.find((x) => x.id === scriptId);
    if (!now || now.cmd !== s.cmd || now.repo !== s.repo) throw new Error('The script changed. Look at it again.');
    const old = rec(repo.name);
    put(repo.name, { scriptId: s.id, name: s.name, cmd: s.cmd, folder: s.repo, cwd, files, limit: amLimit(limit), approvedAt: nowIso(), seen: old?.seen ?? [], ...(old?.runs ? { runs: old.runs } : {}) });
    log.info('after-merge approved', repo.name, s.name);
  }

  /** The user resumed it after a failure. */
  resume(press: unknown, repoName: string) {
    needPress(press);
    const a = rec(repoName);
    if (!a?.paused) return;
    const { paused: _paused, said: _said, ...rest } = a;
    put(repoName, rest);
  }

  /** The user picked another daily limit. */
  setLimit(press: unknown, repoName: string, limit: unknown) {
    needPress(press);
    const a = rec(repoName);
    if (!a) return;
    const { said: _said, ...rest } = a;
    put(repoName, { ...rest, limit: amLimit(limit) });
  }

  /** The user turned it off: the approval is dropped. */
  off(press: unknown, repoName: string) {
    needPress(press);
    if (rec(repoName)) put(repoName, null);
  }

  /** The repository was removed. */
  forget(repoName: string) {
    this.waiting.delete(repoName);
    if (rec(repoName)) put(repoName, null);
  }

  /**
   * The merge queue merged a task of `m.repo` into its default branch. One merge at a time for a repository: the next
   * waits until the run before it ended.
   */
  onMerge(m: AmMerge) {
    if (!rec(m.repo)) return;
    const list = this.waiting.get(m.repo) ?? [];
    if (list.some((x) => x.key === m.key)) return;
    this.waiting.set(m.repo, [...list, m]);
    const going = this.pump(m.repo).finally(() => this.pumps.delete(going));
    this.pumps.add(going);
  }

  /** Every merge handed in so far was dealt with (for tests). */
  async idle() {
    while (this.pumps.size) await Promise.all([...this.pumps]);
  }

  private async pump(repo: string) {
    if (this.busy.has(repo)) return;
    this.busy.add(repo);
    try {
      for (let m = this.take(repo); m; m = this.take(repo)) {
        try { await this.one(m); } catch (e) { log.error('after-merge', repo, e); }
      }
    } finally {
      this.busy.delete(repo);
    }
  }

  private take(repo: string): AmMerge | undefined {
    const list = this.waiting.get(repo) ?? [];
    const m = list.shift();
    if (list.length) this.waiting.set(repo, list); else this.waiting.delete(repo);
    return m;
  }

  /** What changed since the approval, reading the script and the named files now. */
  private async change(a: AfterMerge, repo: Repo): Promise<{ change: AmChange | null; files: string[] }> {
    const script = store.data.scripts?.find((x) => x.id === a.scriptId);
    const cwd = script ? cwdOf(script.repo) : null;
    const { changed: _changed, ...clean } = a;
    const first = amChange(clean, script, cwd);
    if (first || !cwd) return { change: first ?? 'folder', files: [] };
    await fetchMerged(repo);
    const files = filesChanged(a.files, await readNamed(a.cmd, cwd, repo));
    return { change: files.length ? 'files' : null, files };
  }

  private async one(m: AmMerge) {
    const repo = store.repo(m.repo);
    const first = rec(m.repo);
    if (!repo || !first || !amOffered(repo) || first.seen.includes(m.key)) return;
    // Remembered, and on disk, before anything is read or run: seen again, it does nothing.
    put(m.repo, amSeen(first, m.key));
    flushNow();
    const { change, files } = await this.change(first, repo);
    // The record as it is after the wait: the user may have turned it off or approved again meanwhile.
    let a = rec(m.repo);
    if (!a || a.approvedAt !== first.approvedAt) return;
    const { changed: _changed, ...rest } = a;
    a = change === 'files' ? { ...rest, changed: { at: a.changed?.at ?? nowIso(), files } } : rest;
    const now = new Date();
    const d = amDecide({ ...a, seen: [] }, m, change, now);
    if (d.do === 'skip') { put(m.repo, a); return; }
    if (d.do === 'notRun') {
      if (d.say) this.notRun(a, m, d.why, now);
      put(m.repo, d.say ? { ...a, said: amSaid(d.why, now) } : a);
      return;
    }
    const { said: _said, ...ok } = a;
    a = amCounted(ok, now);
    put(m.repo, a);
    const merge = { repo: m.repo, task: m.task, ...(m.pr ? { pr: m.pr } : {}), n: amToday(a, now), limit: amLimit(a.limit) };
    await new Promise<void>((done) => {
      const ended = (r: Pick<ShellRun, 'code' | 'stopped'>) => {
        const cur = rec(m.repo);
        // Only the approval that ran is paused by its failure.
        if (cur && cur.approvedAt === a!.approvedAt) put(m.repo, amEnded(cur, r, nowIso(), m.pr));
        done();
      };
      try {
        // The approved text, which is the script's text now (checked above); never asks the Dispatcher for a turn.
        shell.run(a!.cmd, a!.folder || null, { script: a!.name, merge, onEnd: ended });
      } catch (e) {
        log.error('after-merge: could not start', m.repo, e);
        ended({ code: 1, stopped: false });
      }
    });
  }

  /** A block in the thread for a merge whose script did not run, and a line for the Dispatcher. */
  private notRun(a: AfterMerge, m: AmMerge, why: AmNotRun, now: Date) {
    const item: ChatItem = store.chat('shell', a.cmd);
    item.shell = {
      ...newRun(a.cmd, a.folder), running: false, sent: 'off', script: a.name,
      merge: { repo: m.repo, task: m.task, ...(m.pr ? { pr: m.pr } : {}), n: amToday(a, now), limit: amLimit(a.limit), notRun: why },
    };
    const reason = why === 'changed' ? 'the script, its folder or a file it names changed since the user approved it' : why === 'paused' ? 'its last run failed and it is paused' : `it reached its limit of ${amLimit(a.limit)} runs today`;
    store.pushUpdate(`The after-merge script ${JSON.stringify(a.name)} of ${m.repo} did not run after ${m.pr ? `PR ${m.pr}` : 'the local merge'} of ${m.task}: ${reason}. Only the user can approve, resume or change it, in the repository's pane of the Repositories view.`);
  }
}

export const afterMerge = new AfterMergeRuns();
