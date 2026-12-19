import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildInfoFrom, buildStatusText, compareCommits, isAppRepo, logCommits, prOf, rebuildVerdict, tasksOf, type BuildStatus } from '../src/shared/buildStatus';
import type { Task } from '../src/shared/types';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const C = 'c'.repeat(40);
const time = (iso: string) => iso.slice(5, 16).replace('T', ' ');
const task = (id: string, prUrl: string | null) => ({ id, prUrl } as Task);

test('buildStatus: the embedded commit first, a main build\'s packaged commit when none was embedded', () => {
  assert.deepEqual(buildInfoFrom({ commit: A, subject: 'Add tools (#496)', dirty: true, builtAt: '2026-12-19T01:00:00.000Z' }, B),
    { commit: A, subject: 'Add tools (#496)', dirty: true, builtAt: '2026-12-19T01:00:00.000Z' });
  assert.deepEqual(buildInfoFrom(null, B), { commit: B, subject: null, dirty: false, builtAt: null });
  assert.deepEqual(buildInfoFrom({ commit: 'nope', subject: 'x', builtAt: 'soon' }, null), { commit: null, subject: null, dirty: false, builtAt: null });
});

test('buildStatus: reads git log lines, GitHub compares, PR numbers and the app repository', () => {
  assert.deepEqual(logCommits(`${B}\x1fFix it (#497)\x1f2026-12-19T02:00:00+09:00\r\n${C}\x1fMerge pull request #3 from x\x1f\n\n`), [
    { sha: B, subject: 'Fix it (#497)', at: '2026-12-19T02:00:00+09:00' },
    { sha: C, subject: 'Merge pull request #3 from x', at: null },
  ]);
  const raw = (sha: string, message: string) => ({ sha, commit: { message, committer: { date: '2026-12-19T00:00:00Z' } } });
  // GitHub lists oldest first; main's head is the newest.
  const ahead = compareCommits({ status: 'ahead', commits: [raw(B, 'One (#1)\n\nbody'), raw(C, 'Two (#2)')], merge_base_commit: raw(A, 'Built') });
  assert.equal(ahead?.head?.sha, C);
  assert.deepEqual(ahead?.between.map((c) => c.subject), ['Two (#2)', 'One (#1)']);
  assert.equal(ahead?.onMain, true);
  assert.deepEqual(compareCommits({ status: 'identical', commits: [], merge_base_commit: raw(A, 'Built') }), { head: { sha: A, subject: 'Built', at: '2026-12-19T00:00:00Z' }, between: [], total: 0, onMain: true });
  assert.equal(compareCommits({ status: 'diverged', commits: [raw(B, 'One')] })?.onMain, false);
  // A build ahead of main (from a branch): main is the merge base, and nothing on main is missing.
  const behind = compareCommits({ status: 'behind', commits: [], merge_base_commit: raw(B, 'Main') });
  assert.deepEqual([behind?.head?.sha, behind?.between.length, behind?.onMain], [B, 0, false]);
  // Over GitHub's 250: the count is ahead_by, and main's head is not among the commits listed.
  const long = compareCommits({ status: 'ahead', ahead_by: 300, commits: [raw(B, 'One'), raw(C, 'Two')] });
  assert.deepEqual([long?.head, long?.total, long?.between.length], [null, 300, 2]);
  assert.equal(compareCommits({ message: 'Not Found' }), null);
  assert.equal(prOf('Add tools (#496)'), 496);
  assert.equal(prOf('Merge pull request #12 from a/b'), 12);
  assert.equal(prOf('Fix #12 in the middle'), null);
  assert.ok(isAppRepo('https://github.com/wool0826/oh-my-agent-ide.git'));
  assert.ok(isAppRepo('git@github.com:Wool0826/oh-my-agent-ide'));
  assert.ok(!isAppRepo('https://github.com/wool0826/oh-my-agent-ide-docs.git'));
});

test('buildStatus: says whether a rebuild is needed and lists what merged since, with its tasks', () => {
  const build = { commit: A, subject: 'Built here (#495)', dirty: false, builtAt: '2026-12-19T01:00:00.000Z' };
  const between = [{ sha: C, subject: 'Two (#497)', at: '2026-12-19T03:00:00.000Z' }, { sha: B, subject: 'One without a PR', at: null }];
  // Only a PR of the app's own repository: another repository's #497 is another PR.
  const tasks = tasksOf(between, [task('T-2', 'https://github.com/someone/else/pull/497'), task('T-1', 'https://github.com/wool0826/oh-my-agent-ide/pull/497'), task('T-3', null)]);
  assert.deepEqual([...tasks].map(([n, t]) => `${n}:${t.id}`), ['497:T-1']);
  const s: BuildStatus = { build, head: between[0]!, between, onMain: true, source: 'clone of oma', tasks };
  assert.equal(buildStatusText(s, time), [
    'Built from aaaaaaaa "Built here (#495)", built 12-19 01:00.',
    'origin/main: cccccccc "Two (#497)", 12-19 03:00 (clone of oma).',
    'Rebuild: Yes: 2 commit(s) merged since the build.',
    'Merged since:',
    '- cccccccc Two (#497) · T-1 · 12-19 03:00',
    '- bbbbbbbb One without a PR',
  ].join('\n'));
  assert.match(rebuildVerdict({ ...s, between: [] }), /^No/);
  assert.match(buildStatusText({ ...s, head: null, total: 300 }, time), /Rebuild: Yes: 300 commit\(s\)[\s\S]*\n… and 298 more not listed\.$/);
  assert.match(rebuildVerdict({ ...s, build: { ...build, dirty: true }, between: [] }), /^No: .*changes not committed/);
  assert.match(rebuildVerdict({ ...s, onMain: false, between: [] }), /^Maybe: .*not on main/);
  assert.match(rebuildVerdict({ ...s, head: null, onMain: null, problem: 'GitHub said 403' }), /^Unknown: main could not be read \(GitHub said 403\)/);
  assert.match(rebuildVerdict({ ...s, build: { ...build, commit: null } }), /^Unknown: this build has no commit/);
});
