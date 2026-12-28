// New work for a Worker whose code task is over (T-0426). Instructions to a Worker with no open task used to reopen
// its last task, or, once its PR was merged, ran with no task at all: the board showed the Worker idle and the work
// had no row, steps, PR or result card of its own. Now a code task that is over (its PR merged or closed, its branch
// merged in a local-only repository (T-0601), or done with no PR longer ago than a follow-up reopens it) is not
// reopened: the Worker's first new commit opens a follow-up task linked to it. A message that makes no commit (an
// answer, a look at something) opens nothing. A PR still open is fixed in place, and a task done with no PR a short
// while ago goes on, as before (its PR may be the next step).

import { withoutFakeScript } from './fakeScript';
import { sameAs } from './requests';
import { firstMarks } from './retro';
import { shellOf } from './shellWords';
import { canReopen, DELIVERED, workSettled } from './taskStatus';
import type { Task } from './types';

type Last = Pick<Task, 'kind' | 'status' | 'prUrl' | 'prState' | 'mergeCommit' | 'finishedAt' | 'updatedAt'>;

/** How new instructions land on a Worker's last task when it has no open one. */
export type LastWay = 'followUp' | 'reopen' | 'none';

/** A code task whose work is over: its PR merged or closed, its branch merged locally, or done with no PR too long ago to reopen. */
export function isOver(last: Last | null | undefined, now = Date.now()): boolean {
  if (!last || last.kind !== 'code' || !DELIVERED.has(last.status)) return false;
  if (workSettled(last)) return true;
  return last.status === 'done' && !last.prUrl && !canReopen(last, now);
}

/** followUp: a commit opens a follow-up task (followUpTask). reopen: the task itself goes on (open PR, failed, other work). */
export function lastWay(last: Last | null | undefined, now = Date.now()): LastWay {
  if (isOver(last, now)) return 'followUp';
  return canReopen(last, now) ? 'reopen' : 'none';
}

/** A shell command, Monitor's too, that makes a commit, from a tool's summary (`$ git add -A && git commit -m "…"`). */
export function isCommit(tool: string, summary: string): boolean {
  if (!shellOf(tool)) return false;
  // The summary is cut short: a long command's commit may only show in the push after it.
  return /(^|[\s;&|(])git(\s+-[cC]\s+("[^"]*"|'[^']*'|\S+))*\s+(commit|push)(?![\w-])/.test(summary.replace(/^\$\s*/, ''));
}

/** At most this many characters of the instructions make the follow-up's title. */
export const TITLE_CHARS = 80;

/** The follow-up's title: the one given, else the instructions' first line, else after its parent's. */
export function followUpTitle(given: string | null | undefined, text: string | null | undefined, parent: string): string {
  const own = given?.trim();
  if (own) return own.slice(0, TITLE_CHARS);
  const line = withoutFakeScript(text ?? '').split('\n').map((l) => l.trim()).find(Boolean);
  if (!line) return `Follow-up: ${parent}`.slice(0, TITLE_CHARS);
  return line.length > TITLE_CHARS ? `${line.slice(0, TITLE_CHARS - 1).trimEnd()}…` : line;
}

/** The follow-up task, running on the parent's Worker from its first commit. Its branch is set from git once read. */
export function followUpTask(parent: Task, x: { id: string; title: string; prompt: string; now: string }): Task {
  return {
    id: x.id, title: x.title, prompt: x.prompt, kind: 'code', repo: parent.repo,
    workerId: parent.workerId, status: 'running', branch: null, prUrl: null, prState: null, summary: null, files: [],
    createdAt: x.now, updatedAt: x.now, startedAt: x.now, finishedAt: null, reviewSyncedAt: null, seenCommentIds: [],
    afterTaskId: null, mergedAt: null, history: firstMarks('running', x.now), parentId: parent.id, request: sameAs(parent),
    ...(parent.model ? { model: parent.model } : {}),
    ...(parent.account ? { account: parent.account } : {}),
  };
}

/**
 * Added to instructions for a Worker whose last code task is over, so its commits go where a follow-up can track them:
 * always a new branch, for the parent's belongs to the parent. `base`: what a new branch starts from (localRepo.ts
 * baseRef). Work of the parent not merged yet (done with no PR long ago) is not on it.
 */
export function followUpLine(parent: Pick<Task, 'id' | 'prState' | 'mergeCommit' | 'branch'>, base: string): string {
  const pr = parent.prState === 'MERGED' ? 'its PR is merged' : parent.prState === 'CLOSED' ? 'its PR is closed' : null;
  const over = pr ?? (parent.mergeCommit ? `its branch is merged into ${base}` : null);
  const own = parent.branch ?? 'its branch';
  const where = ` Make them on a new branch from ${base}${over ? '' : ` (from ${own} when they build on its work, which may not be merged)`}, not on ${own}${over ? '' : ' itself'}.`;
  return `${parent.id} is finished${over ? ` (${over})` : ''}. If this needs new commits, the app opens a follow-up task for them at your first commit: declare its steps with set_steps then, and end with the RESULT lines.${where}`;
}
