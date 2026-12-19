// request_merge (T-0522): a Worker whose work is ready asks the app to merge it instead of running gh or git merge
// steps itself. Its open PR (or, in a local-only repository, its branch) joins the merge queue (prmonitor.ts), which
// merges one at a time and hands a conflict or a failing test back to the Worker.

import { run } from './util';
import { ghEnv } from './repos';
import { store } from './store';
import { queueLength, queueRequest } from './prmonitor';
import { branchPrOwned, type ListedPr } from '../shared/prOwner';
import { isLocalRepo } from '../shared/localRepo';
import { mergeRefusal, requestedText } from '../shared/mergeQueue';
import type { Task, Worker } from '../shared/types';

const firstLine = (r: { stderr: string; stdout: string }) => (r.stderr || r.stdout).trim().split('\n')[0]?.slice(0, 200) ?? '';

/** The tool's answer: where the merge is in line, or why it was refused. */
export async function requestMerge(w: Worker, task: Task | null): Promise<string> {
  const repo = task?.repo ? store.repo(task.repo) ?? null : null;
  const refused = mergeRefusal(task, repo);
  if (refused) return refused;
  const x = task!;
  const git = (args: string[]) => run('git', args, { cwd: w.cwd, timeoutMs: 60_000 });
  const dirty = await git(['status', '--porcelain', '--untracked-files=no']);
  if (dirty.code !== 0) return `Refused: git status failed in your worktree (${firstLine(dirty)}).`;
  if (dirty.stdout.trim()) return 'Refused: your worktree has uncommitted changes. Commit them (and push), then call request_merge again.';
  const headSha = (await git(['rev-parse', 'HEAD'])).stdout.trim();
  if (isLocalRepo(repo)) {
    const branch = x.branch!;
    const tip = (await git(['rev-parse', '--verify', '-q', `refs/heads/${branch}`])).stdout.trim();
    if (!tip) return `Refused: branch ${branch} was not found.`;
    if (headSha !== tip) return `Refused: your worktree is not on ${branch}. Check it out with your work committed, then call request_merge again.`;
    const ahead = (await git(['rev-list', '--count', `refs/heads/${repo!.defaultBranch}..${tip}`, '--'])).stdout.trim();
    if (ahead === '0') return `Refused: ${branch} has no commits that ${repo!.defaultBranch} does not have; there is nothing to merge.`;
    const pos = queueRequest({ taskId: x.id, branch, repo: repo!.name });
    return requestedText({ pos, of: queueLength(), local: true, base: repo!.defaultBranch });
  }
  const r = await run('gh', ['pr', 'view', x.branch!, '--json', 'url,state,headRefName,headRefOid,isCrossRepository'], { cwd: w.cwd, env: ghEnv(), timeoutMs: 60_000 });
  if (r.code !== 0) return `Refused: no PR was found for ${x.branch} (${firstLine(r)}). Push the branch and open the PR first.`;
  let pr: ListedPr & { headRefOid?: string };
  try { pr = JSON.parse(r.stdout); } catch { return 'Refused: gh pr view gave no readable answer.'; }
  if (pr.state !== 'OPEN') return `Refused: ${pr.url} is ${pr.state.toLowerCase()}, not open.`;
  if (!branchPrOwned(pr, x, repo)) return `Refused: ${pr.url} is not this task's PR (another repository, branch or a fork).`;
  if (pr.headRefOid && headSha && pr.headRefOid !== headSha) return `Refused: ${pr.url} is at ${pr.headRefOid.slice(0, 8)} but your HEAD is ${headSha.slice(0, 8)}. Push your commits, then call request_merge again.`;
  // Recorded now, as the report would at the end of the turn, so the queue and the PR's line see it. A PR the task had
  // before (merged or closed; a follow-up opened a new one) gives way to it: the queue reads the task's PR.
  if (x.prUrl?.toLowerCase() !== pr.url.toLowerCase()) {
    x.prUrl = pr.url;
    x.prState = 'OPEN';
  }
  const pos = queueRequest({ taskId: x.id, prUrl: pr.url });
  return requestedText({ pos, of: queueLength(), local: false, base: repo!.defaultBranch });
}
