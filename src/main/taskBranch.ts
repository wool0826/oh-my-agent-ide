// The branch a code task really works on (T-0557, rules in shared/taskBranch.ts): read from the Worker's worktree or
// from the PR it opened, and recorded on the task when the rules allow it, so the merge queue, the PR monitor, Away
// mode and branch cleanup all follow the name the Worker gave its branch.

import { execFileSync } from 'node:child_process';
import { log } from './log';
import { store } from './store';
import { run } from './util';
import { adoptedBranch } from '../shared/taskBranch';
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

/** Records `seen` as the task's branch when it differs and the task may take it. True when it changed. */
export function adoptBranch(task: Task, seen: string | null, from: string): boolean {
  const repo = task.repo ? store.repo(task.repo) ?? null : null;
  if (!repo) return false;
  const b = adoptedBranch(task, seen, repo, store.data.tasks);
  if (!b) return false;
  log.info(`${task.id}: branch ${task.branch ?? '(none)'} -> ${b} (${from})`);
  task.branch = b;
  store.changed();
  return true;
}
