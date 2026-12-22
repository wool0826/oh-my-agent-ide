// merge_local_branches (T-0513, rules in shared/localBranches.ts): reads a local-only repository's task branches (agent/* and recorded ones)
// with git, and with `apply` deletes the ones whose work is all on the default branch. Each delete names the sha it
// read (`git update-ref -d <ref> <sha>`), so a branch that moved meanwhile is not deleted. Nothing else changes: no
// checkout, no worktree, and nothing at all while the main checkout has uncommitted changes.

import { gitEnv } from './repos';
import { run } from './util';
import { diffPatchId, parsePatchIds } from '../shared/localMerge';
import { branchVerdict, cherryAllIn, cleanupText, deletable, localAgentBranches, stillOpen, worktreeBranches, type BranchVerdict } from '../shared/localBranches';
import { store } from './store';
import { recordedBranches } from '../shared/taskBranch';
import { isLocalRepo } from '../shared/localRepo';
import type { Repo, Task } from '../shared/types';

/** Lists the repository's task branches and deletes the merged ones when `apply`. The tool's answer, or why it cannot. */
export async function cleanLocalBranches(repo: Repo, tasks: readonly Task[], apply: boolean): Promise<string> {
  if (!isLocalRepo(repo)) return `${repo.name} has a remote: its task branches go with their PRs. merge_local_branches is for local-only repositories.`;
  const git = (args: string[], input?: string) => run('git', args, { cwd: repo.path, env: gitEnv(), timeoutMs: 120_000, input });
  const def = `refs/heads/${repo.defaultBranch}`;
  const head = await git(['rev-parse', '--verify', '-q', def]);
  if (head.code !== 0) return `${repo.name} has no ${repo.defaultBranch} branch; nothing was read.`;
  const status = await git(['status', '--porcelain']);
  if (status.code !== 0) return `git status failed in ${repo.path}: ${(status.stderr || status.stdout).trim().slice(0, 200)}`;
  const dirty = !!status.stdout.trim();
  // What keeps a branch safe must be read, or nothing is deleted: `update-ref -d` does not refuse a checked-out branch.
  const sym = await git(['symbolic-ref', '-q', '--short', 'HEAD']);
  if (sym.code > 1) return refuse('symbolic-ref', sym);
  const current = sym.stdout.trim() || null;
  const worktrees = async () => { const w = await git(['worktree', 'list', '--porcelain']); return w.code === 0 ? worktreeBranches(w.stdout) : null; };
  const inWorktree = await worktrees();
  if (!inWorktree) return `git worktree list failed in ${repo.path}; nothing was deleted.`;
  // agent/* and the branches recorded for a task (T-0557): a branch of the user's own is never listed, so never deleted.
  const refs = await git(['for-each-ref', '--format=%(refname:short) %(objectname)', 'refs/heads/']);
  if (refs.code !== 0) return refuse('for-each-ref', refs);
  const list = localAgentBranches(refs.stdout, recordedBranches(repo.name, tasks, repo.defaultBranch)).filter((b) => b.name !== repo.defaultBranch);
  // The default branch's patch-ids, read once: a squash merge is made after the branch's last commit.
  const tipTimes = await Promise.all(list.map(async (b) => Date.parse((await git(['log', '-1', '--format=%cI', b.sha, '--'])).stdout.trim())));
  const oldest = Math.min(...tipTimes.filter(Number.isFinite));
  const since = Number.isFinite(oldest) ? [`--since=${new Date(oldest - 86_400_000).toISOString()}`] : [];
  let mainIds: Map<string, string> | null = null;
  const verdicts: BranchVerdict[] = [];
  for (const b of list) {
    const count = await git(['rev-list', '--count', `${def}..${b.sha}`, '--']);
    const ahead = count.code === 0 && /^\d+$/.test(count.stdout.trim()) ? Number(count.stdout.trim()) : null;
    let cherryIn = false;
    let squashed = false;
    if (ahead) {
      const cherry = await git(['cherry', def, b.sha]);
      cherryIn = cherry.code === 0 && cherryAllIn(cherry.stdout);
      if (!cherryIn) {
        if (!mainIds) {
          const patches = await git(['log', '-p', '--no-merges', '--no-color', '--no-ext-diff', def, ...since, '--']);
          mainIds = patches.code === 0 ? parsePatchIds((await git(['patch-id', '--stable'], patches.stdout)).stdout) : new Map();
        }
        const diff = await git(['diff', '--no-color', '--no-ext-diff', `${def}...${b.sha}`, '--']);
        const id = diff.code === 0 && diff.stdout.trim() ? diffPatchId((await git(['patch-id', '--stable'], diff.stdout)).stdout) : null;
        squashed = !!id && mainIds.has(id);
      }
    }
    verdicts.push(branchVerdict({ name: b.name, sha: b.sha, ahead, cherryIn, squashed }, { current, inWorktree, tasks }));
  }
  const deleted: string[] = [];
  const failed: { name: string; why: string }[] = [];
  if (apply && !dirty) {
    // Read again just before deleting: a Worker may have checked a branch out or started its task meanwhile.
    const now = await worktrees();
    for (const v of verdicts.filter(deletable)) {
      if (!now || now.has(v.name) || stillOpen(v.name, store.data.tasks)) { failed.push({ name: v.name, why: 'checked out or its task started meanwhile; kept' }); continue; }
      const r = await git(['update-ref', '-d', `refs/heads/${v.name}`, v.sha]);
      if (r.code === 0) deleted.push(v.name);
      else failed.push({ name: v.name, why: (r.stderr || r.stdout).trim().split('\n')[0]?.slice(0, 200) || `git exited with ${r.code}` });
    }
  }
  return cleanupText({ repo: repo.name, base: repo.defaultBranch, apply, dirty, verdicts, deleted, failed });

  function refuse(what: string, r: { code: number; stderr: string; stdout: string }) {
    return `git ${what} failed in ${repo.path} (${(r.stderr || r.stdout).trim().split('\n')[0]?.slice(0, 200) || `exit ${r.code}`}); nothing was deleted.`;
  }
}
