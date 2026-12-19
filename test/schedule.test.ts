import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dueToStart, localStamp, nextScheduleIn, parseStartAt, SCHEDULE_TICK_MAX } from '../src/shared/schedule';
import { stampQueued } from '../src/shared/queue';

const NOW = new Date(2026, 11, 19, 10, 0, 0).getTime();
const at = (s: string) => {
  const r = parseStartAt(s, NOW);
  return 'at' in r ? localStamp(r.at) : r.error;
};

test('schedule: a local date and time, a bare time (today, else tomorrow) and a zoned time are read', () => {
  assert.equal(at('2026-12-20 09:30'), '2026-12-20 09:30');
  assert.equal(at('2026-12-20T09:30'), '2026-12-20 09:30');
  assert.equal(at('14:00'), '2026-12-19 14:00');
  assert.equal(at('09:00'), '2026-12-20 09:00');
  const z = parseStartAt('2026-12-20T00:00:00Z', NOW);
  assert.ok('at' in z && z.at === '2026-12-20T00:00:00.000Z');
});

test('schedule: unreadable, impossible, past and far-off times are refused with why', () => {
  assert.match(at('tomorrow morning'), /not a date and time/);
  assert.match(at('2026-02-30 09:00'), /not a date and time/);
  assert.match(at('2026-12-18 09:00'), /in the past/);
  assert.match(at('2028-01-01 09:00'), /more than a year ahead/);
});

test('schedule: due tasks are the held ones whose time came; the next look is capped', () => {
  const tasks = [
    { id: 'T-1', status: 'queued' as const, held: true, startAt: new Date(NOW - 1000).toISOString() },
    { id: 'T-2', status: 'queued' as const, held: true, startAt: new Date(NOW + 5000).toISOString() },
    { id: 'T-3', status: 'queued' as const, held: false, startAt: new Date(NOW - 1000).toISOString() },
    { id: 'T-4', status: 'running' as const, held: true, startAt: new Date(NOW - 1000).toISOString() },
  ];
  assert.deepEqual(dueToStart(tasks, NOW).map((x) => x.id), ['T-1']);
  assert.equal(nextScheduleIn(tasks, NOW + 2000), 0);
  assert.equal(nextScheduleIn([tasks[1]!], NOW), 5000);
  assert.equal(nextScheduleIn([{ ...tasks[1]!, startAt: new Date(NOW + 3_600_000).toISOString() }], NOW), SCHEDULE_TICK_MAX);
  assert.equal(nextScheduleIn([tasks[2]!], NOW), null);
});

test('schedule: a task that leaves the queue loses its start time with its hold', () => {
  const x = { status: 'running' as const, updatedAt: '', queuedSince: '2026-12-19', held: true, startAt: '2026-12-20T00:00:00Z' };
  assert.equal(stampQueued([x]), true);
  assert.equal(x.held, false);
  assert.equal(x.startAt, null);
});
