// What a Worker is doing, in one word and one sentence: the Worker list's pill and second line, the sidebar's
// "Stopped with an error" and the chat's failure card read it from here. Built only from the app state.

import type { Say } from './askWhy';
import { decisionKind } from './decisionView';
import { redactCommand } from './diagnostics';
import { shownStalled } from './stall';
import { stepView, type StepView } from './steps';
import { QUEUED } from './taskStatus';
import type { Decision, Task, Worker } from './types';

/**
 * ask: waits for the user. asked: waits for the Dispatcher's answer. failed: stopped by an error.
 * stopped: the user or the Dispatcher pressed Stop. queued: its task waits for a slot, a limit or a merge.
 * stalled: its task is open but nothing runs it (shared/stall.ts). paused: its task is paused until resumed.
 */
export type WorkerState = 'ask' | 'run' | 'stalled' | 'failed' | 'asked' | 'queued' | 'paused' | 'pr' | 'done' | 'stopped' | 'idle' | 'archived';

type W = Pick<Worker, 'status' | 'statusText' | 'request' | 'stalledAt'>;
type T = Pick<Task, 'status' | 'stopped' | 'summary' | 'steps'>;

/**
 * Stopped by an error. A failed turn fails its task and leaves the Worker idle (only a lost session sets the status
 * `error`), so the last task says it too. It holds until the Worker is told to go on or gets another task.
 */
export function lastFailed(w: Pick<Worker, 'status'>, last: Pick<Task, 'status' | 'stopped'> | null | undefined): boolean {
  if (w.status === 'error') return true;
  return w.status === 'idle' && last?.status === 'failed' && !last.stopped;
}

export function workerState(w: Pick<Worker, 'status' | 'request' | 'stalledAt'>, last: Pick<Task, 'status' | 'stopped'> | null | undefined): WorkerState {
  if (w.status === 'archived') return 'archived';
  if (w.status === 'running' || w.status === 'starting') return 'run';
  if (w.status === 'waiting') return 'ask';
  // Its session idle on a paused task (T-0494, T-0563): held on purpose, so not stalled.
  if (w.status === 'idle' && last?.status === 'paused') return 'paused';
  if (shownStalled(w)) return 'stalled';
  if (lastFailed(w, last)) return 'failed';
  if (last?.status === 'waiting' && w.request) return 'asked';
  // Between two turns of its task, its session idle (a turn that waits, a compaction): still on it, with its steps.
  if (last?.status === 'running') return 'run';
  if (last && QUEUED.has(last.status)) return 'queued';
  if (last?.status === 'pr_open') return 'pr';
  if (last?.status === 'done') return 'done';
  if (last?.status === 'failed') return 'stopped';
  return 'idle';
}

/**
 * A Worker's status as the Dispatcher's list names it: `idle` between two turns of its running task reads `running`,
 * as the window draws it, and `stalled` once flagged, so an idle-looking Worker is not taken for a free one (T-0348).
 */
export function statusWord(w: Pick<Worker, 'status' | 'request' | 'stalledAt'>, cur: Pick<Task, 'status' | 'stopped'> | null | undefined): Worker['status'] | 'stalled' | 'paused' {
  if (w.status !== 'idle') return w.status;
  const s = workerState(w, cur);
  // Paused (T-0494): not free for another task until it is resumed.
  return s === 'run' ? 'running' : s === 'stalled' || s === 'paused' ? s : 'idle';
}

/**
 * How far a plan is, in the one wording every screen uses: "1/3 · Review" while it runs, "Stopped at 1/3 · Review"
 * where it failed, and "All 3 steps done" at the end. The count is the steps done, here and on every screen (T-0654).
 */
export function stepText(say: Say, v: StepView, failed = false): string {
  if (v.allDone) return say('side.stepsDone', { total: v.total });
  return failed ? say('wk.stoppedAt', { n: v.done, total: v.total, title: v.current }) : `${v.done}/${v.total} · ${v.current}`;
}

const PROTOCOL = /^(RESULT|PR|FILE|BLOCKED):/;

/**
 * A Worker's last words without the report protocol: "PR: https://… RESULT: Added the export" reads
 * "Added the export". Text that is no report is returned as it is, on one line.
 */
export function plainStatus(text: string | null | undefined): string {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!PROTOCOL.test(s)) return s;
  const said = s.match(/(?:^|\s)(?:RESULT|BLOCKED):\s*(.*?)(?=\s(?:RESULT|PR|FILE|BLOCKED):|$)/);
  if (said?.[1]) return said[1].trim();
  return s.replace(/(?:^|\s)(?:RESULT|PR|FILE|BLOCKED):\s*\S*/g, '').trim();
}

/**
 * A decision's name wherever it is one line of text: a command by its first line that is not a comment ("$ npm install
 * x"; more lines leave "…"), without what looks like a credential (redactCommand), since the line is kept; the rest by
 * the title. The user's answer, Away's and a deadline's are recorded in the chat under this name (T-0646).
 */
export function decisionName(d: Pick<Decision, 'source' | 'title' | 'code'>): string {
  if (decisionKind(d) !== 'command') return d.title;
  // Masked as a whole, then cut: a quoted value may go on over a line's end.
  const lines = redactCommand(String(d.code).slice(2, 4000)).split('\n').map((l) => l.trim()).filter(Boolean);
  const at = Math.max(0, lines.findIndex((l) => !l.startsWith('#')));
  return lines.length ? `$ ${lines[at]}${at < lines.length - 1 ? ' …' : ''}` : d.title;
}

/** What a pending decision asks, in one line: a plan's WHAT, a command by itself, another permission with its target, or the question. */
export function askLine(d: Pick<Decision, 'source' | 'title' | 'code' | 'summary'>): string {
  if (d.summary?.what) return d.summary.what;
  const target = decisionKind(d) === 'permission' ? String(d.code ?? '').replace(/\s+/g, ' ').trim() : '';
  return target ? `${d.title} ${target}` : decisionName(d);
}

export interface WorkerLine {
  /** The most useful sentence for the state; empty when there is nothing to say. */
  text: string;
  /** The plan to draw as pips before the text: while it runs, waits or stopped part-way. */
  steps: StepView | null;
}

/**
 * The second line of a Worker's row. `ask`: what it asks the user. `queue`: why its task waits (queueLine).
 * `about`: what to show when the state has no news (its repository and model).
 */
export function workerLine(say: Say, w: W, last: T | null | undefined, o: { ask?: string | null; queue?: string | null; about?: string }): WorkerLine {
  const state = workerState(w, last);
  const v = stepView(last);
  const now = plainStatus(w.statusText);
  switch (state) {
    case 'ask': return { text: o.ask || say('st.waitingMe'), steps: v };
    case 'run': {
      if (v && !v.allDone) return { text: stepText(say, v), steps: v };
      return { text: now || say('st.running'), steps: v };
    }
    // Stalled part-way: the step it sits on.
    case 'stalled': return { text: v && !v.allDone ? stepText(say, v) : now || o.about || '', steps: v };
    case 'failed': {
      const why = plainStatus(w.status === 'error' ? w.statusText || last?.summary : last?.summary);
      const at = v && !v.allDone ? stepText(say, v, true) : '';
      return { text: [at, why].filter(Boolean).join(' · ') || say('st.failed'), steps: v && !v.allDone ? v : null };
    }
    case 'asked': return { text: plainStatus(w.request?.text) || say('st.awaitDispatcher'), steps: v };
    case 'queued': return { text: o.queue || now, steps: null };
    case 'pr': case 'done': case 'stopped': return { text: plainStatus(last?.summary) || o.about || '', steps: null };
    default: return { text: o.about ?? '', steps: null };
  }
}

/**
 * How many Workers are in each state the list's heading counts. Archived and idle ones are left out. The ones waiting
 * for the Dispatcher are counted on their own (T-0352): they hold their slot, so they are not queued.
 */
export function stateCounts(states: WorkerState[]) {
  const n = (...of: WorkerState[]) => states.filter((s) => of.includes(s)).length;
  return { ask: n('ask'), run: n('run'), asked: n('asked'), failed: n('failed'), stalled: n('stalled'), queued: n('queued'), done: n('pr', 'done') };
}
