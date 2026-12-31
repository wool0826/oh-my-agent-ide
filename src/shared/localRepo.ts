// A repository registered from a local folder with no `origin` remote: Workers branch from its local default branch
// and commit there; nothing is fetched, pushed or opened as a PR. Kept here so it can be tested.
import type { Repo } from './types';

export const isLocalRepo = (repo: Pick<Repo, 'local'> | null | undefined) => !!repo?.local;

/** What a Worker's worktree and task branches start from: `origin/<default>`, or the local default branch. */
export function baseRef(repo: Pick<Repo, 'local' | 'defaultBranch'>) {
  return repo.local ? repo.defaultBranch : `origin/${repo.defaultBranch}`;
}

/** The same as a full ref, which no tag or branch of that name can stand in for. */
export function baseRefFull(repo: Pick<Repo, 'local' | 'defaultBranch'>) {
  return `refs/${repo.local ? 'heads' : 'remotes'}/${baseRef(repo)}`;
}

/**
 * The default branch of a repository without a remote: the branch checked out, else init.defaultBranch, else main
 * or master, else the first branch there is. Only branches that exist (have a commit) count, and a Worker's task
 * branch (agent/…, or one recorded for a task, T-0557) checked out at the time is not taken for it. Null when there is none.
 */
export function pickLocalDefault(current: string, initDefault: string, branches: string[], taskBranches: ReadonlySet<string> = new Set()): string | null {
  const ok = (b: string) => !!b && branches.includes(b) && !b.startsWith('agent/') && !taskBranches.has(b);
  for (const b of [current, initDefault, 'main', 'master']) if (ok(b)) return b;
  return branches.find(ok) ?? branches[0] ?? null;
}

/** The task message lines for a local-only repository, replacing the fetch, push and PR steps. */
export function localTaskLines(repo: Pick<Repo, 'defaultBranch'>, branch: string) {
  return [
    `Branch: ${branch}. Start with \`git switch -c ${branch} ${repo.defaultBranch}\`. If that branch already exists (you are on it, or it was kept from an earlier try), \`git switch ${branch}\` and continue there.`,
    'This repository is local only: it has no remote. Do not fetch, push or open a PR, and do not run `gh`; this overrides the PR steps in your instructions.',
    `When done, commit your work on ${branch} and report with the RESULT line and no PR line. When this message says to merge, call request_merge once your checks pass (the "Checks" line): the app squash-merges ${branch} into ${repo.defaultBranch}, with the subject of your first commit there as the commit's title: one English imperative line for the whole change, unless the repository's rules say otherwise. Otherwise the user merges the branch locally.`,
  ];
}
