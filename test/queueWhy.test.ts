import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tr } from '../src/shared/i18n';
import type { Say } from '../src/shared/askWhy';
import { ordinal, queueLine, queuePlace, queueWhy, queueWhyText, type QueueCtx } from '../src/shared/queueWhy';
import type { Task } from '../src/shared/types';

const en: Say = (k, v) => tr('en', k, v);
const ko: Say = (k, v) => tr('ko', k, v);
const NOW = Date.parse('2026-11-22T12:00:00Z');
const iso = (minAgo: number) => new Date(NOW - minAgo * 60_000).toISOString();

const T = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `Task ${id}`, prompt: 'Do it', kind: 'code', repo: 'demo', workerId: `W-${id}`, status: 'running',
  branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: iso(60), updatedAt: iso(30),
  finishedAt: null, reviewSyncedAt: null, seenCommentIds: [], ...extra,
});
const slot = (id: string, minAgo: number) => T(id, { status: 'queued', queueReason: 'slot', updatedAt: iso(minAgo) });
const ctx = (tasks: Task[], extra: Partial<QueueCtx> = {}): QueueCtx => ({
  tasks, accounts: [], maxWorkers: 2, now: NOW, time: (ms) => new Date(ms).toISOString().slice(11, 16), ...extra,
});

test('queueWhy: only queued and blocked tasks have a reason', () => {
  assert.equal(queueWhy(en, T('A'), ctx([])), null);
  assert.equal(queueWhy(en, T('A', { status: 'pr_open' }), ctx([])), null);
});

test('queueWhy: a task waiting for a slot says n/max and its place in line', () => {
  const tasks = [T('R1'), T('R2'), slot('Q1', 20), slot('Q2', 5), slot('Q3', 10)];
  assert.deepEqual(queuePlace(tasks, 'Q2'), { pos: 3, total: 3 });
  assert.deepEqual(queuePlace(tasks, 'Q3'), { pos: 2, total: 3 });
  assert.equal(queuePlace(tasks, 'R1'), null);
  const q = queueWhy(en, tasks[4], ctx(tasks))!;
  assert.equal(q.why, 'Slots full · 2/2');
  assert.equal(q.starts, 'Slot frees · 2 of 3 in line');
  assert.equal(q.cancelled, false);
  assert.equal(queueWhyText(q), 'Slots full · 2/2 · Slot frees · 2 of 3 in line');
});

test('queueWhy: a free slot means it starts shortly', () => {
  const tasks = [T('R1'), slot('Q1', 3)];
  assert.equal(queueWhy(en, tasks[1], ctx(tasks))!.starts, 'Slot free · starting soon');
  // Its Worker already holds a slot (another task of it runs): it may start although all slots are taken.
  const own = [T('R1'), T('R2'), slot('Q1', 3)];
  own[2].workerId = 'W-R2';
  assert.equal(queueWhy(en, own[2], ctx(own))!.starts, 'Slot free · starting soon');
});

test('queueWhy: a usage limit names the account that resets first', () => {
  const q = T('L', { status: 'queued', queueReason: 'limit' });
  const accounts = [
    { label: 'Team A', limitedUntil: new Date(NOW + 90 * 60_000).toISOString() },
    { label: 'Team B', limitedUntil: new Date(NOW + 30 * 60_000).toISOString() },
  ];
  const r = queueWhy(en, q, ctx([q], { accounts }))!;
  assert.equal(r.why, 'All accounts at limit');
  assert.equal(r.starts, 'Team B limit reset · 12:30');
  // Tasks queued before slots existed have no reason and waited for a limit.
  assert.equal(queueWhy(en, { ...q, queueReason: undefined }, ctx([q], { accounts }))!.starts, r.starts);
});

test('queueWhy: once any account is free again the limit wait ends', () => {
  const q = T('L', { status: 'queued', queueReason: 'limit' });
  const accounts = [{ label: 'Team A', limitedUntil: new Date(NOW + 90 * 60_000).toISOString() }, { label: 'Team B', limitedUntil: iso(5) }];
  assert.equal(queueWhy(en, q, ctx([q], { accounts }))!.starts, 'Limit reset · starting soon');
  assert.equal(queueWhy(en, q, ctx([q]))!.starts, 'Limit reset · starting soon');
  // Going on still needs a slot.
  const full = [T('R1'), T('R2'), q];
  assert.equal(queueWhy(en, q, ctx(full, { accounts }))!.starts, 'Limit reset · waiting for a slot (2)');
});

test('queueWhy: with every account switched off it waits for one to be switched on', () => {
  const q = T('L', { status: 'queued', queueReason: 'limit' });
  const accounts = [{ label: 'Team A', limitedUntil: null, paused: true, pausedUntil: null }, { label: 'Team B', limitedUntil: null, paused: true, pausedUntil: null }];
  const r = queueWhy(en, q, ctx([q], { accounts }))!;
  assert.equal(r.why, 'All accounts off');
  assert.equal(r.starts, 'Account on in Settings');
  assert.equal(queueLine(en, q, ctx([q], { accounts }))!.text, 'waiting for an account');
  assert.equal(queueLine(ko, q, ctx([q], { accounts }))!.text, '계정 대기');
});

test('queueWhy: an hour off names when the account is back on', () => {
  const q = T('L', { status: 'queued', queueReason: 'limit' });
  const accounts = [
    { label: 'Team A', limitedUntil: null, paused: true, pausedUntil: null },
    { label: 'Team B', limitedUntil: null, paused: true, pausedUntil: new Date(NOW + 45 * 60_000).toISOString() },
  ];
  const r = queueWhy(en, q, ctx([q], { accounts }))!;
  assert.equal(r.why, 'All accounts off');
  assert.equal(r.starts, 'Team B back on · 12:45');
  // One account off and the other limited: the limit is what ends the wait.
  const mixed = [{ label: 'Team A', limitedUntil: null, paused: true, pausedUntil: null }, { label: 'Team B', limitedUntil: new Date(NOW + 30 * 60_000).toISOString() }];
  assert.equal(queueWhy(en, q, ctx([q], { accounts: mixed }))!.starts, 'Team B limit reset · 12:30');
});

test('queueWhy: an account switched back on ends the wait', () => {
  const q = T('L', { status: 'queued', queueReason: 'limit' });
  const accounts = [{ label: 'Team A', limitedUntil: null, paused: false, pausedUntil: null }, { label: 'Team B', limitedUntil: null, paused: true, pausedUntil: null }];
  assert.equal(queueWhy(en, q, ctx([q], { accounts }))!.starts, 'Limit reset · starting soon');
});

test('queueWhy: a task pinned to an account waits for that account only', () => {
  const q = T('P', { status: 'queued', queueReason: 'limit', account: 'a1' });
  const free = { id: 'b2', label: 'TEAM-B', limitedUntil: null, paused: false, pausedUntil: null };
  const off = [{ id: 'a1', label: 'TEAM-A', limitedUntil: null, paused: true, pausedUntil: null }, free];
  const r = queueWhy(en, q, ctx([q], { accounts: off }))!;
  assert.equal(r.why, 'TEAM-A only · off');
  assert.equal(r.starts, 'TEAM-A on in Settings');
  assert.equal(queueLine(en, q, ctx([q], { accounts: off }))!.text, 'when TEAM-A is switched on');
  assert.equal(queueLine(ko, q, ctx([q], { accounts: off }))!.text, 'TEAM-A 켜지면 시작');

  const hour = [{ ...off[0], pausedUntil: new Date(NOW + 45 * 60_000).toISOString() }, free];
  assert.equal(queueWhy(en, q, ctx([q], { accounts: hour }))!.starts, 'TEAM-A back on · 12:45');
  assert.equal(queueLine(en, q, ctx([q], { accounts: hour }))!.text, 'when TEAM-A is back on at 12:45');

  const limited = [{ id: 'a1', label: 'TEAM-A', limitedUntil: new Date(NOW + 30 * 60_000).toISOString() }, free];
  const l = queueWhy(en, q, ctx([q], { accounts: limited }))!;
  assert.equal(l.why, 'TEAM-A only · at limit');
  assert.equal(l.starts, 'TEAM-A limit reset · 12:30');
  assert.equal(queueLine(en, q, ctx([q], { accounts: limited }))!.text, 'when the TEAM-A limit resets at 12:30');

  // Back on: it starts shortly, or when a slot frees.
  const on = [{ id: 'a1', label: 'TEAM-A', limitedUntil: null, paused: false, pausedUntil: null }];
  assert.equal(queueWhy(en, q, ctx([q], { accounts: on }))!.starts, 'Limit reset · starting soon');
  assert.equal(queueLine(en, q, ctx([T('R1'), T('R2'), q], { accounts: on }))!.text, 'limit reset, waiting for a slot');
});

test('queueWhy: a blocked task follows the state of the task it waits for', () => {
  const b = T('B', { status: 'blocked', afterTaskId: 'D' });
  const run = (dep: Task | null) => queueWhy(en, b, ctx(dep ? [dep, b] : [b]))!;

  const open = run(T('D', { status: 'pr_open', prUrl: 'https://github.com/o/r/pull/12', prState: 'OPEN' }));
  assert.equal(open.why, 'Builds on D "Task D" · not merged');
  assert.equal(open.starts, 'After PR #12 merge · cancelled if closed');
  assert.equal(open.cancelled, false);

  const noPr = 'After D PR merge · or D done without PR';
  assert.equal(run(T('D', { status: 'running' })).starts, noPr);
  assert.equal(run(T('D', { status: 'queued', queueReason: 'slot' })).starts, noPr);
  assert.equal(run(T('D', { status: 'done', prUrl: 'https://github.com/o/r/pull/12', prState: 'MERGED' })).starts, 'PR #12 merged · starting soon');
  assert.equal(run(T('D', { status: 'done' })).starts, 'D done without PR · starting soon');

  // What afterDependency (decision 92) cancels it for.
  for (const dep of [T('D', { status: 'cancelled' }), T('D', { status: 'failed' }), T('D', { prUrl: 'https://github.com/o/r/pull/12', prState: 'CLOSED', status: 'done' })]) {
    const r = run(dep);
    assert.equal(r.cancelled, true, dep.status);
    assert.equal(r.starts, 'D ended without result · cancelled');
  }
  const gone = run(null);
  assert.equal(gone.cancelled, true);
  assert.equal(gone.why, 'Builds on D · not merged');
});

test('queueWhy: a task waiting on a local-only one names its merge, not a PR (T-0601)', () => {
  const b = T('B', { status: 'blocked', afterTaskId: 'D' });
  const repos = [{ name: 'demo', local: true }];
  const starts = (dep: Task, say = en) => queueWhy(say, b, ctx([dep, b], { repos }))!.starts;
  const line = (dep: Task, say = en) => queueLine(say, b, ctx([dep, b], { repos }))!.text;
  const running = T('D', { status: 'running' });
  const left = T('D', { status: 'done', toMerge: true });
  const merged = T('D', { status: 'done', toMerge: true, mergeCommit: 'fcea9bcf' });
  const nothing = T('D', { status: 'done', toMerge: false });
  assert.deepEqual([running, left, merged, nothing].map((d) => starts(d)), ['After D merge · or nothing to merge', 'After D merge', 'D merged · starting soon', 'D done, nothing to merge · starting soon']);
  assert.deepEqual([running, left].map((d) => starts(d, ko)), ['D 머지 후 · 머지할 것이 없어도 시작', 'D 머지 후']);
  assert.deepEqual([running, left, merged].map((d) => line(d)), ['starts after D', 'starts when D merges', 'starts shortly']);
  assert.equal(line(left, ko), 'D 머지되면 시작');
  // Work without a branch ends without a PR anywhere.
  assert.equal(starts(T('D', { kind: 'other', status: 'running' })), 'After D PR merge · or D done without PR');
});

test('queueWhy: a task queued again says what cancelling keeps', () => {
  const tasks = [T('R1'), T('R2')];
  const pr = slot('Q', 4);
  Object.assign(pr, { finishedAt: iso(40), prUrl: 'https://github.com/o/r/pull/7', prState: 'OPEN' });
  assert.equal(queueWhy(en, pr, ctx([...tasks, pr]))!.again, 'Ran once · cancel drops queued work only · PR #7 stays open');
  const done = slot('Q', 4);
  done.finishedAt = iso(40);
  assert.equal(queueWhy(en, done, ctx([...tasks, done]))!.again, 'Ran once · cancel drops queued work only');
  assert.equal(queueWhy(en, slot('Q', 4), ctx(tasks))!.again, null);
});

test('queueWhy: Korean text', () => {
  const tasks = [T('R1'), T('R2'), slot('Q1', 5)];
  const q = queueWhy(ko, tasks[2], ctx(tasks))!;
  assert.equal(q.why, '자리 가득 · 2/2');
  assert.equal(q.starts, '자리 나면 · 1개 중 1번째');
  const b = T('B', { status: 'blocked', afterTaskId: 'D' });
  assert.match(queueWhy(ko, b, ctx([T('D', { status: 'cancelled' }), b]))!.starts, /취소됨/);
});

test('queueWhy: with a free slot, why and starts agree instead of saying every slot is taken', () => {
  const tasks = [T('R1'), slot('Q1', 3)];
  const q = queueWhy(en, tasks[1], ctx(tasks))!;
  assert.equal(q.why, 'Slot freed · 1/2 in use');
  assert.doesNotMatch(q.why, /Slots full/);
});

test('queueWhy: Korean task ids and PR numbers are not followed by a particle that may not fit', () => {
  const b = T('B', { status: 'blocked', afterTaskId: 'T-0005' });
  const run = (dep: Task) => queueWhy(ko, b, ctx([dep, b]))!;
  const texts = [
    run(T('T-0005', { status: 'running' })).starts,
    run(T('T-0005', { status: 'done' })).starts,
    run(T('T-0005', { status: 'failed' })).starts,
    run(T('T-0005', { status: 'pr_open', prUrl: 'https://github.com/o/r/pull/12', prState: 'OPEN' })).starts,
    run(T('T-0005', { status: 'done', prUrl: 'https://github.com/o/r/pull/12', prState: 'MERGED' })).starts,
  ];
  for (const s of texts) assert.doesNotMatch(s, /(T-0005|#12)[이가은는을를]/, s);
});

test('queueLine: a task in line shows its place, and the first one that it is next', () => {
  const tasks = [T('R1'), T('R2'), slot('Q1', 20), slot('Q2', 5), slot('Q3', 10)];
  assert.deepEqual(queueLine(en, tasks[2], ctx(tasks)), { pos: 1, text: 'next, when a slot frees', cancelled: false });
  assert.deepEqual(queueLine(en, tasks[4], ctx(tasks)), { pos: 2, text: '2nd in line', cancelled: false });
  assert.deepEqual(queueLine(en, tasks[3], ctx(tasks)), { pos: 3, text: '3rd in line', cancelled: false });
  assert.equal(queueLine(ko, tasks[3], ctx(tasks))!.text, '3번째 차례');
  // A free slot: it keeps its place and starts shortly.
  const free = [T('R1'), slot('Q1', 3)];
  assert.deepEqual(queueLine(en, free[1], ctx(free)), { pos: 1, text: 'starts shortly', cancelled: false });
  assert.equal(queueLine(en, T('A'), ctx([])), null);
  // A task the list does not hold has no place, so two of them never both read as number 1.
  assert.equal(queueLine(en, slot('X', 1), ctx([T('R1'), T('R2')]))!.pos, null);
});

test('queueLine: a task held by a merge or a usage limit has no place in line', () => {
  const b = T('B', { status: 'blocked', afterTaskId: 'T-0005' });
  const line = (dep: Task) => queueLine(en, b, ctx([dep, b]))!;
  assert.deepEqual(line(T('T-0005', { status: 'running' })), { pos: null, text: 'starts after T-0005', cancelled: false });
  assert.deepEqual(line(T('T-0005', { status: 'pr_open', prUrl: 'https://github.com/o/r/pull/12', prState: 'OPEN' })), { pos: null, text: 'starts when PR #12 merges', cancelled: false });
  assert.deepEqual(line(T('T-0005', { status: 'done', prUrl: 'https://github.com/o/r/pull/12', prState: 'MERGED' })), { pos: null, text: 'starts shortly', cancelled: false });
  assert.deepEqual(line(T('T-0005', { status: 'failed' })), { pos: null, text: 'cannot start: T-0005 ended without a merge', cancelled: true });

  const q = T('L', { status: 'queued', queueReason: 'limit' });
  const accounts = [{ label: 'Team A', limitedUntil: new Date(NOW + 90 * 60_000).toISOString() }, { label: 'Team B', limitedUntil: new Date(NOW + 30 * 60_000).toISOString() }];
  assert.deepEqual(queueLine(en, q, ctx([q], { accounts })), { pos: null, text: 'when the Team B limit resets at 12:30', cancelled: false });
  assert.equal(queueLine(en, q, ctx([q]))!.text, 'starts shortly');
  assert.equal(queueLine(en, q, ctx([T('R1'), T('R2'), q]))!.text, 'limit reset, waiting for a slot');
});

test('ordinal: English places in line', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th']);
});

test('queueWhy: a held task says manual start, with the merge it also waits for (T-0400)', () => {
  const held = T('H', { status: 'queued', queueReason: null, held: true, workerId: null });
  const after = T('A', { status: 'blocked', afterTaskId: 'D', held: true, workerId: null });
  const dep = T('D', { status: 'pr_open', prUrl: 'https://github.com/o/r/pull/7', prState: 'OPEN' });
  const tasks = [held, after, dep];
  assert.deepEqual(queueLine(en, held, ctx(tasks)), { pos: null, text: 'manual start', cancelled: false });
  assert.deepEqual(queueLine(en, after, ctx(tasks)), { pos: null, text: 'manual start · after D', cancelled: false });
  assert.equal(queueLine(ko, held, ctx(tasks))!.text, '수동 시작');
  const q = queueWhy(en, held, ctx(tasks))!;
  assert.equal(q.why, 'Held · manual start');
  assert.equal(q.starts, 'Start · or ask the Dispatcher');
  assert.equal(queueWhy(en, after, ctx(tasks))!.starts, 'Start · and D merged');
});

test('queueWhy: a held task whose dependency can never come shows it as cancelled (T-0400)', () => {
  const after = T('A', { status: 'blocked', afterTaskId: 'D', held: true, workerId: null });
  const dep = T('D', { status: 'failed' });
  assert.equal(queueLine(en, after, ctx([after, dep]))!.cancelled, true);
  assert.equal(queueWhy(en, after, ctx([after, dep]))!.cancelled, true);
});

test('queueWhy: a scheduled task shows its start time, also when it waits for a merge too', () => {
  const at = '2026-11-23T00:00:00Z';
  const q = T('T-1', { status: 'queued', held: true, startAt: at });
  const dep = T('T-0', { status: 'running' });
  const b = T('T-2', { status: 'blocked', held: true, startAt: at, afterTaskId: 'T-0' });
  const c = ctx([q, dep, b]);
  assert.equal(queueLine(en, q, c)!.text, 'starts 00:00');
  assert.equal(queueLine(ko, b, c)!.text, '00:00 시작 · T-0 이후');
  assert.equal(queueWhy(en, q, c)!.starts, '00:00 · or Start');
});

test('queueWhy: a task held near the usage limit says so, with the time of the first reset (T-0579)', () => {
  const q = T('Q', { status: 'queued', queueReason: 'limit', workerId: null, usageHold: '2026-11-22T13:05:00Z' });
  assert.deepEqual(queueLine(en, q, ctx([q])), { pos: null, text: 'limit · 13:05', cancelled: false });
  assert.equal(queueLine(ko, q, ctx([q]))!.text, '한도 · 13:05');
  const why = queueWhy(en, q, ctx([q]))!;
  assert.equal(why.why, 'Near the usage limit');
  assert.equal(why.starts, 'Limit reset · 13:05');
  // The user's own hold is said first.
  assert.notEqual(queueLine(en, { ...q, held: true }, ctx([q]))!.text, 'limit · 13:05');
});
