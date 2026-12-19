import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tasksIn, usageRange, usageReport, type UsageEnv } from '../src/shared/usageReport';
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
