// Local-only merges (T-0514, rules in shared/localMerge.ts): finds the commit each finished task's branch was merged
// as on its repository's default branch, by patch-id (a squash) or by the branch's tip (a fast-forward), and records
// it on the task (mergedAt, mergeCommit). Read-only git in the repository folder; nothing is checked out or changed.

import { gitEnv } from './repos';
import { log } from './log';
import { store } from './store';
import { nowIso, run } from './util';
import { diffPatchId, fastForwardMerge, localMergeCandidates, logSince, markLocalMerge, parseCommitTimes, parsePatchIds, squashMerge } from '../shared/localMerge';
import type { Repo, Task } from '../shared/types';

/** A look at most this often; the Today view and the PR rounds both ask. */
const EVERY_MS = 60_000;
let last = 0;
let running: Promise<void> | null = null;

/** Looks for the merges of the local repositories' finished tasks, at most once a minute (`force`: now). */
export function checkLocalMerges(force = false): Promise<void> {
  if (running) return running;
  if (!force && Date.now() - last < EVERY_MS) return Promise.resolve();
  last = Date.now();
  running = (async () => {
    const tasks = localMergeCandidates(store.data.tasks, store.data.repos, new Date());
    let changed = false;
    for (const repo of store.data.repos) {
      const mine = tasks.filter((x) => x.repo === repo.name);
      if (!mine.length) continue;
      try {
        if (await checkRepo(repo, mine)) changed = true;
      } catch (e) {
        log.warn('local merges', repo.name, (e as Error).message);
      }
    }
    if (changed) store.changed();
  })().finally(() => { running = null; });
  return running;
}

async function checkRepo(repo: Repo, tasks: Task[]): Promise<boolean> {
  const git = (args: string[], input?: string) => run('git', args, { cwd: repo.path, env: gitEnv(), timeoutMs: 120_000, input });
  const def = repo.defaultBranch;
  const since = logSince(tasks);
  const range = [def, ...(since ? [`--since=${since}`] : [])];
  const patches = await git(['log', '-p', '--no-merges', '--no-color', '--no-ext-diff', ...range]);
  if (patches.code !== 0) return false;
  const ids = parsePatchIds((await git(['patch-id', '--stable'], patches.stdout)).stdout);
  const times = parseCommitTimes((await git(['log', '--format=%H %cI', ...range])).stdout);
  let changed = false;
  for (const task of tasks) {
    const branch = task.branch!;
    // The branch was deleted after its merge, or never made: nothing to compare.
    const tip = await git(['log', '-1', '--format=%H %cI', `refs/heads/${branch}`]);
    if (tip.code !== 0) continue;
    const [sha, at] = tip.stdout.trim().split(/\s+/);
    const onDefault = (await git(['merge-base', '--is-ancestor', sha, def])).code === 0;
    const ff = fastForwardMerge(task, onDefault, sha ?? null, at ?? null);
    if (ff) {
      changed = markLocalMerge(task, ff, times.get(ff) ?? at ?? null, nowIso()) || changed;
      continue;
    }
    if (onDefault) continue;
    const diff = await git(['diff', '--no-color', '--no-ext-diff', `${def}...${sha}`]);
    if (diff.code !== 0 || !diff.stdout.trim()) continue;
    const found = squashMerge(diffPatchId((await git(['patch-id', '--stable'], diff.stdout)).stdout), ids, times);
    if (found) changed = markLocalMerge(task, found.commit, found.at, nowIso()) || changed;
  }
  return changed;
}
