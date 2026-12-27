import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cardTasks, endedWhy, loopActs, loopBar, loopCount, loopMoney, loopOfDecision, loopPhase, loopPicks, loopTone, loopsRail, roundTasks, shownLoops, stopChoices,
} from '../src/shared/loopCard';
import type { LoopView } from '../src/shared/types';

const round = (n: number, tasks: string[] = [], usd = 0) => ({ n, startedAt: '', endedAt: null, tasks, usd });
const loop = (o: Partial<LoopView> = {}): LoopView => ({
  id: 'loop-1', title: 'Improve it', repo: 'demo', steps: ['Propose', 'Build'], limits: { rounds: 3 }, state: 'running', why: null, stopAfter: false, round: 2, step: 1,
  doing: 'tasks', usd: 18, createdAt: '', endedAt: null, rounds: [round(1, ['T-1']), round(2, ['T-2', 'T-3'])], waiting: [], ask: null, hidden: false, ...o,
} as LoopView);
const problem = loop({ state: 'paused', why: 'failed', ask: 'd-9' });
const over = loop({ id: 'loop-0', state: 'ended', why: 'rounds' });

test('loop card: each state has its colour, words and buttons', () => {
  const row = (l: LoopView) => { const p = loopPhase(l); return [loopTone(l), 'key' in p ? p.key : p.text, loopActs(l).join()]; };
  assert.deepEqual(row(loop()), ['run', 'Build', 'pause,stop']);
  assert.deepEqual(row(loop({ stopAfter: true })), ['run', 'loop.stop.after', 'resume,stop']);
  assert.deepEqual(row(loop({ state: 'paused', why: 'user' })), ['idle', 'task.paused', 'resume,stop']);
  assert.deepEqual(row(problem), ['err', 'loop.st.problem', 'stop']);
  assert.deepEqual(row(loop({ state: 'ending', why: 'rounds' })), ['run', 'loop.st.ending', 'stop']);
  assert.deepEqual([loopTone(over), loopActs(over).join()], ['done', 'again,hide']);
});

test('loop card: Stop offers "after this round" only to a loop that goes on', () => {
  assert.deepEqual(stopChoices(loop()), ['after', 'now']);
  assert.deepEqual(stopChoices(loop({ stopAfter: true })), ['now']);
  assert.deepEqual(stopChoices(problem), ['now']);
});

test('loop card: the cards waiting for the user are counted with the question of a problem last', () => {
  assert.deepEqual(loopPicks(loop({ waiting: [{ id: 'd-1', round: 1 }, { id: 'd-2', round: 2 }] as LoopView['waiting'] })), ['d-1', 'd-2']);
  assert.deepEqual(loopPicks({ ...problem, waiting: [{ id: 'd-1', round: 1 }] as LoopView['waiting'] }), ['d-1', 'd-9']);
});

test('loop card: the round is counted only against a limit of rounds, the bar only against one of spend', () => {
  assert.equal(loopCount(loop()), '2/3');
  assert.equal(loopCount(loop({ limits: { usd: 50 } })), '');
  assert.equal(loopBar(loop()), null);
  assert.equal(loopBar(loop({ limits: { usd: 50 } })), 36);
  assert.equal(loopBar(loop({ limits: { usd: 10 } })), 100);
});

test('loop card: dollars are whole from ten up and keep their cents below', () => {
  assert.deepEqual([18.4, 4, 4.25, 1234].map(loopMoney), ['$18', '$4', '$4.25', '$1,234']);
});

test('loop card: why it ended is said unless it was the last round or the user', () => {
  assert.equal(endedWhy(over), null);
  assert.equal(endedWhy(loop({ state: 'ended', why: 'user' })), null);
  assert.equal(endedWhy(loop({ state: 'ended', why: 'usd' })), 'loop.why.usd');
  assert.equal(endedWhy(problem), null);
});

test('loop card: loops under way come first, and one that is over goes once it is put away', () => {
  assert.deepEqual(shownLoops([over, loop()]).map((l) => l.id), ['loop-1', 'loop-0']);
  assert.deepEqual(shownLoops([{ ...over, hidden: true }, loop()]).map((l) => l.id), ['loop-1']);
});

test('loop card: a task run again gives way to its second run, unless its PR is still open', () => {
  const ids = (status: 'failed' | 'pr_open') => {
    const all: Record<string, { id: string; status: typeof status | 'running'; rerunOf?: string }> = { 'T-2': { id: 'T-2', status }, 'T-3': { id: 'T-3', status: 'running', rerunOf: 'T-2' } };
    return roundTasks(['T-2', 'T-3', 'T-gone'], (id) => all[id] ?? null).map((x) => x.id);
  };
  assert.deepEqual(ids('failed'), ['T-3']);
  assert.deepEqual(ids('pr_open'), ['T-2', 'T-3']);
});

test('loop card: the sections below leave out the tasks of rounds under way only', () => {
  assert.deepEqual([...cardTasks([loop(), { ...over, rounds: [round(1, ['T-9'])] }])], ['T-2', 'T-3']);
});

test('loop rail: the round of the one loop, the number of several, and the colour of the one that needs the user', () => {
  assert.deepEqual(loopsRail([]), { tone: 'idle', n: 0 });
  assert.deepEqual(loopsRail([loop(), over]), { tone: 'run', n: 2 });
  assert.deepEqual(loopsRail([loop({ round: 5 }), loop({ id: 'b' }), { ...problem, id: 'c' }]), { tone: 'err', n: 3 });
  assert.deepEqual(loopsRail([over]), { tone: 'done', n: 0 });
});

test('loop name: a card says its loop and round by its post, its question or its task', () => {
  const loops = [loop({ waiting: [{ id: 'd-1', round: 1 }] as LoopView['waiting'], ask: 'd-2' })];
  const of = (id: string, x: unknown = null) => loopOfDecision({ id }, loops, x as never);
  assert.deepEqual(of('d-1'), { title: 'Improve it', round: 1 });
  assert.deepEqual(of('d-2'), { title: 'Improve it', round: 2 });
  assert.deepEqual(of('d-3', { loop: { id: 'loop-1', round: 2, step: 0 } }), { title: 'Improve it', round: 2 });
  assert.equal(of('d-3', { loop: { id: 'gone', round: 2, step: 0 } }), null);
  assert.equal(of('d-3', {}), null);
});
