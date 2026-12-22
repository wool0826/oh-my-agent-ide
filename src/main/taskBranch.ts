// The branch a code task really works on (T-0557, rules in shared/taskBranch.ts): read from the Worker's worktree or
// from the PR it opened, and recorded on the task when the rules allow it, so the merge queue, the PR monitor, Away
// mode and branch cleanup all follow the name the Worker gave its branch.

import { execFileSync } from 'node:child_process';
import { log } from './log';
import { store } from './store';
import { run } from './util';
import { branchRefusal, notMadeByTask, parseRefLog, type BranchBirth, type RefLogEntry } from '../shared/taskBranch';
import type { Task } from '../shared/types';

/** The branch checked out in the folder, read at once (a few ms), or null (detached, no git). */
export function branchNow(cwd: string): string | null {
  try {
    const b = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, encoding: 'utf8', timeout: 5000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return b && b !== 'HEAD' ? b : null;
  } catch {
    return null;
  }
}

/** The branch checked out in the folder, read without blocking, or null. */
export async function branchRead(cwd: string): Promise<string | null> {
  const r = await run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, timeoutMs: 10_000 }).catch(() => null);
  const b = r?.code === 0 ? r.stdout.trim() : '';
  return b && b !== 'HEAD' ? b : null;
}

/** The reflogs of `refs/heads/<b>` and `refs/remotes/origin/<b>` in the repository of the folder, read at once. */
export function branchBirth(cwd: string, b: string): BranchBirth {
  const git = (args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', timeout: 5000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const read = (ref: string): RefLogEntry[] | null => {
    try { git(['rev-parse', '--verify', '-q', ref]); } catch { return null; }
    try { return parseRefLog(git(['reflog', 'show', '--date=unix', '--format=%gd%x09%gs', ref, '--'])); } catch { return []; }
  };
  return { local: read(`refs/heads/${b}`), remote: read(`refs/remotes/origin/${b}`) };
}

const refused = new Map<string, { why: string; at: number }>();

/**
 * Records `seen` as the task's branch when it differs and the task may take it: a name it may have (not protected, not
 * another task's) that it made itself (its reflog says so, read in `cwd` or else the repository). Null when recorded
 * or there was nothing to take; otherwise why it was not taken.
 */
export function adoptBranch(task: Task, seen: string | null, from: string, cwd?: string): string | null {
  const repo = task.repo ? store.repo(task.repo) ?? null : null;
  if (!repo) return 'the task\'s repository is not registered';
  const b = (seen ?? '').trim();
  if (!b || b === 'HEAD' || b === task.branch) return null;
  const key = `${task.id}\0${b}`;
  const memo = from === 'worktree';
  const known = refused.get(key);
  if (memo && known && Date.now() - known.at < 60_000) return known.why;
  const parent = task.parentId ? store.task(task.parentId) ?? null : null;
  const why = branchRefusal(b, task, repo, store.data.tasks) ?? notMadeByTask(b, task, branchBirth(cwd ?? repo.path, b), parent);
  if (why) {
    // Each shell call reads the worktree again (from "worktree"): a Worker staying on a branch it may not take costs no
    // git runs per call. request_merge and the rest always read afresh.
    if (memo) {
      if (refused.size > 200) refused.clear();
      refused.set(key, { why, at: Date.now() });
    }
    return why;
  }
  log.info(`${task.id}: branch ${task.branch ?? '(none)'} -> ${b} (${from})`);
  task.branch = b;
  store.changed();
  return null;
}
