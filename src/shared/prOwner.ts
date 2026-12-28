// Which PR a task may record (T-0150). A Worker's report can cite other PRs (an upstream issue, a library's fix):
// only one in the task's own repository, from a code task with a branch, is the task's PR. Anything else is a link.
// Used when a report is read, when a branch's PR is looked up, by the PR monitor, and on load to clear old records.

import { setStatus } from './taskStatus';
import { protectedBranchWhy } from './taskBranch';
import type { Repo, Task } from './types';

export interface RepoRef { host: string; owner: string; repo: string }

const norm = (s: string) => s.toLowerCase().replace(/\.git$/, '');
/** Without a port or a leading www., as gh names a host. GitHub's ssh over port 443 is still github.com. */
export const hostOf = (h: string) => h.toLowerCase().replace(/:\d+$/, '').replace(/^www\./, '').replace(/^ssh\.github\.com$/, 'github.com');

/** Host, owner and name in a remote URL, the names as they are written: https://host/o/r(.git), git@host:o/r(.git), ssh://git@host[:port]/o/r(.git). */
export function remoteParts(url: string | null | undefined): RepoRef | null {
  const u = (url ?? '').trim().replace(/\/+$/, '');
  const m = u.match(/^(?:https?|ssh|git):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/([^/]+)\/([^/]+)$/i) ?? u.match(/^(?:[^@/]+@)?([^/:]+):([^/]+)\/([^/]+)$/);
  return m ? { host: hostOf(m[1]), owner: m[2], repo: m[3].replace(/\.git$/i, '') } : null;
}

/** The host as a remote URL writes it, however deep its path (a GitLab subgroup): an ssh alias too, nothing for a folder (`C:/…`). */
export function writtenHost(url: string | null | undefined): string | null {
  const u = (url ?? '').trim();
  const m = u.match(/^(?:https?|ssh|git):\/\/(?:[^@/]+@)?([^/:]+)/i) ?? u.match(/^(?:[^@/]+@)?([^/\\:]{2,}):(?!\/\/)/);
  return m ? hostOf(m[1]) : null;
}

/** remoteParts with owner and name in lower case, to compare two of them. */
export function remoteRepo(url: string | null | undefined): RepoRef | null {
  const r = remoteParts(url);
  return r && { host: r.host, owner: norm(r.owner), repo: norm(r.repo) };
}

/**
 * The host a repository's remote is on. Null when the URL does not say: a remote this cannot read, or an ssh alias from
 * ~/.ssh/config, which is a name without a dot (`github-work`) or with an ending no host has (`github.com-work`).
 */
export function remoteHost(url: string | null | undefined): string | null {
  const host = remoteParts(url)?.host;
  if (!host) return null;
  // ssh reads its config; https goes to the host as written, an intranet name included.
  return /^\s*https?:/i.test(url!) || /\.(?:[a-z0-9]+|xn--[a-z0-9-]+)$/.test(host) ? host : null;
}

/**
 * The PR URL is a pull request of that repository: same owner and name (any case), and the same host unless the
 * remote does not say its own (an ssh alias, remoteHost).
 */
export function prInRepo(prUrl: string, repoUrl: string | null | undefined): boolean {
  const p = prUrl.match(/^https?:\/\/([^/]+)\/([^/]+)\/([^/]+)\/pull\/\d+/i);
  const r = remoteRepo(repoUrl);
  if (!p || !r) return false;
  const host = remoteHost(repoUrl);
  return (!host || hostOf(p[1]) === host) && norm(p[2]) === r.owner && norm(p[3]) === r.repo;
}

/** What a PR is told by: its host is part of it, as the same owner/name on another host is another repository. */
export interface PrId { host: string; repo: string; n: number }

/**
 * The PR an address names, owner/name in lower case; null for anything else. The address may go on (`…/pull/7/files`).
 * Without its scheme only github.com's is read as one: gh takes such a word for a branch. What stands before the last `@`
 * of the server is a sign-in, and gh leaves the port out.
 */
export function prId(url: string | null | undefined): PrId | null {
  const m = /^(?:https?:\/\/(?:[^/?#\\\s]*@)?([\w.-]+)(?::\d+)?|(github\.com))\/([^/\s]+\/[^/\s]+)\/pull\/(\d+)/i.exec(url ?? '');
  return m ? { host: hostOf(m[1] ?? m[2]), repo: m[3].toLowerCase(), n: Number(m[4]) } : null;
}

type OwnerTask = Pick<Task, 'kind' | 'branch'>;
type OwnerRepo = Pick<Repo, 'url' | 'local'> | null | undefined;

/** Only a code task on its own branch in a repository that is not local-only opens a PR. */
export function canHavePr(task: OwnerTask, repo: OwnerRepo): boolean {
  return task.kind === 'code' && !!task.branch && !!repo && !repo.local;
}

/** A repository with a remote this cannot read (and not marked local): there is nothing to tell its PRs by. */
const unreadable = (repo: OwnerRepo) => !!repo && !repo.local && !remoteRepo(repo.url);

/** Every PR URL a report names: those on its PR lines first, then the rest of its words, each once. */
export function prCandidates(text: string): string[] {
  const re = /https?:\/\/[^\s)>\]`'"]+?\/pull\/\d+/g;
  const prLines = text.split('\n').map((l) => l.trim()).filter((l) => /^PR:/i.test(l));
  const urls = [...prLines.flatMap((l) => l.match(re) ?? []), ...(text.match(re) ?? [])];
  return [...new Set(urls)];
}

/**
 * The task's PR among the URLs: the first in its repository, or none (other URLs are only cited). With a remote
 * this cannot read, the first URL, as before the check.
 */
export function pickTaskPr(urls: readonly string[], task: OwnerTask, repo: OwnerRepo): string | null {
  if (!canHavePr(task, repo)) return null;
  if (unreadable(repo)) return urls[0] ?? null;
  return urls.find((u) => prInRepo(u, repo!.url)) ?? null;
}

/** A PR GitHub lists for a branch (`gh pr list --json url,state,headRefName,isCrossRepository`). */
export interface ListedPr { url: string; state: string; headRefName?: string; isCrossRepository?: boolean }

/** A listed PR is the task's: in its repository, from its branch, not from a fork's branch of the same name. */
export function branchPrOwned(pr: ListedPr, task: OwnerTask, repo: OwnerRepo): boolean {
  return !prMismatch(pr, task, repo);
}

const slug = (url: string | null | undefined) => {
  const r = remoteRepo(url);
  return r ? `${r.owner}/${r.repo}` : 'another repository';
};
const prSlug = (url: string) => {
  const m = url.match(/^https?:\/\/[^/]+\/([^/]+)\/([^/]+)\/pull\/\d+/i);
  return m ? `${m[1]}/${m[2]}` : url;
};

/**
 * Why a PR is not the task's own, naming what was expected and what was found, or null when it is (T-0557): in the
 * task's repository, its head the task's recorded branch, not a fork's branch of the same name, and not the default
 * branch or a protected one.
 */
export function prMismatch(pr: ListedPr, task: OwnerTask, repo: (Pick<Repo, 'url' | 'local'> & { defaultBranch?: string }) | null | undefined): string | null {
  if (!canHavePr(task, repo)) return 'this task cannot have a PR (not a code task with a branch in a repository with a remote)';
  if (!unreadable(repo) && !prInRepo(pr.url, repo!.url)) return `expected a PR in ${slug(repo!.url)}, found one in ${prSlug(pr.url)}`;
  if (pr.isCrossRepository === true) return `expected a head branch in ${slug(repo!.url)}, found ${pr.headRefName ?? '?'} from a fork`;
  if (pr.headRefName !== task.branch) return `expected head branch ${task.branch}, found ${pr.headRefName ?? '(none)'}`;
  const why = protectedBranchWhy(task.branch!, repo!.defaultBranch);
  return why ? `expected a task branch as the head, found ${why}` : null;
}

/**
 * Whether the PR a task records is its own, not (another repository's, or one a task without a branch cited), or
 * cannot be told: its repository is no longer listed, or has a remote this cannot read. Unknown is kept.
 */
export function prVerdict(task: OwnerTask & Pick<Task, 'prUrl' | 'repo'>, repo: OwnerRepo): 'own' | 'foreign' | 'unknown' {
  if (!task.prUrl) return 'own';
  if ((task.repo && !repo) || unreadable(repo)) return 'unknown';
  return canHavePr(task, repo) && prInRepo(task.prUrl, repo!.url) ? 'own' : 'foreign';
}

/** The task may keep the PR it records: none recorded, its own, or no way to tell. */
export function ownsPr(task: OwnerTask & Pick<Task, 'prUrl' | 'repo'>, repo: OwnerRepo): boolean {
  return prVerdict(task, repo) !== 'foreign';
}

/**
 * A record saved before this check: a PR that is not the task's is dropped (kept as a link), and a task that was
 * in review only because of it is done again. Returns whether it changed anything.
 */
export function clearForeignPr(task: Task, repo: OwnerRepo): boolean {
  if (ownsPr(task, repo)) return false;
  const url = task.prUrl!;
  task.links = task.links?.includes(url) ? task.links : [...(task.links ?? []), url];
  task.prUrl = null;
  task.prState = null;
  task.prChecks = null;
  if (task.status === 'pr_open') setStatus(task, 'done');
  return true;
}

/** clearForeignPr over every task, each with its repository (by name, any case). The ids it changed. */
export function clearForeignPrs(tasks: Task[], repos: readonly Repo[]): string[] {
  const repoOf = (n: string | null) => (n ? repos.find((r) => r.name.toLowerCase() === n.toLowerCase()) ?? null : null);
  return tasks.filter((x) => x.prUrl && clearForeignPr(x, repoOf(x.repo))).map((x) => x.id);
}
