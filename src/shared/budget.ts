// Spend budgets (T-0495): a task's (its own, else the settings' default) and a day's, in API-equivalent USD.
// Passing one is told once, on the task's card and as a notice; the work goes on.
import type { Spend } from './spend';

/** What every task counted today: `day` the local date it is for. */
export interface DaySpend { day: string; costUsd: number; warned?: boolean }

/** Budgets in dollars, to the cent; 0 is no budget. */
export const BUDGET_MAX = 10_000;

export function clampBudget(v: unknown): number {
  const n = Math.round(Number(v) * 100) / 100;
  return Number.isFinite(n) && n > 0 ? Math.min(n, BUDGET_MAX) : 0;
}

/** The task is over the budget it is held to now (the card's mark): a budget raised or removed since clears it. */
export function isOver(task: { spend?: Spend; budgetUsd?: number }, dflt: number): boolean {
  const b = taskBudget(task, dflt);
  return b > 0 && (task.spend?.costUsd ?? 0) > b;
}

/** The budget a task is held to: its own when set, else the default; 0 when none. */
export function taskBudget(task: { budgetUsd?: number }, dflt: number): number {
  return task.budgetUsd && task.budgetUsd > 0 ? task.budgetUsd : clampBudget(dflt);
}

/** The local date of `at`, as YYYY-MM-DD. */
export function localDay(at: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}`;
}

/** Today's spend with a turn's added: a new day starts again from it. */
export function addDay(d: DaySpend | null | undefined, day: string, turn: Spend): DaySpend {
  if (!d || d.day !== day) return { day, costUsd: turn.costUsd };
  return { ...d, costUsd: d.costUsd + turn.costUsd };
}

/** The task just passed its budget and was not told yet. */
export function taskOver(task: { spend?: Spend; budgetUsd?: number; overBudget?: boolean }, dflt: number): boolean {
  return !task.overBudget && isOver(task, dflt);
}

/** The day just passed its budget and was not told yet. */
export function dayOver(d: DaySpend, budget: number): boolean {
  const b = clampBudget(budget);
  return b > 0 && !d.warned && d.costUsd > b;
}
