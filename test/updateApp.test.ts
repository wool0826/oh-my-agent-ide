import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sourceOf, sourcePick } from '../src/shared/update';
import { updateAppAnswer, updateAppAsk, updateAppHeard, updateHow, type SelfUpdate } from '../src/shared/updateApp';
import { cardRefusal, closeRefusal } from '../src/shared/boardAsks';
import { deadlineFrom } from '../src/shared/decisionDeadline';
import { buildStatusText, type BuildStatus } from '../src/shared/buildStatus';

const u = (o: Partial<SelfUpdate> = {}): SelfUpdate => ({ canBuild: true, checks: true, source: 'main', state: 'behind', commits: 12, version: 'abc1234', problem: null, ...o });
const none = { workers: 0 }, two = { workers: 2 };

test('update source: main by default where the app\'s own repository is registered, the user\'s pick otherwise', () => {
  // A settings.json from before T-0519: the old default written with every save, never picked.
  assert.equal(sourceOf({ updateSource: 'release' }, true), 'main');
  assert.equal(sourceOf({}, true), 'main');
  assert.equal(sourceOf({ updateSource: 'release' }, false), 'release');
  assert.equal(sourceOf({ updateSource: 'release', updateSourcePicked: true }, true), 'release');
  assert.equal(sourceOf({ updateSource: 'main', updateSourcePicked: true }, false), 'main');
  assert.equal(sourceOf({ updateSource: 'nightly', updateSourcePicked: true }, true), 'release');
});

test('update source: a save picks it only when the window sends one other than the source in use', () => {
  assert.equal(sourcePick('main', 'main'), null);
  assert.equal(sourcePick('release', 'main'), 'release');
  assert.equal(sourcePick('main', 'release'), 'main');
  assert.equal(sourcePick(undefined, 'main'), null);
});

test('update_app: a check of main that failed is said as that failure, not as already newest (T-0566)', () => {
  const failed = (updateAppAsk(u({ state: 'idle', commits: null, version: null, problem: 'GitHub said 404' }), none) as { error: string }).error;
  assert.match(failed, /^Main could not be checked: GitHub said 404\./);
  assert.doesNotMatch(failed, /newest commit/);
  // What an earlier check found still stands: the card is posted.
  assert.deepEqual(updateAppAsk(u({ problem: 'GitHub could not be reached' }), none), { ask: { wait: false, commits: 12 } });
});

test('update_app: asks only where the app builds main, and offers to wait while Workers run', () => {
  assert.match((updateAppAsk(u({ canBuild: false }), none) as { error: string }).error, /cannot build itself/);
  assert.match((updateAppAsk(u({ source: 'release' }), none) as { error: string }).error, /come from releases/);
  assert.match((updateAppAsk(u({ checks: false }), none) as { error: string }).error, /Update checks are off/);
  assert.match((updateAppAsk(u({ state: 'idle' }), none) as { error: string }).error, /^The app has main's newest commit/);
  assert.match((updateAppAsk(u({ state: 'checking' }), none) as { error: string }).error, /again in a moment/);
  assert.deepEqual(updateAppAsk(u(), none), { ask: { wait: false, commits: 12 } });
  assert.deepEqual(updateAppAsk(u(), two), { ask: { wait: true, commits: 12 } });
  for (const state of ['buildFailed', 'failed', 'building', 'downloading', 'ready'] as const) assert.deepEqual(updateAppAsk(u({ state }), none), { ask: { wait: false, commits: null } });
});

test('update_app: only the yes starts it, and not on a card that did not offer to wait once Workers run', () => {
  const now = { wait: false, commits: 12 }, wait = { wait: true, commits: 12 };
  assert.equal(updateAppAnswer(now, 'Update', 'Update', u(), none), 'start');
  assert.equal(updateAppAnswer(now, 'Not now', 'Update', u(), none), 'declined');
  assert.equal(updateAppAnswer(now, 'Update', 'Update', u(), two), 'busy');
  assert.equal(updateAppAnswer(wait, 'Update after Workers finish', 'Update after Workers finish', u(), two), 'start');
  assert.equal(updateAppAnswer(now, 'Update', 'Update', u({ state: 'idle' }), none), 'gone');
  assert.equal(updateAppAnswer(now, 'Update', 'Update', u({ source: 'release' }), none), 'gone');
  assert.equal(updateAppAnswer(now, 'Update', 'Update', u({ checks: false }), none), 'gone');
  assert.match(updateAppHeard('Update', 'start'), /^Update \(the app builds main now; .*installs and restarts/);
  assert.match(updateAppHeard('Update', 'busy'), /not updated: Workers started/);
  assert.equal(updateAppHeard('Not now', 'declined'), 'Not now');
});

test('update_app: its card is answered only by the user\'s press, never edited, closed or given a deadline', () => {
  const card = { id: 'd1', source: 'dispatcher' as const, status: 'pending' as const, appUpdate: { wait: false, commits: 3 } };
  assert.match(cardRefusal(card, 'd1', true)!, /withdraw it and call update_app again/);
  assert.equal(cardRefusal(card, 'd1'), null);
  assert.match(closeRefusal(card, 'd1')!, /only the user's own press/);
  const r = deadlineFrom({ deadline_minutes: 10 }, { options: [{ label: 'Update', recommended: true }], userOnly: false, appUpdate: card.appUpdate }, 0);
  assert.match((r as { error: string }).error, /update_app card has no deadline/);
});

test('app_build_status: says how to update while a rebuild is needed, and nothing when the build is current', () => {
  const sha = 'a'.repeat(40), head = { sha: 'b'.repeat(40), subject: 'Fix (#9)', at: null };
  const s: BuildStatus = { build: { commit: sha, subject: null, dirty: false, builtAt: null }, head, between: [head], onMain: true, source: 'GitHub', tasks: new Map() };
  const how = updateHow({ canBuild: true, checks: true, source: 'main' });
  assert.match(buildStatusText(s, (x) => x, how), /\nRebuild: Yes: 1 commit\(s\) merged since the build\.\nTo update: update_app \(/);
  assert.doesNotMatch(buildStatusText({ ...s, between: [] }, (x) => x, how), /To update/);
  assert.match(updateHow({ canBuild: true, checks: true, source: 'release' }), /^from releases only/);
  assert.match(updateHow({ canBuild: true, checks: false, source: 'main' }), /^update checks are off/);
  assert.match(updateHow({ canBuild: false, checks: true, source: 'main' }), /^by hand/);
});
