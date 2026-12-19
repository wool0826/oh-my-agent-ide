// Reverting a merged task (T-0493): which tasks can be reverted, what a trial revert against the default branch says,
// and the revert task's title and prompt. The revert is a tracked task of its own (revert_task, the card's revert
// button): its Worker reverts the squash commit on a branch, resolves what later commits changed on the same lines or
// stops, runs the checks and merges it like any task. Both tasks point at each other (Task.revertOf / revertedBy).

import { isLocalRepo } from './localRepo';
import type { Repo, Task } from './types';

type RevertRepo = Pick<Repo, 'name' | 'defaultBranch' | 'local'>;

/** A revert task still under way or done: a second revert of the same task is refused while it stands. */
export const standing = (x: Pick<Task, 'status' | 'prState'>) => x.status !== 'failed' && x.status !== 'cancelled' && x.prState !== 'CLOSED';

/**
 * Why `task` cannot be reverted now, or null when it can: a code task of a registered repository whose PR is merged
 * (GitHub), or which finished on its branch (a local-only repository, whose user merges it), with no revert of it
 * under way or done.
 */
export function revertRefusal(task: Task | null | undefined, repo: RevertRepo | null | undefined, tasks: readonly Task[]): string | null {
  if (!task) return 'No such task.';
  if (task.kind !== 'code' || !task.repo) return `${task.id} is not a code task: it changed no repository, so there is nothing to revert.`;
  if (!repo) return `${task.id}'s repository ${task.repo} is not registered any more.`;
  if (isLocalRepo(repo)) {
    if (task.status !== 'done' || !task.branch) return `${task.id} is ${task.status}${task.branch ? '' : ' with no branch'}: only a finished task's work can be reverted.`;
  } else if (task.prState !== 'MERGED') {
    return `${task.id} is not merged (${task.prUrl ? `its PR is ${(task.prState ?? 'OPEN').toLowerCase()}` : 'it has no PR'}): only merged work can be reverted. An open PR can be closed instead.`;
  }
  const by = tasks.find((x) => x.revertOf === task.id && standing(x));
  if (by) return `${task.id} is already reverted by ${by.id} (${by.status}${by.prState === 'MERGED' ? ', merged' : ''}).`;
  return null;
}

/** The revert button shows on a task that revertRefusal lets through. */
export const canRevert = (task: Task | null | undefined, repo: RevertRepo | null | undefined, tasks: readonly Task[]) => !!task && !revertRefusal(task, repo, tasks);

/**
 * `git merge-tree --write-tree --name-only --no-messages --merge-base=<c> <default> <c>^`, a revert tried in memory:
 * exit 0 is clean, exit 1 lists the conflicting files after the tree id. Null when git could not tell.
 */
export function revertConflicts(code: number | null, out: string): string[] | null {
  if (code !== 0 && code !== 1) return null;
  const lines = out.split(/\r?\n/).map((l) => l.trim());
  if (!/^[0-9a-f]{40,64}$/.test(lines[0] ?? '')) return null;
  if (code === 0) return [];
  const files = [...new Set(lines.slice(1).filter(Boolean))];
  return files.length ? files : null;
}

/** The revert task's title. */
export const revertTitle = (task: Pick<Task, 'id' | 'title'>) => `Revert ${task.id}: ${task.title}`;

export interface RevertInput {
  task: Pick<Task, 'id' | 'title' | 'prUrl' | 'branch'>;
  repo: RevertRepo;
  /** The squash (or merge) commit on the default branch; null when it could not be read (the Worker finds it). */
  commit: string | null;
  /** The trial revert's conflicting files ([] clean); null when it was not tried. */
  conflicts: string[] | null;
  reason: string;
}

/** The revert task's instructions for its Worker. */
export function revertPrompt(a: RevertInput): string {
  const { task, repo } = a;
  const local = isLocalRepo(repo);
  const def = repo.defaultBranch;
  const out: string[] = [
    `Revert the merged work of ${task.id} "${task.title}"${task.prUrl ? ` (PR ${task.prUrl})` : ''} on ${repo.name}.`,
    `Reason: ${a.reason.trim() || 'not given'}`,
    '',
    a.commit
      ? `1. The commit to revert is ${a.commit}, the commit that brought it into ${def}. Check that it is on ${def} (\`git merge-base --is-ancestor ${a.commit} ${local ? def : `origin/${def}`}\`).`
      : `1. Find the commit(s) that brought it into ${def}: ${task.prUrl ? `the squash commit of ${task.prUrl} (\`gh pr view ${task.prUrl} --json mergeCommit\`)` : `the merge or squash of branch ${task.branch ?? '?'}, or the commits naming ${task.id} (\`git log ${def} --grep ${task.id}\`)`}. If none is on ${def}, stop and report that there is nothing to revert.`,
    `2. On your branch, \`git revert --no-edit <commit>\` (a merge commit, with two parents: \`git revert -m 1 --no-edit <commit>\`). Revert only that change: work merged after it stays.${task.prUrl ? ` If the PR was rebase-merged (its commits landed one by one, so that commit is only its last), revert each of its commits, newest first.` : ''}`,
    `3. ${a.conflicts?.length ? `A trial revert against ${def} conflicts in: ${a.conflicts.join(', ')}. ` : a.conflicts ? `A trial revert against ${def} was clean. ` : ''}Where later commits changed the same lines, resolve each conflict so that ${task.id}'s change is gone and the later work keeps working. If one cannot be resolved that way without guessing, run \`git revert --abort\`, do not ${local ? 'merge' : 'open a PR or merge'}, and report which files conflict and why.`,
    `4. Run the project's tests and build; they must pass.`,
    local
      ? `5. Merge it into ${def} as your task message says, and report with no PR line.`
      : `5. Open the PR (title "${revertTitle(task)}", the body naming ${task.prUrl ?? task.id}, the reason, and each conflict you resolved) and squash-merge it yourself once the checks pass, as the merge policy line says.`,
  ];
  return out.join('\n');
}

/** A revert task in a local-only repository merges its own branch (the user's merge of the original made it). */
export function localRevertMergeLine(repo: Pick<Repo, 'defaultBranch' | 'path'>, branch: string): string {
  return `When done and the checks pass, merge your branch into ${repo.defaultBranch} yourself: rebase it on ${repo.defaultBranch} if that moved, then in the repository folder \`${repo.path}\` run \`git merge --ff-only ${branch}\`. If that folder is not on ${repo.defaultBranch} or has uncommitted changes, do not merge: say so in the report. Report with the RESULT line and no PR line.`;
}
