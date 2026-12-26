// The task board (14A, the fifth view): every task of the moment in five columns, from waiting on the user to done
// today. What goes in which column, in what order, and how the arrow keys move between cards. The renderer draws
// it (ui/board.ts); the queue's order is the one the sidebar shows (shared/slots.ts queueOrder, shared/queue.ts byQueue).

import { isQueued } from './queue';
import { queueOrder } from './slots';
import { DELIVERED } from './taskStatus';
import type { Task } from './types';

export type BoardCol = 'ask' | 'wait' | 'run' | 'pr' | 'done';
export const BOARD_COLS: readonly BoardCol[] = ['ask', 'wait', 'run', 'pr', 'done'];

/**
 * The waiting column, top to bottom: the tasks waiting for a slot in the queue's line (pinned first, then as the
 * user put them, then the longest waiting), then the ones something else holds (a merge, a usage limit) as listed.
 */
export function boardWaiting<T extends Task>(tasks: T[]): T[] {
  const line = queueOrder(tasks, 'slot');
  const inLine = new Set(line.map((x) => x.id));
  return [...line, ...tasks.filter((x) => isQueued(x) && !inLine.has(x.id))];
}

/**
 * The Running column leaves out a Worker whose decision waits for the user: its card is in "Needs your decision", so each
 * task is in one column and the counts add up (T-0352).
 */
export function boardWorking<W extends { id: string }>(workers: W[], decisions: { status: string; workerId?: string | null }[]): W[] {
  const asking = new Set(decisions.filter((d) => d.status === 'pending' && d.workerId).map((d) => d.workerId));
  return workers.filter((w) => !asking.has(w.id));
}

/** Only the tasks in the waiting line can be dragged or moved: a held one has no place to change. */
export function inLine(tasks: Task[], id: string): boolean {
  return queueOrder(tasks, 'slot').some((x) => x.id === id);
}

const sameDay = (iso: string | null, now: Date) => !!iso && new Date(iso).toDateString() === now.toDateString();

/**
 * The done column: tasks that ended today, done or failed, the latest first. One whose PR is in review is in the PR
 * column instead (`inPr`), so no task shows twice.
 */
export function boardDone<T extends Pick<Task, 'id' | 'status' | 'finishedAt' | 'updatedAt'>>(tasks: T[], inPr: ReadonlySet<string>, now = new Date()): T[] {
  return tasks
    .filter((x) => (DELIVERED.has(x.status) || x.status === 'failed') && !inPr.has(x.id) && sameDay(endedAt(x), now))
    .sort((a, b) => (endedAt(b) ?? '').localeCompare(endedAt(a) ?? ''));
}

/** When a task ended: its finish, or for a failed one that never finished, its last change. */
export function endedAt(x: Pick<Task, 'status' | 'finishedAt' | 'updatedAt'>): string | null {
  return x.finishedAt ?? (x.status === 'failed' ? x.updatedAt || null : null);
}

/** A card on the board: its column (index in BOARD_COLS) and its row. */
export interface BoardAt { col: number; row: number }

/**
 * Where an arrow key (or Home/End) takes the focus from the card `at`, given how many cards each column has; null
 * when it stays. Left and right skip empty columns and keep the row as far as the next column reaches.
 */
export function boardStep(counts: readonly number[], at: BoardAt, key: string): BoardAt | null {
  const n = counts[at.col] ?? 0;
  if (key === 'ArrowUp') return at.row > 0 ? { col: at.col, row: at.row - 1 } : null;
  if (key === 'ArrowDown') return at.row < n - 1 ? { col: at.col, row: at.row + 1 } : null;
  if (key === 'Home') return at.row > 0 ? { col: at.col, row: 0 } : null;
  if (key === 'End') return at.row < n - 1 ? { col: at.col, row: n - 1 } : null;
  const dir = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
  if (!dir) return null;
  for (let c = at.col + dir; c >= 0 && c < counts.length; c += dir) {
    if (counts[c] > 0) return { col: c, row: Math.min(at.row, counts[c] - 1) };
  }
  return null;
}

/**
 * The column a narrow window shows (one at a time): the one picked, else the first with cards, else the first.
 */
export function boardShown(counts: readonly number[], picked: BoardCol | null): BoardCol {
  if (picked && BOARD_COLS.includes(picked)) return picked;
  const i = counts.findIndex((n) => n > 0);
  return BOARD_COLS[i < 0 ? 0 : i];
}
