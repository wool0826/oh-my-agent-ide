// What a revert task needs to know before it is made (T-0493, rules in shared/revert.ts): the commit that brought the
// task into the default branch, and whether reverting it there conflicts, tried in memory (no checkout is touched).

import { ghEnv, gitEnv } from './repos';
import { run } from './util';
import { log } from './log';
import { isLocalRepo } from '../shared/localRepo';
import { parsePrUrl } from '../shared/prPoll';
import { revertConflicts } from '../shared/revert';
import type { Repo, Task } from '../shared/types';

/** The merged PR's commit on the default branch (GitHub), or null when it cannot be read (a local repository: the Worker finds it). */
async function mergeCommit(task: Task): Promise<string | null> {
  const p = task.prUrl ? parsePrUrl(task.prUrl) : null;
  if (!p) return null;
  const r = await run('gh', ['pr', 'view', task.prUrl!, '--json', 'mergeCommit', '-q', '.mergeCommit.oid'], { env: { ...ghEnv(), GH_HOST: p.host }, timeoutMs: 30_000 });
  const sha = r.stdout.trim();
  return r.code === 0 && /^[0-9a-f]{40}$/.test(sha) ? sha : null;
}

/** The commit to revert and the files a revert of it on the default branch would conflict in ([] clean, null unknown). */
export async function revertFacts(task: Task, repo: Repo): Promise<{ commit: string | null; conflicts: string[] | null }> {
  const commit = isLocalRepo(repo) ? null : await mergeCommit(task).catch(() => null);
  if (!commit) return { commit, conflicts: null };
  const git = (args: string[]) => run('git', args, { cwd: repo.path, env: gitEnv(), timeoutMs: 120_000 });
  try {
    await git(['fetch', '-q', 'origin', repo.defaultBranch]);
    const r = await git(['merge-tree', '--write-tree', '--name-only', '--no-messages', `--merge-base=${commit}`, `origin/${repo.defaultBranch}`, `${commit}^`]);
    return { commit, conflicts: revertConflicts(r.code, r.stdout) };
  } catch (e) {
    log.warn('revert: trial failed', task.id, (e as Error).message);
    return { commit, conflicts: null };
  }
}
