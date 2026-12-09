// Where a "!" run's result goes besides the Dispatcher (shared/shellRelay.ts, T-0314).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contains, defaultRelay, relayChoices, relayEnd, relayLog, relayMessage, RELAY_DISPATCHER, RELAY_NONE, SHELL_RESULT_TAG, validRelay, type RelayWorker } from '../src/shared/shellRelay';
import { HANDOVER_MAX } from '../src/shared/shell';

const w = (id: string, more: Partial<RelayWorker> = {}): RelayWorker => ({ id, repo: null, cwd: `/wt/${id}`, status: 'idle', lastActiveAt: '2026-12-01T10:00:00Z', ...more });
const run = { repo: 'demo', cwd: '/repos/demo' };

test('shellRelay: a folder holds itself and what is under it, not a sibling with the same start', () => {
  assert.equal(contains('/repos/demo', '/repos/demo', false), true);
  assert.equal(contains('/repos/demo/', '/repos/demo/src', false), true);
  assert.equal(contains('/repos/demo', '/repos/demo2', false), false);
  assert.equal(contains('C:\\Repos\\Demo', 'c:/repos/demo/src', true), true);
  assert.equal(contains('C:\\Repos\\Demo', 'c:/repos/demo/src', false), false);
  assert.equal(contains('', '/repos/demo', false), false);
});

test('shellRelay: the default prefers the Worker whose worktree holds the folder over one of the same repository', () => {
  const ws = [w('W-01', { repo: 'demo', lastActiveAt: '2026-12-01T12:00:00Z' }), w('W-02', { repo: 'demo', cwd: '/repos/demo' })];
  assert.equal(defaultRelay(run, ws, false), 'W-02');
});

test('shellRelay: among Workers of the same repository the most recently active one is picked', () => {
  const ws = [w('W-01', { repo: 'demo', lastActiveAt: '2026-12-01T09:00:00Z' }), w('W-02', { repo: 'demo', lastActiveAt: '2026-12-01T11:00:00Z' }), w('W-03', { repo: 'other', lastActiveAt: '2026-12-01T12:00:00Z' })];
  assert.equal(defaultRelay(run, ws, false), 'W-02');
});

test('shellRelay: with no Worker of the run\'s place, or only archived ones, the default is the Dispatcher only', () => {
  assert.equal(defaultRelay(run, [w('W-01', { repo: 'other' })], false), null);
  assert.equal(defaultRelay(run, [w('W-01', { repo: 'demo', status: 'archived' })], false), null);
  assert.equal(defaultRelay({ repo: '', cwd: '/home' }, [w('W-01')], false), null);
});

test('shellRelay: the menu lists Workers of the run\'s repository first, then the others, then the Dispatcher only and none', () => {
  const ws = [w('W-10', { repo: 'other' }), w('W-02', { repo: 'demo' }), w('W-03', { status: 'archived', repo: 'demo' }), w('W-09', { repo: 'demo' })];
  assert.deepEqual(relayChoices('demo', ws).map((c) => [c.value, c.same]), [['W-02', true], ['W-09', true], ['W-10', false], [RELAY_DISPATCHER, false], [RELAY_NONE, false]]);
  assert.deepEqual(relayChoices('', [w('W-01')]).map((c) => c.same), [false, false, false]);
});

test('shellRelay: a picked receiver must be a Worker still there, the Dispatcher only or none', () => {
  const ws = [w('W-01'), w('W-02', { status: 'archived' })];
  assert.equal(validRelay('W-01', ws), true);
  assert.equal(validRelay('W-02', ws), false);
  assert.equal(validRelay('W-09', ws), false);
  assert.equal(validRelay(RELAY_DISPATCHER, ws), true);
  assert.equal(validRelay(RELAY_NONE, ws), true);
});

test('shellRelay: as a run ends, a Worker archived or removed meanwhile falls back to the Dispatcher only', () => {
  assert.deepEqual(relayEnd('W-01', { status: 'running' }), { dispatcher: true, worker: 'W-01', gone: false });
  assert.deepEqual(relayEnd('W-01', { status: 'archived' }), { dispatcher: true, worker: null, gone: true });
  assert.deepEqual(relayEnd('W-01', undefined), { dispatcher: true, worker: null, gone: true });
  assert.deepEqual(relayEnd(RELAY_DISPATCHER, undefined), { dispatcher: true, worker: null, gone: false });
  assert.deepEqual(relayEnd(undefined, undefined), { dispatcher: true, worker: null, gone: false });
  assert.deepEqual(relayEnd(RELAY_NONE, undefined), { dispatcher: false, worker: null, gone: false });
});

test('shellRelay: the Worker gets the command, where, exit code, time and the end of the output, marked as passed on', () => {
  const r = { cmd: 'npm test', repo: 'demo', code: 1, ms: 2500, out: 'ok 1\nnot ok 2', lines: 2 };
  const m = relayMessage(r);
  assert.ok(m.startsWith(`${SHELL_RESULT_TAG} `));
  assert.match(m, /The user ran `npm test` in demo: exit 1, 2\.5s\./);
  assert.match(m, /not ok 2/);
  assert.doesNotMatch(m, /\[Shell run\]/);
  assert.match(relayMessage({ ...r, repo: '' }), /in the IDE home/);
});

test('shellRelay: the output passed on is cut to the hand-over limit', () => {
  const out = Array.from({ length: 150 }, (_, i) => `${i} ${'x'.repeat(100)}`).join('\n');
  const m = relayMessage({ cmd: 'build', repo: 'demo', code: 0, ms: 10, out, lines: 150 });
  assert.ok(m.length < HANDOVER_MAX + 1000);
  assert.match(m, /149 x+/);
});

test('shellRelay: the conversation keeps the run\'s header and its last lines', () => {
  const out = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n');
  const l = relayLog({ cmd: 'ls', repo: 'demo', code: 0, ms: 5, out, lines: 30, script: 'List' });
  assert.equal(l.out.split('\n').length, 12);
  assert.ok(l.out.endsWith('line 29'));
  assert.deepEqual({ ...l, out: '' }, { cmd: 'ls', repo: 'demo', code: 0, ms: 5, out: '', lines: 30, script: 'List' });
});
