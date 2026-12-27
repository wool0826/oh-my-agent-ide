// What is true now of the work a notice that waited is about (T-0674, rules in shared/notices.ts): asked of GitHub for a
// PR, of git for a local-only repository's branch, just before the notice goes to its Worker. Read-only.
import { run } from './util';
import { ghEnv, gitEnv } from './repos';
import { store } from './store';
import { branchLeft, merging } from './agents/workers/localChain';
import { isLocalRepo } from '../shared/localRepo';
import type { NoticeFacts } from '../shared/notices';
import { parsePrUrl } from '../shared/prPoll';
import type { Task } from '../shared/types';

export async function noticeFacts(task: Task): Promise<NoticeFacts> {
  const read = task.prUrl ? await prFacts(task.prUrl) : await branchFacts(task);
  // After the reading: the queue may have taken it back meanwhile.
  return { ...read, queued: merging(task.id) };
}

async function prFacts(url: string): Promise<Pick<NoticeFacts, 'open' | 'conflicts'>> {
  const p = parsePrUrl(url);
  const r = await run('gh', ['pr', 'view', url, '--json', 'state,mergeable'], { env: { ...ghEnv(), ...(p ? { GH_HOST: p.host } : {}) }, timeoutMs: 60_000 });
  if (r.code !== 0) return { open: null, conflicts: null };
  const j = JSON.parse(r.stdout) as { state?: string; mergeable?: string };
  // GitHub says UNKNOWN while it still works it out.
  return { open: j.state === 'OPEN', conflicts: j.mergeable === 'CONFLICTING' ? true : j.mergeable === 'MERGEABLE' ? false : null };
}

async function branchFacts(task: Task): Promise<Pick<NoticeFacts, 'open' | 'conflicts'>> {
  const repo = task.repo ? store.repo(task.repo) : null;
  if (!repo || !isLocalRepo(repo) || !task.branch) return { open: false, conflicts: null };
  const open = task.mergeCommit ? false : await branchLeft(repo, task.branch);
  if (!open) return { open, conflicts: null };
  const r = await run('git', ['merge-tree', '--write-tree', '--no-messages', `refs/heads/${repo.defaultBranch}`, `refs/heads/${task.branch}`], { cwd: repo.path, env: gitEnv(), timeoutMs: 60_000 });
  return { open, conflicts: r.code === 0 ? false : r.code === 1 ? true : null };
}
