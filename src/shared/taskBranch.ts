// A code task's branch (T-0557): it starts as agent/<id> (workers/queue.ts take), but the Worker may name or rename
// its branch as it likes (feature/…, fix/…). The branch checked out in its worktree, or the head of the PR it opened,
// becomes the task's when this allows it; the merge queue, the PR monitor, Away mode and branch cleanup then follow the
// recorded name. What may never be a task's own: the default branch, the usual long-lived ones, an invalid ref name,
// and a branch another task still holds.

import type { Repo, Task } from './types';

/** The name a code task's branch gets when it starts. */
export const defaultTaskBranch = (id: string) => `agent/${id.toLowerCase()}`;

/** Long-lived branch names no task takes as its own, whatever the repository's default branch is. */
const PROTECTED = /^(?:main|master|trunk|develop|development|dev|staging|stable|production|prod|gh-pages|release|releases?\/.+|hotfix)$/i;

/** A branch name git accepts (`git check-ref-format --branch`, roughly) that cannot be read as an option or a path trick. */
export function validBranchName(b: string): boolean {
  if (!b || b.length > 200 || b === 'HEAD' || b === '@') return false;
  if (/[\s~^:?*[\\\x00-\x1f\x7f]/.test(b) || b.includes('..') || b.includes('@{') || b.includes('//')) return false;
  if (b.startsWith('-') || b.startsWith('/') || b.endsWith('/') || b.endsWith('.') || b.endsWith('.lock')) return false;
  if (/^refs\//i.test(b) || /^origin\//i.test(b)) return false;
  return b.split('/').every((part) => !!part && !part.startsWith('.') && !part.endsWith('.lock'));
}

/** Why the name cannot be any task's branch in the repository, or null. */
export function protectedBranchWhy(b: string, defaultBranch: string | null | undefined): string | null {
  if (!validBranchName(b)) return `${b || '(none)'} is not a valid branch name`;
  if (defaultBranch && b.toLowerCase() === defaultBranch.toLowerCase()) return `${b} is the repository's default branch`;
  if (PROTECTED.test(b)) return `${b} is a protected branch name`;
  return null;
}

type BranchTask = Pick<Task, 'id' | 'kind' | 'branch' | 'repo' | 'status' | 'prState' | 'mergeCommit' | 'parentId'>;

/**
 * Another task that still holds the branch: same repository, not the task's parent or follow-up (they share a branch),
 * and not over with its branch let go (cancelled, its PR merged or closed, or squashed into the default branch).
 */
export function branchHolder(b: string, task: Pick<BranchTask, 'id' | 'repo' | 'parentId'>, tasks: readonly BranchTask[]): BranchTask | null {
  // Case-blind: on Windows and macOS `git switch Agent/T-2` opens agent/t-2's ref and HEAD reads back as typed.
  return tasks.find((x) => x.id !== task.id && x.kind === 'code' && x.branch?.toLowerCase() === b.toLowerCase() && (x.repo ?? '').toLowerCase() === (task.repo ?? '').toLowerCase()
    && x.id !== task.parentId && x.parentId !== task.id
    && x.status !== 'cancelled' && x.prState !== 'MERGED' && x.prState !== 'CLOSED' && !x.mergeCommit) ?? null;
}

/** Why the task may not take the branch as its own, or null when it may. */
export function branchRefusal(b: string, task: BranchTask, repo: Pick<Repo, 'defaultBranch'> | null, tasks: readonly BranchTask[]): string | null {
  if (task.kind !== 'code') return `${task.id} is not a code task`;
  const why = protectedBranchWhy(b, repo?.defaultBranch);
  if (why) return why;
  const other = branchHolder(b, task, tasks);
  return other ? `${b} is the branch of ${other.id}` : null;
}

/**
 * The branch the task should record now, or null to keep what it has: the branch checked out in its worktree (or its
 * PR's head) when that differs and the task may take it. A detached HEAD (`HEAD`) or nothing read keeps the record.
 */
export function adoptedBranch(task: BranchTask, seen: string | null | undefined, repo: Pick<Repo, 'defaultBranch'> | null, tasks: readonly BranchTask[]): string | null {
  const b = (seen ?? '').trim();
  if (!b || b === 'HEAD' || b === task.branch) return null;
  return branchRefusal(b, task, repo, tasks) ? null : b;
}

/** One reflog entry of a ref: when (unix seconds) and its message. */
export interface RefLogEntry { at: number; msg: string }

/** The reflog of a ref, oldest first, from `git reflog show --date=unix --format=%gd%x09%gs <ref>` (newest first). */
export function parseRefLog(out: string): RefLogEntry[] {
  const all: RefLogEntry[] = [];
  for (const line of out.split('\n')) {
    const m = line.match(/@\{(\d+)\}\t(.*)$/);
    if (m) all.push({ at: Number(m[1]), msg: m[2].trim() });
  }
  return all.reverse();
}

/**
 * What git tells of a branch's making: the reflog of `refs/heads/<b>` and of `refs/remotes/origin/<b>`, oldest first;
 * null when the ref does not exist.
 */
export interface BranchBirth { local: RefLogEntry[] | null; remote: RefLogEntry[] | null }

/**
 * Why the branch is not one the task made, or null when it is (T-0557): the name alone is no proof, or a Worker that
 * checks out a branch the user had would make it the task's, open to Away mode's push and to cleanup. The task made it
 * when its local reflog starts at or after the task was created, or records a rename from the task's own branch then;
 * and its origin copy, if any, was first made by a push since. A follow-up may take its parent's branch. No reflog (an
 * old ref, reflogs off) is no proof. A follow-up counts from its parent's start: its Worker may have made the branch
 * before the commit that opened it.
 */
export function notMadeByTask(b: string, task: Pick<Task, 'branch' | 'createdAt'>, birth: BranchBirth, parent?: Pick<Task, 'branch' | 'createdAt'> | null): string | null {
  if (parent?.branch && parent.branch.toLowerCase() === b.toLowerCase()) return null;
  const since = Math.floor(Date.parse(parent?.createdAt ?? task.createdAt) / 1000);
  if (!Number.isFinite(since)) return `${b}: the task has no start time to compare with`;
  if (!birth.local) return `${b} is not a local branch`;
  if (!birth.local.length) return `${b} has no reflog that shows this task made it`;
  const renamed = task.branch ? `branch: renamed refs/heads/${task.branch} to refs/heads/${b}`.toLowerCase() : null;
  const made = birth.local[0].at >= since || birth.local.some((e) => e.at >= since && e.msg.toLowerCase() === renamed);
  if (!made) return `${b} was there before this task (made ${new Date(birth.local[0].at * 1000).toISOString().slice(0, 16)}Z)`;
  if (birth.remote) {
    const first = birth.remote[0];
    if (!first || first.at < since || !/^update by push/i.test(first.msg)) return `origin/${b} was not first pushed by this task`;
  }
  return null;
}

/**
 * The branches the app recorded for tasks in a repository, the ones the app may clean up besides its own agent/* names.
 * A user's branch the app never recorded is not among them.
 */
export function recordedBranches(repo: string, tasks: readonly Pick<Task, 'kind' | 'branch' | 'repo'>[], defaultBranch: string): Set<string> {
  return new Set(tasks.filter((x) => x.kind === 'code' && !!x.branch && (x.repo ?? '').toLowerCase() === repo.toLowerCase() && !protectedBranchWhy(x.branch!, defaultBranch)).map((x) => x.branch!));
}

/** A branch the app may treat as a task branch: its own agent/* name, or one recorded for a task. */
export const isTaskBranch = (b: string, recorded: ReadonlySet<string>) => /^agent\/\S+$/.test(b) || recorded.has(b);
