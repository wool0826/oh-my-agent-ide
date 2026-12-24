import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TAB_ROWS, isTabGroup, isTabPeriod, kindOf, tasksIn, usageData, usageRange, usageReport, usageTab, usageText, type UsageEnv } from '../src/shared/usageReport';
import type { Spend } from '../src/shared/spend';
import type { Task } from '../src/shared/types';

// Saturday 19 December 2026, 15:00 local.
const now = new Date(2026, 11, 19, 15);
const at = (d: number, h = 10) => new Date(2026, 11, d, h).toISOString();
const usd = (costUsd: number): Spend => ({ costUsd, input: 1000, output: 500, cacheRead: 0, cacheWrite: 0 });
const task = (over: Partial<Task>): Task => ({
  id: 'T-1', title: 'One', prompt: '', kind: 'code', repo: 'app', workerId: 'W-1', status: 'done', branch: null, prUrl: null, prState: null,
  summary: null, files: [], createdAt: at(19, 9), startedAt: at(19, 9), updatedAt: at(19, 11), finishedAt: at(19, 11),
  reviewSyncedAt: null, seenCommentIds: [], spendV: 2, ...over,
});
const env = (over: Partial<UsageEnv> = {}): UsageEnv => ({
  now,
  worker: (id) => ({ 'W-1': { model: 'claude-opus-5-5', accountId: 'a1' }, 'W-2': { model: 'claude-sonnet-5-5', accountId: 'a2' } })[id],
  accountLabel: (id) => ({ a1: 'Team A', a2: 'Team B' })[id] ?? id,
  modelLabel: (m) => m.replace('claude-', ''),
  taskBudgetUsd: 10,
  dayBudgetUsd: 20,
  ...over,
});

const tasks = [
  task({ id: 'T-1', title: 'Viewer', spend: usd(12), topic: 'Viewer' }),
  task({ id: 'T-2', title: 'Today cards', spend: usd(3), workerId: 'W-2', repo: 'site', topic: 'Today' }),
  task({ id: 'T-3', title: 'Running now', status: 'running', spend: usd(1), startedAt: at(14), createdAt: at(14), updatedAt: at(14), finishedAt: null }),
  task({ id: 'T-4', title: 'Last week', spend: usd(50), createdAt: at(10), startedAt: at(10), updatedAt: at(11), finishedAt: at(11) }),
  task({ id: 'T-5', title: 'No spend' }),
];

test('usageReport: today, this week from Monday, and a date range', () => {
  const day = (ms: number) => new Date(ms).getDate();
  assert.equal(day(usageRange({}, now).from), 19);
  assert.equal(day(usageRange({ period: 'week' }, now).from), 14);
  const r = usageRange({ from: '2026-12-10', to: '2026-12-11' }, now);
  assert.deepEqual([day(r.from), day(r.to)], [10, 11]);
  assert.throws(() => usageRange({ from: 'soon' }, now), /YYYY-MM-DD/);
  assert.throws(() => usageRange({ from: '2026-12-12', to: '2026-12-11' }, now), /after/);
  assert.throws(() => usageRange({ period: 'today', from: '2026-12-12' }, now), /not both/);
});

test('usageReport: a task counts when it ran in the period, a running one until now, never one with no spend', () => {
  const ids = (q: Parameters<typeof usageRange>[0]) => tasksIn(tasks, usageRange(q, now)).map((x) => x.id);
  assert.deepEqual(ids({}), ['T-1', 'T-2', 'T-3']);
  assert.deepEqual(ids({ from: '2026-12-10', to: '2026-12-10' }), ['T-4']);
  // A task running since last week still counts today.
  assert.deepEqual(tasksIn([task({ status: 'running', spend: usd(1), startedAt: at(1), finishedAt: null })], usageRange({}, now)).length, 1);
});

test('usageReport: totals, groups by share, the costliest tasks and the budgets passed', () => {
  const r = usageReport(tasks, { group: 'repo', top: 2 }, env({ spendDay: { day: '2026-12-19', costUsd: 25 } }));
  assert.match(r, /^Usage, today \(2026-12-19\): \$16\.00 over 3 tasks/);
  assert.match(r, /Counted today, turn by turn: \$25\.00 of the \$20\.00 daily budget\./);
  assert.match(r, /By repo:\n- app: \$13\.00, 2 tasks \(81%\)\n- site: \$3\.00, 1 task \(19%\)/);
  assert.match(r, /Top 2 tasks:\n- T-1 Viewer \[done\] \(W-1, app, opus-5-5\): \$12\.00, over its \$10\.00 budget\n- T-2 /);
  assert.match(r, /Over budget:\n- T-1 Viewer: \$12\.00 of its \$10\.00 budget\n- Today: \$25\.00 of the \$20\.00 daily budget/);
});

test('usageReport: groups by topic, Worker, model and account', () => {
  const by = (group: 'topic' | 'worker' | 'model' | 'account') => usageReport(tasks, { group }, env()).split('\n\n')[1].split('\n').slice(1).map((l) => l.slice(2, l.indexOf(':')));
  assert.deepEqual(by('topic'), ['Viewer', 'Today', '(no topic)']);
  assert.deepEqual(by('worker'), ['W-1', 'W-2']);
  assert.deepEqual(by('model'), ['opus-5-5', 'sonnet-5-5']);
  assert.deepEqual(by('account'), ['Team A', 'Team B']);
});

test('usageReport: an empty period, no budgets, and the Dispatcher\'s month kept apart', () => {
  const r = usageReport([], { period: 'week' }, env({ taskBudgetUsd: 0, dayBudgetUsd: 0, dispatcher: { '2026-12': usd(4), '2026-11': usd(9) } }));
  assert.match(r, /\$0 over 0 tasks/);
  assert.match(r, /Counted today, turn by turn: \$0\.$/m);
  assert.match(r, /Over budget: none\./);
  assert.match(r, /Dispatcher, not in the totals \(by month\): 2026-12 \$4\.00\.$/);
  assert.doesNotMatch(r, /By repo|Top/);
});

test('usageReport: on a Sunday the week starts the Monday before, also in the month before', () => {
  const sunday = new Date(2026, 10, 1, 12);
  const from = new Date(usageRange({ period: 'week' }, sunday).from);
  assert.deepEqual([from.getMonth(), from.getDate(), from.getHours()], [9, 26, 0]);
});

test('usageReport: the last 7 and 30 days start at midnight, today included', () => {
  const from = (period: '7d' | '30d') => { const d = new Date(usageRange({ period }, now).from); return [d.getMonth(), d.getDate(), d.getHours()]; };
  assert.deepEqual(from('7d'), [11, 13, 0]);
  assert.deepEqual(from('30d'), [10, 20, 0]);
  assert.match(usageRange({ period: '7d' }, now).label, /^the last 7 days \(2026-12-13 to 2026-12-19\)$/);
  assert.equal(usageRange({ period: '30d' }, now).to, now.getTime());
  // Last week's task is in both, with its whole cost.
  assert.equal(usageData(tasks, { period: '7d' }, env()).total?.costUsd, 16);
  assert.equal(usageData(tasks, { period: '30d' }, env()).total?.costUsd, 66);
});

test('usageReport: the tab and the text of the tool are made from one reading and agree', () => {
  const d = usageData(tasks, { period: '30d' }, env({ spendDay: { day: '2026-12-19', costUsd: 25 } }));
  const v = usageTab(d, '30d');
  const text = usageText(d, 'repo', 2);
  assert.equal(text, usageReport(tasks, { period: '30d', group: 'repo', top: 2 }, env({ spendDay: { day: '2026-12-19', costUsd: 25 } })));
  assert.match(text, /\$66\.00 over 4 tasks/);
  assert.deepEqual([v.tasks, v.spend.costUsd, v.spend.input, v.over, v.taskBudgetUsd], [4, 66, 4000, 2, 10]);
  assert.deepEqual(v.today, { costUsd: 25, budgetUsd: 20 });
  // The repository table has the text's groups, with the same sums.
  assert.deepEqual(v.groups.repo.rows.map((r) => [r.name, r.cost, r.n]), [['app', 63, 3], ['site', 3, 1]]);
  assert.match(text, /- app: \$63\.00, 3 tasks \(95%\)/);
  assert.equal(Math.round(v.groups.repo.rows[0].share * 100), 95);
});

test('usageReport: the tab lists the tasks by cost, and sums them by Worker, kind and account', () => {
  const v = usageTab(usageData(tasks, {}, env()), 'today');
  assert.deepEqual(v.groups.task.rows.map((r) => [r.name, r.cost, r.task?.id, r.task?.over]), [['Viewer', 12, 'T-1', true], ['Today cards', 3, 'T-2', false], ['Running now', 1, 'T-3', false]]);
  assert.deepEqual(v.groups.task.rows[0].task, { id: 'T-1', repo: 'app', worker: 'W-1', over: true });
  assert.deepEqual(v.groups.worker.rows.map((r) => [r.name, r.cost, r.n]), [['W-1', 13, 2], ['W-2', 3, 1]]);
  assert.deepEqual(v.groups.kind.rows.map((r) => [r.name, r.n]), [['code', 3]]);
  assert.deepEqual(v.accounts, { a1: 13, a2: 3 });
  assert.equal(v.groups.task.rows.reduce((s, r) => s + r.share, 0), 1);
});

test('usageReport: the kind of a task is read from what it keeps, of an old task from its kind and title', () => {
  assert.equal(kindOf(task({})), 'code');
  assert.equal(kindOf(task({ kind: 'other', title: 'Look into the slow start' })), 'research');
  assert.equal(kindOf(task({ kind: 'other', title: 'Look into the slow start', planFirst: true })), 'design');
  assert.equal(kindOf(task({ kind: 'other', title: 'Look into the slow start', mockupOf: 'T-9' })), 'code');
  // Design work: the task ran on the design model, its own or its Worker's, when that is not the Workers' model too.
  const kind = (over: Partial<Task>, e: Partial<UsageEnv>) => usageData([task({ kind: 'other', title: 'Look into the slow start', spend: usd(1), ...over })], {}, env(e)).tasks[0].kind;
  assert.equal(kind({ model: 'claude-fable-5-2' }, { designModel: 'claude-fable-5-2', workerModel: 'claude-opus-5-5' }), 'design');
  assert.equal(kind({}, { designModel: 'claude-opus-5-5', workerModel: 'claude-sonnet-5-5' }), 'design', "the Worker's model");
  assert.equal(kind({}, { designModel: 'claude-opus-5-5', workerModel: 'claude-opus-5-5' }), 'research', 'one model for both');
  assert.equal(kind({ model: 'claude-sonnet-5-5' }, { designModel: 'claude-opus-5-5', workerModel: 'claude-sonnet-5-5' }), 'research');
  const kinds = usageTab(usageData([task({ id: 'T-1', spend: usd(2) }), task({ id: 'T-2', kind: 'other', title: 'Look into the slow start', spend: usd(5) })], {}, env()), 'today').groups.kind.rows;
  assert.deepEqual(kinds.map((r) => [r.name, r.cost]), [['research', 5], ['code', 2]]);
});

test('usageReport: an empty period is zeros and no rows, and a long one lists its costliest tasks and sums the rest', () => {
  const none = usageTab(usageData([], {}, env()), 'today');
  assert.deepEqual([none.tasks, none.spend.costUsd, none.over, none.groups.task.rows.length, none.groups.task.more], [0, 0, 0, 0, null]);
  assert.deepEqual(none.accounts, {});
  const many = Array.from({ length: 2000 }, (_, i) => task({ id: `T-${i}`, title: `Task ${i}`, spend: usd(i + 1), repo: `r${i % 70}` }));
  const v = usageTab(usageData(many, {}, env({ taskBudgetUsd: 0 })), 'today');
  assert.equal(v.groups.task.rows.length, TAB_ROWS);
  assert.equal(v.groups.task.rows[0].name, 'Task 1999');
  assert.deepEqual(v.groups.task.more, { n: 1950, cost: (1950 * 1951) / 2 });
  assert.deepEqual([v.groups.repo.rows.length, v.groups.repo.more?.n], [TAB_ROWS, 20]);
  assert.equal(v.tasks, 2000);
});

test('usageReport: the tab takes its own periods and groups only', () => {
  assert.deepEqual(['today', '7d', '30d', 'week', '', undefined].map(isTabPeriod), [true, true, true, false, false, false]);
  assert.deepEqual(['task', 'worker', 'repo', 'kind', 'model'].map(isTabGroup), [true, true, true, true, false]);
});
