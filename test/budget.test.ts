import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDay, clampBudget, dayOver, localDay, taskBudget, taskOver } from '../src/shared/budget';
import type { Spend } from '../src/shared/spend';

const cost = (costUsd: number): Spend => ({ costUsd, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

test('budget: a task is held to its own budget, else the default; 0 is none', () => {
  assert.equal(taskBudget({ budgetUsd: 5 }, 20), 5);
  assert.equal(taskBudget({}, 20), 20);
  assert.equal(taskBudget({}, 0), 0);
  assert.equal(clampBudget('abc'), 0);
  assert.equal(clampBudget(-3), 0);
  assert.equal(clampBudget(0.4), 0.4);
  assert.equal(clampBudget(2.555), 2.56);
});

test('budget: a task over its budget is told once', () => {
  assert.equal(taskOver({ spend: cost(21) }, 20), true);
  assert.equal(taskOver({ spend: cost(21), overBudget: true }, 20), false);
  assert.equal(taskOver({ spend: cost(19) }, 20), false);
  assert.equal(taskOver({ spend: cost(99) }, 0), false);
});

test('budget: the day adds up turns and starts again on a new day', () => {
  const d = addDay(addDay(null, '2026-12-19', cost(3)), '2026-12-19', cost(4));
  assert.deepEqual(d, { day: '2026-12-19', costUsd: 7 });
  assert.deepEqual(addDay({ ...d, warned: true }, '2026-12-20', cost(1)), { day: '2026-12-20', costUsd: 1 });
  assert.equal(localDay(new Date(2026, 0, 5, 23, 0)), '2026-01-05');
});

test('budget: the day over its budget is told once', () => {
  assert.equal(dayOver({ day: 'd', costUsd: 51 }, 50), true);
  assert.equal(dayOver({ day: 'd', costUsd: 51, warned: true }, 50), false);
  assert.equal(dayOver({ day: 'd', costUsd: 51 }, 0), false);
});
