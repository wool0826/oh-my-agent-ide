import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inProgress, phaseGlyph, taskPhase, type PhaseTask, type TaskPhase } from '../src/shared/taskPhase';
import { handoutState } from '../src/shared/handouts';
import { taskGlyph } from '../src/shared/taskList';
import { rowState } from '../src/shared/today';
import { setStatus } from '../src/shared/taskStatus';
import { stepView } from '../src/shared/steps';
import type { Task } from '../src/shared/types';

const task = (over: Partial<Task> = {}): Task => ({
  id: 'T-1', title: 'Fix', prompt: '', kind: 'code', repo: 'app', workerId: 'W-1', status: 'running', branch: 'agent/t-1',
  prUrl: null, prState: null, summary: null, files: [], createdAt: '', updatedAt: '', finishedAt: null, reviewSyncedAt: null,
  seenCommentIds: [], ...over,
});

const PR = 'https://github.com/o/r/pull/1';

// The state table: each kind of task, the phase every screen shows it in, and what the Today row, the hand-out row and
// the task icon make of it. A change to one of them that the others do not follow fails here. Today and the icon read
// the task alone, with no decisions at hand: null in their columns for the rows with a decision pending.
type Row = [string, PhaseTask, boolean, TaskPhase, ReturnType<typeof rowState> | null, ReturnType<typeof handoutState>, ReturnType<typeof taskGlyph> | null];
const TABLE: Row[] = [
  ['at work', { status: 'running' }, false, 'run', 'running', 'run', 'run'],
  ['running, a decision pending', { status: 'running' }, true, 'ask', null, 'ask', null],
  ['PR open, a CI question pending', { status: 'pr_open', prUrl: 'https://github.com/o/r/pull/1', prState: 'OPEN' }, true, 'ask', null, 'ask', null],
  ['queued, a decision pending', { status: 'queued' }, true, 'ask', null, 'ask', null],
  ['waiting for the user', { status: 'waiting' }, false, 'ask', 'ask', 'ask', 'ask'],
  ['waiting for the Dispatcher', { status: 'waiting', waitingOn: 'dispatcher' }, false, 'asked', 'running', 'asked', 'wait'],
  ['paused', { status: 'paused' }, false, 'paused', 'paused', 'paused', 'pause'],
  ['queued', { status: 'queued' }, false, 'queued', 'queued', 'queued', 'wait'],
  ['after a merge', { status: 'blocked' }, false, 'queued', 'queued', 'queued', 'wait'],
  ['PR open', { status: 'pr_open', prUrl: PR, prState: 'OPEN' }, false, 'review', 'review', 'done', 'pr'],
  ['PR merged', { status: 'done', prUrl: PR, prState: 'MERGED' }, false, 'merged', 'merged', 'done', 'done'],
  ['local branch merged', { status: 'done', mergeCommit: 'a'.repeat(40) }, false, 'merged', 'merged', 'done', 'done'],
  ['PR closed', { status: 'done', prUrl: PR, prState: 'CLOSED' }, false, 'done', 'done', 'done', 'done'],
  ['done without a PR', { status: 'done' }, false, 'done', 'done', 'done', 'done'],
  ['failed', { status: 'failed' }, false, 'failed', 'failed', 'failed', 'err'],
  ['failed, a decision pending', { status: 'failed' }, true, 'failed', null, 'failed', null],
  ['stopped by the user', { status: 'failed', stopped: true }, false, 'stopped', 'failed', 'stopped', 'idle'],
  ['cancelled', { status: 'cancelled' }, false, 'stopped', 'done', 'stopped', 'idle'],
];

test('taskPhase: every screen reads a task in the same state (the state table)', () => {
  for (const [name, x, asking, phase, row, hand, glyph] of TABLE) {
    assert.equal(taskPhase(x, asking), phase, `${name}: phase`);
    assert.equal(handoutState(x, asking), hand, `${name}: hand-out row`);
    if (asking) continue;
    assert.equal(rowState(task(x)), row, `${name}: Today row`);
    assert.equal(taskGlyph(x), glyph, `${name}: icon`);
    assert.equal(phaseGlyph(phase), glyph, `${name}: phase icon`);
  }
});

test('taskPhase: in progress is at work, waiting for an answer or paused; not queued, in review or ended', () => {
  const all: TaskPhase[] = ['run', 'ask', 'asked', 'paused', 'queued', 'review', 'merged', 'done', 'failed', 'stopped'];
  assert.deepEqual(all.filter(inProgress), ['run', 'ask', 'asked', 'paused']);
});

test('taskPhase: the plan reads done once the task finished with a PR or without, and stays where it stopped otherwise', () => {
  const steps = () => [{ title: 'Read', doneAt: 'a' }, { title: 'Change', doneAt: null }, { title: 'Test', doneAt: null }, { title: 'PR', doneAt: null }];
  const pr = task({ steps: steps(), prUrl: PR });
  setStatus(pr, 'pr_open', null, 'b');
  assert.deepEqual(stepView(pr), { done: 4, total: 4, at: 4, current: 'PR', allDone: true });
  assert.deepEqual(pr.steps!.map((s) => s.doneAt), ['a', 'b', 'b', 'b']);
  const done = task({ steps: steps() });
  setStatus(done, 'done', null, 'b');
  assert.equal(stepView(done)!.allDone, true);
  for (const to of ['failed', 'waiting', 'paused'] as const) {
    const x = task({ steps: steps() });
    setStatus(x, to, null, 'b');
    assert.equal(stepView(x)!.done, 1, to);
  }
});
