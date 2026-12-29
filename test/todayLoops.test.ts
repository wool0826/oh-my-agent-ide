import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editNote } from '../src/shared/summaryEdit';
import { applyNotes, changeSig, countRows, dayDigest, dayGroups, dayKey, noteFor, noteParts, rowsOf, staleTopics, taskDays, topicSig, type DayNotes } from '../src/shared/today';
import { addOnDay, dayLoops, dayWork, ownWork, usdOn } from '../src/shared/todayLoops';
import { loopView } from '../src/shared/loops';
import type { Loop, LoopAuto, Task } from '../src/shared/types';
import { freshLoop, loopTask } from './loopFixtures';

// Local times, so the day a test means does not depend on the machine's zone.
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString();
const NOW = new Date(2026, 11, 28, 18);
const D27 = '2026-12-27', D28 = '2026-12-28';

const loop = (patch: Partial<Loop>, createdAt: string): LoopAuto => {
  const a = freshLoop();
  a.title = 'Improve it';
  a.createdAt = createdAt;
  Object.assign(a.loop, patch);
  return a;
};
const done = (id: string, end: string, round: number, patch: Partial<Task> = {}) => {
  const x = loopTask(id, { status: 'done', finishedAt: end, updatedAt: end, createdAt: end, summary: `${id} done.`, topic: 'Viewer', ...patch }, round);
  return { ...x, change: { area: 'a', what: 'w', sig: changeSig(x) } };
};
const own = (id: string, end: string, patch: Partial<Task> = {}) => done(id, end, 1, { loop: null, ...patch });
const view = (a: LoopAuto, tasks: Task[], day: string, now = NOW) => {
  const l = [loopView(a, tasks, [])];
  const d = dayWork(tasks, day, now, l);
  return { d, x: dayLoops(d, l, tasks, now)[0] };
};
const ids = (list: readonly Task[]) => list.map((x) => x.id).sort();

/** Rounds 1 and 2 on the 27th, round 2 past midnight, round 3 on the 28th. */
const twoDays = () => loop({
  state: 'ended', why: 'rounds', endedAt: at(28, 9),
  rounds: [
    { n: 1, startedAt: at(27, 20), endedAt: at(27, 22), rejected: [{ title: 'A', why: 'no' }] },
    { n: 2, startedAt: at(27, 22), endedAt: at(28, 1), skipped: [{ title: 'B', why: 'later' }] },
    { n: 3, startedAt: at(28, 1), endedAt: at(28, 9) },
  ],
}, at(27, 20));
const twoDaysTasks = () => [
  done('T-1', at(27, 21), 1), done('T-2', at(27, 21, 30), 1), done('T-3', at(27, 23), 2),
  done('T-4', at(28, 0, 30), 2), done('T-5', at(28, 3), 3), done('T-6', at(28, 4), 3, { status: 'failed' }), done('T-7', at(28, 8), 3),
];

test('today loops: a loop over several days is split by day, a round past midnight too', () => {
  const tasks = twoDaysTasks();
  const first = view(twoDays(), tasks, D27).x;
  assert.deepEqual([ids(first.tasks), first.total, first.split], [['T-1', 'T-2', 'T-3'], 7, true]);
  assert.deepEqual(first.parts.map((p) => [p.round.n, p.here, ids(p.tasks), p.away]), [
    [1, true, ['T-1', 'T-2'], []], [2, true, ['T-3'], [{ day: D28, n: 1 }]], [3, false, [], [{ day: D28, n: 3 }]],
  ]);
  const second = view(twoDays(), tasks, D28).x;
  assert.deepEqual([ids(second.tasks), second.total], [['T-4', 'T-5', 'T-6', 'T-7'], 7]);
  assert.deepEqual(second.parts.map((p) => [p.round.n, p.here, p.away]), [[1, false, [{ day: D27, n: 2 }]], [2, true, [{ day: D27, n: 1 }]], [3, true, []]]);
});

test('today loops: what a round turned down or left out counts once, on the day the round ended', () => {
  const tasks = twoDaysTasks();
  const [first, second] = [D27, D28].map((day) => view(twoDays(), tasks, day).x);
  assert.deepEqual([first.rejected, first.skipped], [1, 0]);
  assert.deepEqual([second.rejected, second.skipped], [0, 1]);
});

test('today loops: every task of the day is in one section, and the totals stay', () => {
  const tasks = [...twoDaysTasks(), own('T-8', at(28, 5)), own('T-9', at(28, 6), { topic: 'Other' }), loopTask('T-10', { startedAt: at(28, 7) }, 3), loopTask('T-11', { status: 'queued' }, 3)];
  const plain = dayDigest(tasks, D28, NOW);
  const { d, x } = view(twoDays(), tasks, D28);
  const all = d.topics.flatMap(rowsOf);
  assert.deepEqual(ids(all), ids(plain.topics.flatMap(rowsOf)));
  assert.equal(new Set(ids(all)).size, all.length);
  assert.deepEqual([d.done, d.merged, ids(d.running), countRows(all)], [plain.done, plain.merged, ids(plain.running), countRows(plain.topics.flatMap(rowsOf))]);
  const cards = dayGroups(ownWork(d), 'topic', null);
  assert.deepEqual(cards.map((g) => [g.name, ids(g.rows)]), [['Other', ['T-9']], ['Viewer', ['T-8']]]);
  assert.deepEqual(ids(x.tasks), ['T-10', 'T-11', 'T-4', 'T-5', 'T-6', 'T-7']);
});

test('today loops: a day without a loop is the plain digest', () => {
  const tasks = [...twoDaysTasks(), own('T-8', at(26, 5))];
  const { d, x } = view(twoDays(), tasks, '2026-12-26');
  assert.equal(x, undefined);
  assert.deepEqual(d, dayDigest(tasks, '2026-12-26', NOW));
  const none = [own('T-8', at(28, 5))];
  assert.deepEqual(dayWork(none, D28, NOW, []), dayDigest(none, D28, NOW));
});

test('today loops: a task of a loop that is gone is the user\'s own', () => {
  assert.deepEqual(dayWork(twoDaysTasks(), D28, NOW, []), dayDigest(twoDaysTasks(), D28, NOW));
});

test('today loops: a task picked after the loop was over is in its round, and not in its cost', () => {
  const a = twoDays();
  const tasks = [...twoDaysTasks(), own('T-20', at(28, 12), { loopPick: { id: a.id, round: 3 }, spend: { costUsd: 9 } as Task['spend'] })];
  const { d, x } = view(a, tasks, D28);
  assert.ok(ids(x.parts[2]!.tasks).includes('T-20'));
  assert.equal(x.total, 8);
  assert.equal(x.usd, 0);
  assert.deepEqual(ownWork(d).topics, []);
});

test('today loops: stopped and cancelled tasks are on no day, and a round without tasks goes to the day it ended', () => {
  const a = twoDays();
  const { x } = view(a, [done('T-5', at(28, 3), 3), done('T-6', at(28, 3), 3, { status: 'cancelled' })], D28);
  assert.equal(x.total, 1);
  assert.deepEqual(x.parts.map((p) => [p.round.n, p.here, p.away]), [[1, false, [{ day: D27, n: 0 }]], [2, true, []], [3, true, []]]);
});

test('today loops: a waiting card shows with the loop of today, not on every day after one that is over', () => {
  const a = twoDays();
  a.loop.cards = [{ id: 'D-1', round: 3, title: 'Which?' }];
  const wait = (now: Date, tasks: Task[]) => {
    const l = [loopView(a, tasks, [{ id: 'D-1', status: 'pending' }] as unknown as Parameters<typeof loopView>[2])];
    return dayLoops(dayWork(tasks, dayKey(now), now, l), l, tasks, now)[0];
  };
  assert.deepEqual(wait(NOW, twoDaysTasks())!.parts[2]!.waiting.map((c) => c.id), ['D-1']);
  assert.equal(wait(new Date(2026, 11, 29, 9), twoDaysTasks()), undefined);
});

test('today loops: what was spent is split by the day and the round it was kept for', () => {
  const a = twoDays();
  a.loop.turnUsd = 1.5;
  a.loop.rounds[1]!.turnUsd = { [D27]: 0.5, [D28]: 0.25 };
  const tasks = [
    done('T-1', at(27, 21), 1, { spend: { costUsd: 2 } as Task['spend'] }),
    done('T-4', at(28, 0, 30), 2, { spend: { costUsd: 3 } as Task['spend'], spendDays: { [D27]: 1, [D28]: 2 } }),
  ];
  const [first, second] = [D27, D28].map((day) => view(a, tasks, day).x);
  assert.deepEqual([first.usd, first.parts.map((p) => p.usd)], [3.5, [2, 1.5]]);
  assert.deepEqual([second.usd, second.parts.map((p) => p.usd)], [2.25, [0, 2.25]]);
  // 0.75 of its turns was spent before that was kept by day: part of the total only.
  assert.equal(second.totalUsd, 6.5);
});

test('today loops: the day has the spend of a stopped task and of a round that made no task yet', () => {
  const a = twoDays();
  a.loop.rounds[2]!.turnUsd = { [D28]: 2 };
  const tasks = [done('T-4', at(28, 0, 30), 2), done('T-9', at(28, 3), 2, { status: 'cancelled', spend: { costUsd: 5 } as Task['spend'], spendDays: { [D28]: 5 } })];
  const { x } = view(a, tasks, D28);
  assert.deepEqual([x.usd, x.total, x.parts.map((p) => p.round.n)], [7, 1, [1, 2]]);
});

test('today loops: a loop finished before that was kept shows its whole cost on its one day', () => {
  const a = loop({ state: 'ended', why: 'rounds', endedAt: at(28, 9), turnUsd: 1, rounds: [{ n: 1, startedAt: at(28, 7), endedAt: at(28, 9) }] }, at(28, 7));
  const { x } = view(a, [done('T-1', at(28, 8), 1, { spend: { costUsd: 2 } as Task['spend'] })], D28);
  assert.deepEqual([x.split, x.usd, x.totalUsd, x.parts[0]!.usd, ids(x.tasks)], [false, 3, 3, 2, ['T-1']]);
});

test('today loops: a task ends one day and merges the next: on both days, its old cost on the first only', () => {
  const x = done('T-1', at(27, 23), 1, { mergedAt: at(28, 2), prUrl: 'https://github.com/o/r/pull/1', prState: 'MERGED', spend: { costUsd: 2 } as Task['spend'] });
  assert.deepEqual(taskDays(x, NOW), [D27, D28]);
  assert.deepEqual([usdOn(x, D27, NOW), usdOn(x, D28, NOW)], [2, 0]);
  assert.deepEqual(addOnDay(addOnDay(undefined, D27, 1), D27, 2), { [D27]: 3 });
});

const NOTE = 'Summary of both.';
const noteOf = (tasks: Task[], day: string): DayNotes => Object.fromEntries(dayDigest(tasks, day, NOW).topics.map((t) => [t.key, { sig: topicSig(t), text: `${NOTE} ${t.tasks.map((x) => x.id).join(' ')}`, at: at(28, 1) }]));

test('today loops: today the loop and what is left of its topic are summarised each by itself', () => {
  const tasks = [...twoDaysTasks(), own('T-8', at(28, 5))];
  const { d } = view(twoDays(), tasks, D28);
  assert.deepEqual(staleTopics(d, noteOf(tasks, D28)).map((t) => [t.name, ids(t.tasks)]).sort(), [['Improve it', ['T-4', 'T-5', 'T-6', 'T-7']], ['Viewer', ['T-8']]]);
});

test('today loops: an earlier day keeps the summary written of both, and asks for no new one', () => {
  const tasks = [...twoDaysTasks(), own('T-8', at(27, 5))];
  const notes = noteOf(tasks, D27);
  const { d } = view(twoDays(), tasks, D27);
  assert.deepEqual(staleTopics(d, notes), []);
  const mixed = d.topics.find((t) => t.name === 'Viewer')!;
  assert.match(noteFor(mixed, notes)!.text, /both/);
  assert.deepEqual(noteParts(noteFor(mixed, notes)!.text, mixed).flatMap((p) => ('task' in p ? [p.task] : [])), []);
  assert.equal(noteFor(d.topics.find((t) => t.key === 'l:loop-a')!, notes), null);
  // The user asks: each gets its own.
  const again = staleTopics(d, notes, true);
  assert.equal(again.length, 2);
  const next = applyNotes(notes, again, { topics: again.map((t) => ({ key: t.key, text: `Own of ${t.name}` })) }, at(28, 2), true);
  assert.deepEqual(d.topics.map((t) => noteFor(t, next)?.text).sort(), ['Own of Improve it', 'Own of Viewer']);
});

test('today loops: a loop of an earlier day keeps its own summary when a task changed after midnight', () => {
  const { d } = view(twoDays(), twoDaysTasks(), D27);
  const notes: DayNotes = { 'l:loop-a': { sig: 'T-9|run', text: 'As of 23:00.', at: at(27, 23) } };
  assert.equal(noteFor(d.topics[0]!, notes)!.text, 'As of 23:00.');
  assert.deepEqual(staleTopics(d, notes), []);
  assert.equal(staleTopics(d, notes, true).length, 1);
});

test('today loops: of two loops with one title a summary is corrected by the id', () => {
  const [a, b] = [twoDays(), { ...twoDays(), id: 'loop-b' }];
  const tasks = [...twoDaysTasks(), done('T-30', at(28, 5), 1, { loop: { id: 'loop-b', round: 1, step: 0 } })];
  const d = dayWork(tasks, D28, NOW, [a, b]);
  assert.match((editNote(d, {}, 'Improve it', 'X.', at(28, 9)) as { error: string }).error, /loop-a, loop-b|loop-b, loop-a/);
  assert.deepEqual(Object.keys((editNote(d, {}, 'loop-b', 'X.', at(28, 9)) as { notes: DayNotes }).notes), ['l:loop-b']);
});

test('today loops: an earlier day whose topic was the loop alone shows its summary on the loop', () => {
  const tasks = twoDaysTasks();
  const notes = noteOf(tasks, D27);
  const { d } = view(twoDays(), tasks, D27);
  const t = d.topics[0]!;
  assert.match(noteFor(t, notes)!.text, /both/);
  // Corrected and undone, it reads as before.
  const now = at(28, 3);
  const edited = editNote(d, notes, 'improve it', 'Right.', now) as { notes: DayNotes };
  assert.equal(noteFor(t, edited.notes)!.text, 'Right.');
  const back = editNote(d, edited.notes, 'improve it', null, now) as { notes: DayNotes };
  assert.match(noteFor(t, back.notes)!.text, /both/);
});
