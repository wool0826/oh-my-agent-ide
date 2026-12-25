// Local-only merges (T-0514, rules in shared/localMerge.ts): finds the commit each finished task's branch was merged
// as on its repository's default branch, by patch-id (a squash) or by the branch's tip (a fast-forward), and records
// it on the task (mergedAt, mergeCommit); what follows a merge is in taskMerged.ts. Read-only git in the repository
// folder; nothing is checked out or changed.

import { gitEnv } from './repos';
import { log } from './log';
import { store } from './store';
import { onTaskMerged } from './taskMerged';
import { nowIso, run } from './util';
import { diffPatchId, fastForwardMerge, localMergeCandidates, logSince, markLocalMerge, parseCommitTimes, parsePatchIds, squashMerge } from '../shared/localMerge';
import { commitTold, madeSince } from '../shared/taskMerged';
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
    for (const repo of store.data.repos) {
      const mine = tasks.filter((x) => x.repo === repo.name);
      if (!mine.length) continue;
      try {
        await checkRepo(repo, mine);
      } catch (e) {
        log.warn('local merges', repo.name, (e as Error).message);
      }
    }
  })().finally(() => { running = null; });
  return running;
}

/** By repository: its default branch's head and its candidates' tips when last looked at, so nothing new is not read again. */
const seen = new Map<string, string>();

async function checkRepo(repo: Repo, tasks: Task[]): Promise<void> {
  const git = (args: string[], input?: string) => run('git', args, { cwd: repo.path, env: gitEnv(), timeoutMs: 120_000, input });
  const fail = (what: string, r: { stderr: string; stdout: string }) => { log.warn('local merges', repo.name, what, (r.stderr || r.stdout).trim().slice(0, 300)); };
  const def = `refs/heads/${repo.defaultBranch}`;
  const head = await git(['rev-parse', '--verify', '-q', def]);
  if (head.code !== 0) return fail('no default branch', head);
  // Each candidate's branch tip and its time; a branch deleted after its merge, or never made, has nothing to compare.
  const tips = new Map<Task, [string, string]>();
  for (const task of tasks) {
    const tip = await git(['log', '-1', '--format=%H %cI', `refs/heads/${task.branch}`, '--']);
    const [sha, at] = tip.stdout.trim().split(/\s+/);
    if (tip.code === 0 && sha && at) tips.set(task, [sha, at]);
  }
  const key = [head.stdout.trim(), ...[...tips].map(([x, [sha]]) => `${x.id}:${sha}`)].join(',');
  if (seen.get(repo.name) === key) return;
  const since = logSince(tasks);
  const range = [def, ...(since ? [`--since=${since}`] : []), '--'];
  const patches = await git(['log', '-p', '--no-merges', '--no-color', '--no-ext-diff', ...range]);
  if (patches.code !== 0) return fail('log', patches);
  const pid = await git(['patch-id', '--stable'], patches.stdout);
  if (pid.code !== 0) return fail('patch-id', pid);
  const ids = parsePatchIds(pid.stdout);
  const log2 = await git(['log', '--format=%H %cI', ...range]);
  if (log2.code !== 0) return fail('log times', log2);
  const times = parseCommitTimes(log2.stdout);
  // By commit: two tasks on one branch are one merge.
  const found = new Map<string, { at: string | null; tasks: Task[] }>();
  const add = (task: Task, commit: string, at: string | null) => { const m = found.get(commit); if (m) m.tasks.push(task); else found.set(commit, { at, tasks: [task] }); };
  for (const [task, [sha, at]] of tips) {
    const onDefault = (await git(['merge-base', '--is-ancestor', sha, def])).code === 0;
    const ff = fastForwardMerge(task, onDefault, sha, at);
    if (ff) {
      add(task, ff, times.get(ff) ?? at);
      continue;
    }
    if (onDefault) continue;
    const diff = await git(['diff', '--no-color', '--no-ext-diff', `${def}...${sha}`, '--']);
    if (diff.code !== 0) { fail(`diff ${task.id}`, diff); continue; }
    if (!diff.stdout.trim()) continue;
    const m = squashMerge(diffPatchId((await git(['patch-id', '--stable'], diff.stdout)).stdout), ids, times);
    if (m) add(task, m.commit, m.at);
  }
  seen.set(repo.name, key);
  for (const [commit, m] of found) {
    // The merge queue recorded its own merge while git was read here.
    const fresh = m.tasks.filter((x) => !x.mergeCommit && markLocalMerge(x, commit, m.at, nowIso()));
    if (!fresh.length) continue;
    // Or it is still at that merge, and this found the commit first.
    const by = store.data.mergeQueue?.some((e) => e.moving?.commit === commit) ? 'queue' : 'hand';
    onTaskMerged({ tasks: fresh, how: { by, commit }, news: madeSince(m.at, store.data.mergeNewsFrom) && !commitTold(store.data.tasks, fresh, commit) });
  }
}
