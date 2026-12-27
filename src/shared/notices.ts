// What the app has for a Worker about a finished task's work: review comments, failed checks, a conflict, a merge the
// queue handed back. A notice is kept in the state until it is handed to the Worker's session, so one that waits (its
// Worker is on another task, no slot is free, a usage limit holds) outlives a restart (T-0674). One that waited is
// looked at again before it goes, as what it says may be over by then. The rules only; main/agents/workers/notices.ts
// carries them out and main/noticeCheck.ts reads the facts.

import type { Notice } from './types';

/** The list with a new notice, or null when the same one waits already. */
export function keptNotice(list: readonly Notice[], n: Notice): Notice[] | null {
  return list.some((x) => x.taskId === n.taskId && x.kind === n.kind && x.body === n.body) ? null : [...list, n];
}

/** A Worker's next notices: all of the task its oldest one is about. Another task's wait until that one is settled in turn. */
export function nextNotices(list: readonly Notice[], workerId: string): Notice[] {
  const first = list.find((n) => n.workerId === workerId);
  return first ? list.filter((n) => n.workerId === workerId && n.taskId === first.taskId) : [];
}

/** The notices that go out when the task leaves the queue: it was put there to take them. */
export const queuedNotices = (list: readonly Notice[], taskId: string): Notice[] => list.filter((n) => n.taskId === taskId && n.from !== undefined);

/** What is true of the work now. `null`: it could not be read. */
export interface NoticeFacts {
  /** The PR, or the local-only branch, is still there to merge. */
  open: boolean | null;
  /** It conflicts with its base. */
  conflicts: boolean | null;
  /** It is in the merge queue again. */
  queued: boolean;
}

const aboutConflict = (n: Pick<Notice, 'kind' | 'conflict'>) => n.kind === 'conflict' || !!n.conflict;

/**
 * Whether a notice that waited still holds. over: merged, closed or gone, so nobody needs it; solved: the conflict is
 * gone while the work is still open, or the merge queue has it again; unknown: the facts could not be read.
 */
export function noticeVerdict(n: Pick<Notice, 'kind' | 'conflict'>, f: NoticeFacts): 'holds' | 'over' | 'solved' | 'unknown' {
  if (f.open === false) return 'over';
  if (f.open === null) return 'unknown';
  if (n.kind === 'queue' && f.queued) return 'solved';
  if (!aboutConflict(n)) return 'holds';
  return f.conflicts === null ? 'unknown' : f.conflicts ? 'holds' : 'solved';
}

/** How often facts that cannot be read are asked for before the notice goes out as it is, and how long between. */
export const NOTICE_CHECK = { tries: 5, retryMs: 30_000, goodForMs: 60_000 };

/** Told to the Dispatcher when a conflict solved itself: nobody else asks for the merge again. Null when the queue has it. */
export function solvedNote(task: { id: string; title: string; prUrl?: string | null; branch?: string | null }, f: Pick<NoticeFacts, 'queued'>): string | null {
  return f.queued ? null : `The conflict of ${task.id} "${task.title}" (${task.prUrl ?? task.branch ?? ''}) was gone before its Worker heard of it, so the notice was dropped. It is still unmerged and not in the merge queue.`;
}
