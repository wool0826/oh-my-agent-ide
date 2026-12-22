// merge_local_branches (T-0513): a local-only repository has no PRs to delete its task branches, so its agent/*
// branches pile up. The Dispatcher's tool lists them, finds the ones whose work is all on the default branch and deletes
// only those (a dry run unless asked to apply). A branch with any change not on the default branch is kept and named.
// Main runs git (main/localBranches.ts); the rules are here.

import { branchTask } from './repoStatus';
import { isTaskBranch } from './taskBranch';
import type { Task, TaskStatus } from './types';

/** What a branch is: deleted only when merged (every commit on the default branch) or squashed (its whole change is one commit there). */
export type BranchState = 'merged' | 'squashed' | 'unmerged' | 'current' | 'worktree' | 'active' | 'unread';

export interface BranchVerdict { name: string; task: string | null; state: BranchState; sha: string; ahead: number | null }

/** What git says of one branch. */
export interface BranchFacts {
  name: string;
  sha: string;
  /** Commits on it not on the default branch (`git rev-list --count <default>..<branch>`); null when git could not say. */
  ahead: number | null;
  /** `git cherry <default> <branch>`: every one of those commits has an equivalent on the default branch. */
  cherryIn: boolean;
  /** The branch's whole diff from the default branch has the patch-id of one default-branch commit (a squash merge). */
  squashed: boolean;
}

/** Tasks whose branch is still being worked on: never deleted under them. */
const OPEN: ReadonlySet<TaskStatus> = new Set(['blocked', 'queued', 'running', 'waiting', 'paused', 'pr_open']);

/** Whether any task on the branch is still open (several tasks may share one branch). */
export const stillOpen = (branch: string, tasks: readonly Pick<Task, 'branch' | 'status'>[]) => tasks.some((x) => x.branch === branch && OPEN.has(x.status));

/** The branches checked out in any worktree (`git worktree list --porcelain`), the main checkout's among them. */
export function worktreeBranches(out: string): Set<string> {
  const by = new Set<string>();
  for (const line of out.split(/\r?\n/)) {
    const m = /^branch refs\/heads\/(.+)$/.exec(line.trim());
    if (m) by.add(m[1]!);
  }
  return by;
}

/**
 * `git for-each-ref --format="%(refname:short) %(objectname)" refs/heads/` lines: the task branches among them, agent/*
 * and those recorded for a task (T-0557). A branch the app never recorded (the user's own feature/…) is left out.
 */
export function localAgentBranches(out: string, recorded: ReadonlySet<string> = new Set()): { name: string; sha: string }[] {
  return out.split(/\r?\n/).flatMap((line) => {
    const m = /^(\S+)\s+([0-9a-f]{40,64})$/.exec(line.trim());
    return m && isTaskBranch(m[1]!, recorded) ? [{ name: m[1]!, sha: m[2]! }] : [];
  });
}

/** `git cherry` output: true when no commit is missing from the upstream ("+" lines). */
export const cherryAllIn = (out: string) => !out.split(/\r?\n/).some((l) => l.startsWith('+'));

/**
 * One branch's verdict. Checked out (the main checkout's own branch or a Worker's worktree) or its task still open:
 * kept whatever it holds. Otherwise merged when no commit is missing from the default branch, by sha or by an equal
 * change; squashed when its whole change landed as one commit; else unmerged.
 */
export function branchVerdict(f: BranchFacts, o: { current: string | null; inWorktree: ReadonlySet<string>; tasks: readonly Pick<Task, 'id' | 'branch' | 'status'>[] }): BranchVerdict {
  const task = branchTask(f.name, o.tasks);
  const state: BranchState = f.name === o.current ? 'current'
    : o.inWorktree.has(f.name) ? 'worktree'
    : stillOpen(f.name, o.tasks) ? 'active'
    : f.ahead === null ? 'unread'
    : f.ahead === 0 || f.cherryIn ? 'merged'
    : f.squashed ? 'squashed'
    : 'unmerged';
  return { name: f.name, task, state, sha: f.sha, ahead: f.ahead };
}

export const deletable = (v: Pick<BranchVerdict, 'state'>) => v.state === 'merged' || v.state === 'squashed';

/** Why a branch is kept, as the tool says it. */
const KEPT: Record<Exclude<BranchState, 'merged' | 'squashed'>, (v: BranchVerdict) => string> = {
  unmerged: (v) => `${v.ahead} commit${v.ahead === 1 ? '' : 's'} not on the default branch`,
  current: () => 'checked out in the main checkout',
  worktree: () => 'checked out in a worktree',
  active: () => 'its task is still open',
  unread: () => 'git could not count its commits',
};

/** The tool's answer: what was (or would be) deleted and what was kept, and why. */
export function cleanupText(r: { repo: string; base: string; apply: boolean; dirty: boolean; verdicts: readonly BranchVerdict[]; deleted: readonly string[]; failed: readonly { name: string; why: string }[] }): string {
  const name = (v: BranchVerdict) => `${v.name}${v.task ? ` (${v.task})` : ''}`;
  const gone = r.verdicts.filter((v) => r.deleted.includes(v.name));
  const would = r.verdicts.filter((v) => deletable(v) && !r.deleted.includes(v.name) && !r.failed.some((f) => f.name === v.name));
  const kept = r.verdicts.filter((v) => !deletable(v));
  const how = (v: BranchVerdict) => (v.state === 'squashed' ? 'squash-merged' : 'merged');
  const lines: string[] = [];
  if (!r.verdicts.length) return `${r.repo}: no task branches (agent/* or recorded for a task).`;
  if (r.dirty) lines.push(`${r.repo}: the main checkout has uncommitted changes, so nothing was deleted. Ask the user to commit or stash them first.`);
  if (gone.length) lines.push(`Deleted ${gone.length} (all their work is on ${r.base}):`, ...gone.map((v) => `- ${name(v)}: ${how(v)}, was ${v.sha.slice(0, 8)}`));
  if (would.length) lines.push(`${r.apply ? 'Not deleted' : 'Would delete'} ${would.length} (all their work is on ${r.base}):`, ...would.map((v) => `- ${name(v)}: ${how(v)}`));
  if (r.failed.length) lines.push(`Failed ${r.failed.length}:`, ...r.failed.map((f) => `- ${f.name}: ${f.why}`));
  if (kept.length) lines.push(`Kept ${kept.length}:`, ...kept.map((v) => `- ${name(v)}: ${KEPT[v.state as keyof typeof KEPT](v)}`));
  if (!r.apply && would.length && !r.dirty) lines.push('A dry run: call merge_local_branches again with apply true to delete them.');
  return lines.join('\n');
}
