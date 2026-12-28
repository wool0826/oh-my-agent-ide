// The message of the merge queue's squash commit in a local-only repository (T-0714). There is no PR whose title could
// name it, so the title is what the Worker wrote: the subject of the branch's first commit of its own. The task's title,
// in the user's language, stands in only when there is none. Main runs git (main/prmonitor.ts); the rules are here.

import type { Task } from './types';

/** The `git log --first-parent --no-merges --reverse` format `squashTitle` reads: the commit's time and its subject. */
export const SUBJECT_FORMAT = '%cI%x1f%s';

/** A subject that names no change: nothing, a note to squash it into another commit, or work in progress. */
const UNUSABLE = /^\s*$|^(fixup|squash|amend)! |^[\s[(]*wip\s*([\]):-]|$)/i;

/**
 * When the latest earlier task on this branch was merged, or null. A follow-up may go on with its parent's branch
 * (T-0601), whose squashed commits the default branch does not have: they are not the follow-up's own.
 */
export function mergedBefore(task: Pick<Task, 'id' | 'repo' | 'branch'>, tasks: readonly Pick<Task, 'id' | 'repo' | 'branch' | 'mergeCommit' | 'mergedAt'>[]): string | null {
  const at = tasks.filter((x) => x.id !== task.id && x.repo === task.repo && x.branch === task.branch && x.mergeCommit && x.mergedAt).map((x) => x.mergedAt!);
  return at.sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? null;
}

/** The first usable subject of the branch's own commits (`log`, oldest first) made after `after`; else the task's title. */
export function squashTitle(log: string, taskTitle: string, after: string | null = null): string {
  // Git keeps whole seconds.
  const from = after ? Math.floor(Date.parse(after) / 1000) * 1000 : NaN;
  for (const line of log.split(/\r?\n/)) {
    const cut = line.indexOf('\x1f');
    if (cut < 0 || Date.parse(line.slice(0, cut)) < from) continue;
    const subject = line.slice(cut + 1).trim();
    if (!UNUSABLE.test(subject)) return subject;
  }
  return taskTitle;
}

/** The whole message. It ends with `Task: <id>`, by which the merge is found again (queueRecovery.ts, revert.ts). */
export function squashMessage(a: { title: string; subjects: string; taskId: string }): string {
  return `${a.title}\n\n${a.subjects ? `${a.subjects}\n\n` : ''}Task: ${a.taskId}\n`;
}
