import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run, uid } from './util';
import { log } from './log';
import { CHECKPOINT_FORMAT, checkpointPrefix, checkpointsToDrop, gitError, leftOut, parseCheckpoints, type Checkpoint } from '../shared/checkpoints';
import { t } from './i18n';

/** Commits are made without touching the user's git identity or hooks. */
const IDENT = ['-c', 'user.name=Oh My Agent IDE', '-c', 'user.email=checkpoints@oh-my-agent-ide.invalid'];

/** Runs git and gives its output; throws what git says when it fails. */
async function git(args: string[], opts: { cwd: string; env?: NodeJS.ProcessEnv }): Promise<string> {
  const r = await run('git', args, { ...opts, timeoutMs: 120_000 });
  if (r.code !== 0) throw new Error(gitError(r.stderr) || `git ${args[0]}: ${r.code}`);
  return r.stdout.trim();
}

/** One at a time per worktree, so a save and a restore never work on the files together. */
const chains = new Map<string, Promise<unknown>>();
function inTurn<T>(dir: string, job: () => Promise<T>): Promise<T> {
  const next = (chains.get(dir) ?? Promise.resolve()).then(job, job);
  chains.set(dir, next.catch(() => undefined));
  return next;
}

export async function listCheckpoints(dir: string, workerId: string): Promise<Checkpoint[]> {
  if (!fs.existsSync(path.join(dir, '.git'))) return [];
  const r = await run('git', ['for-each-ref', '--sort=-creatordate', `--format=${CHECKPOINT_FORMAT}`, checkpointPrefix(workerId)], { cwd: dir });
  return r.code === 0 ? parseCheckpoints(r.stdout) : [];
}

/**
 * Save the worktree as it is now: every file git does not ignore, committed or not, as a commit held by a ref
 * of the Worker. The working tree, the index and the branch are not touched (the files are staged in a
 * throwaway index). Returns the ref, or null when there is nothing to save: it equals the last checkpoint. A state
 * that could not be saved throws, so what would change the files next can stop (T-0602).
 */
export function saveCheckpoint(dir: string, workerId: string, label: string): Promise<string | null> {
  return inTurn(dir, async () => {
    if (!fs.existsSync(path.join(dir, '.git'))) return null;
    const head = await git(['rev-parse', '--verify', 'HEAD'], { cwd: dir });
    const index = path.join(os.tmpdir(), `oma-index-${uid()}`);
    const env = { ...process.env, GIT_INDEX_FILE: index };
    try {
      await git(['read-tree', 'HEAD'], { cwd: dir, env });
      await git(['add', '-A', '--', ...leftOut(process.platform === 'win32').save], { cwd: dir, env });
      const tree = await git(['write-tree'], { cwd: dir, env });
      const before = await listCheckpoints(dir, workerId);
      if (before[0]?.tree === tree) return null;
      const commit = await git([...IDENT, 'commit-tree', tree, '-p', head, '-m', label || 'Checkpoint'], { cwd: dir });
      const ref = `${checkpointPrefix(workerId)}${Date.now()}`;
      await git(['update-ref', ref, commit], { cwd: dir });
      for (const old of checkpointsToDrop([ref, ...before.map((c) => c.ref)])) await run('git', ['update-ref', '-d', old], { cwd: dir });
      return ref;
    } finally {
      fs.rm(index, { force: true }, () => undefined);
    }
  });
}

/**
 * Put the worktree's files back to a checkpoint. The state before is saved as a checkpoint first, so a restore
 * can itself be undone; when that save fails, nothing is changed and the reason is thrown. The branch stays where it is: no commit is dropped and nothing is rewritten, so what was
 * pushed stays valid; the restored files show as changes against the branch's last commit.
 */
export async function restoreCheckpoint(dir: string, workerId: string, ref: string): Promise<void> {
  if (!ref.startsWith(checkpointPrefix(workerId)) || /[\s~^:?*[\\]|\.\./.test(ref)) throw new Error(t('ckpt.err.notMine'));
  const all = await listCheckpoints(dir, workerId);
  const target = all.find((c) => c.ref === ref);
  if (!target) throw new Error(t('ckpt.err.gone'));
  try {
    await saveCheckpoint(dir, workerId, `Before going back to: ${target.label}`.slice(0, 120));
  } catch (e) {
    throw new Error(t('ckpt.err.save', { error: (e as Error).message }), { cause: e });
  }
  await inTurn(dir, async () => {
    const read = await run('git', ['read-tree', '-u', '--reset', target.tree], { cwd: dir, timeoutMs: 120_000 });
    if (read.code !== 0) throw new Error(read.stderr.trim().split('\n')[0] || t('ckpt.err.restore'));
    // Files made after the checkpoint and never committed are not in its tree; git leaves them, so they go here.
    // Ignored files (node_modules, .env) stay.
    const clean = await run('git', ['clean', '-fd', ...leftOut(process.platform === 'win32').clean], { cwd: dir, timeoutMs: 120_000 });
    if (clean.code !== 0) log.warn('checkpoint clean', clean.stderr.trim().slice(0, 200));
  });
}
