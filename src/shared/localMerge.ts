// Local-only merges (T-0514): a local-only repository has no PR, so its user merges a task's branch by hand, usually
// as a squash. The app finds that merge on the default branch by the change itself: the patch-id of the branch's diff
// (`git diff <default>...<branch> | git patch-id --stable`) against the patch-ids of the default branch's commits.
// A fast-forward merge is the branch's tip on the default branch. Main runs git (main/localMerges.ts); the rules are here.

import { isLocalRepo } from './localRepo';
import type { Repo, Task } from './types';

/** How far back finished tasks are looked for: older ones were merged long ago or never will be. */
export const LOCAL_MERGE_DAYS = 30;

/** The tasks whose merge is looked for: finished code tasks on a branch of a local-only repository, not known merged. */
export function localMergeCandidates(tasks: readonly Task[], repos: readonly Pick<Repo, 'name' | 'local'>[], now: Date): Task[] {
  const local = new Set(repos.filter((r) => isLocalRepo(r)).map((r) => r.name));
  const oldest = now.getTime() - LOCAL_MERGE_DAYS * 86_400_000;
  return tasks.filter((x) => x.kind === 'code' && !!x.repo && local.has(x.repo) && x.status === 'done' && !!x.branch && !x.mergeCommit
    && Date.parse(x.finishedAt ?? x.updatedAt) >= oldest);
}

/** `git patch-id --stable` lines ("<patch-id> <commit>") by patch-id; with one change landed twice, the older commit (git log lists newest first). */
export function parsePatchIds(out: string): Map<string, string> {
  const by = new Map<string, string>();
  for (const line of out.split(/\r?\n/)) {
    const m = /^([0-9a-f]{40,64})\s+([0-9a-f]{40,64})$/.exec(line.trim());
    if (m) by.set(m[1], m[2]);
  }
  return by;
}

/** The patch-id of one diff (`git diff … | git patch-id --stable`), or null for an empty diff. */
export function diffPatchId(out: string): string | null {
  return /^([0-9a-f]{40,64})\b/.exec(out.trim())?.[1] ?? null;
}

/** `git log --format="%H %cI"` lines by commit. */
export function parseCommitTimes(out: string): Map<string, string> {
  const by = new Map<string, string>();
  for (const line of out.split(/\r?\n/)) {
    const m = /^([0-9a-f]{40,64})\s+(\S+)$/.exec(line.trim());
    if (m) by.set(m[1], m[2]);
  }
  return by;
}

/** Where the default branch's commits are read from: a day before the oldest candidate was made. */
export function logSince(tasks: readonly Pick<Task, 'createdAt'>[]): string | null {
  const t = Math.min(...tasks.map((x) => Date.parse(x.createdAt)).filter(Number.isFinite));
  return Number.isFinite(t) ? new Date(t - 86_400_000).toISOString() : null;
}

/**
 * A fast-forward merge: the branch's tip is on the default branch and was made after the task started (a branch with
 * no commit of its own also sits on the default branch, at the commit it started from, which may be newer than the
 * task's creation when it waited in the queue).
 */
export function fastForwardMerge(task: Pick<Task, 'createdAt' | 'startedAt'>, onDefault: boolean, tip: string | null, tipAt: string | null): string | null {
  if (!onDefault || !tip || !tipAt) return null;
  return Date.parse(tipAt) > Date.parse(task.startedAt ?? task.createdAt) ? tip : null;
}

/** The merge found: its commit and when it was made; null when the change is not on the default branch. */
export function squashMerge(branchPatch: string | null, mainPatches: Map<string, string>, times: Map<string, string>): { commit: string; at: string | null } | null {
  const commit = branchPatch ? mainPatches.get(branchPatch) : undefined;
  return commit ? { commit, at: times.get(commit) ?? null } : null;
}

/** A merge recorded on the task; true when it changed. */
export function markLocalMerge(task: Task, commit: string, at: string | null, now: string): boolean {
  if (task.mergeCommit === commit) return false;
  task.mergeCommit = commit;
  task.mergedAt = at && Number.isFinite(Date.parse(at)) ? new Date(at).toISOString() : now;
  task.updatedAt = now;
  return true;
}
