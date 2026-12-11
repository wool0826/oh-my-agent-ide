// A Worker's record of its open task, kept apart from the conversation (T-0337). It is written whenever the plan
// changes and before any compaction, and given back to the Worker after a compaction or a restart, so the task, its
// steps, branch and PR survive a summary that dropped them. Kept here so it can be tested.

import type { Task, TaskStep, Worker } from './types';

/** How much of the task message the record keeps; the rest of a long one is cut with a note. */
export const CARRY_PROMPT_MAX = 6_000;

export interface TaskCarry {
  workerId: string;
  taskId: string;
  title: string;
  kind: Task['kind'];
  repo: string | null;
  status: Task['status'];
  /** The task message as the Worker got it, cut at CARRY_PROMPT_MAX. */
  prompt: string;
  steps: TaskStep[];
  branch: string | null;
  cwd: string;
  prUrl: string | null;
  /** What the Worker asked the Dispatcher and has no answer to yet. */
  request: string | null;
  /** A question from the Dispatcher it has not answered yet. */
  ask: string | null;
  /** What it was doing when the record was written (its status line). */
  note: string;
  /** When it was written. */
  at: string;
}

type W = Pick<Worker, 'id' | 'cwd' | 'statusText' | 'request' | 'ask'>;
type T = Pick<Task, 'id' | 'title' | 'kind' | 'repo' | 'status' | 'prompt' | 'steps' | 'branch' | 'prUrl'>;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}\n[… ${s.length - n} more characters of the task message not kept]` : s);

/** The record of `task`, the open task of `w`, as of `at`. */
export function carryOf(w: W, task: T, at: string): TaskCarry {
  return {
    workerId: w.id,
    taskId: task.id,
    title: task.title,
    kind: task.kind,
    repo: task.repo,
    status: task.status,
    prompt: clip(task.prompt, CARRY_PROMPT_MAX),
    steps: (task.steps ?? []).map((s) => ({ title: s.title, doneAt: s.doneAt })),
    branch: task.branch,
    cwd: w.cwd,
    prUrl: task.prUrl,
    request: w.request?.text ?? null,
    ask: w.ask?.text ?? null,
    note: w.statusText,
    at,
  };
}

/** A record read back from disk, or null when it is not one. */
export function parseCarry(raw: unknown): TaskCarry | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Partial<TaskCarry>;
  if (typeof c.workerId !== 'string' || typeof c.taskId !== 'string' || typeof c.title !== 'string') return null;
  const steps = Array.isArray(c.steps)
    ? c.steps.filter((s): s is TaskStep => !!s && typeof s.title === 'string').map((s) => ({ title: s.title, doneAt: typeof s.doneAt === 'string' ? s.doneAt : null }))
    : [];
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  return {
    workerId: c.workerId, taskId: c.taskId, title: c.title, kind: c.kind === 'other' ? 'other' : 'code', repo: str(c.repo),
    status: (str(c.status) ?? 'running') as Task['status'], prompt: str(c.prompt) ?? '', steps, branch: str(c.branch), cwd: str(c.cwd) ?? '',
    prUrl: str(c.prUrl), request: str(c.request), ask: str(c.ask), note: str(c.note) ?? '', at: str(c.at) ?? '',
  };
}

/**
 * Bring back the steps of `task` from its record: all of them when the task has none, or the steps marked done in
 * the record when both have the same plan (a step_done the saved state missed). A different plan is newer than the
 * record and is kept, and so is a record written before the task last finished: a task reopened for review comments
 * or a CI fix starts a new round without steps (reopenSteps). Returns whether anything changed.
 */
export function restoreSteps(task: Pick<Task, 'id' | 'steps' | 'finishedAt'>, c: Pick<TaskCarry, 'taskId' | 'steps' | 'at'> | null): boolean {
  if (!c || c.taskId !== task.id || !c.steps.length) return false;
  if (task.finishedAt && c.at <= task.finishedAt) return false;
  const now = task.steps ?? [];
  if (!now.length) {
    task.steps = c.steps.map((s) => ({ ...s }));
    return true;
  }
  if (now.length !== c.steps.length || now.some((s, i) => s.title !== c.steps[i].title)) return false;
  let changed = false;
  now.forEach((s, i) => {
    if (!s.doneAt && c.steps[i].doneAt) { s.doneAt = c.steps[i].doneAt; changed = true; }
  });
  return changed;
}

/** The plan as lines: done, the one it is on, and the ones after it. */
function stepLines(steps: TaskStep[]): string[] {
  const at = steps.findIndex((s) => !s.doneAt);
  return steps.map((s, i) => `  ${i + 1}. ${s.doneAt ? '[done]' : i === at ? '[now]' : '[ ]'} ${s.title}`);
}

/**
 * What the Worker is told after its conversation was compacted (or its session restarted) in the middle of the task:
 * which task it is on and how far it got, so it goes on instead of starting over or declaring a new plan. Only after
 * a compaction does it repeat the task message, which the summary may have cut.
 */
export function carryText(c: TaskCarry, why: 'compact' | 'restart'): string {
  const head = why === 'compact'
    ? `[Task record] Your conversation was compacted while you were on ${c.taskId}. This is the app's record of that task: go on with it from where you were, do not start it over.`
    : `[Task record] This is the app's record of ${c.taskId}, the task you are on.`;
  const where = [c.branch ? `Branch: ${c.branch}` : '', `Folder: ${c.cwd}`, c.prUrl ? `PR: ${c.prUrl}` : ''].filter(Boolean).join('. ');
  const steps = c.steps.length
    ? ['Steps (already declared: do not call set_steps again unless the work changed, then keep the done ones; call step_done as each one finishes):', ...stepLines(c.steps)]
    : ['Steps: none declared yet. Declare them with set_steps.'];
  return [
    head,
    `Task: ${c.taskId} "${c.title}" (${c.kind}${c.repo ? `, repository ${c.repo}` : ''}), status ${c.status}.`,
    `${where}.`,
    ...steps,
    c.request ? `You asked the Dispatcher, no answer yet: ${c.request}` : '',
    c.ask ? `The Dispatcher asked you, not answered yet: ${c.ask}` : '',
    c.note ? `Last activity: ${c.note}` : '',
    // A resumed session still holds the task message (and the record given back after any compaction in it).
    ...(why === 'compact' ? ['Task message:', c.prompt] : []),
  ].filter(Boolean).join('\n');
}
