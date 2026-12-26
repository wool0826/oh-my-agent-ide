// A local-only merge the app stopped in the middle of (T-0543, follows T-0522): the queue notes on the entry what it is
// moving the default branch to before it moves it (`moving`), so the next app finds out what happened. The default
// branch has the queue's squash commit: the merge is recorded. It has not: what the stopped git left (a lock, a
// fast-forward cut halfway through its files) is put back, and the entry stays in line to be tested and merged again.
// The rules only; main/prmonitor.ts and main/mergeTests.ts run git.

import type { MergeQueueEntry } from './types';

/** How many of the default branch's latest commits are searched for the queue's squash commit. */
export const RECOVER_LOG = 50;

/** How long a move may still be going on in a git the app left running; it is looked at only after it. */
export const MOVE_MAX_MS = 2 * 60_000;

/** The `git log` format `queueCommitOf` reads: the commit, its commit time, its message. */
export const RECOVER_FORMAT = '%H%x1f%cI%x1f%B%x1e';

/**
 * The queue's squash commit of a task among the default branch's latest commits (its message ends with
 * `Task: <id>`), made after the task was: the default branch moved and the record of it was lost.
 */
export function queueCommitOf(out: string, taskId: string, notBefore: string): { commit: string; at: string } | null {
  const line = new RegExp(`^Task: ${taskId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm');
  const from = Date.parse(notBefore);
  for (const rec of out.split('\x1e')) {
    const [sha, at, body] = rec.replace(/^\s+/, '').split('\x1f');
    if (!sha || !/^[0-9a-f]{40,64}$/.test(sha) || body === undefined) continue;
    if (Number.isFinite(from) && Date.parse(at) < from) continue;
    if (line.test(body.replace(/\r\n/g, '\n'))) return { commit: sha, at };
  }
  return null;
}

/** The entry before the default branch moves: in the merging phase, with what it moves to (checked without tests: T-0659). */
export function movingEntry(entry: MergeQueueEntry, commit: string, now: string, buildOnly = false): MergeQueueEntry {
  return { ...entry, phase: 'merging', since: entry.phase === 'merging' ? entry.since : now, moving: { commit, at: now, ...(buildOnly ? { buildOnly } : {}) } };
}

/**
 * What to do with an entry an earlier app was moving: wait while a git it left may still run, or look now. Null: it is
 * not one (nothing noted, or the move is this app's own).
 */
export function recoverStep(entry: MergeQueueEntry, startedMs: number, now: number): 'wait' | 'recover' | null {
  const at = entry.moving ? Date.parse(entry.moving.at) : NaN;
  if (!Number.isFinite(at)) return entry.moving ? 'recover' : null;
  if (at >= startedMs) return null;
  return now - at < MOVE_MAX_MS ? 'wait' : 'recover';
}

/** The entry once the move it noted was looked into and nothing was merged: back in line, to be tested again. */
export function recovered(entry: MergeQueueEntry, now: string): MergeQueueEntry {
  return { ...entry, phase: 'waiting', since: now, moving: null };
}

/**
 * A lock file the stopped git left: made after the move began and before this app started. Older ones, and ones a
 * git of this app or of the user holds now, are not the queue's.
 */
export function staleLock(mtimeMs: number, movingAt: string, startedMs: number): boolean {
  const at = Date.parse(movingAt);
  return Number.isFinite(at) && mtimeMs >= at - 2_000 && mtimeMs < startedMs;
}

/** `git status --porcelain=v1 -z --no-renames --untracked-files=all`: each path and whether git tracks it. */
export function statusPaths(out: string): { path: string; tracked: boolean }[] {
  return out.split('\0').filter((x) => x.length > 3).map((x) => ({ path: x.slice(3), tracked: !x.startsWith('??') }));
}

/** `git diff --name-status -z --no-renames A B`: each path and its change letter (A, M, D, T). */
export function nameStatus(out: string): Map<string, string> {
  const parts = out.split('\0');
  const by = new Map<string, string>();
  for (let i = 0; i + 1 < parts.length; i += 2) if (parts[i] && parts[i + 1]) by.set(parts[i + 1], parts[i][0]);
  return by;
}

/** A path that differs from HEAD in the checkout, as the merge would have it. */
export interface DirtyPath {
  path: string;
  tracked: boolean;
  /** Its change in the merge (A, M, D, T), or null when the merge does not change it. */
  change: string | null;
  /** Its content now is the one the merge's commit has (or both have no file there). */
  asTarget: boolean;
  /** Its file was written since the move began. */
  fresh?: boolean;
}

/**
 * A fast-forward cut halfway: the paths to put back as HEAD has them (`restore`) and the files the merge added to
 * delete (`remove`). Null when one change is not the merge's (a tracked file it does not touch, or one it touches with
 * other content): that is the user's work, and nothing is put back. Untracked files the merge does not add are left,
 * and so is an untracked one it adds that was there before the move (the fast-forward refuses to write over it).
 */
export function cutMerge(paths: readonly DirtyPath[]): { restore: string[]; remove: string[] } | null {
  const restore: string[] = [];
  const remove: string[] = [];
  for (const p of paths) {
    if (!p.change) {
      if (p.tracked) return null;
      continue;
    }
    if (!p.asTarget) return null;
    if (p.change === 'A' && !p.tracked && !p.fresh) continue;
    (p.change === 'A' ? remove : restore).push(p.path);
  }
  return { restore, remove };
}
