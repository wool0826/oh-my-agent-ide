// "Sleep when done": the user arms it once, and the computer sleeps after a short countdown once no work is left.
// The arm lives in memory only (off on every start) and disarms itself on sleep or cancel. Main wires it to the
// store, the Dispatcher and the OS call (src/main/sleep.ts).
import type { Say } from './askWhy';
import { WORKING } from './awake';
import type { PrChecks, TaskStatus } from './types';

/** Seconds between the last work ending and the sleep, with the countdown shown and cancelable. */
export const SLEEP_SECONDS = 60;

/**
 * Task states that are still going: in a turn, waiting for an answer, in the queue (a slot or a usage limit) or behind
 * another PR. A queued task that is held or scheduled is not (T-0606): it may wait for days, and nothing runs for it.
 */
const OPEN_TASK = new Set<TaskStatus>(['running', 'waiting', 'queued', 'blocked']);

export interface SleepInput {
  tasks: { id: string; status: TaskStatus; held?: boolean; prState?: 'OPEN' | 'MERGED' | 'CLOSED' | null; prChecks?: PrChecks | null; waitingOn?: 'dispatcher' | null }[];
  workers: { id: string; status: string }[];
  decisions: { id: string; status: string }[];
  mergeQueue: { taskId: string }[];
  dispatcherBusy: boolean;
  /** Worker news waits for a Dispatcher turn of its own (a report not yet handled, or held by a usage limit). */
  dispatcherDue?: boolean;
  /** Commands still going: the user's "!" lines and the after-merge scripts (T-0606). */
  commands: number;
}

/**
 * What still holds the sleep, as a short reason for the log, or null when nothing does. Failed, stopped, cancelled
 * and done tasks never hold it. An open PR holds it while its checks run or are not known yet, or while it waits on
 * the Dispatcher; one that only waits for a person's review or merge does not, or it would hold the sleep forever.
 */
export function busyReason(s: SleepInput): string | null {
  if (s.dispatcherBusy) return 'Dispatcher in a turn';
  if (s.dispatcherDue) return 'news waiting for a Dispatcher turn';
  const d = s.decisions.find((x) => x.status === 'pending');
  if (d) return `decision ${d.id} pending`;
  for (const t of s.tasks) {
    if (t.status === 'queued' && t.held) continue;
    if (OPEN_TASK.has(t.status)) return `${t.id} ${t.status}`;
    if (t.status !== 'pr_open' || t.prState === 'MERGED' || t.prState === 'CLOSED') continue;
    if (t.waitingOn === 'dispatcher') return `${t.id} waits on the Dispatcher`;
    if (!t.prChecks || t.prChecks.ci === 'pending') return `${t.id} CI pending`;
  }
  const q = s.mergeQueue[0];
  if (q) return `${q.taskId} in the merge queue`;
  const w = s.workers.find((x) => WORKING.has(x.status));
  if (w) return `${w.id} ${w.status}`;
  if (s.commands > 0) return 'command running';
  return null;
}

/** How long the sleep command may run (ms) before it is stopped. */
export const SLEEP_COMMAND_MS = 30_000;

/**
 * What the sleep command's end says. The computer asleep stops the clock the timeout counts on, so on waking the
 * command is often stopped for running too long: an end well past the timeout is the sleep that worked (T-0542).
 */
export function sleepOutcome(failed: boolean, killed: boolean, elapsedMs: number): 'returned' | 'woke' | 'failed' {
  if (!failed) return 'returned';
  return killed && elapsedMs > SLEEP_COMMAND_MS * 2 ? 'woke' : 'failed';
}

export interface SleepView {
  armed: boolean;
  /** When the countdown ends (ms since the epoch), or null while work holds it or it is not armed. */
  until: number | null;
}

export interface SleepDeps {
  /** Puts the computer to sleep. */
  sleep(): void;
  /** Lets go of what keeps the computer awake (shared/awake.ts); called just before `sleep`. */
  release(): void;
  log(msg: string): void;
  /** The countdown began. */
  notify?(): void;
  seconds?: number;
}

/**
 * The arm and its countdown. `sync` is called whenever the work changes and once a second during a countdown;
 * it returns true when the view changed. New work stops a countdown but keeps the arm, and a fresh countdown
 * starts once that work is done.
 */
export function sleepArm(deps: SleepDeps) {
  const span = (deps.seconds ?? SLEEP_SECONDS) * 1000;
  let armed = false;
  let until: number | null = null;
  const sync = (s: SleepInput, now: number): boolean => {
    if (!armed) return false;
    const why = busyReason(s);
    if (why) {
      if (until === null) return false;
      until = null;
      deps.log(`countdown stopped: ${why}`);
      return true;
    }
    if (until === null) {
      until = now + span;
      deps.log(`countdown started (${span / 1000} s), no work left`);
      deps.notify?.();
      return true;
    }
    if (now < until) return false;
    armed = false;
    until = null;
    deps.log('sleeping: all work finished');
    deps.release();
    deps.sleep();
    return true;
  };
  return {
    arm(by: string, s: SleepInput, now: number): boolean {
      if (armed) return false;
      armed = true;
      deps.log(`armed by ${by}${busyReason(s) ? `, waiting for: ${busyReason(s)}` : ''}`);
      sync(s, now);
      return true;
    },
    disarm(by: string): boolean {
      if (!armed) return false;
      armed = false;
      until = null;
      deps.log(`disarmed by ${by}`);
      return true;
    },
    sync,
    view(): SleepView { return { armed, until }; },
  };
}

/** How long the message before the sleep may take to reach the phone; the computer sleeps after it either way. */
export const SLEEP_TELL_MS = 8_000;

/** Tasks named in the message before the sleep, at most; the rest are counted. */
const NOTE_TASKS = 5;

type Finished = { id: string; title: string };

/**
 * Tasks that finished at or after `since` (ms), the arm: done or with a PR open as finished work (also one that
 * finished before and again after it, a follow-up or a CI fix), and failed ones apart, by when they failed (a failure
 * sets no `finishedAt`). A task the user or the Dispatcher stopped is left out. Oldest first.
 */
export function finishedSince(tasks: { id: string; title: string; status: TaskStatus; finishedAt: string | null; updatedAt: string; stopped?: boolean }[], since: number): { done: Finished[]; failed: Finished[] } {
  const when = (t: (typeof tasks)[number]) => {
    const at = t.status === 'failed' ? t.updatedAt : t.status === 'done' || t.status === 'pr_open' ? t.finishedAt : null;
    return at ? Date.parse(at) : NaN;
  };
  const after = tasks
    .filter((t) => !(t.status === 'failed' && t.stopped) && when(t) >= since)
    .sort((a, b) => when(a) - when(b));
  const pick = (ok: (s: TaskStatus) => boolean) => after.filter((t) => ok(t.status)).map(({ id, title }) => ({ id, title }));
  return { done: pick((s) => s === 'done' || s === 'pr_open'), failed: pick((s) => s === 'failed') };
}

const shortTitle = (s: string) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > 60 ? `${one.slice(0, 59).trimEnd()}…` : one;
};

function taskList(xs: Finished[]): string {
  const named = xs.slice(0, NOTE_TASKS).map((x) => `${x.id} ${shortTitle(x.title)}`.trim()).join(', ');
  return xs.length > NOTE_TASKS ? `${named} +${xs.length - NOTE_TASKS}` : named;
}

/** The message right before the sleep, for the chat and the phone: the time, that it sleeps, then what finished, a line each. */
export function sleepNote(say: Say, time: string, f: { done: Finished[]; failed: Finished[] }): string[] {
  const lines = [say('sleep.slept', { time })];
  if (f.done.length) lines.push(say('sleep.finished', { list: taskList(f.done) }));
  if (f.failed.length) lines.push(say('sleep.failed', { list: taskList(f.failed) }));
  return lines;
}

/**
 * Tells (the phone), then sleeps: the sleep waits for `tell` at most `ms`, and comes even when `tell` fails or
 * never settles.
 */
export async function tellThenSleep(tell: () => Promise<unknown>, sleep: () => void, ms = SLEEP_TELL_MS): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([tell(), new Promise((r) => { timer = setTimeout(r, ms); })]);
  } catch { /* the sleep comes anyway */ } finally {
    clearTimeout(timer);
  }
  sleep();
}

/** What is left of a countdown as "m:ss", never below 0:00. */
export function countdownText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The OS command that puts the computer to sleep (not hibernate) on each platform. */
export function sleepCommand(platform: string): { file: string; args: string[] } | null {
  // rundll32 powrprof.dll,SetSuspendState passes junk arguments and hibernates when hibernation is on, so the
  // API is called directly with bHibernate = false: sleep on any computer, without turning hibernation off.
  if (platform === 'win32') {
    const ps = "Add-Type -Namespace OMA -Name Power -MemberDefinition '[DllImport(\"powrprof.dll\")] public static extern bool SetSuspendState(bool h, bool f, bool d);'; [void][OMA.Power]::SetSuspendState($false, $false, $false)";
    return { file: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-Command', ps] };
  }
  if (platform === 'darwin') return { file: 'pmset', args: ['sleepnow'] };
  if (platform === 'linux') return { file: 'systemctl', args: ['suspend'] };
  return null;
}
