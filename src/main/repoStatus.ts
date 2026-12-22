import { run } from './util';
import { ghEnv } from './repos';
import { isLocalRepo } from '../shared/localRepo';
import { agentBranches, branchTask, COMMITS_SHOWN, LOG_FORMAT, mergedByPr, parseCommits, parseCounts, repoStatusText, type BranchState, type OpenPr, type RepoStatusView } from '../shared/repoStatus';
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
  const baseRef = local ? `refs/heads/${def}` : `refs/remotes/origin/${def}`;
  const base = local ? def : `origin/${def}`;
  const log = await git(['log', `-n${COMMITS_SHOWN}`, `--format=${LOG_FORMAT}`, baseRef]);
  const commits = log.code === 0 ? parseCommits(log.stdout) : [];
  const localDefault = local ? null : parseCounts((await git(['rev-list', '--left-right', '--count', `${baseRef}...refs/heads/${def}`])).stdout);
  // agent/* and the names Workers gave their tasks' branches (T-0557); a branch no task recorded is not listed.
  const refs = await git(['for-each-ref', '--format=%(refname)', 'refs/heads/', 'refs/remotes/origin/']);
  const branches: BranchState[] = [];
  let mergedBranches = 0;
  let counted = 0;
  let uncounted = 0;
  for (const b of agentBranches(refs.stdout, recordedBranches(repo.name, tasks, def))) {
    if (mergedByPr(b.name, tasks)) { mergedBranches++; continue; }
    if (counted++ >= MAX_COUNTED) { uncounted++; continue; }
    const ref = b.local ? `refs/heads/${b.name}` : `refs/remotes/origin/${b.name}`;
    const n = parseCounts((await git(['rev-list', '--left-right', '--count', `${baseRef}...${ref}`])).stdout);
    if (!n || !n.ahead) continue;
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
  if (!local && /github/i.test(repo.url)) {
    const r = await run('gh', ['pr', 'list', '--state', 'open', '--json', 'number,title,headRefName,url', '--limit', '20'], { cwd, env: ghEnv(), timeoutMs: 30_000 });
    if (r.code === 0) {
      try { prs = JSON.parse(r.stdout) as OpenPr[]; } catch { prError = 'gh gave no JSON'; }
    } else prError = firstLine(r.stderr || r.stdout) || `gh exited with ${r.code}`;
  }
  const view: RepoStatusView = { repo: repo.name, path: cwd, local, defaultBranch: def, base, fetchError, commits, localDefault, branches, mergedBranches, uncounted, tree, prs, prError };
  return repoStatusText(view);
}
