// Where a task of a request stands, as a row of its card says it (T-0695): the line's state (shared/taskLine.ts) told in more
// detail, with a merge that stopped and what its Worker mends. How a row looks: ui/handouts.ts.

import type { ChatEv, EvKind } from './chatEvents';
import { mendable } from './chatRecords';
import { lineState } from './taskLine';
import { taskPhase, type PhaseTask } from './taskPhase';
import { isMerged } from './taskStatus';
import { HANDOVER_MS } from './requestCards';
import type { MergeQueueEntry, Task } from './types';

/**
 * after: it starts once another task is merged. mending: its Worker fixes a conflict, a check or a review. stuck: its
 * merge stopped and nobody is on it. review, toMerge: its work is in an open PR, or on a local branch still to merge.
 */
export type RowState = 'ask' | 'asked' | 'paused' | 'queued' | 'after' | 'run' | 'mending' | 'stuck' | 'review' | 'toMerge' | 'failed' | 'finished' | 'undeployed' | 'closed' | 'stopped' | 'cancelled';

export interface RowFacts {
  /** A decision of the task waits for the user. */
  asking: boolean;
  notDeployed: boolean;
  /** Its entry in the merge queue. */
  entry?: Pick<MergeQueueEntry, 'left'> | null;
  /** Its Worker was handed something to mend. */
  mending: boolean;
  /** The task it waits for. */
  before?: Pick<Task, 'prState' | 'mergeCommit'> | null;
  now: number;
}

/** Its merge stopped, and it is not about to be handed to its Worker. */
function stopped(entry: RowFacts['entry'], now: number): boolean {
  const left = entry?.left;
  return !!left && left.why !== 'worker' && !(mendable(left.why) && now - Date.parse(left.at) < HANDOVER_MS);
}

export function rowState(x: PhaseTask & Partial<Pick<Task, 'toMerge'>>, f: RowFacts): RowState {
  const line = lineState(x, f.asking, f.notDeployed);
  const phase = taskPhase(x, f.asking);
  switch (line) {
    case 'needsYou': return 'ask';
    case 'waiting': return phase === 'paused' ? 'paused' : f.before && !isMerged(f.before) ? 'after' : 'queued';
    case 'stopped': return phase === 'done' ? 'closed' : x.status === 'cancelled' ? 'cancelled' : 'stopped';
    case 'running':
      if (phase === 'asked') return 'asked';
      if (phase === 'run') return f.mending ? 'mending' : 'run';
      return stopped(f.entry, f.now) ? 'stuck' : phase === 'review' ? 'review' : 'toMerge';
    default: return line;
  }
}

const DONE: ReadonlySet<RowState> = new Set<RowState>(['finished', 'undeployed']);
const DROPPED: ReadonlySet<RowState> = new Set<RowState>(['closed', 'stopped', 'cancelled']);

/** Nothing left to follow: the card folds. */
export const allSettled = (all: readonly RowState[]): boolean => all.length > 0 && all.every((s) => DONE.has(s) || DROPPED.has(s));

/** Something went wrong and waits for the user. */
export const inTrouble = (s: RowState): boolean => s === 'failed' || s === 'stuck';

/** What the card's bar shows of a task; null for one that was dropped. */
export function barPart(s: RowState): 'done' | 'bad' | 'ask' | 'run' | 'wait' | null {
  if (DROPPED.has(s)) return null;
  if (DONE.has(s)) return 'done';
  if (inTrouble(s)) return 'bad';
  if (s === 'ask') return 'ask';
  return s === 'paused' || s === 'queued' || s === 'after' ? 'wait' : 'run';
}

/** Whether what gets better is said in the row: not of work that failed, was dropped, or asks something. */
export const saysBetter = (s: RowState): boolean => !DROPPED.has(s) && !inTrouble(s) && s !== 'ask' && s !== 'mending';

const NOTE_OF: Partial<Record<EvKind, (s: RowState) => boolean>> = {
  kept: (s) => DROPPED.has(s),
  overBudget: (s) => barPart(s) !== 'done' && !DROPPED.has(s),
  planMissing: (s) => barPart(s) !== 'done' && !DROPPED.has(s),
  startFailed: (s) => s === 'queued' || s === 'after' || s === 'failed',
  depClosed: (s) => DROPPED.has(s) || s === 'queued' || s === 'after',
};

/** Whether the last thing said of a task still goes for where it stands. */
export const noteHolds = (e: ChatEv | undefined, s: RowState): boolean => !!e && !!NOTE_OF[e.k]?.(s);
