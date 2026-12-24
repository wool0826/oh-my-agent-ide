// The Dispatcher's spend report (T-0512, usage_report): what tasks cost over a period, grouped by topic, repository,
// Worker, model or account, with the costliest tasks and the budgets passed (T-0495, shared/budget.ts). Read only.
// A task keeps one running total (shared/spend.ts), not one a day, so a task counts with its whole spend in each
// period it ran in; today's exact figure is the day meter (spendDay).
// One reading (usageData) feeds both the tool's text (usageText) and the Monitor's usage tab (usageTab, T-0578), so
// the two never disagree.
import { clampBudget, isOver, taskBudget, type DaySpend } from './budget';
import { addSpend, formatTokens, formatUsd, hasSpend, spendUnsure, type Spend } from './spend';
import { dayBound } from './taskBoard';
import { dayKey, topicOf } from './today';
import { natureOf, type Nature } from './taskEffort';
import type { Task } from './types';

export const USAGE_GROUPS = ['topic', 'repo', 'worker', 'model', 'account'] as const;
export type UsageGroup = typeof USAGE_GROUPS[number];
/** today, this week from Monday, or the last 7 or 30 days with today (T-0578). */
export const USAGE_PERIODS = ['today', 'week', '7d', '30d'] as const;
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
  /** The design model and the Workers' default one (settings): a task on the first is design work when they differ. */
  designModel?: string;
  workerModel?: string;
}

export interface UsageRange { from: number; to: number; label: string }

/** The period asked for: today, this week (from Monday), the last 7 or 30 days, or from/to (days or ISO times); today by default. */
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
  if (q.period === '7d' || q.period === '30d') {
    // The last 7 or 30 days, today among them, from local midnight.
    const days = q.period === '7d' ? 7 : 30;
    const first = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
    return { from: first.getTime(), to: now.getTime(), label: `the last ${days} days (${dayKey(first)} to ${today})` };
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

const pct = (part: number, all: number) => (all > 0 ? `${Math.round((part / all) * 100)}%` : '0%');
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * The kind of work a task is. Tasks do not store one, so it is read with the rule that sets a new task's effort
 * (shared/taskEffort.ts natureOf) from what the task keeps: its kind, title, role, plan-first and mock-up, and
 * `design`: it ran on the design model (its own model or its Worker's). A task made before that rule is read the
 * same way, from its title and kind.
 */
export function kindOf(x: Task, design = false): Nature {
  return natureOf({ kind: x.kind, title: x.title, role: x.role, planFirst: x.planFirst, design, fromMockup: !!x.mockupOf });
}

/** One task of the period, with what it is grouped by; null where it has none. */
export interface UsageTask {
  id: string;
  title: string;
  status: Task['status'];
  spend: Spend;
  /** Its budget when it is over it, else 0. */
  overBudgetUsd: number;
  unsure: boolean;
  topic: string | null;
  repo: string | null;
  worker: string | null;
  /** The model's label. */
  model: string | null;
  accountId: string | null;
  /** The account's label. */
  account: string | null;
  kind: Nature;
}

/** A period's usage, read once: what the tool's text and the usage tab are both made from. */
export interface UsageData {
  range: UsageRange;
  /** The tasks that ran in it, the costliest first. */
  tasks: UsageTask[];
  total: Spend | null;
  /** Today's meter (every turn counted today) and the daily budget (0 = none); `inRange`: today is in the period. */
  today: { inRange: boolean; counted: boolean; costUsd: number; budgetUsd: number };
  /** The default budget of a task; 0 = none. */
  taskBudgetUsd: number;
  /** The Dispatcher's own spend in the period's months, kept apart from the tasks. */
  dispatcher: { month: string; costUsd: number }[];
}

/** Reads a period's usage. Throws on a period it cannot read. */
export function usageData(tasks: readonly Task[], q: Pick<UsageQuery, 'period' | 'from' | 'to'>, env: UsageEnv): UsageData {
  const r = usageRange(q, env.now);
  const ids = new Map(tasks.map((x) => [x.id, x]));
  const byId = (id: string) => ids.get(id);
  const rows = tasksIn(tasks, r).sort((a, b) => b.spend!.costUsd - a.spend!.costUsd).map((x): UsageTask => {
    const w = x.workerId ? env.worker(x.workerId) : undefined;
    const model = x.model ?? w?.model;
    const accountId = x.account ?? w?.accountId ?? null;
    return {
      id: x.id, title: x.title, status: x.status, spend: x.spend!,
      overBudgetUsd: isOver(x, env.taskBudgetUsd) ? taskBudget(x, env.taskBudgetUsd) : 0,
      unsure: spendUnsure(x),
      topic: topicOf(x, byId) ?? null, repo: x.repo ?? null, worker: x.workerId ?? null,
      model: model ? env.modelLabel(model) : null,
      accountId, account: accountId ? env.accountLabel(accountId) : null,
      kind: kindOf(x, !!model && model === env.designModel && env.designModel !== env.workerModel),
    };
  });
  let total: Spend | null = null;
  for (const x of rows) total = addSpend(total, x.spend);

  // Today's meter is exact: every turn counted today, by every task.
  const today = dayKey(env.now);
  const day = env.spendDay?.day === today ? env.spendDay : null;
  const inRange = dayBound(today, false) <= r.to && dayBound(today, true) >= r.from;

  // The Dispatcher's own spend is kept by month, apart from the tasks.
  const dispatcher = Object.entries(env.dispatcher ?? {})
    .filter(([m, s]) => /^\d{4}-\d{2}$/.test(m) && hasSpend(s) && m >= dayKey(new Date(r.from)).slice(0, 7) && m <= dayKey(new Date(r.to)).slice(0, 7))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, s]) => ({ month, costUsd: s.costUsd }));
  return { range: r, tasks: rows, total, today: { inRange, counted: !!day, costUsd: day?.costUsd ?? 0, budgetUsd: clampBudget(env.dayBudgetUsd) }, taskBudgetUsd: clampBudget(env.taskBudgetUsd), dispatcher };
}

const NONE: Record<UsageGroup, string> = { topic: '(no topic)', repo: '(no repository)', worker: '(no Worker)', model: '(unknown model)', account: '(no account)' };

export interface UsageSum { name: string | null; cost: number; n: number }

/** The period's tasks summed by one of their values, the costliest group first; `name` null: the tasks with none. */
export function usageGroups(d: UsageData, by: UsageGroup | 'kind'): UsageSum[] {
  const groups = new Map<string | null, UsageSum>();
  for (const x of d.tasks) {
    const name = x[by];
    const v = groups.get(name) ?? { name, cost: 0, n: 0 };
    v.cost += x.spend.costUsd;
    v.n++;
    groups.set(name, v);
  }
  return [...groups.values()].sort((a, b) => b.cost - a.cost);
}

/** The report as the Dispatcher reads it. */
export function usageText(d: UsageData, by: UsageGroup = 'repo', topN = TOP_DEFAULT): string {
  const top = Math.min(Math.max(1, Math.floor(topN)), TOP_MAX);
  const xs = d.tasks;
  const total = d.total;
  const out: string[] = [];
  out.push(`Usage, ${d.range.label}: ${total ? formatUsd(total.costUsd) : '$0'} over ${plural(xs.length, 'task')} (API-equivalent estimate; a subscription is not billed this).`);
  if (total) out.push(`Tokens: input ${formatTokens(total.input)}, output ${formatTokens(total.output)}, cache read ${formatTokens(total.cacheRead)}, cache write ${formatTokens(total.cacheWrite)}.`);
  out.push('A task counts with its whole spend in each period it ran in.');
  const day = d.today;
  if (day.inRange) out.push(`Counted today, turn by turn: ${formatUsd(day.costUsd)}${day.budgetUsd ? ` of the ${formatUsd(day.budgetUsd)} daily budget` : ''}.`);

  if (xs.length) {
    const list = usageGroups(d, by);
    out.push('', `By ${by}:`);
    for (const g of list.slice(0, GROUPS_SHOWN)) out.push(`- ${g.name ?? NONE[by]}: ${formatUsd(g.cost)}, ${plural(g.n, 'task')} (${pct(g.cost, total!.costUsd)})`);
    const rest = list.slice(GROUPS_SHOWN);
    if (rest.length) out.push(`- ${rest.length} more: ${formatUsd(rest.reduce((s, g) => s + g.cost, 0))}`);

    out.push('', `Top ${Math.min(top, xs.length)} tasks:`);
    for (const x of xs.slice(0, top)) {
      const where = [x.worker, x.repo, x.model ?? NONE.model].filter(Boolean).join(', ');
      const over = x.overBudgetUsd ? `, over its ${formatUsd(x.overBudgetUsd)} budget` : '';
      out.push(`- ${x.id} ${x.title} [${x.status}] (${where}): ${formatUsd(x.spend.costUsd)}${over}`);
    }
  }

  const warn: string[] = [];
  for (const x of xs) if (x.overBudgetUsd) warn.push(`- ${x.id} ${x.title}: ${formatUsd(x.spend.costUsd)} of its ${formatUsd(x.overBudgetUsd)} budget`);
  if (day.inRange && day.counted && day.budgetUsd && day.costUsd > day.budgetUsd) warn.push(`- Today: ${formatUsd(day.costUsd)} of the ${formatUsd(day.budgetUsd)} daily budget`);
  out.push('', warn.length ? `Over budget:\n${warn.join('\n')}` : 'Over budget: none.');

  const unsure = xs.filter((x) => x.unsure);
  if (unsure.length) out.push(`Unsure: the spend of ${unsure.map((x) => x.id).join(', ')} was counted before T-0495 and may hold a whole session's.`);
  if (d.dispatcher.length) out.push(`Dispatcher, not in the totals (by month): ${d.dispatcher.map((m) => `${m.month} ${formatUsd(m.costUsd)}`).join(', ')}.`);
  return out.join('\n');
}

/** The report as the Dispatcher reads it. Throws on a period it cannot read. */
export function usageReport(tasks: readonly Task[], q: UsageQuery, env: UsageEnv): string {
  return usageText(usageData(tasks, q, env), q.group ?? 'repo', q.top ?? TOP_DEFAULT);
}

// ---------- the Monitor's usage tab (T-0578) ----------

export const TAB_PERIODS = ['today', '7d', '30d'] as const;
export type TabPeriod = typeof TAB_PERIODS[number];
/** What the tab's table groups by; `task` lists the tasks themselves, the costliest first. */
export const TAB_GROUPS = ['task', 'worker', 'repo', 'kind'] as const;
export type TabGroup = typeof TAB_GROUPS[number];
/** Rows a table lists; the rest are summed in one row, so a long period opens as fast as a short one. */
export const TAB_ROWS = 50;

export interface TabRow {
  /** A task's title, a Worker, a repository or a kind (Nature); null: the tasks with none. */
  name: string | null;
  cost: number;
  /** Its part of the period's cost, 0 to 1. */
  share: number;
  /** How many tasks it sums; for a task's own row, the task. */
  n: number;
  task?: { id: string; repo: string | null; worker: string | null; over: boolean };
}

export interface TabTable { rows: TabRow[]; more: { n: number; cost: number } | null }

/** What the usage tab shows for a period: figures only, so the window formats them in its language. */
export interface UsageTabView {
  period: TabPeriod;
  /** Tasks that ran in the period, and their whole cost and tokens. */
  tasks: number;
  spend: Spend;
  /** Today's meter and the daily budget (0 = none). */
  today: { costUsd: number; budgetUsd: number };
  /** Tasks over their budget, and the default budget of a task (0 = none). */
  over: number;
  taskBudgetUsd: number;
  groups: Record<TabGroup, TabTable>;
  /** The period's cost by account id. */
  accounts: Record<string, number>;
}

const NO_SPEND: Spend = { costUsd: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

function tabTable(rows: TabRow[]): TabTable {
  const rest = rows.slice(TAB_ROWS);
  return { rows: rows.slice(0, TAB_ROWS), more: rest.length ? { n: rest.length, cost: rest.reduce((s, r) => s + r.cost, 0) } : null };
}

/** The usage tab's view of a reading. */
export function usageTab(d: UsageData, period: TabPeriod): UsageTabView {
  const all = d.total?.costUsd ?? 0;
  const share = (cost: number) => (all > 0 ? cost / all : 0);
  const sums = (by: 'worker' | 'repo' | 'kind') => tabTable(usageGroups(d, by).map((g) => ({ name: g.name, cost: g.cost, share: share(g.cost), n: g.n })));
  const accounts: Record<string, number> = {};
  for (const x of d.tasks) if (x.accountId) accounts[x.accountId] = (accounts[x.accountId] ?? 0) + x.spend.costUsd;
  return {
    period,
    tasks: d.tasks.length,
    spend: d.total ?? NO_SPEND,
    today: { costUsd: d.today.costUsd, budgetUsd: d.today.budgetUsd },
    over: d.tasks.filter((x) => x.overBudgetUsd).length,
    taskBudgetUsd: d.taskBudgetUsd,
    groups: {
      task: tabTable(d.tasks.map((x) => ({ name: x.title, cost: x.spend.costUsd, share: share(x.spend.costUsd), n: 1, task: { id: x.id, repo: x.repo, worker: x.worker, over: !!x.overBudgetUsd } }))),
      worker: sums('worker'), repo: sums('repo'), kind: sums('kind'),
    },
    accounts,
  };
}

export const isTabPeriod = (v: unknown): v is TabPeriod => (TAB_PERIODS as readonly unknown[]).includes(v);
export const isTabGroup = (v: unknown): v is TabGroup => (TAB_GROUPS as readonly unknown[]).includes(v);
