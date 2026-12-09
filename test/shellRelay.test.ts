// Where a "!" run's result goes besides the Dispatcher (shared/shellRelay.ts, T-0314, T-0320).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanRelayWhen, contains, defaultRelay, headBranch, relayChoices, relayLog, relayMessage, relayWhere, RELAY_DISPATCHER, RELAY_NONE, settleRun, SHELL_RESULT_TAG, startRelay, validRelay, worktreePlace, type RelayState, type RelayWorker } from '../src/shared/shellRelay';
import { HANDOVER_MAX } from '../src/shared/shell';

const w = (id: string, more: Partial<RelayWorker> = {}): RelayWorker => ({ id, repo: null, cwd: `/wt/${id}`, status: 'idle', lastActiveAt: '2026-12-01T10:00:00Z', open: true, ...more });
const run = { repo: 'demo', cwd: '/repos/demo' };

test('shellRelay: a folder holds itself and what is under it, not a sibling with the same start', () => {
  assert.equal(contains('/repos/demo', '/repos/demo', false), true);
  assert.equal(contains('/repos/demo/', '/repos/demo/src', false), true);
  assert.equal(contains('/repos/demo', '/repos/demo2', false), false);
  assert.equal(contains('C:\\Repos\\Demo', 'c:/repos/demo/src', true), true);
  assert.equal(contains('C:\\Repos\\Demo', 'c:/repos/demo/src', false), false);
  assert.equal(contains('', '/repos/demo', false), false);
});

test('shellRelay: a HEAD file gives its branch, or a short commit when detached', () => {
  assert.equal(headBranch('ref: refs/heads/agent/t-0320\n'), 'agent/t-0320');
  assert.equal(headBranch('0123456789abcdef0123456789abcdef01234567\n'), '0123456');
  assert.equal(headBranch('garbage'), null);
});

test('shellRelay: the default prefers the Worker whose worktree holds the folder over one of the same repository', () => {
  const ws = [w('W-01', { repo: 'demo', lastActiveAt: '2026-12-01T12:00:00Z' }), w('W-02', { repo: 'demo', cwd: '/repos/demo' })];
  assert.equal(defaultRelay(run, ws, false), 'W-02');
});

test('shellRelay: among Workers of the same repository with a task open the most recently active one is picked', () => {
  const ws = [w('W-01', { repo: 'demo', lastActiveAt: '2026-12-01T09:00:00Z' }), w('W-02', { repo: 'demo', lastActiveAt: '2026-12-01T11:00:00Z' }), w('W-03', { repo: 'other', lastActiveAt: '2026-12-01T12:00:00Z' })];
  assert.equal(defaultRelay(run, ws, false), 'W-02');
});

test('shellRelay: a Worker with no task open is not picked for a run in the main checkout', () => {
  const ws = [w('W-01', { repo: 'demo', open: false, lastActiveAt: '2026-12-01T12:00:00Z' }), w('W-02', { repo: 'demo' })];
  assert.equal(defaultRelay(run, ws, false), 'W-02');
  assert.equal(defaultRelay(run, [w('W-01', { repo: 'demo', open: false })], false), null);
});

test('shellRelay: a run in a Worker\'s worktree goes to that Worker, with a task open or not', () => {
  const ws = [w('W-01', { repo: 'demo' }), w('W-02', { repo: 'demo', open: false, cwd: '/wt/demo/W-02' })];
  assert.equal(defaultRelay({ repo: 'demo', cwd: '/wt/demo/W-02' }, ws, false), 'W-02');
});

test('shellRelay: with no Worker of the run\'s place, or only archived ones, the default is the Dispatcher only', () => {
  assert.equal(defaultRelay(run, [w('W-01', { repo: 'other' })], false), null);
  assert.equal(defaultRelay(run, [w('W-01', { repo: 'demo', status: 'archived' })], false), null);
  assert.equal(defaultRelay({ repo: '', cwd: '/home' }, [w('W-01')], false), null);
});

test('shellRelay: the setting decides the receiver as a run starts: always, only if it fails, or the Dispatcher only', () => {
  const ws = [w('W-01', { repo: 'demo' })];
  assert.deepEqual(startRelay(run, ws, 'always', false), { to: 'W-01' });
  assert.deepEqual(startRelay(run, ws, 'failed', false), { to: 'W-01', onFail: true });
  assert.deepEqual(startRelay(run, ws, 'off', false), { to: RELAY_DISPATCHER });
  assert.deepEqual(startRelay(run, [], 'always', false), { to: RELAY_DISPATCHER });
});

test('shellRelay: an unknown setting reads as failed runs only', () => {
  assert.equal(cleanRelayWhen('always'), 'always');
  assert.equal(cleanRelayWhen('off'), 'off');
  assert.equal(cleanRelayWhen(undefined), 'failed');
  assert.equal(cleanRelayWhen('sometimes'), 'failed');
});

test('shellRelay: a Worker\'s worktree is a place to run in while it is there and of a repository', () => {
  assert.equal(worktreePlace(w('W-01', { repo: 'demo' })), true);
  assert.equal(worktreePlace(w('W-01')), false);
  assert.equal(worktreePlace(w('W-01', { repo: 'demo', status: 'archived' })), false);
});

test('shellRelay: the menu lists Workers of the run\'s repository first, then the others, then the Dispatcher only and none', () => {
  const ws = [w('W-10', { repo: 'other' }), w('W-02', { repo: 'demo' }), w('W-03', { status: 'archived', repo: 'demo' }), w('W-09', { repo: 'demo', open: false })];
  assert.deepEqual(relayChoices('demo', ws).map((c) => [c.value, c.same, c.later]), [['W-02', true, false], ['W-09', true, true], ['W-10', false, false], [RELAY_DISPATCHER, false, false], [RELAY_NONE, false, false]]);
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

const ended = { cmd: 'npm test', repo: 'demo', code: 1, ms: 2500, out: 'not ok 2', lines: 1, stopped: false };
const give = (state: Exclude<RelayState, 'skipped'>) => {
  const calls: string[] = [];
  return { calls, fn: (id: string) => { calls.push(id); return state; } };
};

test('shellRelay: a stopped run, or one set to "Don\'t send", sends nothing to anyone', () => {
  const g = give('sent');
  assert.deepEqual(settleRun({ ...ended, stopped: true, to: 'W-01' }, w('W-01'), g.fn), { sent: 'off', update: null });
  assert.deepEqual(settleRun({ ...ended, to: RELAY_NONE }, undefined, g.fn), { sent: 'off', update: null });
  assert.deepEqual(g.calls, []);
});

test('shellRelay: a run to the Dispatcher only, or from before receivers, goes to the Dispatcher alone', () => {
  const g = give('sent');
  for (const to of [RELAY_DISPATCHER, undefined]) {
    const end = settleRun({ ...ended, to }, undefined, g.fn);
    assert.equal(end.sent, 'queued');
    assert.equal(end.relay, undefined);
    assert.match(end.update!, /^\[Shell run\] The user ran `npm test` in demo: exit 1/);
  }
  assert.deepEqual(g.calls, []);
});

test('shellRelay: a Worker archived or removed before the run ended is gone and the Dispatcher alone gets it', () => {
  const g = give('sent');
  assert.deepEqual(settleRun({ ...ended, to: 'W-01' }, w('W-01', { status: 'archived' }), g.fn).relay, { worker: 'W-01', state: 'gone' });
  const end = settleRun({ ...ended, to: 'W-01' }, undefined, g.fn);
  assert.deepEqual(end.relay, { worker: 'W-01', state: 'gone' });
  assert.doesNotMatch(end.update!, /passed on/);
  assert.deepEqual(g.calls, []);
});

test('shellRelay: a run that was to reach its Worker only on failure skips it when it passed', () => {
  const g = give('sent');
  const end = settleRun({ ...ended, code: 0, to: 'W-01', onFail: true }, w('W-01'), g.fn);
  assert.deepEqual(end.relay, { worker: 'W-01', state: 'skipped' });
  assert.equal(end.sent, 'queued');
  assert.deepEqual(g.calls, []);
  assert.deepEqual(settleRun({ ...ended, to: 'W-01', onFail: true }, w('W-01'), g.fn).relay, { worker: 'W-01', state: 'sent' });
  assert.deepEqual(g.calls, ['W-01']);
});

test('shellRelay: the Dispatcher hears where the result went on to: sent, held or kept for the next message', () => {
  assert.match(settleRun({ ...ended, to: 'W-01' }, w('W-01'), give('sent').fn).update!, /It was also passed on to W-01\.$/);
  assert.deepEqual(settleRun({ ...ended, to: 'W-01' }, w('W-01'), give('held').fn).relay, { worker: 'W-01', state: 'held' });
  const later = settleRun({ ...ended, to: 'W-01' }, w('W-01'), give('later').fn);
  assert.deepEqual(later.relay, { worker: 'W-01', state: 'later' });
  assert.match(later.update!, /passed on to W-01, for when it next gets a message\.$/);
  assert.doesNotMatch(settleRun({ ...ended, to: 'W-01' }, w('W-01'), give('gone').fn).update!, /passed on/);
});

test('shellRelay: the Worker is told a run in the main checkout was not in its worktree, with the branch there', () => {
  const r = { ...ended, cwd: '/repos/demo', branch: 'main' };
  const m = relayMessage(r, w('W-02', { cwd: '/wt/demo/W-02' }), false);
  assert.match(m, /It ran in the main checkout of demo \(\/repos\/demo\) on branch main, not in your worktree \(\/wt\/demo\/W-02\)/);
  assert.equal(relayWhere({ repo: '', cwd: '/home' }, w('W-02'), false), 'It ran in the IDE home (/home), not in your worktree (/wt/W-02): what it shows is not about your branch unless you check.');
});

test('shellRelay: the Worker is told a run in its own worktree was there, on its branch', () => {
  const r = { ...ended, cwd: 'C:/wt/demo/W-02', branch: 'agent/t-1', worktree: 'W-02' };
  assert.match(relayMessage(r, w('W-02', { cwd: 'C:\\WT\\demo\\W-02' }), true), /It ran in your worktree \(C:\/wt\/demo\/W-02\) on branch agent\/t-1\./);
  assert.match(relayWhere({ ...r, worktree: 'W-03' }, w('W-02'), false), /^It ran in W-03's worktree \(C:\/wt\/demo\/W-02\) on branch agent\/t-1, not in your worktree/);
  assert.equal(relayWhere({ repo: 'demo' }, w('W-02'), false), '', 'a run from before T-0320 says nothing of where');
});

test('shellRelay: the Worker gets the command, where, exit code, time and the end of the output, marked as passed on', () => {
  const r = { cmd: 'npm test', repo: 'demo', code: 1, ms: 2500, out: 'ok 1\nnot ok 2', lines: 2 };
  const m = relayMessage(r, w('W-01'), false);
  assert.ok(m.startsWith(`${SHELL_RESULT_TAG} `));
  assert.match(m, /The user ran `npm test` in demo: exit 1, 2\.5s\./);
  assert.match(m, /not ok 2/);
  assert.doesNotMatch(m, /\[Shell run\]/);
  assert.match(relayMessage({ ...r, repo: '' }, w('W-01'), false), /in the IDE home/);
  assert.match(relayMessage({ ...r, worktree: 'W-01' }, w('W-01'), false), /in W-01's worktree of demo: exit 1/);
});

test('shellRelay: the output passed on is cut to the hand-over limit', () => {
  const out = Array.from({ length: 150 }, (_, i) => `${i} ${'x'.repeat(100)}`).join('\n');
  const m = relayMessage({ cmd: 'build', repo: 'demo', code: 0, ms: 10, out, lines: 150 }, w('W-01'), false);
  assert.ok(m.length < HANDOVER_MAX + 1000);
  assert.match(m, /149 x+/);
});

test('shellRelay: the conversation keeps the run\'s header and its last lines', () => {
  const out = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n');
  const l = relayLog({ cmd: 'ls', repo: 'demo', code: 0, ms: 5, out, lines: 30, script: 'List', worktree: 'W-01' });
  assert.equal(l.out.split('\n').length, 12);
  assert.ok(l.out.endsWith('line 29'));
  assert.deepEqual({ ...l, out: '' }, { cmd: 'ls', repo: 'demo', code: 0, ms: 5, out: '', lines: 30, script: 'List', worktree: 'W-01' });
});
