import test from 'node:test';
import assert from 'node:assert/strict';
import { scopeLines, scopeParts, type ScopeItem } from '../src/shared/handScope';

const scope = (n: string) => ({ target: `the ${n}`, change: `its ${n} text`, keep: 'the rest' });
const line = (n: string) => `Target the ${n} · Change its ${n} text · Keep the rest`;
let n = 0;
const item = (kind: string, text = '', more: Partial<ScopeItem> = {}): ScopeItem => ({ id: `c${++n}`, kind, text, ...more });
const say = (text: string) => item('dispatcher', text);
const hand = (ref: string) => item('event', `Gave ${ref}`, { sub: 'handout', ref });
const got = (items: ScopeItem[], tasks: Parameters<typeof scopeLines>[1]) => [...scopeLines(items, tasks)].map(([id, x]) => [id, x.task, x.handout]);

test('handScope: a scope line before its hand-out is that task\'s', () => {
  const [u, s, h, a] = [item('user', 'go'), say(line('bar')), hand('T-1'), say('Started.')];
  assert.deepEqual(got([u, s, h, a], [{ id: 'T-1', status: 'queued', scope: scope('bar') }]), [[s.id, 'T-1', h.id]]);
});

test('handScope: a line said in Korean is found whatever the language now', () => {
  const [s, h] = [say('대상 the bar · 변경 its bar text · 유지 the rest'), hand('T-1')];
  assert.deepEqual(got([s, h], [{ id: 'T-1', status: 'queued', scope: scope('bar') }]), [[s.id, 'T-1', h.id]]);
});

test('handScope: several tasks of one turn each take their own line, in any order', () => {
  const [s1, s2, h2, h1] = [say(line('one')), say(line('two')), hand('T-2'), hand('T-1')];
  assert.deepEqual(got([s1, s2, h2, h1], [{ id: 'T-1', status: 'queued', scope: scope('one') }, { id: 'T-2', status: 'queued', scope: scope('two') }]), [[s2.id, 'T-2', h2.id], [s1.id, 'T-1', h1.id]]);
});

test('handScope: two tasks with the same scope take one line each', () => {
  const [s1, h1, s2, h2] = [say(line('bar')), hand('T-1'), say(line('bar')), hand('T-2')];
  assert.deepEqual(got([s1, h1, s2, h2], [{ id: 'T-1', status: 'queued', scope: scope('bar') }, { id: 'T-2', status: 'queued', scope: scope('bar') }]), [[s1.id, 'T-1', h1.id], [s2.id, 'T-2', h2.id]]);
});

test('handScope: a task handed out in a later turn still takes the line said when it was made', () => {
  const [s, u, h] = [say(line('bar')), item('user', 'now'), hand('T-1')];
  assert.deepEqual(got([s, u, h], [{ id: 'T-1', status: 'queued', scope: scope('bar') }]), [[s.id, 'T-1', h.id]]);
});

test('handScope: a scope changed since takes the line right before the hand-out', () => {
  const [s, h] = [say(line('old')), hand('T-1')];
  assert.deepEqual(got([s, h], [{ id: 'T-1', status: 'queued', scope: scope('new') }]), [[s.id, 'T-1', h.id]]);
  const [s2, a, h2] = [say(line('old')), say('Something else.'), hand('T-1')];
  assert.deepEqual(got([s2, a, h2], [{ id: 'T-1', status: 'queued', scope: scope('new') }]), []);
});

test('handScope: a line of a task not handed out yet is one only in the turn going on', () => {
  const s = say(line('bar'));
  const tasks = [{ id: 'T-1', status: 'queued' as const, scope: scope('bar') }];
  assert.deepEqual(got([s], tasks), [[s.id, 'T-1', null]]);
  assert.deepEqual(got([s, item('user', 'and?')], tasks), []);
  assert.deepEqual(got([s, item('decision', 'Yes')], tasks), []);
});

test('handScope: a line of a task that ended without a hand-out stays a message', () => {
  const s = say(line('bar'));
  for (const status of ['failed', 'cancelled'] as const) assert.deepEqual(got([s], [{ id: 'T-1', status, scope: scope('bar') }]), []);
});

test('handScope: a line of a task no longer in the state stays a message', () => {
  assert.deepEqual(got([say(line('bar')), hand('T-1')], []), []);
});

test('handScope: only the parts of a scope that say something', () => {
  assert.deepEqual(scopeParts({ target: 'a', change: '', keep: 'c' }), ['target', 'keep']);
  assert.deepEqual(scopeParts(null), []);
});
