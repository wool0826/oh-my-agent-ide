// Reads the tasks' usage for the usage_report tool and the Monitor's usage tab (T-0578): one reading
// (shared/usageReport.ts usageData) for both, so they never disagree.
import { accounts } from './accounts';
import { modelLabel } from './agents/workers';
import { loadSettings } from './settings';
import { store } from './store';
import { isTabPeriod, usageData, usageTab, type UsageData, type UsageQuery, type UsageTabView } from '../shared/usageReport';

/** A period's usage as it stands now. Throws on a period it cannot read. */
export function readUsage(q: Pick<UsageQuery, 'period' | 'from' | 'to'>): UsageData {
  const s = loadSettings();
  return usageData(store.data.tasks, q, {
    now: new Date(),
    worker: (id) => store.worker(id) ?? undefined,
    accountLabel: (id) => accounts.labelOf(id),
    modelLabel,
    taskBudgetUsd: s.taskBudgetUsd,
    dayBudgetUsd: s.dayBudgetUsd,
    spendDay: store.data.spendDay,
    dispatcher: store.data.dispatcher.spend,
    designModel: s.designModel,
    workerModel: s.workerModel,
  });
}

/** What the usage tab shows for one of its periods. */
export function readUsageTab(period: unknown): UsageTabView {
  if (!isTabPeriod(period)) throw new Error('Unknown period.');
  return usageTab(readUsage({ period }), period);
}
