// Hand-outs in the chat: the "Created W-04" and "Gave … to W-04" lines, which the card of their request takes in
// (T-0043 C1; shared/requestCards.ts since T-0695), and where a handed-out task stands. Main tags those lines (ChatItem.sub 'handout', the task id in
// ref); lines saved before the tag stay single lines.

import { taskPhase, type PhaseTask } from './taskPhase';

export interface HandoutItem { id: string; kind: string; sub?: string; ref?: string }

/** Where a handed-out task stands, in a word. */
export type HandoutState = 'ask' | 'run' | 'asked' | 'failed' | 'paused' | 'queued' | 'done' | 'stopped';

export const isHandout = (c: HandoutItem | null | undefined): boolean => c?.kind === 'event' && c.sub === 'handout';

/**
 * The user's word in the chat: a message, or an answer to a decision (one the app gave for them, away or at its deadline,
 * too). What comes after it is about that.
 */
export const byUser = (c: { kind: string }): boolean => c.kind === 'user' || c.kind === 'decision';

/**
 * The hand-out lines of each turn, by the id of the first line. A turn runs from one word of the user to the next, a
 * message or an answer to a decision (T-0688), so replies and results between the lines do not split it.
 */
export function handoutRuns<T extends HandoutItem>(items: T[]): Map<string, T[]> {
  const runs = new Map<string, T[]>();
  let cur: T[] | null = null;
  for (const c of items) {
    if (byUser(c)) { cur = null; continue; }
    if (!isHandout(c)) continue;
    if (cur) cur.push(c);
    else { cur = [c]; runs.set(c.id, cur); }
  }
  return runs;
}

/**
 * The tasks made from each answered decision, by its line: the Worker's own task for a Worker's question, else what was
 * handed out after it, until the user's next word to the Dispatcher. A line saved before `said` names its Worker in front.
 */
export function madeFrom(items: readonly (HandoutItem & { text: string; said?: { worker?: string; task?: string } })[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let cur: string | null = null;
  for (const c of items) {
    if (c.kind === 'user') cur = null;
    else if (c.kind === 'decision') {
      if (!(c.said ? c.said.worker : /^W-\d+: /.test(c.text))) cur = c.id;
      else if (c.said?.task) out.set(c.id, [c.said.task]);
    } else if (cur && c.ref && isHandout(c)) out.set(cur, [...new Set([...(out.get(cur) ?? []), c.ref])]);
  }
  return out;
}

/** The tasks a run handed out, in order, each once ("Created" lines name no task). */
export function runTasks(run: HandoutItem[]): string[] {
  return [...new Set(run.map((c) => c.ref).filter((r): r is string => !!r))];
}

/**
 * By the task's phase (shared/taskPhase.ts). `asking`: a decision of the task waits for the user. A task the user
 * stopped is not a failure; one waiting for the Dispatcher's answer says so, as in the sidebar (T-0654).
 */
export function handoutState(x: PhaseTask, asking: boolean): HandoutState {
  switch (taskPhase(x, asking)) {
    case 'failed': return 'failed';
    case 'stopped': return 'stopped';
    case 'ask': return 'ask';
    case 'asked': return 'asked';
    case 'paused': return 'paused';
    case 'queued': return 'queued';
    case 'review': case 'merged': case 'done': return 'done';
    default: return 'run';
  }
}
