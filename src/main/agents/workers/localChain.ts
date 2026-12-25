// The tasks waiting (after_task_id) on work of a local-only repository (T-0601): git says whether a finished task's
// branch still has something to merge, and its followers wait for that merge (rules in shared/localChain.ts).

import { checkLocalMerges } from '../../localMerges';
import { log } from '../../log';
import { gitEnv } from '../../repos';
import { store } from '../../store';
import { nowIso, run } from '../../util';
import { taskStarted } from '../workerPrompt';
import type { WorkerManager } from '../workers';
import { leftToMerge, letGoEarly, needsLook, startWithoutMerge, unmergedNote, type BranchFacts } from '../../../shared/localChain';
import { isLocalRepo } from '../../../shared/localRepo';
import { afterDependency } from '../../../shared/queue';
import type { Repo, Task } from '../../../shared/types';
import { followUp, settleBlocked } from './queue';

const repoOf = (x: Task) => (x.repo ? store.repo(x.repo) ?? null : null);

/** What a task waiting on another waits to see merged: that one's PR, or its branch in a local-only repository. */
export function mergeOf(task: Task): string {
  const dep = store.task(task.afterTaskId ?? '');
  return `${task.afterTaskId ?? 'another task'}'s ${isLocalRepo(dep ? repoOf(dep) : null) ? 'branch' : 'PR'}`;
}

/** The tasks waiting for this one with after_task_id. */
export const waitersOf = (id: string) => store.data.tasks.filter((x) => x.status === 'blocked' && x.afterTaskId === id);

/** Its branch is in the merge queue now (not one that left it). */
export const merging = (id: string) => (store.data.mergeQueue ?? []).some((e) => e.taskId === id && !e.left);

/** Whether a local-only repository's branch has work its default branch does not; null when git could not tell. Read-only. */
export async function branchLeft(repo: Repo, branch: string): Promise<boolean | null> {
  const git = (args: string[]) => run('git', args, { cwd: repo.path, env: gitEnv(), timeoutMs: 60_000 });
  const f: BranchFacts = { base: null, tip: null, ahead: null, same: null };
  const base = await git(['rev-parse', '--verify', '-q', `refs/heads/${repo.defaultBranch}^{commit}`]);
  f.base = base.code === 0 ? base.stdout.trim() || null : null;
  if (!f.base) return leftToMerge(f);
  // Lists nothing for a branch that is not there; a failure is git's own.
  const tip = await git(['for-each-ref', '--format=%(objectname)', `refs/heads/${branch}`]);
  if (tip.code !== 0) return null;
  f.tip = tip.stdout.trim() || null;
  if (!f.tip) return leftToMerge(f);
  const count = await git(['rev-list', '--count', `${f.base}..${f.tip}`, '--']);
  f.ahead = count.code === 0 && /^\d+$/.test(count.stdout.trim()) ? Number(count.stdout.trim()) : null;
  if (f.ahead) {
    // The tree a merge would make, without a checkout: the default branch's own means its changes are there already.
    const tree = await git(['rev-parse', '--verify', '-q', `${f.base}^{tree}`]);
    const would = await git(['merge-tree', '--write-tree', '--no-messages', f.base, f.tip]);
    if (would.code === 0 && tree.code === 0) f.same = would.stdout.trim().split(/\s/)[0] === tree.stdout.trim();
  }
  return leftToMerge(f);
}

/** Tasks whose branch is being read: nothing that waits on them starts meanwhile. */
const looking = new Set<string>();

/**
 * Whether git settles what waits on this task, instead of its status alone: the followers are looked after here then,
 * now or once git answered. Not for a repository that is no longer local-only: its tasks go by their PRs again.
 */
export function byGit(m: WorkerManager, dep: Task): boolean {
  const local = isLocalRepo(repoOf(dep));
  if (!local) delete dep.toMerge;
  if (!needsLook(dep, local)) return false;
  if (waitersOf(dep.id).length && !looking.has(dep.id)) void look(m, dep).catch((e) => log.warn('local chain', dep.id, (e as Error).message));
  return true;
}

async function look(m: WorkerManager, dep: Task) {
  const repo = repoOf(dep)!;
  const finish = dep.finishedAt;
  const had = dep.toMerge;
  let left: boolean | null;
  looking.add(dep.id);
  try {
    left = await branchLeft(repo, dep.branch!);
    // Nothing left may mean the user merged it by hand: that commit is recorded first, so the news says so.
    if (left === false) await checkLocalMerges(true);
  } finally {
    looking.delete(dep.id);
  }
  const cur = store.task(dep.id);
  if (!cur) return;
  // Merged, opened again or finished again meanwhile: that is what counts.
  if (cur.mergeCommit || cur.finishedAt !== finish || !needsLook(cur, isLocalRepo(repoOf(cur)))) return followUp(m, cur);
  // Git could not tell: they wait, and the next round asks again.
  cur.toMerge = left ?? true;
  if (cur.toMerge !== had) store.changed();
  // Work that was to merge and is on the default branch now: merged, however the task itself ended since.
  const how = had && left === false ? 'start' : afterDependency(cur);
  if (how !== 'wait') return settleBlocked(m, cur, how);
  // Told once, when nothing is about to merge it: the merge queue's own news covers the rest.
  const waiting = waitersOf(cur.id);
  if (!had && waiting.length && !merging(cur.id)) store.pushUpdate(unmergedNote(cur, waiting, repo.defaultBranch));
}

/** Every PR round: a local-only branch others wait for may have been merged by hand, or deleted, since. */
export function recheckLocalWaits(m: WorkerManager) {
  const deps = new Set(store.data.tasks.filter((x) => x.status === 'blocked' && x.afterTaskId).map((x) => x.afterTaskId!));
  for (const id of deps) {
    const dep = store.task(id);
    if (dep && (dep.toMerge !== undefined || isLocalRepo(repoOf(dep)))) followUp(m, dep);
  }
}

/** On app start: tasks an older version let go before the work they wait for was merged wait again. */
export function restoreLocalWaits() {
  for (const x of store.data.tasks) {
    const dep = x.afterTaskId ? store.task(x.afterTaskId) ?? null : null;
    const w = x.workerId ? store.worker(x.workerId) : null;
    if (!letGoEarly(x, dep, !!dep && isLocalRepo(repoOf(dep)), w ? taskStarted(w, x) : !!x.startedAt)) continue;
    x.status = 'blocked';
    x.queueReason = null;
    x.usageHold = null;
    log.info(`${x.id} waits for ${dep!.id} again: its branch ${dep!.branch} may not be merged`);
  }
}

/**
 * start_task on a task waiting for a local-only branch nothing is merging (T-0601): on the user's word it stops
 * waiting and joins the line for a slot, as a task of its own from the default branch. Null when it does not wait so.
 */
export function startUnmerged(m: WorkerManager, id: string): { task: Task; dep: Task } | { error: string } | null {
  const task = store.task(id);
  const dep = task?.afterTaskId ? store.task(task.afterTaskId) ?? null : null;
  if (!task || !dep) return null;
  const r = startWithoutMerge(task, dep, { local: isLocalRepo(repoOf(dep)), merging: merging(dep.id) });
  if (!r || 'error' in r) return r;
  task.afterTaskId = null;
  task.status = 'queued';
  task.queueReason = 'slot';
  task.updatedAt = nowIso();
  store.changed();
  m.fillSlots();
  return { task, dep };
}
