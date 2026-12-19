// A task's records of what happened: each status it went through and its permission decisions, kept on the task
// because answered decisions are dropped after a day. The lessons (shared/lessons.ts) read them.

import { ALLOW, ALLOW_TASK, DENY, GRANT_USED, type PermissionMark, type Task, type TaskMark, type TaskStatus } from './types';

/** Marks kept per task; the oldest go first past this. */
export const KEEP_MARKS = 200;

const ACTIVE: ReadonlySet<TaskStatus> = new Set(['blocked', 'queued', 'running', 'waiting', 'paused']);
const ENDED: ReadonlySet<TaskStatus> = new Set(['pr_open', 'done', 'failed', 'cancelled']);

const keep = <T>(list: T[]) => (list.length > KEEP_MARKS ? list.slice(list.length - KEEP_MARKS) : list);
const markOf = (x: Pick<Task, 'status' | 'waitingOn'>): Omit<TaskMark, 'at'> => (x.status === 'waiting' && x.waitingOn === 'dispatcher' ? { status: x.status, on: 'dispatcher' } : { status: x.status });

/** The history a new task starts with. */
export function firstMarks(status: TaskStatus, at: string): TaskMark[] {
  return [{ status, at }];
}

/**
 * Note the status of every task that keeps a history, when it differs from the last mark (a waiting task also by
 * whom it waits for). Tasks made before histories existed keep none. Says whether anything changed.
 */
export function stampHistory(tasks: Pick<Task, 'status' | 'waitingOn' | 'history'>[], at: string): boolean {
  let changed = false;
  for (const x of tasks) {
    if (!x.history) continue;
    const last = x.history[x.history.length - 1];
    const now = markOf(x);
    if (last && last.status === now.status && (last.on ?? null) === (now.on ?? null)) continue;
    x.history = keep([...x.history, { ...now, at }]);
    changed = true;
  }
  return changed;
}

/**
 * The task's permission decisions with one more. Past KEEP_MARKS the oldest rule use goes first, so a rule used many
 * times does not push out the user's own answers; then the oldest answer.
 */
export function withPermission(list: readonly PermissionMark[] | null | undefined, mark: PermissionMark): PermissionMark[] {
  const out = [...(list ?? []), mark];
  while (out.length > KEEP_MARKS) {
    const rule = out.findIndex((p) => p.answer === GRANT_USED);
    out.splice(rule === -1 ? 0 : rule, 1);
  }
  return out;
}

/** How many times the task was worked on: once, plus each time it went back to work after it had ended (review comments, CI, a follow-up). */
export function taskRounds(x: Pick<Task, 'history'>): number {
  const h = x.history ?? [];
  let n = 1;
  for (let i = 1; i < h.length; i++) if (ENDED.has(h[i - 1].status) && ACTIVE.has(h[i].status)) n++;
  return n;
}

/** Times failed CI was sent to the Worker to fix. */
export const ciRetries = (x: Pick<Task, 'ciFixTotal' | 'ciFixAttempts'>) => x.ciFixTotal ?? x.ciFixAttempts ?? 0;

/** allow / task: allowed once or for the task; rule: let through by an allow-for-this-task rule; deny / note: denied, plainly or with words. */
export type PermKind = 'allow' | 'task' | 'rule' | 'deny' | 'note';

export function permKind(answer: string): PermKind {
  if (answer === ALLOW) return 'allow';
  if (answer === ALLOW_TASK) return 'task';
  if (answer === GRANT_USED) return 'rule';
  if (answer === DENY) return 'deny';
  return 'note';
}
