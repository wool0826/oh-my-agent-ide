import fs from 'node:fs';
import path from 'node:path';
import { run } from './util';
import { cssGroups, diffHunks, touchedGroups } from '../shared/uiOverlap';
import { protectedBranchWhy } from '../shared/taskBranch';

/** What a task branch holds, read from local refs only (a Worker's push updates origin/<branch> here too). */
export interface BranchWork {
  /** refs/heads/<branch> exists in the repository. */
  local: boolean;
  /** refs/remotes/origin/<branch> exists: the branch was pushed. */
  remote: boolean;
  /** Commits on the local or pushed branch that origin/<default> does not have; null when git could not count them. */
  commits: number | null;
  /** The worktree has that branch checked out. */
  checkedOut: boolean;
  /** Uncommitted changes (tracked or untracked, not ignored) in the worktree while it is on that branch. */
  dirty: boolean;
}

async function hasRef(cwd: string, ref: string) {
  return (await run('git', ['rev-parse', '--verify', '-q', ref], { cwd })).code === 0;
}

/** Commits on `ref` that `base` does not have, or null when git cannot count them (such as a missing base). */
async function ahead(cwd: string, base: string, ref: string): Promise<number | null> {
  const r = await run('git', ['rev-list', '--count', `${base}..${ref}`], { cwd });
  const n = r.code === 0 ? Number(r.stdout.trim()) : NaN;
  return Number.isInteger(n) ? n : null;
}

/**
 * Read what the branch of a cancelled task holds, so nothing with work in it is deleted. `noRemote`: the repository has
 * no remote, so commits are counted against its local default branch.
 */
export async function inspectBranch(repoPath: string, worktree: string | null, defaultBranch: string, branch: string, noRemote = false): Promise<BranchWork> {
  const base = noRemote ? `refs/heads/${defaultBranch}` : `refs/remotes/origin/${defaultBranch}`;
  const local = await hasRef(repoPath, `refs/heads/${branch}`);
  const remote = await hasRef(repoPath, `refs/remotes/origin/${branch}`);
  // One count git could not read makes the whole count unknown: the branch may hold work.
  let commits: number | null = 0;
  for (const ref of [local && `refs/heads/${branch}`, remote && `refs/remotes/origin/${branch}`]) {
    if (!ref) continue;
    const n = await ahead(repoPath, base, ref);
    commits = n === null || commits === null ? null : Math.max(commits, n);
  }
  let checkedOut = false;
  let dirty = false;
  if (worktree && fs.existsSync(worktree)) {
    checkedOut = (await run('git', ['branch', '--show-current'], { cwd: worktree })).stdout.trim() === branch;
    if (checkedOut) dirty = (await run('git', ['status', '--porcelain'], { cwd: worktree })).stdout.trim() !== '';
  }
  return { local, remote, commits, checkedOut, dirty };
}

/**
 * The branch checked out in a worktree and the files it changes against where it left the default branch: committed,
 * uncommitted and untracked (not ignored), a rename as both its paths. `branch` is '' on a detached HEAD, and
 * `hintExists` says whether the branch `hint` exists locally, `base` is the common base. Null without one.
 */
export async function changedFiles(worktree: string, defaultBranch: string, local = false, hint: string | null = null): Promise<{ branch: string; hintExists: boolean; base: string; files: string[] } | null> {
  if (!fs.existsSync(path.join(worktree, '.git'))) return null;
  const branch = (await run('git', ['branch', '--show-current'], { cwd: worktree })).stdout.trim();
  const hintExists = !!hint && await hasRef(worktree, `refs/heads/${hint}`);
  const mb = await run('git', ['merge-base', 'HEAD', local ? defaultBranch : `origin/${defaultBranch}`], { cwd: worktree });
  if (mb.code !== 0) return null;
  const diff = await run('git', ['diff', '--name-only', '--no-renames', '-z', mb.stdout.trim()], { cwd: worktree });
  if (diff.code !== 0) return null;
  const untracked = await run('git', ['ls-files', '--others', '--exclude-standard', '-z'], { cwd: worktree });
  const files = new Set([...diff.stdout.split('\0'), ...untracked.stdout.split('\0')].filter(Boolean));
  return { branch, hintExists, base: mb.stdout.trim(), files: [...files].sort().slice(0, 1000) };
}

/**
 * The component groups (shared/uiOverlap.ts) each stylesheet changes in a worktree against `base`, uncommitted work
 * included: the groups its changed lines fall in, on the base's side and on its own. A new file changes all of its own.
 */
export async function cssChanges(worktree: string, base: string, files: string[]): Promise<Record<string, string[]>> {
  if (!files.length) return {};
  const diff = await run('git', ['-c', 'core.quotePath=false', 'diff', '-U0', '--no-renames', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', base, '--', ...files], { cwd: worktree });
  if (diff.code !== 0) return {};
  const hunks = diffHunks(diff.stdout);
  const out: Record<string, string[]> = {};
  for (const f of files) {
    const own = fs.existsSync(path.join(worktree, f)) ? fs.readFileSync(path.join(worktree, f), 'utf8') : null;
    const h = hunks.get(f);
    if (!h) {
      // Untracked: not in the diff, all of it is new.
      if (own !== null) out[f] = [...new Set(cssGroups(own).map((g) => g.name))].sort();
      continue;
    }
    const before = h.old.length ? await run('git', ['show', `${base}:${f}`], { cwd: worktree }) : null;
    const groups = new Set([...touchedGroups(own, h.new), ...touchedGroups(before?.code === 0 ? before.stdout : null, h.old)]);
    if (groups.size) out[f] = [...groups].sort();
  }
  return out;
}

/** No uncommitted changes in the worktree (ignored files don't count), so removing it loses nothing. */
export async function worktreeClean(worktree: string) {
  const r = await run('git', ['status', '--porcelain'], { cwd: worktree });
  return r.code === 0 && r.stdout.trim() === '';
}

/** The commit a local branch points at, or null when there is no such branch. */
export async function branchTip(repoPath: string, branch: string): Promise<string | null> {
  const r = await run('git', ['rev-parse', '--verify', '-q', `refs/heads/${branch}`], { cwd: repoPath });
  return r.code === 0 ? r.stdout.trim() || null : null;
}

/**
 * What a branch gained since it pointed at `tip`: its commits after that one (null when that cannot be read, or the
 * branch is there now and `tip` was not), and uncommitted changes in the worktree while it is on that branch.
 */
export async function workSince(repoPath: string, worktree: string | null, branch: string, tip: string | null): Promise<{ commits: number | null; dirty: boolean }> {
  let commits: number | null = 0;
  if (await hasRef(repoPath, `refs/heads/${branch}`)) {
    if (!tip) commits = null;
    else {
      const r = await run('git', ['rev-list', '--count', `${tip}..refs/heads/${branch}`], { cwd: repoPath });
      commits = r.code === 0 ? Number(r.stdout.trim()) : null;
      if (Number.isNaN(commits)) commits = null;
    }
  }
  let dirty = false;
  if (worktree && fs.existsSync(worktree) && (await run('git', ['branch', '--show-current'], { cwd: worktree })).stdout.trim() === branch) {
    dirty = !(await worktreeClean(worktree));
  }
  return { commits, dirty };
}

/** The branch holds commits or uncommitted changes that deleting it would lose, or its commits could not be counted. */
export function holdsWork(b: BranchWork) {
  return b.commits === null || b.commits > 0 || b.dirty;
}

/**
 * Delete a task branch that holds no work: move the worktree off it (to the default branch, detached),
 * then delete the local branch and, if it was pushed, the remote one.
 */
export async function dropBranch(repoPath: string, worktree: string | null, defaultBranch: string, branch: string, b: BranchWork, env?: NodeJS.ProcessEnv, local = false) {
  if (holdsWork(b)) throw new Error(`${branch} holds work; not deleting it.`);
  const kept = protectedBranchWhy(branch, defaultBranch);
  if (kept) throw new Error(`${kept}; not deleting it.`);
  if (b.checkedOut && worktree) await run('git', ['switch', '-q', '--detach', local ? defaultBranch : `origin/${defaultBranch}`], { cwd: worktree });
  if (b.local) await run('git', ['branch', '-D', branch], { cwd: repoPath });
  if (b.remote && !local) await run('git', ['push', '-q', 'origin', '--delete', branch], { cwd: repoPath, env, timeoutMs: 120_000 });
}

/** The files of a repository's working tree: tracked, and untracked ones git does not ignore. Paths use "/". */
export async function listFiles(repoPath: string, max: number): Promise<string[]> {
  const r = await run('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: repoPath, timeoutMs: 30_000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().slice(0, 400) || 'git ls-files failed');
  return [...new Set(r.stdout.split('\0').filter(Boolean))].slice(0, max);
}
