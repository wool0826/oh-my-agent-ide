import { hourMinute } from './clockText';
import { isQueued } from './queue';
import type { Task } from './types';

/**
 * schedule_task (T-0484): a one-off start at a local date and time. The task waits held (T-0400) until then; at that
 * time it is released as the user's go would release it, and queues as usual. Unlike automations it runs once.
 */

/** How far ahead a start may be: further is most likely a typo in the year. */
export const SCHEDULE_MAX_DAYS = 366;
/** The longest the main process waits between two looks at the scheduled tasks (a sleep or a clock change). */
export const SCHEDULE_TICK_MAX = 60_000;
/** A start this close behind now is taken as "now" (the call took a moment), not refused as in the past. */
const PAST_SLACK = 2 * 60_000;

const LOCAL = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;
const TIME = /^(\d{1,2}):(\d{2})$/;
const ZONED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i;

/** A local date and time from its parts, or null when one is out of range (13th month, Feb 30, 25:00). */
function localAt(y: number, mo: number, d: number, h: number, mi: number, s: number): number | null {
  const at = new Date(y, mo - 1, d, h, mi, s);
  const same = at.getFullYear() === y && at.getMonth() === mo - 1 && at.getDate() === d && at.getHours() === h && at.getMinutes() === mi;
  return same ? at.getTime() : null;
}

/**
 * When `input` says to start, read in this computer's time zone: "2026-12-20 09:00", "2026-12-20T09:00",
 * "2026-12-20" (00:00), "09:00" (the next 09:00: today, or tomorrow once past), or an ISO time with its offset.
 * An error says why it is not one: unreadable, in the past, or more than a year ahead.
 */
export function parseStartAt(input: string, now: number): { at: string } | { error: string } {
  const s = input.trim();
  let ms: number | null = null;
  const tm = TIME.exec(s);
  const lm = LOCAL.exec(s);
  if (tm) {
    const d = new Date(now);
    ms = localAt(d.getFullYear(), d.getMonth() + 1, d.getDate(), +tm[1]!, +tm[2]!, 0);
    if (ms !== null && ms < now - PAST_SLACK) {
      const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
      ms = localAt(next.getFullYear(), next.getMonth() + 1, next.getDate(), +tm[1]!, +tm[2]!, 0);
    }
  } else if (lm) {
    ms = localAt(+lm[1]!, +lm[2]!, +lm[3]!, +(lm[4] ?? 0), +(lm[5] ?? 0), +(lm[6] ?? 0));
  } else if (ZONED.test(s)) {
    const p = Date.parse(s);
    ms = Number.isFinite(p) ? p : null;
  }
  if (ms === null) return { error: `"${input}" is not a date and time. Pass local time as "YYYY-MM-DD HH:MM" or "HH:MM".` };
  if (ms < now - PAST_SLACK) return { error: `${input} is in the past. Pass a time from now on.` };
  if (ms > now + SCHEDULE_MAX_DAYS * 86_400_000) return { error: `${input} is more than a year ahead.` };
  return { at: new Date(Math.max(ms, now)).toISOString() };
}

type Sched = Pick<Task, 'id' | 'status'> & Partial<Pick<Task, 'held' | 'startAt'>>;

/** Waiting held for its start time. */
export function isScheduled(t: Sched): boolean {
  return isQueued(t) && !!t.held && !!t.startAt;
}

/** The scheduled tasks whose time has come, the earliest first. */
export function dueToStart<T extends Sched>(tasks: readonly T[], now: number): T[] {
  return tasks.filter((t) => isScheduled(t) && Date.parse(t.startAt!) <= now).sort((a, b) => Date.parse(a.startAt!) - Date.parse(b.startAt!));
}

/** Milliseconds until the main process looks again: at the next start, at most SCHEDULE_TICK_MAX; null with none. */
export function nextScheduleIn(tasks: readonly Sched[], now: number): number | null {
  const next = tasks.filter(isScheduled).map((t) => Date.parse(t.startAt!)).filter(Number.isFinite);
  if (!next.length) return null;
  return Math.max(0, Math.min(Math.min(...next) - now, SCHEDULE_TICK_MAX));
}

/** "2026-12-20 09:00" in this computer's time zone, for the Dispatcher (it reads the user's local time). */
export function localStamp(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${hourMinute(d)}`;
}

/** Why schedule_task may not set or clear a start now (the hold rules of start_task, shared/queue.ts), or null. */
export function scheduleRefusal(heldRefusal: string | null): string | null {
  if (!heldRefusal) return null;
  const why = heldRefusal.includes('user_said is not in') ? 'user_said is not in any message of the user; quote their words exactly' : 'this turn was not started by the user';
  return `Not scheduled: a start time is set or changed only on the user's word, and ${why}. If the user already told you when to start it, call schedule_task again with their exact words in user_said; otherwise ask them.`;
}
