// What a Worker's turn cost: added to its task and to the day, with one notice when either passes its budget
// (T-0495; rules: shared/budget.ts). The work goes on either way.
import { t } from '../../i18n';
import { log } from '../../log';
import { tellRemote } from '../../remote/bridge';
import { loadSettings } from '../../settings';
import { store } from '../../store';
import type { WorkerManager } from '../workers';
import { addDay, dayOver, localDay, taskBudget, taskOver } from '../../../shared/budget';
import { addSpend, formatUsd, type Spend } from '../../../shared/spend';
import { addOnDay } from '../../../shared/todayLoops';
import type { Task, Worker } from '../../../shared/types';

/** The meter that counts per turn (shared/spend.ts SpendMeter); a task's spend without it is the old count. */
export const SPEND_V = 2;

export function chargeTurn(_m: WorkerManager, w: Worker, task: Task | null, turn: Spend) {
  const s = loadSettings();
  if (task) {
    if (!task.spend) task.spendV = SPEND_V;
    task.spend = addSpend(task.spend, turn);
    if (task.loop) task.spendDays = addOnDay(task.spendDays, localDay(new Date()), turn.costUsd);
    if (taskOver(task, s.taskBudgetUsd)) {
      task.overBudget = true;
      const vars = { id: task.id, cost: formatUsd(task.spend.costUsd), budget: formatUsd(taskBudget(task, s.taskBudgetUsd)) };
      log.info(`${task.id}: over its budget, ${vars.cost} of ${vars.budget}`);
      store.event(t('ev.overBudget', vars), { k: 'overBudget', task: task.id, worker: w.id, note: `${vars.cost} / ${vars.budget}` });
      tellRemote({ type: 'budget', task: task.id, day: '', title: task.title, cost: vars.cost, budget: vars.budget });
    }
  }
  const day = (store.data.spendDay = addDay(store.data.spendDay, localDay(new Date()), turn));
  if (dayOver(day, s.dayBudgetUsd)) {
    day.warned = true;
    const vars = { cost: formatUsd(day.costUsd), budget: formatUsd(s.dayBudgetUsd) };
    log.info(`today's tasks over the daily budget, ${vars.cost} of ${vars.budget}`);
    store.event(t('ev.dayBudget', vars), { k: 'dayBudget', title: t('budget.today'), note: `${vars.cost} / ${vars.budget}` });
    tellRemote({ type: 'budget', task: null, day: day.day, title: t('budget.today'), cost: vars.cost, budget: vars.budget });
  }
}
