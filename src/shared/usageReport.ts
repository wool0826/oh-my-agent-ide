// The Dispatcher's spend report (T-0512, usage_report): what tasks cost over a period, grouped by topic, repository,
// Worker, model or account, with the costliest tasks and the budgets passed (T-0495, shared/budget.ts). Read only.
// A task keeps one running total (shared/spend.ts), not one a day, so a task counts with its whole spend in each
// period it ran in; today's exact figure is the day meter (spendDay).
import { isOver, taskBudget, type DaySpend } from './budget';
import { addSpend, formatTokens, formatUsd, hasSpend, spendUnsure, type Spend } from './spend';
import { dayBound } from './taskBoard';
import { dayKey, topicOf } from './today';
import type { Task } from './types';

export const USAGE_GROUPS = ['topic', 'repo', 'worker', 'model', 'account'] as const;
export type UsageGroup = typeof USAGE_GROUPS[number];
export const USAGE_PERIODS = ['today', 'week'] as const;
export type UsagePeriod = typeof USAGE_PERIODS[number];

export const TOP_DEFAULT = 5;
export const TOP_MAX = 25;
/** Groups listed by name; the rest are summed in one line. */
export const GROUPS_SHOWN = 20;

export interface UsageQuery { period?: UsagePeriod; from?: string; to?: string; group?: UsageGroup; top?: number }

/** What the report reads besides the tasks. */
export interface UsageEnv {
  now: Date;
  /** A Worker's model and account now. */
  worker: (id: string) => { model: string; accountId: string | null } | undefined;
  accountLabel: (id: string) => string;
  modelLabel: (model: string) => string;
  taskBudgetUsd: number;
  dayBudgetUsd: number;
  /** Today's meter: every turn counted today, by every task. */
  spendDay?: DaySpend | null;
  /** The Dispatcher's own spend by month (YYYY-MM), kept apart from tasks. */
  dispatcher?: Record<string, Spend>;
}

export interface UsageRange { from: number; to: number; label: string }

/** The period asked for: today, this week (from Monday), or from/to (days or ISO times); today by default. */
export function usageRange(q: Pick<UsageQuery, 'period' | 'from' | 'to'>, now: Date): UsageRange {
  const today = dayKey(now);
  if (q.from || q.to) {
    if (q.period) throw new Error('Give period or from/to, not both.');
    const from = q.from ? dayBound(q.from, false) : dayBound(today, false);
    const to = q.to ? dayBound(q.to, true) : now.getTime();
    if (Number.isNaN(from) || Number.isNaN(to)) throw new Error('from and to take YYYY-MM-DD or an ISO time.');
    if (from > to) throw new Error('from is after to.');
    return { from, to, label: `${q.from ?? today} to ${q.to ?? 'now'}` };
  }
  if (q.period === 'week') {
    // The week starts on Monday, at local midnight.
    const back = (now.getDay() + 6) % 7;
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    return { from: monday.getTime(), to: now.getTime(), label: `this week (${dayKey(monday)} to ${today})` };
  }
  return { from: dayBound(today, false), to: now.getTime(), label: `today (${today})` };
}

const ACTIVE = new Set<Task['status']>(['running', 'waiting', 'paused']);

/** The tasks with spend that ran in the range: started before its end, and still running or last changed after its start. */
export function tasksIn(tasks: readonly Task[], r: UsageRange): Task[] {
  return tasks.filter((x) => {
    if (!hasSpend(x.spend)) return false;
    const start = Date.parse(x.startedAt ?? x.createdAt);
    const end = ACTIVE.has(x.status) ? Infinity : Date.parse(x.finishedAt ?? x.updatedAt);
    return !(start > r.to) && !(end < r.from);
  });
}

/** The name a task is grouped under. */
export function groupOf(x: Task, by: UsageGroup, env: UsageEnv, byId: (id: string) => Task | undefined): string {
  const w = x.workerId ? env.worker(x.workerId) : undefined;
  switch (by) {
    case 'topic': return topicOf(x, byId) ?? '(no topic)';
    case 'repo': return x.repo ?? '(no repository)';
    case 'worker': return x.workerId ?? '(no Worker)';
    case 'model': {
      const m = x.model ?? w?.model;
      return m ? env.modelLabel(m) : '(unknown model)';
    }
    case 'account': {
      const a = x.account ?? w?.accountId;
      return a ? env.accountLabel(a) : '(no account)';
    }
  }
}

const pct = (part: number, all: number) => (all > 0 ? `${Math.round((part / all) * 100)}%` : '0%');
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The report as the Dispatcher reads it. Throws on a period it cannot read. */
export function usageReport(tasks: readonly Task[], q: UsageQuery, env: UsageEnv): string {
  const r = usageRange(q, env.now);
  const by = q.group ?? 'repo';
  const top = Math.min(Math.max(1, Math.floor(q.top ?? TOP_DEFAULT)), TOP_MAX);
  const ids = new Map(tasks.map((x) => [x.id, x]));
  const byId = (id: string) => ids.get(id);
  const xs = tasksIn(tasks, r).sort((a, b) => b.spend!.costUsd - a.spend!.costUsd);
  const out: string[] = [];

  let total: Spend | null = null;
  for (const x of xs) total = addSpend(total, x.spend!);
  out.push(`Usage, ${r.label}: ${total ? formatUsd(total.costUsd) : '$0'} over ${plural(xs.length, 'task')} (API-equivalent estimate; a subscription is not billed this).`);
  if (total) out.push(`Tokens: input ${formatTokens(total.input)}, output ${formatTokens(total.output)}, cache read ${formatTokens(total.cacheRead)}, cache write ${formatTokens(total.cacheWrite)}.`);
  out.push('A task counts with its whole spend in each period it ran in.');

  // Today's meter is exact: every turn counted today, by every task.
  const today = dayKey(env.now);
  const day = env.spendDay?.day === today ? env.spendDay : null;
  const todayIn = dayBound(today, false) <= r.to && dayBound(today, true) >= r.from;
  const dayBudget = env.dayBudgetUsd > 0 ? env.dayBudgetUsd : 0;
  if (todayIn) out.push(`Counted today, turn by turn: ${formatUsd(day?.costUsd ?? 0)}${dayBudget ? ` of the ${formatUsd(dayBudget)} daily budget` : ''}.`);

  if (xs.length) {
    const groups = new Map<string, { cost: number; n: number }>();
    for (const x of xs) {
      const g = groupOf(x, by, env, byId);
      const v = groups.get(g) ?? { cost: 0, n: 0 };
      v.cost += x.spend!.costUsd;
      v.n++;
      groups.set(g, v);
    }
    const list = [...groups].sort((a, b) => b[1].cost - a[1].cost);
    out.push('', `By ${by}:`);
    for (const [g, v] of list.slice(0, GROUPS_SHOWN)) out.push(`- ${g}: ${formatUsd(v.cost)}, ${plural(v.n, 'task')} (${pct(v.cost, total!.costUsd)})`);
    const rest = list.slice(GROUPS_SHOWN);
    if (rest.length) out.push(`- ${rest.length} more: ${formatUsd(rest.reduce((s, [, v]) => s + v.cost, 0))}`);

    out.push('', `Top ${Math.min(top, xs.length)} tasks:`);
    for (const x of xs.slice(0, top)) {
      const where = [x.workerId, x.repo, groupOf(x, 'model', env, byId)].filter(Boolean).join(', ');
      const over = isOver(x, env.taskBudgetUsd) ? `, over its ${formatUsd(taskBudget(x, env.taskBudgetUsd))} budget` : '';
      out.push(`- ${x.id} ${x.title} [${x.status}] (${where}): ${formatUsd(x.spend!.costUsd)}${over}`);
    }
  }

  const warn: string[] = [];
  for (const x of xs) if (isOver(x, env.taskBudgetUsd)) warn.push(`- ${x.id} ${x.title}: ${formatUsd(x.spend!.costUsd)} of its ${formatUsd(taskBudget(x, env.taskBudgetUsd))} budget`);
  if (todayIn && day && dayBudget && day.costUsd > dayBudget) warn.push(`- Today: ${formatUsd(day.costUsd)} of the ${formatUsd(dayBudget)} daily budget`);
  out.push('', warn.length ? `Over budget:\n${warn.join('\n')}` : 'Over budget: none.');

  const unsure = xs.filter((x) => spendUnsure(x));
  if (unsure.length) out.push(`Unsure: the spend of ${unsure.map((x) => x.id).join(', ')} was counted before T-0495 and may hold a whole session's.`);

  // The Dispatcher's own spend is kept by month, apart from the tasks.
  const months = Object.entries(env.dispatcher ?? {})
    .filter(([m, s]) => /^\d{4}-\d{2}$/.test(m) && hasSpend(s) && m >= dayKey(new Date(r.from)).slice(0, 7) && m <= dayKey(new Date(r.to)).slice(0, 7))
    .sort(([a], [b]) => a.localeCompare(b));
  if (months.length) out.push(`Dispatcher, not in the totals (by month): ${months.map(([m, s]) => `${m} ${formatUsd(s.costUsd)}`).join(', ')}.`);
  return out.join('\n');
}
