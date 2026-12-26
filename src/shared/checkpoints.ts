// Checkpoints: the state of a Worker's worktree, saved as a git ref before each message it is handed,
// so the files can be put back to how they were before a turn went wrong.

import { REVIEW_HEAD } from './diffComment';

export interface Checkpoint {
  /** The git ref that holds it. */
  ref: string;
  /** When it was saved. */
  at: string;
  /** What the Worker was about to be told. */
  label: string;
  /** The saved files, as a git tree. */
  tree: string;
}

/** Where a Worker's checkpoints live in its repository. */
export const checkpointPrefix = (workerId: string) => `refs/oma/checkpoints/${workerId}/`;

/** How many checkpoints a Worker keeps. */
export const MAX_CHECKPOINTS = 20;

/**
 * A checkpoint's name: the first line of what the Worker was about to be told, without the app's "[...]" tag. Review
 * comments are named by their heading (REVIEW_HEAD), which the window shows in its own words.
 */
export function checkpointLabel(message: string, max = 70): string {
  const lines = message.trim().split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines[0]?.endsWith(REVIEW_HEAD)) return REVIEW_HEAD;
  const first = (lines[0] ?? '').replace(/^\[[^\]]*\]\s*/, '') || (lines[1] ?? '');
  const line = first.replace(/^>\s*/, '').replace(/\s+/g, ' ');
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/** The format `git for-each-ref` is asked for: ref, date, tree and subject, tab-separated. */
export const CHECKPOINT_FORMAT = '%(refname)%09%(creatordate:iso-strict)%09%(tree)%09%(subject)';

/** Checkpoints from `git for-each-ref --sort=-creatordate --format=CHECKPOINT_FORMAT`, newest first. */
export function parseCheckpoints(out: string): Checkpoint[] {
  return out.split('\n').flatMap((l) => {
    const [ref, at, tree, ...rest] = l.split('\t');
    return ref && at && tree ? [{ ref: ref.trim(), at, tree, label: rest.join('\t').trim() }] : [];
  });
}

/** Names Windows keeps for devices, with any extension. Git there holds no such file, yet Git Bash makes one of `2>nul`. */
const DEVICE_NAMES = ['con', 'prn', 'aux', 'nul', 'com[1-9]', 'lpt[1-9]'].flatMap((n) => [n, `${n}.*`]);

/**
 * What git leaves alone in a worktree: a file it cannot hold would fail the whole save. Such files are out of the
 * checkpoint (`save`: paths for `git add`), so going back does not remove them either (`clean`: options of `git clean`).
 */
export function leftOut(windows: boolean): { save: string[]; clean: string[] } {
  const names = windows ? DEVICE_NAMES : [];
  return { save: ['.', ...names.map((n) => `:(exclude,glob,icase)**/${n}`)], clean: names.flatMap((n) => ['-e', n]) };
}

/** Why git failed, from its stderr: the first error, not the line-ending warnings before it. */
export function gitError(stderr: string): string {
  const lines = stderr.split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.find((l) => /^(error|fatal):/.test(l)) ?? lines[0] ?? '';
}

/** The refs to delete so that only the newest `keep` stay. `refs` is newest first. */
export function checkpointsToDrop(refs: readonly string[], keep = MAX_CHECKPOINTS): string[] {
  return refs.slice(keep);
}
