// A Worker session ended from outside (the app or the computer going down, a kill) told from an error of its task's
// own, and what becomes of its Worker and task then and at the next start (T-0496).

/**
 * Exit codes of a process ended from outside: STATUS_CONTROL_C_EXIT (0xC000013A, also read as -1073741510), which
 * Windows gives console processes when their console, the session or the computer closes; DBG_TERMINATE_PROCESS
 * (0x40010004); and 128 + SIGHUP, SIGINT, SIGKILL, SIGTERM.
 */
const CODES = ['3221225786', '-1073741510', '1073807364', '129', '130', '137', '143'];
const EXIT_RE = new RegExp(`exited with code (?:${CODES.join('|')})(?!\\d)`);
const SIGNAL_RE = /\b(?:terminated|killed) by signal\b|\bsignal:? ?SIG(?:HUP|INT|KILL|TERM|BREAK)\b/;

/** Whether a session error says its process was ended from outside, not that its work failed. */
export function endedFromOutside(text: string | null | undefined): boolean {
  return !!text && (EXIT_RE.test(text) || SIGNAL_RE.test(text));
}

/** Whether a process's own exit code says so: none at all (a signal), or one of those codes. */
export const outsideExit = (code: number | null) => code === null || CODES.includes(String(code));

/** With the app still up, a session ended from outside is resumed this long after: an app going down is gone by then. */
export const CRASH_SETTLE_MS = 20_000;

/**
 * What becomes of a Worker whose session ended, when it ends and at the next start:
 * - 'error': an error of its own; its task fails, as before;
 * - 'idle': ended from outside with no task under way; nothing was lost, the Worker keeps its session id;
 * - 'resume': ended from outside mid-task; the session is resumed and told to go on where it stopped;
 * - 'interrupt': ended from outside again before a turn of the resumed session ended; the task stops as interrupted,
 *   and a message to its Worker continues it.
 * `crashes`: how many times in a row the task was resumed so (reset when a turn ends without an error).
 */
export type Leftover = 'error' | 'idle' | 'resume' | 'interrupt';

export function leftover(text: string | null | undefined, inProgress: boolean, crashes: number): Leftover {
  if (!endedFromOutside(text)) return 'error';
  if (!inProgress) return 'idle';
  return crashes >= 1 ? 'interrupt' : 'resume';
}

export interface Recovered {
  /** "W-1 T-1": Workers told to go on with their task. */
  resumed: string[];
  /** Workers in error from a session ended from outside, with no task under way: idle again. */
  idle: string[];
  /** "W-1 T-1": tasks stopped as interrupted. */
  interrupted: string[];
}

/** One line for the Dispatcher with what came back after sessions ended from outside; null when nothing did. */
export function recoveredNote(r: Recovered, restart: boolean): string | null {
  const parts: string[] = [];
  const pair = (s: string) => s.split(' ');
  if (r.resumed.length) parts.push(`${r.resumed.map((s) => { const [w, x] = pair(s); return `${w} continues ${x}`; }).join(', ')}`);
  if (r.idle.length) parts.push(`${r.idle.join(', ')} ${r.idle.length > 1 ? 'are' : 'is'} idle again (no task was under way)`);
  if (r.interrupted.length) parts.push(`${r.interrupted.map((s) => { const [w, x] = pair(s); return `${x} is interrupted (a message to ${w} continues it)`; }).join(', ')}`);
  if (!parts.length) return null;
  return `${restart ? 'After the app restart' : 'Worker sessions ended from outside'}: ${parts.join('; ')}. Work already committed is kept; each Worker checks what is done before going on.`;
}
