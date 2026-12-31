// A merge whose checks could not finish (T-0674): a command over its time limit or ended from outside, a run cut off
// because the app closed, or GitHub's checks over the queue's wait. Such a run says nothing about the branch, so the
// merge is tried once more by itself; when the second try does not finish either, a card asks the user
// (shared/mergeHold.ts). The count is on the saved entry, so a restart does not start it over. A check that finished and
// failed is not of this kind: it goes to its Worker as before. The rules only; main/prmonitor.ts carries them out, and
// main/fullRun.ts for the full run after the last build-only merge (T-0675).

import type { MergeQueueEntry, MergeQueueLeft, UnfinishedCheck } from './types';
import { E2E_COMMAND, askAgain, outputTail, type QueueStep } from './mergeQueue';
import type { CheckedBy } from './prMerge';

/** How often a merge's checks may fail to finish before the user is asked: the first run and one more. */
export const CHECK_TRIES = 2;

/** A test file's name, with its folders, as runners print it. */
const TEST_FILE = /[\w@./\\-]*[\w-]\.(?:test|spec|e2e)\.[cm]?[jt]sx?\b/;
/** Words a runner has on the line of a file that does not end. */
const HANGS = /\b(?:still running|did(?: not|n't) (?:end|finish|exit)|has not (?:ended|finished)|timed out|hung|hangs|RUNS)\b/i;

/** The test file the output says did not end, by the last line that says so; undefined when it names none. */
export function stuckFile(out: string): string | undefined {
  const line = outputTail(out, 200).split('\n').reverse().find((l) => HANGS.test(l) && TEST_FILE.test(l));
  return line?.match(TEST_FILE)?.[0];
}

/** What is known of a command that did not end by itself: over its limit, or ended with no exit code. */
export function unfinishedRun(cmd: string, r: { timedOut: boolean; out: string }, ms: number): UnfinishedCheck {
  const file = stuckFile(r.out);
  return { by: r.timedOut ? 'limit' : 'ended', cmd, minutes: Math.round(ms / 60_000), ...(file ? { file } : {}), out: outputTail(r.out, 20) };
}

/** The reasons a run of this app's own checks gives when it said nothing of the branch. */
const NOT_RUN = new Set<MergeQueueLeft>(['testsError', 'buildError', 'e2eError']);
/** What a try is counted on: a merge queue entry, or a repository's full run (shared/fullRun.ts). */
interface Tried { phase: string; since: string; unfinished?: number }
const RUN_PHASES: ReadonlySet<string> = new Set<MergeQueueEntry['phase']>(['testing', 'building', 'visual']);

/** A run of this app's own checks began before this start of the app: the app closed during it. */
export const cutOff = (e: Pick<Tried, 'phase' | 'since'>, startedMs: number) => RUN_PHASES.has(e.phase) && Date.parse(e.since) < startedMs;

/**
 * What did not finish, when the entry's next step says so; null for every other step. A PR that is merged, closed or
 * leaves for a reason of its own (a conflict, a real failure) is not tried again, whatever was cut off before.
 */
export function unfinishedIn(step: QueueStep, entry: MergeQueueEntry, tested: { state: string; unfinished?: UnfinishedCheck } | null, startedMs: number): UnfinishedCheck | null {
  if (step.do === 'done' || step.do === 'gone') return null;
  if (step.do === 'leave') return step.why === 'timeout' ? { by: 'ci' } : NOT_RUN.has(step.why) ? tested?.unfinished ?? null : null;
  return cutOff(entry, startedMs) ? { by: 'restart' } : null;
}

/** The entry after a try that did not finish: back to waiting at its place in line, the try counted. */
export function triedAgain<T extends Tried>(entry: T, now: string): T {
  return { ...entry, phase: 'waiting', since: now, unfinished: (entry.unfinished ?? 0) + 1 };
}

/** The tries are used up: the entry leaves, and the user is asked. */
export const triesOver = (e: Pick<Tried, 'unfinished'>) => (e.unfinished ?? 0) >= CHECK_TRIES;

/** An entry that left because its checks did not finish, each time they were tried. */
export const leftUnfinished = (e: Pick<MergeQueueEntry, 'left' | 'unfinished'>) => !!e.left && triesOver(e);

/** Why the entry leaves then: the step's own reason, or for a run cut off, the check it was in. */
export function unfinishedWhy(step: QueueStep, phase: MergeQueueEntry['phase']): MergeQueueLeft {
  if (step.do === 'leave') return step.why;
  return phase === 'visual' ? 'visualError' : phase === 'building' ? 'buildError' : 'testsError';
}

/** What did not finish, in words for the Dispatcher and the Worker. */
export function unfinishedText(u: UnfinishedCheck): string {
  switch (u.by) {
    case 'limit': return `${u.cmd} did not finish in ${u.minutes} minutes`;
    case 'ended': return `${u.cmd} was ended before it finished`;
    case 'restart': return 'the app closed while the checks ran';
    case 'ci': return 'the checks on GitHub did not finish in time';
  }
}

/** Why the entry left, for the Dispatcher, when it was its checks not finishing; undefined for any other reason. */
export const unfinishedNote = (e: Pick<MergeQueueEntry, 'left' | 'unfinished'>): string | undefined =>
  leftUnfinished(e) ? `its checks did not finish, ${CHECK_TRIES} times, and a card asks the user whether to try again or hand it to its Worker; it stays held until they answer` : undefined;

/** Whether the merge can go on without what did not finish: the e2e files of a PR, on the user's word (T-0570). */
export const canSkip = (u: UnfinishedCheck | undefined, local: boolean) => !local && u?.cmd === E2E_COMMAND;

/** What the Worker is sent when the user hands it a merge whose checks did not finish. */
export function unfinishedBody(u: UnfinishedCheck, a: { base: string; local: boolean; by?: CheckedBy }): string {
  return [
    `[Merge queue] The checks on your branch with ${a.base} taken in did not finish, ${CHECK_TRIES} times, so it was not merged: ${unfinishedText(u)}.${u.file ? ` The file that did not end: ${u.file}.` : ''} The user hands it to you.`,
    ...(u.out?.trim() ? ['Last lines of the output:', '```', u.out, '```'] : []),
    'Find what keeps the checks from ending. Do not raise a time limit to get past it.',
    askAgain(a),
  ].join('\n');
}
