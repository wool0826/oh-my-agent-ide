import { run } from './util';
import { ghEnv, isOnGitHub } from './repos';
import { noGitHubRemote } from '../shared/ghHost';
import { baseRef, baseRefFull, isLocalRepo } from '../shared/localRepo';
import { ranCheck } from '../shared/checkResult';
import { agentBranches, branchTask, COMMITS_SHOWN, LOG_FORMAT, branchMerged, parseCommits, parseCounts, repoStatusText, type BranchState, type OpenPr, type RepoStatusView } from '../shared/repoStatus';
import { recordedBranches } from '../shared/taskBranch';
import type { Repo, Task } from '../shared/types';

/** Task branches counted with git at most; the rest are named only by count. */
const MAX_COUNTED = 60;

const firstLine = (s: string) => s.trim().split('\n')[0]?.slice(0, 200) ?? '';

/**
 * repo_status (T-0483): reads the repository with git (fetching origin first, when it has one) and its open PRs with
 * gh (GitHub repositories), for shared/repoStatus.ts to show. Nothing in the repository changes but origin's refs.
 */
export async function repoStatus(repo: Repo, tasks: readonly Task[]): Promise<string> {
  const cwd = repo.path;
  const git = (args: string[], timeoutMs = 20_000) => run('git', args, { cwd, timeoutMs });
  const local = isLocalRepo(repo);
  const def = repo.defaultBranch;
  let fetchError: string | null = null;
  if (!local) {
    const f = await git(['fetch', '-q', 'origin'], 60_000);
    if (f.code !== 0) fetchError = firstLine(f.stderr || f.stdout) || `git fetch exited with ${f.code}`;
  }
  const baseFull = baseRefFull(repo);
  const base = baseRef(repo);
  // What git could not read is named with its reason (T-0572), never answered as "none".
  const why = (what: string, r: Awaited<ReturnType<typeof git>>) => { const c = ranCheck(what, r); return c.kind === 'failed' ? c.reason : null; };
  const counts = async (ref: string) => {
    const r = await git(['rev-list', '--left-right', '--count', `${baseFull}...${ref}`]);
    const n = r.code === 0 ? parseCounts(r.stdout) : null;
    return n ?? { error: why('git rev-list', r) ?? 'git rev-list gave no counts' };
  };
  const log = await git(['log', `-n${COMMITS_SHOWN}`, `--format=${LOG_FORMAT}`, baseFull]);
  const commitsError = why('git log', log);
  const commits = commitsError ? [] : parseCommits(log.stdout);
  // A clone with no local default branch is nothing to compare, not a failure.
  const hasLocal = !local && (await git(['show-ref', '--verify', '--quiet', `refs/heads/${def}`])).code === 0;
  const ld = hasLocal ? await counts(`refs/heads/${def}`) : null;
  const localDefault = ld && !('error' in ld) ? ld : null;
  const localDefaultError = ld && 'error' in ld ? ld.error : null;
  // agent/* and the names Workers gave their tasks' branches (T-0557); a branch no task recorded is not listed.
  const refs = await git(['for-each-ref', '--format=%(refname)', 'refs/heads/', 'refs/remotes/origin/']);
  const branchesError = why('git for-each-ref', refs);
  const branches: BranchState[] = [];
  const unread: { name: string; reason: string }[] = [];
  let mergedBranches = 0;
  let counted = 0;
  let uncounted = 0;
  for (const b of agentBranches(branchesError ? '' : refs.stdout, recordedBranches(repo.name, tasks, def))) {
    if (branchMerged(b.name, repo.name, tasks)) { mergedBranches++; continue; }
    if (counted++ >= MAX_COUNTED) { uncounted++; continue; }
    const ref = b.local ? `refs/heads/${b.name}` : `refs/remotes/origin/${b.name}`;
    const n = await counts(ref);
    if ('error' in n) { unread.push({ name: b.name, reason: n.error }); continue; }
    if (!n.ahead) continue;
    const taskId = branchTask(b.name, tasks);
    const status = taskId ? tasks.find((x) => x.id === taskId)?.status ?? null : null;
    branches.push({ name: b.name, taskId, taskStatus: status, ahead: n.ahead, behind: n.behind, local: b.local, pushed: b.pushed });
  }
  const status = await git(['status', '--porcelain']);
  const tree = status.code === 0
    ? { branch: (await git(['branch', '--show-current'])).stdout.trim(), changes: status.stdout.split('\n').filter((l) => l.trim()) }
    : null;
  let prs: OpenPr[] | null = null;
  let prError: string | null = null;
  const hub = local ? false : await isOnGitHub(repo);
  if (hub !== false) {
    const env = ghEnv(repo);
    const r = await run('gh', ['pr', 'list', '--state', 'open', '--json', 'number,title,headRefName,url', '--limit', '20'], { cwd, env, timeoutMs: 30_000 });
    if (r.code === 0) {
      try { prs = JSON.parse(r.stdout) as OpenPr[]; } catch { prError = 'gh gave no JSON'; }
    } else if (hub || !noGitHubRemote(r.stderr)) prError = `${firstLine(r.stderr || r.stdout) || `gh exited with ${r.code}`}${env.GH_HOST ? ` (looked on ${env.GH_HOST})` : ''}`;
  }
  const view: RepoStatusView = { repo: repo.name, path: cwd, local, defaultBranch: def, base, fetchError, commits, commitsError, localDefault, localDefaultError, branches, branchesError, unread, mergedBranches, uncounted, tree, prs, prError };
  return repoStatusText(view);
}
