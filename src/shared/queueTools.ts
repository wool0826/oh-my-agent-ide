import { isHeld, type QueueMove } from './queue';
import type { Task } from './types';
import { isUsageHeld } from './usageHold';

/**
 * reorder_queue and create_chain (T-0484): the Dispatcher's moves in the queue, as the user's (shared/queue.ts
 * moveQueued), and a run of tasks each after the one before (after_task_id).
 */

type Queued = Pick<Task, 'id' | 'title' | 'status' | 'afterTaskId' | 'account'> & Partial<Pick<Task, 'queuePinned' | 'held' | 'startAt' | 'queueReason' | 'usageHold'>>;

/** urgent: first of the whole line, pinned ahead of tasks not pinned. normal: the pin taken off. */
export type QueuePriority = 'urgent' | 'normal';

export interface ReorderInput {
  /** 1-based place in the line for a free Worker slot. */
  position?: number;
  before_task_id?: string;
  priority?: QueuePriority;
}

/** Why it is not in the line for a slot: what it waits for instead. `merge`: what a blocked one waits to see merged ("T-4's PR"). */
export function outOfLine(t: Queued, merge: string): string {
  if (isHeld(t)) return t.startAt ? 'it is scheduled to start later (held until then)' : 'it is held for the user\'s go';
  if (t.status === 'blocked') return `it waits for ${merge} to merge`;
  if (isUsageHeld(t)) return 'it is held near the usage limit until the first reset or until the forecast clears (priority urgent starts it now)';
  return t.account ? 'it waits for its account (a usage limit, or switched off)' : 'it waits for a usage limit to reset';
}

/**
 * The move that does what reorder_queue asks, on `line` (the tasks waiting for a slot, in queue order). A task out
 * of the line (blocked, held, waiting for a limit) can only take a priority: urgent pins it, so it goes ahead of the
 * tasks not pinned once it joins the line. `merge`: as in outOfLine.
 */
export function reorderMove(line: readonly Queued[], task: Queued, a: ReorderInput, merge: string): { move: QueueMove } | { error: string } {
  const given = [a.position !== undefined, !!a.before_task_id, !!a.priority].filter(Boolean).length;
  if (given !== 1) return { error: 'Pass exactly one of position, before_task_id or priority.' };
  const i = line.findIndex((x) => x.id === task.id);
  const pinned = !!task.queuePinned;
  if (a.priority) {
    if (a.priority === 'urgent' && i < 0) return pinned ? { error: `${task.id} is already urgent.` } : { move: 'pin' };
    if (a.priority === 'urgent') return { move: 'next' };
    return pinned ? { move: 'pin' } : { error: `${task.id} is not urgent; its priority is already normal.` };
  }
  if (i < 0) return { error: `${task.id} is not in the line for a Worker slot: ${outOfLine(task, merge)}. Only priority applies to it (urgent: it goes first once it joins the line).` };
  if (a.before_task_id) {
    if (a.before_task_id === task.id) return { error: 'before_task_id is the task itself.' };
    const at = line.find((x) => x.id === a.before_task_id);
    if (!at) {
      return { error: `${a.before_task_id} is not in the line for a Worker slot, so nothing can go before it. The line: ${line.map((x) => x.id).join(', ') || 'empty'}.` };
    }
    return { move: { before: at.id } };
  }
  const n = Math.floor(a.position!);
  if (!(n >= 1)) return { error: 'position starts at 1 (the next to start).' };
  const others = line.filter((x) => x.id !== task.id);
  return { move: { before: others[n - 1]?.id ?? null } };
}

/** The line for a free Worker slot, in the order it starts, for the Dispatcher. */
export function lineText(line: readonly Queued[]): string {
  if (!line.length) return 'The line for a free Worker slot is empty.';
  return `Line for a free Worker slot, in the order they start:\n${line.map((x, k) => `${k + 1}. ${x.id} "${x.title}"${x.queuePinned ? ' (urgent)' : ''}${x.account ? ' (one account only)' : ''}`).join('\n')}`;
}

/** At most this many tasks in one chain. */
export const MAX_CHAIN = 10;

/** One task of a chain, as create_task takes it, without the fields the chain sets. */
export interface ChainStep {
  title: string;
  prompt: string;
  kind?: 'code' | 'other';
  repo?: string;
  topic?: string;
  scope?: { target: string; change?: string; keep?: string };
  effort?: Task['effort'];
  model?: 'opus' | 'fable';
  model_id?: string;
  plan_first?: boolean;
  skills?: string[];
}

export interface ChainInput {
  tasks: ChainStep[];
  repo?: string;
  kind?: 'code' | 'other';
  topic?: string;
  /** The first task waits for this one. */
  after_task_id?: string;
  /** Every task on the Worker of the first one. */
  same_worker?: boolean;
  /** The first task's Worker. */
  worker_id?: string;
}

/** Why the chain cannot be made as asked, before any task is: too few or too many, a step with no prompt. */
export function chainRefusal(a: ChainInput, repoKnown: (name: string) => boolean = () => true): string | null {
  if (a.tasks.length < 2) return 'A chain needs at least two tasks; use create_task for one.';
  if (a.tasks.length > MAX_CHAIN) return `A chain takes at most ${MAX_CHAIN} tasks; chain the rest onto its last task with another call (after_task_id).`;
  const bad = a.tasks.findIndex((s) => !s.title.trim() || !s.prompt.trim());
  if (bad >= 0) return `Task ${bad + 1} of the chain has no ${a.tasks[bad]!.title.trim() ? 'prompt' : 'title'}.`;
  // Checked before any task is made, so a wrong repository does not leave half a chain.
  for (let i = 0; i < a.tasks.length; i++) {
    const { kind, repo } = chainStepArgs(a, i, null, null);
    if (kind === 'code' && !repo) return `Task ${i + 1} of the chain is a code task with no repo. Pass repo for the chain or the task.`;
    if (repo && !repoKnown(repo)) return `Task ${i + 1} of the chain: repository is not registered: ${repo}`;
  }
  return null;
}

/**
 * The create_task arguments for step `i`: the chain's repository, kind and topic where the step has none, after the
 * task made before it (the first after the chain's after_task_id), and with same_worker on the first one's Worker.
 */
export function chainStepArgs(a: ChainInput, i: number, prevId: string | null, firstWorker: string | null) {
  const s = a.tasks[i]!;
  const repo = s.repo ?? a.repo;
  const kind = s.kind ?? a.kind ?? (repo ? 'code' : 'other');
  const worker = i === 0 ? a.worker_id : a.same_worker ? firstWorker ?? undefined : undefined;
  const after = i === 0 ? a.after_task_id : prevId ?? undefined;
  return {
    title: s.title, prompt: s.prompt, kind, ...(repo ? { repo } : {}), ...(s.topic ?? a.topic ? { topic: s.topic ?? a.topic } : {}),
    ...(s.scope ? { scope: s.scope } : {}), ...(s.effort ? { effort: s.effort } : {}), ...(s.model ? { model: s.model } : {}),
    ...(s.model_id ? { model_id: s.model_id } : {}), ...(s.plan_first ? { plan_first: true } : {}), ...(s.skills?.length ? { skills: s.skills } : {}),
    ...(worker ? { worker_id: worker } : {}), ...(after ? { after_task_id: after } : {}),
  };
}

/** What create_chain made: the tasks in order with their Worker, and the error that stopped it, if one did. */
export function chainText(made: readonly { id: string; title: string; workerId: string | null; afterTaskId?: string | null }[], total: number, error: string | null): string {
  const lines = made.map((x, k) => `${k + 1}. ${x.id} "${x.title}"${x.afterTaskId ? ` after ${x.afterTaskId}` : ''}${x.workerId ? ` on ${x.workerId}` : ' (Worker picked when it starts)'}`);
  const head = error ? `Made ${made.length} of ${total} tasks, then stopped: ${error}` : `Made a chain of ${made.length} tasks; each starts when the one before it is merged (or finishes without a PR).`;
  const undo = error && made.length ? `\nThe ones made stay; cancel_task ${made[0]!.id} cancels them all (the rest wait on it), or create the missing tasks with after_task_id ${made[made.length - 1]!.id}.` : '';
  return `${head}\n${lines.join('\n')}${undo}`;
}
