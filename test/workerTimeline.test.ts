import test from 'node:test';
import assert from 'node:assert/strict';
import { toolTurns, turnPlaces, type ToolCall } from '../src/shared/toolActivity';
import { lineDot, railTimes, timelineTurns, toolsDot, turnOpen, type TlLine } from '../src/shared/workerTimeline';

const at = (s: number) => new Date(Date.UTC(2026, 11, 4, 10, 0, s)).toISOString();
const line = (from: string, s: number, text = from): TlLine => ({ from, ts: at(s), text });
const call = (id: string, turn: number, s: number, end?: number, err?: string): ToolCall =>
  ({ id, turn, name: 'Read', summary: id, at: at(s), ...(end !== undefined ? { end: at(end) } : {}), ...(err ? { err } : {}) });
const rows = (u: ReturnType<typeof timelineTurns>[number]) => u.rows.map((r) => (r.k === 'line' ? r.i : `t${r.turn.turn}`));

test('workerTimeline: each request starts a turn that holds its lines and the bursts it ran', () => {
  const lines = [line('dispatcher', 0), line('worker', 10), line('user', 20), line('worker', 40)];
  const calls = [call('a', 1, 5, 6), call('b', 1, 7, 8, 'exit 1'), call('c', 2, 30, 31)];
  const turns = timelineTurns(lines, turnPlaces(lines.map((l) => l.ts), toolTurns(calls), true));
  assert.deepEqual(turns.map(rows), [[0, 't1', 1], [2, 't2', 3]]);
  assert.deepEqual(turns.map((u) => [u.req, u.key, u.tools, u.failed]), [[0, at(0), 2, 1], [2, at(20), 1, 0]]);
});

test('workerTimeline: a burst after a turn\'s last line stays in that turn, not the next request\'s', () => {
  const lines = [line('dispatcher', 0), line('dispatcher', 20)];
  const turns = timelineTurns(lines, turnPlaces(lines.map((l) => l.ts), toolTurns([call('a', 1, 5, 6)]), true));
  assert.deepEqual(turns.map(rows), [[0, 't1'], [1]]);
});

test('workerTimeline: lines before the first request loaded make a turn of their own, with no request', () => {
  const lines = [line('worker', 0), line('event', 1), line('dispatcher', 5)];
  const turns = timelineTurns(lines, new Map());
  assert.deepEqual(turns.map((u) => [u.req, rows(u)]), [[null, [0, 1]], [2, [2]]]);
  assert.equal(turns[0].key, at(0));
});

test('workerTimeline: the dots: requests, words, a report or an auto step, events, and a burst by its state', () => {
  assert.deepEqual([line('dispatcher', 0), line('user', 0), line('worker', 0), line('worker', 0, 'RESULT: done'), line('auto', 0), line('event', 0)].map(lineDot), ['me', 'me', 'say', 'ok', 'ok', 'ev']);
  const [ok, bad, run] = [toolTurns([call('a', 1, 0, 1)]), toolTurns([call('b', 2, 0, 1, 'exit 1')]), toolTurns([call('c', 3, 0)])].map((t) => t[0]);
  assert.deepEqual([toolsDot(ok), toolsDot(bad), toolsDot(run)], ['tool', 'err', 'run']);
});

test('workerTimeline: a row shows its time only when its minute is not the one shown above', () => {
  assert.deepEqual(railTimes([at(0), at(30), at(60), at(61), at(200)]), [true, false, true, false, true]);
});

test('workerTimeline: the last turn and one with unseen lines are open until the user folds or opens one', () => {
  assert.deepEqual([turnOpen(true, false), turnOpen(false, true), turnOpen(false, false)], [true, true, false]);
  assert.deepEqual([turnOpen(true, false, false), turnOpen(false, false, true)], [false, true]);
  assert.deepEqual([turnOpen(true, false, false, true), turnOpen(false, false, false, true)], [true, false]);
});
