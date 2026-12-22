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
  return tasks.find((x) => x.id !== task.id && x.kind === 'code' && x.branch === b && (x.repo ?? null) === (task.repo ?? null)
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

/**
 * The branches the app recorded for tasks in a repository, the ones the app may clean up besides its own agent/* names.
 * A user's branch the app never recorded is not among them.
 */
export function recordedBranches(repo: string, tasks: readonly Pick<Task, 'kind' | 'branch' | 'repo'>[], defaultBranch: string): Set<string> {
  return new Set(tasks.filter((x) => x.kind === 'code' && !!x.branch && (x.repo ?? '').toLowerCase() === repo.toLowerCase() && !protectedBranchWhy(x.branch!, defaultBranch)).map((x) => x.branch!));
}

/** A branch the app may treat as a task branch: its own agent/* name, or one recorded for a task. */
export const isTaskBranch = (b: string, recorded: ReadonlySet<string>) => /^agent\/\S+$/.test(b) || recorded.has(b);
