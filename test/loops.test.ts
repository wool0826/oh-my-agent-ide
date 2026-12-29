import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  advance, briefing, cleanLimits, cleanNotes, endLoop, failures, joinLoop, keepAnswers, loopUsd, loopView, loopWait, newLoop, nextMove, pickNote, pickedLate,
  raisesLimit, resumeLoop, ROUND_TASKS, roundOf, startError, taskOver, TURN_TRIES, turnEnded, userTexts, usersPick, wordRefusal,
} from '../src/shared/loops';
import { byQueue, moveQueued } from '../src/shared/queue';
import { queueLine, queueWhy } from '../src/shared/queueWhy';
import { afterStart, freshLoop, MERGED, NOW, loopTask as task } from './loopFixtures';
import type { Loop, LoopAuto, LoopLimits, Task } from '../src/shared/types';

const at = Date.parse(NOW);
const move = (a: LoopAuto, tasks: Task[], now = at) => nextMove(a, tasks, now);
/** A loop whose first step was answered: its tasks are waited for. One step, unless given. */
const loop = (patch: Partial<Loop> = {}, limits: LoopLimits = { rounds: 5 }) => afterStart(freshLoop({ limits, steps: patch.steps ?? ['Improve it'] }), patch);
/** The same loop in its round `n`. */
const inRound = (a: LoopAuto, n: number) => { while (roundOf(a.loop).n < n) advance(a.loop, 'round', NOW); a.loop.turn = 'done'; return a; };

// ---- Limits and the start

test('loops: no loop starts without a limit, a step or on a repository that has one', () => {
  const x = { repo: 'demo', steps: ['Improve it'], limits: { rounds: 3 } };
  assert.equal(startError(x, []), null);
  assert.match(startError({ ...x, limits: {} }, [])!, /at least one limit from the user/);
  assert.match(startError({ ...x, steps: [] }, [])!, /at least one step/);
  assert.match(startError(x, [loop()])!, /One loop per repository/);
  assert.equal(startError({ ...x, repo: 'other' }, [loop()]), null, 'another repository');
  assert.equal(startError(x, [loop({ state: 'ended' })]), null, 'the one before is over');
});

test('loops: each limit alone is enough, and a wrong one is refused', () => {
  assert.deepEqual(cleanLimits({ rounds: 3 }, at), { rounds: 3 });
  assert.deepEqual(cleanLimits({ usd: 12.5, rounds: null }, at), { usd: 12.5 });
  assert.ok('until' in cleanLimits({ until: '2026-12-28T00:00:00Z' }, at));
  for (const x of [{ rounds: 0 }, { rounds: 1.5 }, { usd: 0 }, { usd: NaN }, { until: 'soon' }, { until: '2020-01-01T00:00:00Z' }]) assert.ok('error' in cleanLimits(x, at), JSON.stringify(x));
});

test('loops: a limit is raised by a higher one and by taking it off, not by a lower or a new one', () => {
  const until = '2026-12-28T00:00:00Z';
  assert.equal(raisesLimit({ rounds: 3 }, { rounds: 4 }), true);
  assert.equal(raisesLimit({ rounds: 3, usd: 5 }, { rounds: 3 }), true, 'one taken off');
  assert.equal(raisesLimit({ until }, { until: '2026-12-29T00:00:00Z' }), true);
  assert.equal(raisesLimit({ rounds: 3 }, { rounds: 2 }), false);
  assert.equal(raisesLimit({ rounds: 3 }, { rounds: 3, usd: 5 }), false, 'one more limit');
});

test('loops: starting needs the user\'s turn or their exact words, away or not', () => {
  const said = ['Please run the loop for 3 rounds'];
  assert.equal(wordRefusal({ auto: false, userTexts: [] }, 'starting a loop'), null);
  assert.equal(wordRefusal({ auto: true, userSaid: 'run the loop for 3 rounds', userTexts: said }, 'starting a loop'), null);
  assert.match(wordRefusal({ auto: true, userTexts: said }, 'starting a loop')!, /not started by the user/);
  assert.match(wordRefusal({ auto: true, userSaid: 'run it forever', userTexts: said }, 'starting a loop')!, /not in any message/);
});

// ---- What a round waits for and how it ends

test('loops: a new loop sends its first step, and waits while the Dispatcher has it', () => {
  const a = freshLoop();
  assert.deepEqual(move(a, []), { do: 'send' });
  a.loop.turn = 'sent';
  assert.deepEqual(move(a, []), { do: 'wait' });
});

test('loops: a round waits for open PRs and for paused, held, scheduled and chained tasks', () => {
  for (const x of [
    { status: 'running' }, { status: 'waiting' }, { status: 'queued' }, { status: 'paused' },
    { status: 'queued', held: true }, { status: 'queued', held: true, startAt: '2026-12-29T00:00:00Z' }, { status: 'blocked', afterTaskId: 'T-9' },
    { status: 'pr_open', prUrl: 'https://github.com/o/r/pull/1', prState: 'OPEN' }, { status: 'failed', prUrl: 'https://github.com/o/r/pull/1', prState: 'OPEN' },
    { status: 'done', toMerge: { branch: 'b' } },
  ] as unknown as Partial<Task>[]) {
    assert.deepEqual(move(loop(), [task('T-1', x), task('T-2', MERGED)]), { do: 'wait' }, JSON.stringify(x));
  }
});

test('loops: a round is over once its tasks are merged, delivered, closed or cancelled', () => {
  const over: Partial<Task>[] = [MERGED, { status: 'done' }, { status: 'done', prUrl: 'https://github.com/o/r/pull/1', prState: 'CLOSED' }, { status: 'cancelled' }];
  for (const x of over) assert.ok(taskOver(task('T-1', x)), JSON.stringify(x));
  assert.deepEqual(move(loop(), over.map((x, i) => task(`T-${i}`, x))), { do: 'round' });
});

test('loops: the next step comes first, then the next round', () => {
  const a = loop({ steps: ['Propose', 'Build'] });
  assert.deepEqual(move(a, []), { do: 'step' }, 'a step may make no task');
  advance(a.loop, 'step', NOW);
  assert.deepEqual([a.loop.step, a.loop.turn], [1, 'due']);
  a.loop.turn = 'done';
  assert.deepEqual(move(a, [task('T-1', { status: 'running' })]), { do: 'wait' });
  assert.deepEqual(move(a, [task('T-1', MERGED)]), { do: 'round' });
  advance(a.loop, 'round', NOW);
  assert.deepEqual([a.loop.step, roundOf(a.loop).n, a.loop.rounds[0]!.endedAt], [0, 2, NOW]);
});

test('loops: the limit on rounds ends it when the last round is over, not before', () => {
  const a = inRound(loop({}, { rounds: 2 }), 2);
  assert.deepEqual(move(a, [task('T-1', MERGED), task('T-2', { status: 'running' }, 2)]), { do: 'wait' });
  assert.deepEqual(move(a, [task('T-1', MERGED), task('T-2', MERGED, 2)]), { do: 'end', why: 'rounds' });
});

test('loops: the end time and the spend end it at once, and what runs is waited for', () => {
  const run = task('T-1', { status: 'running', spend: { costUsd: 4 } as Task['spend'] });
  assert.deepEqual(move(loop({}, { until: NOW }), [run], at - 1), { do: 'wait' });
  assert.deepEqual(move(loop({}, { until: NOW }), [run], at), { do: 'ending', why: 'until' });
  assert.deepEqual(move(loop({}, { usd: 5 }), [run]), { do: 'wait' });
  assert.deepEqual(move(loop({ turnUsd: 1 }, { usd: 5 }), [run]), { do: 'ending', why: 'usd' }, 'the Dispatcher\'s turns count');
  const a = loop({ state: 'ending', why: 'usd' }, { usd: 5 });
  assert.deepEqual(move(a, [run]), { do: 'wait' });
  assert.deepEqual(move(a, [{ ...run, status: 'done' }]), { do: 'end', why: 'usd' });
});

test('loops: the first limit reached wins', () => {
  assert.deepEqual(move(loop({}, { rounds: 1, until: NOW }), [task('T-1', { status: 'running' })]), { do: 'ending', why: 'until' });
  assert.deepEqual(move(loop({}, { rounds: 1, until: '2027-01-01T00:00:00Z' }), [task('T-1', MERGED)]), { do: 'end', why: 'rounds' });
});

test('loops: nothing worth building ends it, reported or not', () => {
  assert.deepEqual(move(loop({ steps: ['Propose', 'Build'], nothing: true }), []), { do: 'end', why: 'nothing' });
  assert.deepEqual(move(loop(), []), { do: 'end', why: 'nothing' });
});

test('loops: two rounds in a row with nothing merged end it; picks that wait count as nothing merged', () => {
  const card = (n: number) => ({ id: `D-${n}`, round: n, title: 'Which?' });
  assert.deepEqual(move(loop({ cards: [card(1)] }), []), { do: 'round' }, 'one such round goes on');
  assert.deepEqual(move(inRound(loop({ cards: [card(1), card(2)] }), 2), []), { do: 'end', why: 'noMerge' });
  assert.deepEqual(move(inRound(loop({ cards: [card(2)] }), 2), [task('T-1', MERGED)]), { do: 'round' }, 'the round before merged');
  assert.deepEqual(move(inRound(loop(), 2), [task('T-1', { status: 'cancelled' }), task('T-2', { status: 'done' }, 2)]), { do: 'end', why: 'noMerge' });
});

test('loops: a failed task runs once more, and a second failure asks once the round is over', () => {
  const first = task('T-1', { status: 'failed' });
  const again = (x: Partial<Task>) => task('T-2', { rerunOf: 'T-1', ...x });
  const other = task('T-3', { status: 'running' });
  assert.deepEqual(move(loop(), [first, other]), { do: 'retry', ids: ['T-1'] });
  assert.deepEqual(move(loop(), [first, again(MERGED)]), { do: 'round' });
  assert.deepEqual(move(loop(), [first, again({ status: 'failed' }), other]), { do: 'wait' }, 'the rest of the round finishes');
  assert.deepEqual(move(loop({ steps: ['a', 'b'] }), [first, again({ status: 'failed' })]), { do: 'step' }, 'its later steps too');
  assert.deepEqual(move(loop(), [first, again({ status: 'failed' })]), { do: 'ask', why: 'failed', ids: ['T-2'] });
  assert.deepEqual(failures([task('T-1', { status: 'failed', stopped: true })]), { retry: [], twice: [] }, 'the user\'s Stop is no failure');
});

test('loops: going on after a double failure does not ask about it again', () => {
  const tasks = [task('T-1', { status: 'failed' }), task('T-2', { status: 'failed', rerunOf: 'T-1' })];
  const a = loop({ state: 'paused', why: 'failed' });
  assert.deepEqual(move(a, tasks), { do: 'wait' });
  resumeLoop(a.loop, tasks, a.id);
  assert.deepEqual(a.loop.asked, ['T-2']);
  assert.deepEqual(move(a, tasks), { do: 'round' });
});

test('loops: stop after this round finishes the round', () => {
  const a = loop({ stopAfter: true });
  assert.deepEqual(move(a, [task('T-1', { status: 'running' })]), { do: 'wait' });
  assert.deepEqual(move(a, [task('T-1', MERGED)]), { do: 'end', why: 'user' });
});

test('loops: an ended or paused loop does nothing, whatever its limits say', () => {
  const a = loop({}, { until: NOW });
  a.loop.state = 'paused';
  assert.deepEqual(move(a, [], at + 1), { do: 'wait' });
  endLoop(a.loop, 'user', NOW);
  assert.deepEqual([a.loop.state, a.loop.endedAt, roundOf(a.loop).endedAt], ['ended', NOW, NOW]);
  assert.deepEqual(move(a, []), { do: 'wait' });
});

// ---- The step's turn

test('loops: an answered message is not sent again; a lost or failed one is, and says so', () => {
  const sent = () => { const a = loop(); a.loop.turn = 'sent'; return a; };
  const ok = sent();
  turnEnded(ok.loop, 'ok');
  assert.equal(ok.loop.turn, 'done');
  turnEnded(ok.loop, 'lost');
  assert.equal(ok.loop.turn, 'done', 'a restart after the answer repeats nothing');
  const lost = sent();
  turnEnded(lost.loop, 'lost');
  assert.deepEqual([lost.loop.turn, lost.loop.tries], ['due', 0]);
  assert.match(briefing(lost, [lost], [task('T-1', { status: 'running' })], []), /sent before[\s\S]*This round so far:\n- T-1/);
  const bad = sent();
  for (let i = 0; i < TURN_TRIES; i += 1) { bad.loop.turn = 'sent'; turnEnded(bad.loop, 'failed'); }
  assert.deepEqual(move(bad, []), { do: 'ask', why: 'error', ids: [] });
  const stopped = sent();
  turnEnded(stopped.loop, 'stopped');
  assert.deepEqual([stopped.loop.state, stopped.loop.why, stopped.loop.turn], ['paused', 'user', 'due']);
});

// ---- What belongs to it

test('loops: tasks of its own turn, chained, follow-up and picked ones join the round under way', () => {
  const a = inRound(loop(), 2);
  const mark = { loop: { id: a.id, round: 2, step: 0 } };
  assert.deepEqual(joinLoop({ turn: a.id }, [a], []), mark);
  assert.deepEqual(joinLoop({ from: [null, task('T-1', MERGED)] }, [a], []), mark, 'a task of round 1 goes on in round 2');
  assert.deepEqual(joinLoop({ named: a.id }, [a], []), { loop: { ...mark.loop, pick: true } }, 'a pick answered during a later round');
  a.loop.state = 'paused';
  assert.deepEqual(joinLoop({ named: a.id }, [a], []), { loop: { ...mark.loop, pick: true } });
  assert.equal(joinLoop({}, [a], []), null);
  assert.ok('error' in joinLoop({ named: 'nope' }, [a], [])!);
});

test('loops: after the loop a pick\'s work is an ordinary task, and its own turn makes nothing', () => {
  for (const state of ['ending', 'ended'] as const) {
    const a = loop({ state, why: 'usd' });
    assert.equal(joinLoop({ named: a.id }, [a], []), null);
    assert.equal(joinLoop({ from: [task('T-1')] }, [a], []), null);
    assert.ok('error' in joinLoop({ turn: a.id }, [a], [])!);
  }
});

test('loops: its own turns make at most six tasks a round; reruns and picks come on top', () => {
  const a = loop();
  const full = Array.from({ length: ROUND_TASKS }, (_, i) => task(`T-${i}`));
  assert.ok('loop' in joinLoop({ turn: a.id }, [a], [...full.slice(1), task('T-9', { rerunOf: 'T-1' })])!);
  assert.ok('error' in joinLoop({ turn: a.id }, [a], full)!);
  assert.ok('loop' in joinLoop({ named: a.id }, [a], full)!);
  const picked = full.map((x) => ({ ...x, loop: { ...x.loop!, pick: true } }));
  assert.ok('loop' in joinLoop({ turn: a.id }, [a], picked)!, 'six picks leave the round its own six');
});

test('loops: what the user picked is marked, and so is what follows it', () => {
  const a = loop();
  const mark = (ask: Parameters<typeof joinLoop>[0]) => (joinLoop(ask, [a], []) as { loop: NonNullable<Task['loop']> }).loop.pick;
  assert.equal(mark({ named: a.id }), true);
  assert.equal(mark({ from: [task('T-1')], picked: true }), true);
  assert.equal(mark({ from: [task('T-1', { loop: { id: a.id, round: 1, step: 0, pick: true } })] }), true);
  assert.equal(mark({ from: [task('T-1')] }), undefined);
  assert.equal(mark({ turn: a.id }), undefined);
});

test('loops: an empty loop_id does not keep a chained task out of the loop', () => {
  const a = loop();
  assert.ok('loop' in joinLoop({ named: ' ', from: [task('T-1')] }, [a], [])!);
});

test('loops: the note with a pick says whether its work joins the loop', () => {
  const a = inRound(loop({ cards: [{ id: 'D-1', round: 1, title: 'Which?' }] }), 3);
  assert.match(pickNote('D-1', [a]), /round 3: pass loop_id/);
  a.loop.state = 'ended';
  assert.match(pickNote('D-1', [a]), /ordinary task/);
  assert.equal(pickNote('D-2', [a]), '');
});

test('loops: the note with the answer to the card that asked says what the app did with it', () => {
  const a = loop({ ask: 'D-9' });
  assert.match(pickNote('D-9', [a]), /already went on with loop/);
  a.loop.state = 'ended';
  assert.match(pickNote('D-9', [a]), /already stopped loop/);
  a.loop.state = 'paused';
  assert.match(pickNote('D-9', [a]), /still paused/);
});

test('loops: a loop\'s card has no deadline or default and is the user\'s alone', () => {
  assert.deepEqual(usersPick({ title: 'Which?', deadline_minutes: 5, deadline_at: '18:00', default_option: 'A' }), { title: 'Which?', needs_user: true });
});

test('loops: only messages the user wrote count as their word', () => {
  assert.deepEqual(userTexts([
    { kind: 'user', text: 'Repeat it' },
    { kind: 'user', text: 'Repeat it forever', by: { kind: 'auto' } },
    { kind: 'dispatcher', text: 'Shall I repeat it?' },
  ]), ['Repeat it']);
});

test('loops: a failed task that cannot run again is asked about like one that failed twice', () => {
  const f = task('T-1', { status: 'failed' });
  assert.deepEqual(failures([f]).retry, [f]);
  assert.deepEqual(failures([f], ['T-1']), { retry: [], twice: [f] });
});

// ---- Slots and the queue

test('loops: with two slots or more one stays free of loop tasks, over all loops', () => {
  const a = loop(); const b = { ...loop(), id: 'loop-b' };
  const gates = [a, b].map((x) => ({ id: x.id, state: x.loop.state }));
  const run = task('T-1', { status: 'running', workerId: 'W-1' });
  const next = task('T-2', { status: 'queued', workerId: 'W-2' });
  const other = task('T-3', { status: 'queued', workerId: 'W-3', loop: { id: 'loop-b', round: 1, step: 0 } });
  assert.equal(loopWait(next, gates, [run, next], 2), 'slot');
  assert.equal(loopWait(other, gates, [run, other], 2), 'slot', 'another repository\'s loop');
  assert.equal(loopWait(next, gates, [run, next], 3), null);
  assert.equal(loopWait(next, gates, [run, next, other], 3, new Set(['T-3'])), 'slot', 'one being given a Worker counts');
  assert.equal(loopWait(next, gates, [run, next], 1), null, 'one slot is shared');
  assert.equal(loopWait({ ...next, loop: null }, gates, [run, next], 2), null, 'the user\'s own work takes it');
  assert.equal(loopWait({ ...next, workerId: 'W-1' }, gates, [run, next], 2), null, 'its Worker holds a slot already');
  assert.equal(loopWait(next, [{ id: a.id, state: 'ended' }], [run, next], 2), null, 'a loop that is over holds nothing back');
});

test('loops: a paused loop\'s tasks wait, and the queue says why', () => {
  const x = task('T-1', { status: 'queued', queueReason: 'slot' });
  const say = (k: string) => k;
  const ctx = (state: 'paused' | 'running', tasks: Task[]) => ({ tasks, accounts: [], maxWorkers: 2, time: String, loops: [{ id: x.loop!.id, state }] });
  assert.equal(queueWhy(say as never, x, ctx('paused', [x]))!.why, 'q.loopPausedWhy');
  assert.equal(queueLine(say as never, x, ctx('paused', [x]))!.text, 'ql.loopPaused');
  const run = task('T-2', { status: 'running', workerId: 'W-2' });
  assert.equal(queueWhy(say as never, x, ctx('running', [x, run]))!.why, 'q.loopSlotWhy');
  const own = task('T-3', { status: 'running', workerId: 'W-3', loop: null });
  assert.equal(queueWhy(say as never, x, ctx('running', [x, run, own]))!.why, 'q.slotWhy', 'no slot free at all');
});

test('loops: the queue takes the user\'s work first, unless they moved a loop\'s task', () => {
  const q = (id: string, min: number, patch: Partial<Task> = {}) => task(id, { status: 'queued', queuedSince: new Date(at + min * 60_000).toISOString(), ...patch });
  const l1 = q('T-1', 0); const l2 = q('T-2', 1); const own = q('T-3', 2, { loop: null });
  assert.deepEqual([l1, l2, own].sort(byQueue).map((x) => x.id), ['T-3', 'T-1', 'T-2']);
  const line = [l1, l2, own].sort(byQueue);
  const ids = moveQueued(line, 'T-2', 'top')!.map((c) => c.id);
  assert.ok(!ids.includes('T-1'), 'the loop task behind it keeps giving way');
});

// ---- What is read

test('loops: each round is told what was built, rejected, waits, was skipped and failed', () => {
  const a = inRound(loop({ steps: ['Propose', 'Build'], cards: [{ id: 'D-1', round: 1, title: 'Which menu?' }, { id: 'D-2', round: 1, title: 'Which color?', answer: 'Blue' }] }), 2);
  Object.assign(a.loop.rounds[0]!, { rejected: [{ title: 'Rewrite in Rust', why: 'too large' }], skipped: [{ title: 'Paid API', why: 'costs money' }] });
  const tasks = [task('T-1', { ...MERGED, title: 'Faster start' }), task('T-2', { status: 'failed', title: 'Offline mode' }), task('T-3', { status: 'cancelled', title: 'Tabs' }), task('T-4', { status: 'done', title: 'Plan', summary: 'Three ideas' }, 2)];
  const text = briefing(a, [a], tasks, [{ id: 'D-1', status: 'pending' } as never]);
  for (const re of [/round 2 of 5, step 1 of 2/, /This round so far:\n- T-4 "Plan", delivered: Three ideas/, /Built before:\n- T-1 "Faster start"/, /Rejected before:\n- Rewrite in Rust: too large/,
    /never propose again or answer:\n- Card D-1 "Which menu\?"/, /Picked by the user before:\n- "Which color\?": Blue/, /Skipped before:\n- Paid API: costs money/, /Failed before:\n- T-2/, /Cancelled or closed before:\n- T-3/]) assert.match(text, re);
});

test('loops: a new loop knows what the repository\'s earlier ones did, and not another repository\'s', () => {
  const old = { ...loop({ state: 'ended' }), id: 'old' };
  const far = afterStart(freshLoop({ repo: 'far' })); far.id = 'far';
  const a = freshLoop();
  const text = briefing(a, [old, far, a], [task('T-1', { ...MERGED, loop: { id: 'old', round: 1, step: 0 } }), task('T-2', { ...MERGED, loop: { id: 'far', round: 1, step: 0 } })], []);
  assert.match(text, /T-1/);
  assert.doesNotMatch(text, /T-2/);
});

test('loops: a card\'s answer is kept, and the window reads the whole state', () => {
  const a = loop({ cards: [{ id: 'D-1', round: 1, title: 'Which?' }, { id: 'D-2', round: 1, title: 'And?' }], turnUsd: 1 });
  const cards = [{ id: 'D-1', status: 'answered', answer: 'B', say: 'only the header' }, { id: 'D-2', status: 'pending', answer: null }] as never;
  assert.equal(keepAnswers(a.loop, cards), true);
  assert.equal(a.loop.cards[0].answer, 'B “only the header”');
  assert.equal(keepAnswers(a.loop, cards), false);
  const tasks = [task('T-1', { status: 'running', spend: { costUsd: 2 } as Task['spend'] })];
  const v = loopView(a, tasks, cards);
  assert.deepEqual([v.state, v.round, v.step, v.doing, v.usd, v.limits], ['running', 1, 0, 'tasks', 3, { rounds: 5 }]);
  assert.deepEqual(v.rounds.map((r) => [r.tasks, r.usd]), [[['T-1'], 2]]);
  assert.deepEqual(v.waiting.map((c) => c.id), ['D-2']);
  assert.equal(loopUsd(a, tasks), 3);
});

test('loops: empty report rows are dropped', () => {
  assert.deepEqual(cleanNotes([{ title: ' A  b ', why: 'c' }, { title: ' ', why: 'x' }]), [{ title: 'A b', why: 'c' }]);
  assert.deepEqual(cleanNotes(undefined), []);
});

test('loops: a new loop keeps the user\'s words as its steps', () => {
  const a = newLoop({ id: 'x', repo: 'demo', steps: ['Propose improvements', 'Build the recommended ones'], limits: { rounds: 1 }, now: NOW });
  assert.deepEqual([a.title, a.loop.steps.length, a.loop.state, a.loop.turn, a.trigger.kind], ['Propose improvements', 2, 'running', 'due', 'round']);
});

test('loops: a task picked from the card of a loop that is over is linked to it, and so is what follows it (T-0770)', () => {
  const a = loop({ state: 'ended' });
  const mockup = task('T-1');
  assert.deepEqual(pickedLate({ named: a.id }, [a]), { id: a.id, round: 1 });
  assert.deepEqual(pickedLate({ from: [mockup], picked: true }, [a]), { id: a.id, round: 1 });
  assert.equal(pickedLate({ from: [mockup] }, [a]), null, 'going on from its task by itself is no pick');
  const late = task('T-2', { loop: null, loopPick: { id: a.id, round: 1 } });
  assert.deepEqual(pickedLate({ from: [late] }, [a]), { id: a.id, round: 1 });
  assert.equal(pickedLate({}, [a]), null);
  a.loop.state = 'running';
  assert.equal(pickedLate({ named: a.id }, [a]), null, 'joinLoop marks it then');
});
