// The merge policy (T-0424): what CI must say before a PR merges, kept as state with an end, not as a rule said in
// chat. By default a failure main has too does not hold a merge and a new one does (shared/ciBaseline.ts). The user
// can waive CI for one task's PR or for the rest of today; the Dispatcher and the Workers read it from here.
// It also says which checks the merge queue runs itself (T-0659): all of them, or build only, for one repository or all,
// until it is set back, or until the full run after the last merge (shared/fullRun.ts, T-0675).

import { prSettled } from './taskStatus';
import { localDay } from './budget';
import { hourMinute } from './clockText';
import type { ChecksPolicy, CiWaiver, MergeChecks, MergePolicy, PrChecks, Task } from './types';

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

/**
 * The policies still in force: a waiver not past its end, and a task's only while the task is there and its PR not
 * settled. The queue's checks end with no time: they are set back, by the app after its full run at the latest.
 */
export function livePolicies(ps: readonly MergePolicy[] | undefined, now: number, tasks: readonly PolicyTask[]): MergePolicy[] {
  return (ps ?? []).filter((p) => {
    if (p.scope === 'checks') return true;
    if (Date.parse(p.until) <= now) return false;
    if (p.scope === 'today') return true;
    const x = tasks.find((t) => t.id === p.taskId);
    return !!x && !prSettled(x);
  });
}

/** The CI waivers among the policies: what the window shows, each with a button to end it. */
export const ciWaivers = (ps: readonly MergePolicy[]): CiWaiver[] => ps.filter((p): p is CiWaiver => p.scope !== 'checks');

/** Set a waiver: one for today, one per task; a new one takes the place of the same scope's. */
export function setPolicy(ps: readonly MergePolicy[] | undefined, p: CiWaiver): MergePolicy[] {
  const same = (q: MergePolicy) => q.scope === p.scope && (q.scope !== 'task' || q.taskId === p.taskId);
  return [...(ps ?? []).filter((q) => !same(q)), p];
}

/** Take a waiver off: today's, or a task's. */
export function clearPolicy(ps: readonly MergePolicy[] | undefined, scope: 'task' | 'today', taskId?: string): MergePolicy[] {
  return (ps ?? []).filter((q) => !(q.scope === scope && (q.scope !== 'task' || q.taskId === taskId)));
}

/** Repository names match in any case, as the app looks them up. */
const sameRepo = (a: string | null, b: string | null) => a?.toLowerCase() === b?.toLowerCase();
const checksEntry = (ps: readonly MergePolicy[], repo: string | null) => ps.find((p): p is ChecksPolicy => p.scope === 'checks' && sameRepo(p.repo, repo));

/** Which checks the merge queue runs for a repository: its own entry first, then the one for all; full without either. */
export function checksFor(ps: readonly MergePolicy[], repo: string | null | undefined): MergeChecks {
  return ((repo ? checksEntry(ps, repo) : undefined) ?? checksEntry(ps, null))?.checks ?? 'full';
}

/**
 * Set the queue's checks for one repository, or for all (`repo` null), which takes every repository's own entry off.
 * Nothing is kept that says what holds without it: no entry at all means full everywhere.
 */
export function setChecks(ps: readonly MergePolicy[] | undefined, p: Omit<ChecksPolicy, 'scope'>): MergePolicy[] {
  const rest = (ps ?? []).filter((q) => q.scope !== 'checks' || (p.repo !== null && !sameRepo(q.repo, p.repo)));
  return checksFor(rest, p.repo) === p.checks ? rest : [...rest, { scope: 'checks', ...p }];
}

/** Without a removed repository's own entry: one added later under the same name starts as any other. */
export const forgetRepo = (ps: readonly MergePolicy[] | undefined, repo: string): MergePolicy[] => (ps ?? []).filter((q) => q.scope !== 'checks' || q.repo === null || !sameRepo(q.repo, repo));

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

/** The queue line's chip of a policy: today's end, or the task's PR number (its task id before it has a PR). */
export function policyChip(p: CiWaiver, tasks: readonly Pick<Task, 'id' | 'prUrl'>[]): { scope: 'task' | 'today'; taskId: string; label: string } {
  if (p.scope === 'today') return { scope: 'today', taskId: '', label: hourMinute(p.until) };
  const num = tasks.find((x) => x.id === p.taskId)?.prUrl?.match(/\/pull\/(\d+)/)?.[1];
  return { scope: 'task', taskId: p.taskId ?? '', label: num ? `#${num}` : p.taskId ?? '' };
}

/** What the Worker reads while the queue is build only: what runs at the merge, and what no longer does. */
const BUILD_ONLY = 'Merge checks are build only for now: on what merges the queue runs only typecheck, lint and build (those the repository has). npm test, the e2e files and the screen comparison are NOT run at the merge, so it does not catch what they would. Of your own runs before request_merge, do typecheck, lint and build, and the tests this message asks for.';

/** A repository without CI (T-0438): a PR with no checks has nothing to wait for. */
const NO_CHECKS = (ready: string) => ` A PR with no checks has nothing to wait for: call request_merge once ${ready}.`;

/**
 * The Worker's task-message line: how it gets its PR merged. It never merges itself: it calls request_merge, and the
 * app's merge queue merges (T-0522). With CI waived for the task (or today) failing checks do not hold the PR there;
 * otherwise only failures the default branch has too do not. While the queue is build only for the repository, the line
 * says so (T-0659).
 */
export function workerPolicyLine(ps: readonly MergePolicy[], taskId: string, repo?: string | null): string {
  const build = checksFor(ps, repo) === 'build';
  const ready = build ? 'typecheck, lint and build pass' : 'the local tests and build pass';
  const tail = `${NO_CHECKS(ready)}${build ? ` ${BUILD_ONLY}` : ''}`;
  const w = waiverFor(ps, taskId);
  const today = ps.find((p): p is CiWaiver => p.scope === 'today');
  if (w) return `Merge policy (app state; it overrides any CI wording in this message): CI is waived for ${w === 'task' || !today ? 'this task\'s PR until it is merged' : `every PR until ${hourMinute(today.until)} today`}. When this message says to merge, do not merge yourself: call request_merge once ${ready}, even with failing or pending checks, and list the failing checks in your report.${tail}`;
  return `Merge policy (app state; it overrides any CI wording in this message): CI is not waived. When this message says to merge, do not merge yourself: call request_merge once ${ready}. The app's merge queue merges the PR only with every check passed, or failing only where the default branch fails too; list failing checks in your report and say which also fail on the default branch.${tail}`;
}

/** The same line for a local-only repository, which has no PR and no CI: only what the queue runs, and only while that is build only. */
export function localPolicyLine(ps: readonly MergePolicy[], repo: string): string | null {
  return checksFor(ps, repo) === 'build' ? `Merge policy (app state; it overrides any wording in this message about tests before a merge): call request_merge once typecheck, lint and build pass. ${BUILD_ONLY}` : null;
}

/** What the Dispatcher reads about the queue's checks: where they are build only, since when, and how it ends. */
function checksNote(ps: readonly MergePolicy[]): string | null {
  const own = ps.filter((p): p is ChecksPolicy => p.scope === 'checks');
  const all = own.find((p) => p.repo === null && p.checks === 'build');
  const since = (p: ChecksPolicy) => `since ${localDay(new Date(p.at))}`;
  const build = own.filter((p) => p.repo !== null && p.checks === 'build').map((p) => `${p.repo} (${since(p)})`);
  const full = own.filter((p) => p.repo !== null && p.checks === 'full').map((p) => p.repo);
  if (!all && !build.length) return null;
  const where = all ? `every repository (${since(all)})${full.length ? ` except ${full.join(', ')}` : ''}` : build.join(', ');
  return `The merge queue is BUILD ONLY for ${where}: it runs typecheck, lint and build, and no npm test, e2e files or screen comparison. It ends by itself: once such merges were made and no code task of the repository is open (held ones aside), the app runs every check once on the default branch, sets it back to full, and makes a task to repair what fails. Do not run them, ask for them or set it back yourself; set full (set_merge_policy) only when the user wants it to end sooner, and no such run follows then.`;
}

/** The Dispatcher's line under each turn while a waiver is on or the queue is build only; null when all is as usual. */
export function dispatcherPolicyNote(ps: readonly MergePolicy[], tasks: readonly Pick<Task, 'id' | 'prUrl'>[]): string | null {
  const checks = checksNote(ps);
  const waived = ciWaivers(ps);
  if (!waived.length) return checks && `[Merge policy] ${checks} Workers are told so in their task messages.`;
  const parts = waived.map((p) => (p.scope === 'today'
    ? `every PR until ${hourMinute(p.until)} today`
    : `${p.taskId}${tasks.find((x) => x.id === p.taskId)?.prUrl ? ` (${tasks.find((x) => x.id === p.taskId)!.prUrl})` : ''}`));
  return `[Merge policy] CI is waived for ${parts.join('; ')}.${checks ? ` ${checks}` : ''} Workers are told so in their task messages; do not repeat CI rules in prompts.`;
}
