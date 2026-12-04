import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOL_KEEP, TOOL_TEXT_MAX, addTool, editsEnded, endOpen, endTool, toolKind, toolNames, toolTurns, turnPlaces, turnTook, workerLogLines, type ToolCall } from '../src/shared/toolActivity';

const at = (s: number) => new Date(Date.UTC(2026, 11, 4, 10, 0, s)).toISOString();
const call = (id: string, turn: number, name: string, s: number, end?: number, err?: string): ToolCall =>
  ({ id, turn, name, summary: id, at: at(s), ...(end !== undefined ? { end: at(end) } : {}), ...(err ? { err } : {}) });

test('toolActivity: a call is added with its summary on one cut line, and only the latest are kept', () => {
  let list: ToolCall[] = [];
  list = addTool(list, { ...call('a', 1, 'Bash', 0), summary: `$ npm   test\n${'x'.repeat(400)}` });
  assert.equal(list[0].summary.length, TOOL_TEXT_MAX);
  assert.ok(list[0].summary.startsWith('$ npm test x') && list[0].summary.endsWith('…'));
  for (let i = 0; i < TOOL_KEEP + 5; i++) list = addTool(list, call(`c${i}`, 1, 'Read', i));
  assert.equal(list.length, TOOL_KEEP);
  assert.equal(list[0].id, 'c5');
});

test('toolActivity: a call ends by its id, with its error when it failed; an unknown id changes nothing', () => {
  const list = [call('a', 1, 'Read', 0), call('b', 1, 'Bash', 1)];
  const ended = endTool(list, 'b', at(4), 'exit 1');
  assert.deepEqual([ended[1].end, ended[1].err, ended[0].end], [at(4), 'exit 1', undefined]);
  assert.equal(endTool(list, 'zz', at(4)), list);
});

test('toolActivity: calls left open when the session stops end then, with the reason', () => {
  const list = [call('a', 1, 'Read', 0, 1), call('b', 1, 'Bash', 2)];
  const ended = endOpen(list, at(9), 'stopped');
  assert.deepEqual([ended[0], ended[1].end, ended[1].err], [list[0], at(9), 'stopped']);
  assert.equal(endOpen(ended, at(10)), ended);
});

test('toolActivity: an edit that ended since the last list is told apart from other calls', () => {
  const was = [call('a', 1, 'Edit', 0), call('b', 1, 'Read', 1)];
  assert.equal(editsEnded(was, endTool(was, 'b', at(2))), false);
  assert.equal(editsEnded(was, endTool(was, 'a', at(2))), true);
  assert.equal(editsEnded([], [call('c', 1, 'Write', 0, 1)]), true);
  assert.equal(editsEnded(endTool(was, 'a', at(2)), endTool(was, 'a', at(2))), false);
});

test('toolActivity: calls are grouped by turn with their failures and the time they took', () => {
  const turns = toolTurns([call('a', 1, 'Read', 0, 2), call('b', 1, 'Bash', 3, 15, 'exit 1'), call('c', 2, 'Edit', 20)]);
  assert.deepEqual(turns.map((t) => [t.turn, t.calls.length, t.failed, t.ms]), [[1, 2, 1, 15_000], [2, 1, 0, null]]);
  assert.deepEqual(turns.map(turnTook), ['15.0s', '']);
});

test('toolActivity: names are summed in the order first used, the rest counted', () => {
  const calls = [call('a', 1, 'Read', 0), call('b', 1, 'Edit', 1), call('c', 1, 'Read', 2), call('d', 1, 'Bash', 3), call('e', 1, 'Grep', 4)];
  assert.equal(toolNames(calls.slice(0, 3)), 'Read 2 · Edit');
  assert.equal(toolNames(calls), 'Read 2 · Edit · Bash · +1');
});

test('toolActivity: a turn\'s chip stands before the first line said after its last call, older pages left out', () => {
  const turns = toolTurns([call('a', 1, 'Read', 2, 3), call('b', 1, 'Bash', 4, 6), call('c', 2, 'Edit', 20, 21), call('z', 0, 'Grep', -50, -49)].sort((x, y) => x.turn - y.turn));
  const lines = [at(0), at(5), at(10), at(15)];
  const places = turnPlaces(lines, turns, false);
  assert.deepEqual([...places].map(([i, ts]) => [i, ts.map((t) => t.turn)]), [[1, [1]], [4, [2]]]);
  assert.deepEqual([...turnPlaces(lines, turns, true)].map(([i]) => i), [0, 1, 4]);
});

test('toolActivity: the log view has the conversation and the calls in time order, a run of calls kept together', () => {
  const lines = workerLogLines(
    [{ from: 'user', text: 'Fix it', ts: at(0) }, { from: 'worker', text: 'Done.', ts: at(9) }, { from: 'event', text: 'PR\nopened', ts: at(10) }],
    [call('a', 1, 'Read', 2, 3), call('b', 1, 'Bash', 4, 6, 'exit 1')], (ts) => ts.slice(14, 19));
  assert.deepEqual(lines, ['> Fix it', '', '  00:02  Read  a', '  00:04  Bash  b', '        ✗ exit 1', '', 'Done.', '', '  00:10  PR opened']);
});

test('toolActivity: a tool has a kind for its icon, for Claude and Codex names', () => {
  assert.deepEqual(['Read', 'MultiEdit', 'fileChange', 'Bash', 'commandExecution', 'Grep', 'WebFetch', 'Task', 'mcp__x__y'].map(toolKind),
    ['read', 'edit', 'edit', 'run', 'run', 'search', 'web', 'agent', 'other']);
});
