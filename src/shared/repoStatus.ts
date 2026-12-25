import { isMerged } from './taskStatus';
import type { Task } from './types';
import { isTaskBranch } from './taskBranch';

/**
 * repo_status (T-0483): where a registered repository stands, for the Dispatcher, which has no shell: its default
 * branch head and latest commits, the agent/* branches not merged into it, its main checkout, and its open PRs.
 * main/repoStatus.ts reads git (and gh); the rules for reading and showing it are here.
 */

/** Commits of the default branch listed. */
export const COMMITS_SHOWN = 10;
/** Branches listed; the rest are counted. */
export const BRANCHES_SHOWN = 20;
/** Changed paths of the main checkout named. */
const CHANGES_SHOWN = 5;

/** `git log --format` for parseCommits: hash, subject and committer date, split by unit separators. */
export const LOG_FORMAT = '%H%x1f%s%x1f%cI';

export interface Commit { hash: string; subject: string; date: string }

export function parseCommits(out: string): Commit[] {
  return out.split('\n').map((l) => l.split('\x1f')).filter((p) => p.length >= 3 && /^[0-9a-f]{7,}$/.test(p[0].trim()))
    .map(([hash, subject, date]) => ({ hash: hash.trim(), subject, date: date.trim() }));
}

/** `git rev-list --left-right --count base...ref`: commits only on base (behind) and only on ref (ahead). */
export function parseCounts(out: string): { behind: number; ahead: number } | null {
  const m = /^\s*(\d+)\s+(\d+)\s*$/.exec(out);
  return m ? { behind: Number(m[1]), ahead: Number(m[2]) } : null;
}

/**
 * The task branch names among `git for-each-ref --format=%(refname)` lines, each once, with where it is: a local
 * branch, a pushed one (origin/...), or both. Task branches are the agent/* ones and those recorded for a task
 * (taskBranch.ts recordedBranches, T-0557): a Worker may name its branch feature/… .
 */
export function agentBranches(out: string, recorded: ReadonlySet<string> = new Set()): { name: string; local: boolean; pushed: boolean }[] {
  const by = new Map<string, { name: string; local: boolean; pushed: boolean }>();
  for (const line of out.split('\n').map((l) => l.trim())) {
    const m = /^refs\/(heads|remotes\/origin)\/(.+)$/.exec(line);
    if (!m || m[2] === 'HEAD' || !isTaskBranch(m[2], recorded)) continue;
    const b = by.get(m[2]) ?? { name: m[2], local: false, pushed: false };
    if (m[1] === 'heads') b.local = true; else b.pushed = true;
    by.set(m[2], b);
  }
  return [...by.values()];
}

/** The task a branch belongs to: the task whose branch it is, else the id in its name (agent/t-0012 is T-0012). */
export function branchTask(branch: string, tasks: readonly Pick<Task, 'id' | 'branch'>[]): string | null {
  const own = tasks.find((x) => x.branch === branch);
  if (own) return own.id;
  const m = /^agent\/t-(\d+)\b/i.exec(branch);
  return m ? `T-${m[1]}` : null;
}

/**
 * A branch worth no git call: its task is merged, by its PR or in a local-only repository (a squash merge leaves its
 * commits "ahead"). A follow-up may go on with its parent's branch: then each task of the
 * repository that has the branch must be merged.
 */
export function branchMerged(branch: string, repo: string, tasks: readonly Pick<Task, 'id' | 'branch' | 'repo' | 'prState' | 'mergeCommit'>[]): boolean {
  const here = tasks.filter((x) => (x.repo ?? '').toLowerCase() === repo.toLowerCase());
  const id = branchTask(branch, here);
  const own = here.filter((x) => x.id === id || x.branch === branch);
  return own.length > 0 && own.every(isMerged);
}

export interface BranchState {
  name: string;
  taskId: string | null;
  /** The task's status, when the app knows the task. */
  taskStatus: string | null;
  ahead: number;
  behind: number;
  local: boolean;
  pushed: boolean;
}

export interface OpenPr { number: number; title: string; headRefName: string; url: string }

export interface RepoStatusView {
  repo: string;
  path: string;
  /** No remote: commits are counted against the local default branch, and nothing has PRs. */
  local: boolean;
  defaultBranch: string;
  /** The ref the default branch is read from: origin/<default>, or <default> for a local-only repository. */
  base: string;
  /** Why fetching origin failed, when it did (the remote refs may be old). */
  fetchError?: string | null;
  commits: Commit[];
  /** Why git could not read the base's commits; `commits` is empty then, and not "no commits". */
  commitsError?: string | null;
  /** The local default branch against origin's, when they differ. */
  localDefault?: { ahead: number; behind: number } | null;
  /** Why the local default branch could not be compared with origin's. */
  localDefaultError?: string | null;
  /** Unmerged task branches: commits the base does not have. */
  branches: BranchState[];
  /** Why git could not list the branches; `branches` is empty then, and not "none". */
  branchesError?: string | null;
  /** Task branches whose commits could not be counted, each with why: merged or not is not known. */
  unread?: { name: string; reason: string }[];
  /** agent/* branches left out because their task is merged. */
  mergedBranches: number;
  /** agent/* branches not counted with git, past the most it counts. */
  uncounted?: number;
  /** The main checkout: the branch it is on ('' when detached) and its `git status --porcelain` lines. */
  tree: { branch: string; changes: string[] } | null;
  /** Open PRs; null when not read (local-only, not GitHub) and `prError` when gh failed. */
  prs: OpenPr[] | null;
  prError?: string | null;
}

const when = (iso: string) => iso.slice(0, 16).replace('T', ' ');
const short = (hash: string) => hash.slice(0, 7);

/** Unmerged branches by name, last first: agent/t-0483 before agent/t-0482. */
function byTask(a: BranchState, b: BranchState) {
  return b.name > a.name ? 1 : b.name < a.name ? -1 : 0;
}

/** What repo_status returns. */
export function repoStatusText(v: RepoStatusView): string {
  const out: string[] = [];
  out.push(`${v.repo} (${v.local ? 'local only, no remote: tasks end with a branch to merge, not a PR' : 'remote origin'}), default branch ${v.defaultBranch}, at ${v.path}`);
  if (v.fetchError) out.push(`Fetching origin failed, so the origin refs below may be old: ${v.fetchError}`);
  const head = v.commits[0];
  if (v.commitsError) out.push(`Head of ${v.base}: could not be read: ${v.commitsError}`);
  else out.push(head ? `Head of ${v.base}: ${short(head.hash)} ${head.subject} (${when(head.date)})` : `${v.base} has no commits.`);
  if (v.commits.length) {
    out.push(`Latest ${v.commits.length} commit(s) on ${v.base}:`);
    for (const c of v.commits) out.push(`- ${short(c.hash)} ${when(c.date)} ${c.subject}`);
  }
  const ld = v.localDefault;
  if (ld && (ld.ahead || ld.behind)) out.push(`Local ${v.defaultBranch} is ${[ld.ahead && `${ld.ahead} ahead of`, ld.behind && `${ld.behind} behind`].filter(Boolean).join(' and ')} ${v.base}.`);
  if (v.localDefaultError) out.push(`Local ${v.defaultBranch} against ${v.base}: could not be compared: ${v.localDefaultError}`);
  const bs = [...v.branches].sort(byTask);
  const unread = v.unread ?? [];
  if (v.branchesError) out.push(`Unmerged task branches: could not be read (this is not "none"): ${v.branchesError}`);
  else if (!bs.length) out.push(unread.length ? 'Unmerged task branches: none among those that could be counted.' : 'Unmerged task branches: none.');
  else {
    out.push(`Unmerged task branches (${bs.length}; commits ahead of / behind ${v.base}):`);
    for (const b of bs.slice(0, BRANCHES_SHOWN)) {
      const task = b.taskId ? ` ${b.taskId}${b.taskStatus ? ` ${b.taskStatus}` : ' (no such task in the app)'}` : '';
      const where = v.local ? '' : b.pushed ? (b.local ? ', pushed' : ', on origin only') : ', not pushed';
      out.push(`- ${b.name}${task}: ${b.ahead} ahead, ${b.behind} behind${where}`);
    }
    if (bs.length > BRANCHES_SHOWN) out.push(`- +${bs.length - BRANCHES_SHOWN} more`);
  }
  if (unread.length) {
    out.push(`Task branches whose commits could not be counted (${unread.length}; merged or not is not known):`);
    for (const b of unread.slice(0, BRANCHES_SHOWN)) out.push(`- ${b.name}: ${b.reason}`);
    if (unread.length > BRANCHES_SHOWN) out.push(`- +${unread.length - BRANCHES_SHOWN} more`);
  }
  if (v.mergedBranches) out.push(`(${v.mergedBranches} task branch(es) already merged left out.)`);
  if (v.uncounted) out.push(`(${v.uncounted} more task branch(es) not counted.)`);
  if (!v.tree) out.push('Main checkout: git could not read it.');
  else {
    const on = v.tree.branch ? `on ${v.tree.branch}` : 'detached HEAD';
    const n = v.tree.changes.length;
    const named = v.tree.changes.slice(0, CHANGES_SHOWN).map((l) => l.trim()).join('; ') + (n > CHANGES_SHOWN ? `; +${n - CHANGES_SHOWN}` : '');
    out.push(`Main checkout: ${on}, ${n ? `dirty, ${n} changed path(s): ${named}` : 'clean'}`);
  }
  if (v.prError) out.push(`Open PRs: could not read them: ${v.prError}`);
  else if (v.prs) {
    out.push(v.prs.length ? `Open PRs (${v.prs.length}):` : 'Open PRs: none.');
    for (const p of v.prs) out.push(`- #${p.number} ${p.title} (${p.headRefName}) ${p.url}`);
  }
  return out.join('\n');
}
