// The merge policy (T-0424): what CI must say before a PR merges, kept as state with an end, not as a rule said in
// chat. By default a failure main has too does not hold a merge and a new one does (shared/ciBaseline.ts). The user
// can waive CI for one task's PR or for the rest of today; the Dispatcher and the Workers read it from here.

import { prSettled } from './taskStatus';
import type { MergePolicy, PrChecks, Task } from './types';

export type { MergePolicy };

/** A task's waiver ends with its PR; this long at most, so one never stays on by mistake. */
export const TASK_WAIVER_DAYS = 7;

/** The end of the local day of `now` (23:59:59.999), as ISO. */
export function endOfDay(now: Date): string {
  const d = new Date(now);
  d.setHours(23, 59, 59, 999);
  return d.toISOString();
}

type PolicyTask = Pick<Task, 'id' | 'prState'>;

/** The policies still in force: not past their end, and a task's only while the task is there and its PR not settled. */
export function livePolicies(ps: readonly MergePolicy[] | undefined, now: number, tasks: readonly PolicyTask[]): MergePolicy[] {
  return (ps ?? []).filter((p) => {
    if (Date.parse(p.until) <= now) return false;
    if (p.scope === 'today') return true;
    const x = tasks.find((t) => t.id === p.taskId);
    return !!x && !prSettled(x);
  });
}

/** Set a policy: one for today, one per task; a new one takes the place of the same scope's. */
export function setPolicy(ps: readonly MergePolicy[] | undefined, p: MergePolicy): MergePolicy[] {
  const same = (q: MergePolicy) => q.scope === p.scope && (p.scope === 'today' || q.taskId === p.taskId);
  return [...(ps ?? []).filter((q) => !same(q)), p];
}

/** Take a policy off: today's, or a task's. */
export function clearPolicy(ps: readonly MergePolicy[] | undefined, scope: 'task' | 'today', taskId?: string): MergePolicy[] {
  return (ps ?? []).filter((q) => !(q.scope === scope && (scope === 'today' || q.taskId === taskId)));
}

/** How the policy waives CI for a task's PR: its own policy first, then today's; null when CI counts. */
export function waiverFor(ps: readonly MergePolicy[], taskId: string): 'task' | 'today' | null {
  if (ps.some((p) => p.scope === 'task' && p.taskId === taskId)) return 'task';
  return ps.some((p) => p.scope === 'today') ? 'today' : null;
}

/** The waiver of each task with a PR: a follow-up task on the same PR gets the waiver of the task that opened it. */
export function waivers(ps: readonly MergePolicy[], tasks: readonly Pick<Task, 'id' | 'prUrl'>[]): Map<string, 'task' | 'today'> {
  const waivedPrs = new Set(tasks.filter((x) => x.prUrl && waiverFor(ps, x.id) === 'task').map((x) => x.prUrl!.toLowerCase()));
  const out = new Map<string, 'task' | 'today'>();
  for (const x of tasks) {
    if (!x.prUrl) continue;
    const w = waivedPrs.has(x.prUrl.toLowerCase()) ? 'task' : waiverFor(ps, x.id);
    if (w) out.set(x.id, w);
  }
  return out;
}

/** The PR checks with the waiver as the policy has it now; the same object when nothing changes. */
export function withWaiver(c: PrChecks, waived: 'task' | 'today' | null): PrChecks {
  if ((c.waived ?? null) === waived) return c;
  const { waived: _old, ...rest } = c;
  return waived ? { ...rest, waived } : rest;
}

/** A policy's end as the local clock shows it (HH:MM). */
export const clock = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** The queue line's chip of a policy: today's end, or the task's PR number (its task id before it has a PR). */
export function policyChip(p: MergePolicy, tasks: readonly Pick<Task, 'id' | 'prUrl'>[]): { scope: 'task' | 'today'; taskId: string; label: string } {
  if (p.scope === 'today') return { scope: 'today', taskId: '', label: clock(p.until) };
  const num = tasks.find((x) => x.id === p.taskId)?.prUrl?.match(/\/pull\/(\d+)/)?.[1];
  return { scope: 'task', taskId: p.taskId ?? '', label: num ? `#${num}` : p.taskId ?? '' };
}

/** A repository without CI (T-0438): a PR with no checks has nothing to wait for. */
const NO_CHECKS = ' A PR with no checks has nothing to wait for: call request_merge once the local tests and build pass.';

/**
 * The Worker's task-message line: how it gets its PR merged. It never merges itself: it calls request_merge, and the
 * app's merge queue merges (T-0522). With CI waived for the task (or today) failing checks do not hold the PR there;
 * otherwise only failures the default branch has too do not.
 */
export function workerPolicyLine(ps: readonly MergePolicy[], taskId: string): string {
  const w = waiverFor(ps, taskId);
  const today = ps.find((p) => p.scope === 'today');
  if (w) return `Merge policy (app state; it overrides any CI wording in this message): CI is waived for ${w === 'task' || !today ? 'this task\'s PR until it is merged' : `every PR until ${clock(today.until)} today`}. When this message says to merge, do not merge yourself: call request_merge once the local tests and build pass, even with failing or pending checks, and list the failing checks in your report.${NO_CHECKS}`;
  return 'Merge policy (app state; it overrides any CI wording in this message): CI is not waived. When this message says to merge, do not merge yourself: call request_merge once the local tests and build pass. The app\'s merge queue merges the PR only with every check passed, or failing only where the default branch fails too; list failing checks in your report and say which also fail on the default branch.' + NO_CHECKS;
}

/** The Dispatcher's line under each turn while a waiver is on; null when CI counts as usual. */
export function dispatcherPolicyNote(ps: readonly MergePolicy[], tasks: readonly Pick<Task, 'id' | 'prUrl'>[]): string | null {
  if (!ps.length) return null;
  const parts = ps.map((p) => (p.scope === 'today'
    ? `every PR until ${clock(p.until)} today`
    : `${p.taskId}${tasks.find((x) => x.id === p.taskId)?.prUrl ? ` (${tasks.find((x) => x.id === p.taskId)!.prUrl})` : ''}`));
  return `[Merge policy] CI is waived for ${parts.join('; ')}. Workers are told so in their task messages; do not repeat CI rules in prompts.`;
}
