import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NOTIFY_PER_HOUR, cardRefusal, closeRefusal, findScript, notifyVerdict, scriptAnswer } from '../src/shared/boardAsks';
import type { ShellScript } from '../src/shared/types';

const s = (id: string, name: string, repo: string, cmd = `run ${id}`): ShellScript => ({ id, name, repo, cmd, createdAt: '', updatedAt: '', lastRunAt: null });

test('run_script: only a saved script by name, and it runs only as the card showed it', () => {
  const list = [s('a', 'deploy', 'hfs'), s('b', 'release', 'oma'), s('c', 'deploy', 'oma')];
  assert.match((findScript(list, 'deploy') as { error: string }).error, /Several saved scripts .*Pass repo/);
  assert.equal((findScript(list, 'Deploy', 'oma') as { script: ShellScript }).script.id, 'c');
  assert.match((findScript(list, 'git push --force') as { error: string }).error, /runs only the user's saved scripts/);
  const ask = { id: 'b', name: 'release', repo: 'oma', cmd: 'run b' };
  assert.equal(scriptAnswer(ask, 'Run', 'Run', list[1]), 'run');
  assert.equal(scriptAnswer(ask, "Don't run", 'Run', list[1]), 'declined');
  assert.equal(scriptAnswer(ask, 'Run', 'Run', { ...list[1]!, cmd: 'other' }), 'changed');
  assert.equal(scriptAnswer(ask, 'Run', 'Run', undefined), 'changed');
  assert.match(cardRefusal({ id: 'd', source: 'dispatcher', status: 'pending', script: ask }, 'd', true)!, /withdraw it and call run_script again/);
});

test('notify_user: the same words go once, and a few notes an hour at most', () => {
  const now = 10 * 3600_000;
  assert.match((notifyVerdict([{ at: now - 60_000, key: 'restart hfs' }], 'Restart HFS.', now) as { why: string }).why, /already told/);
  const full = Array.from({ length: NOTIFY_PER_HOUR }, (_, i) => ({ at: now - (i + 1) * 60_000, key: `n${i}` }));
  assert.match((notifyVerdict(full, 'new', now) as { why: string }).why, /in the last hour/);
  assert.deepEqual(notifyVerdict(full.map((x) => ({ ...x, at: x.at - 3600_000 })), 'new', now), { ok: true });
});

test('merge hold: the Dispatcher cannot withdraw, change or close the card of a held PR', () => {
  const d = { id: 'd', source: 'dispatcher' as const, status: 'pending' as const, mergeHold: { taskId: 'T-1', prUrl: 'https://github.com/o/demo/pull/1' } };
  assert.match(cardRefusal(d, 'd')!, /only the user's own answer/);
  assert.match(cardRefusal(d, 'd', true)!, /only the user's own answer/);
  assert.match(closeRefusal(d, 'd')!, /only the user's own press/);
  // The reason said is the card's own (T-0570).
  assert.match(closeRefusal(d, 'd')!, /screens could not be compared/);
  assert.match(closeRefusal({ ...d, mergeHold: { ...d.mergeHold, kind: 'e2e' as const } }, 'd')!, /e2e files could not be run/);
  assert.match(closeRefusal({ ...d, mergeHold: { ...d.mergeHold, kind: 'unfinished' as const } }, 'd')!, /checks did not finish twice/);
  const full = { id: 'd', source: 'dispatcher' as const, status: 'pending' as const, fullRun: { repo: 'demo', commit: 'abc' } };
  assert.match(closeRefusal(full, 'd')!, /full run that did not finish/);
});

test('board asks: a loop\'s start card is changed by start_loop and answered by the user\'s press only', () => {
  const d = { id: 'd', source: 'dispatcher' as const, status: 'pending' as const, loopStart: { title: 'Improve it', repo: 'demo', steps: ['Improve it'], limits: { rounds: 3 } } };
  assert.match(cardRefusal(d, 'd', true)!, /call start_loop again/);
  assert.match(closeRefusal(d, 'd')!, /only the user's own press/);
});
