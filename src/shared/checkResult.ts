// What a check answers (T-0571): it found something, there is nothing, or it failed, with why. A check that failed
// is never read as "nothing": the update check was the first to keep them apart (T-0566), and the window now shows it.
// Anything that asks git, gh or GitHub and may not get an answer returns one of these.

/** Why a check failed, as far as it matters for what is shown: no connection, an HTTP refusal, a git command, else. */
export type FailCause = 'offline' | 'http' | 'git' | 'other';

export interface CheckFailed {
  kind: 'failed';
  /** Why, in plain English for a log, a tool's answer or a tooltip. */
  reason: string;
  cause: FailCause;
  /** The HTTP status (`http`). */
  status?: number;
}

export type Check<T> = { kind: 'found'; value: T } | { kind: 'none' } | CheckFailed;

export const found = <T>(value: T): Check<T> => ({ kind: 'found', value });
export const none: { kind: 'none' } = { kind: 'none' };

export function failed(reason: string, cause: FailCause = 'other', status?: number): CheckFailed {
  return { kind: 'failed', reason: reason.trim() || 'the check failed', cause, ...(status === undefined ? {} : { status }) };
}

/** A server answered with a refusal: "GitHub said 404". */
export const refused = (who: string, status: number, note = ''): CheckFailed => failed(`${who} said ${status}${note ? ` (${note})` : ''}`, 'http', status);

/** No answer at all: no connection, a timeout, a name that did not resolve. */
export const unreachable = (who: string): CheckFailed => failed(`${who} could not be reached`, 'offline');

/** A found value turned into another (or into none, when `fn` returns null); none and failed pass through. */
export function mapCheck<T, U>(c: Check<T>, fn: (value: T) => U | null): Check<U> {
  if (c.kind !== 'found') return c;
  const v = fn(c.value);
  return v === null ? none : found(v);
}

/** The found value, or `fallback` for none; a failed check throws nothing and gives `onFailed`. */
export function checkValue<T, U>(c: Check<T>, fallback: U, onFailed: (f: CheckFailed) => U): T | U {
  if (c.kind === 'found') return c.value;
  return c.kind === 'none' ? fallback : onFailed(c);
}

/** One line for a tool's answer or a report: what was found (as `say` words it), "none", or "could not be checked: why". */
export function checkText<T>(c: Check<T>, say: (value: T) => string, noneText = 'none'): string {
  if (c.kind === 'found') return say(c.value);
  return c.kind === 'none' ? noneText : `could not be checked: ${c.reason}`;
}

/**
 * When to look again after checks that failed in a row (minutes), so a short network drop does not stay on screen
 * until the next timed check: 5, 15, then 60 minutes; after that the usual timer.
 */
export function retryMinutes(failures: number): number | null {
  return [5, 15, 60][failures - 1] ?? null;
}
