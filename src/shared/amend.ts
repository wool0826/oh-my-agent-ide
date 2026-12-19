// Amending a task that has not started yet (T-0482): its prompt and settings change in place, so it keeps its id, its
// place in the queue, its Worker or account pin and the tasks chained after it. A started task takes more instructions
// as a message to its Worker instead.

import { isQueued } from './queue';
import { cleanScope, type TaskScope } from './requestScope';
import { cleanTopic } from './today';
import type { Effort, Task, TaskAmend } from './types';

/** What an amendment may change; each field left out stays as it is. */
export interface AmendInput {
  /** Text added at the end of the prompt. */
  append?: string;
  /** The whole new prompt, in place of the old one (append still follows it). */
  replace?: string;
  title?: string;
  scope?: Partial<TaskScope> | null;
  topic?: string;
  effort?: Effort | null;
  /** Skills to add; those it has stay. */
  skills?: string[];
  /** Those of `skills` the user picked, which do not count as the Dispatcher's suggestion. */
  pickedSkills?: string[];
  /** The model id it runs, already checked by the caller. */
  model?: string;
  planFirst?: boolean;
}

/** The fields an amendment changed, as the task detail and the tool's result name them. */
export type AmendField = 'prompt' | 'title' | 'scope' | 'topic' | 'effort' | 'skills' | 'model' | 'plan_first';

/** The heading above text added to a prompt, so the Worker reads it as the newer word. */
export const AMEND_HEAD = 'Added before the task started (wins where it differs from the above):';

/**
 * Why the task cannot be amended in place, or null when it can. `started`: its Worker already got the task message
 * (a task paused by a usage limit or reopened for review work is queued again, but started).
 */
export function amendRefusal(task: Pick<Task, 'id' | 'status' | 'workerId' | 'finishedAt' | 'prUrl'>, started: boolean): string | null {
  const send = task.workerId ? `send the addition to ${task.workerId} with send_to_worker` : 'send the addition to its Worker with send_to_worker';
  if (task.status === 'done' || task.status === 'failed' || task.status === 'cancelled') return `${task.id} is ${task.status}, so there is nothing to amend. Create a follow-up task instead.`;
  if (!isQueued(task) || started || task.finishedAt || task.prUrl) return `${task.id} has already started (${task.status}): ${send}; its Worker reads it in its next turn.`;
  return null;
}

/** The prompt after an amendment: the new one in place of the old, then the added text under its heading. */
export function amendedPrompt(prompt: string, append?: string, replace?: string): string {
  const base = replace?.trim() ? replace.trim() : prompt;
  const add = append?.trim();
  return add ? `${base.trimEnd()}\n\n${AMEND_HEAD}\n${add}` : base;
}

/** The skills after some are added: those it has stay, and a new one the user did not pick counts as suggested. */
export function amendedSkills(task: Pick<Task, 'skills' | 'skillsSuggested'>, add: readonly string[], picked: readonly string[] = []): { skills: string[]; suggested: string[] } {
  const had = task.skills ?? [];
  const fresh = [...new Set(add.map((s) => s.trim().replace(/^\//, '')))].filter((s) => s && !had.includes(s));
  return { skills: [...had, ...fresh], suggested: [...(task.skillsSuggested ?? []), ...fresh.filter((s) => !picked.includes(s))] };
}

/**
 * Apply the amendment to the task and add its mark to `amends`. Returns the fields that changed (none: nothing
 * was different, and no mark is added). The caller checked amendRefusal first.
 */
export function applyAmend(task: Task, a: AmendInput, at: string, by: TaskAmend['by']): AmendField[] {
  const changed: AmendField[] = [];
  const prompt = amendedPrompt(task.prompt, a.append, a.replace);
  if (prompt !== task.prompt) { task.prompt = prompt; changed.push('prompt'); }
  const title = a.title?.replace(/\s+/g, ' ').trim();
  if (title && title !== task.title) { task.title = title; changed.push('title'); }
  if (a.scope !== undefined) {
    const scope = cleanScope(a.scope);
    if (JSON.stringify(scope) !== JSON.stringify(task.scope ?? null)) { task.scope = scope; changed.push('scope'); }
  }
  const topic = a.topic !== undefined ? cleanTopic(a.topic) : undefined;
  if (topic && topic !== task.topic) { task.topic = topic; changed.push('topic'); }
  if (a.effort !== undefined && a.effort !== (task.effort ?? null)) { task.effort = a.effort; changed.push('effort'); }
  if (a.skills?.length) {
    const sk = amendedSkills(task, a.skills, a.pickedSkills);
    if (sk.skills.length !== (task.skills ?? []).length) { task.skills = sk.skills; task.skillsSuggested = sk.suggested; changed.push('skills'); }
  }
  if (a.model && a.model !== task.model) { task.model = a.model; changed.push('model'); }
  if (a.planFirst !== undefined && a.planFirst !== !!task.planFirst) { task.planFirst = a.planFirst; changed.push('plan_first'); }
  if (!changed.length) return changed;
  const added = a.append?.trim();
  task.amends = [...(task.amends ?? []), { at, by, fields: changed, ...(added ? { added } : {}), ...(a.replace?.trim() ? { replaced: true } : {}) }];
  task.updatedAt = at;
  return changed;
}

/** The tool's answer: what changed and what stayed. */
export function describeAmend(task: Pick<Task, 'id' | 'title' | 'status' | 'held' | 'afterTaskId' | 'workerId'>, changed: readonly AmendField[]): string {
  if (!changed.length) return `${task.id} is unchanged: every field given is what it already has.`;
  const where = task.held ? 'held' : task.status === 'blocked' ? `blocked on ${task.afterTaskId}` : 'queued';
  return `${task.id} "${task.title}" amended (${changed.join(', ')}). It keeps its id, place (${where})${task.workerId ? `, Worker ${task.workerId}` : ''} and the tasks chained after it; its Worker gets the amended task when it starts.`;
}
