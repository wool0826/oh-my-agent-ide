// A read that failed is shown as failed, never as "nothing" (T-0572): the diff panel and the Markdown export,
// repo_status, PR review comments, and the day the Today view follows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { worktreeDiff } from '../src/main/gitdiff';
import { repoStatus } from '../src/main/repoStatus';
import type { Repo } from '../src/shared/types';
import { ranCheck } from '../src/shared/checkResult';
import { exportMarkdown, type ExportSource, type ExportWords } from '../src/shared/exportMd';
import { repoStatusText, type RepoStatusView } from '../src/shared/repoStatus';
import { reviewBody, type PrComment } from '../src/shared/prComments';
import { DAY_LOOK_MS, dayKey, dayLook, dayTurned } from '../src/shared/today';

test('checkResult: a command that ran gives what it printed, and one that failed gives why', () => {
  assert.deepEqual(ranCheck('git log', { code: 0, stdout: '', stderr: '' }), { kind: 'found', value: '' });
  assert.deepEqual(ranCheck('git merge-base HEAD origin/main', { code: 128, stdout: '', stderr: 'fatal: Not a valid object name origin/main\nmore\n' }),
    { kind: 'failed', reason: 'git merge-base HEAD origin/main failed: fatal: Not a valid object name origin/main', cause: 'git' });
  const quiet = ranCheck('git merge-base', { code: 1, stdout: '', stderr: '' });
  assert.equal(quiet.kind === 'failed' && quiet.reason, 'git merge-base failed: exit code 1');
  const gone = ranCheck('gh api', { code: -1, stdout: '', stderr: '', missing: true }, 'http');
  assert.deepEqual(gone, { kind: 'failed', reason: 'gh api failed: the program is not installed', cause: 'http' });
});

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' });
}

test('diff: a base that cannot be found is an error, not the committed changes dropped', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-diff-fail-'));
  try {
    // A branch with a commit and no origin: merge-base against origin/main fails.
    git(root, 'init', '-q', '-b', 'main', root);
    fs.writeFileSync(path.join(root, 'a.js'), 'one\n');
    git(root, 'add', '.');
    git(root, 'commit', '-q', '-m', 'init');
    git(root, 'switch', '-q', '-c', 'agent/t-1');
    fs.writeFileSync(path.join(root, 'a.js'), 'two\n');
    git(root, 'commit', '-q', '-am', 'edit');
    const v = await worktreeDiff('main', root);
    assert.match(v.error ?? '', /^git merge-base HEAD origin\/main failed: /);
    assert.deepEqual(v.files, []);
    assert.equal(v.branch, 'agent/t-1');
    // The same branch against the local default branch reads: found, with its committed change.
    const ok = await worktreeDiff('main', root, true);
    assert.equal(ok.error, undefined);
    assert.deepEqual(ok.files.map((f) => f.path), ['a.js']);
    // Nothing changed: none, with no error.
    git(root, 'switch', '-q', 'main');
    const same = await worktreeDiff('main', root, true);
    assert.equal(same.error, undefined);
    assert.deepEqual(same.files, []);
    // A history that shares no commit with the base says so.
    git(root, 'switch', '-q', '--orphan', 'agent/t-2');
    fs.writeFileSync(path.join(root, 'b.js'), 'b\n');
    git(root, 'add', '.');
    git(root, 'commit', '-q', '-m', 'apart');
    assert.equal((await worktreeDiff('main', root, true)).error, 'git merge-base HEAD main failed: no common commit');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('repo_status: a clone with no local default branch has nothing to compare, and a broken repository is named', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-status-'));
  try {
    const origin = path.join(root, 'origin.git');
    const seed = path.join(root, 'seed');
    git(root, 'init', '-q', '--bare', '-b', 'main', origin);
    git(root, 'init', '-q', '-b', 'main', seed);
    fs.writeFileSync(path.join(seed, 'a.js'), 'one\n');
    git(seed, 'add', '.');
    git(seed, 'commit', '-q', '-m', 'init');
    git(seed, 'remote', 'add', 'origin', origin);
    git(seed, 'push', '-q', 'origin', 'main');
    const wt = path.join(root, 'wt');
    git(root, 'clone', '-q', origin, wt);
    git(wt, 'switch', '-q', '-c', 'work');
    git(wt, 'branch', '-q', '-D', 'main');
    const repo = { name: 'r', path: wt, url: origin, defaultBranch: 'main' } as Repo;
    const ok = await repoStatus(repo, []);
    assert.match(ok, /Head of origin\/main: \w{7} init/);
    assert.match(ok, /Unmerged task branches: none\./);
    assert.doesNotMatch(ok, /could not be/);
    // Not a repository at all: nothing reads, and nothing is answered as "none".
    const empty = path.join(root, 'empty');
    fs.mkdirSync(empty);
    const bad = await repoStatus({ ...repo, path: empty }, []);
    assert.match(bad, /Head of origin\/main: could not be read: git log failed: /);
    assert.match(bad, /Unmerged task branches: could not be read \(this is not "none"\): git for-each-ref failed: /);
    assert.doesNotMatch(bad, /Unmerged task branches: none/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

const W: ExportWords = {
  report: 'Report', chat: 'Conversation', changes: 'Changes', shots: 'Screenshots',
  who: { user: 'You', worker: 'Worker', dispatcher: 'Dispatcher', auto: 'Auto' },
  ci: { passing: 'passing', failing: 'failing', pending: 'pending', none: 'none', merged: 'merged', closed: 'closed' },
  mask: '[hidden]',
  time: (iso) => iso.slice(11, 16),
  more: (n) => `… ${n} more lines`,
  diffFailed: (why) => `Could not read the diff: ${why}`,
};

const src = (over: Partial<ExportSource>): ExportSource => ({ worker: { id: 'W-05', title: 'Usage', repo: 'r' }, tasks: [], log: [], diff: [], home: 'C:\\Users\\kim', ...over });

test('exportMd: changes that could not be read are said so under Changes; no changes leaves the part out', () => {
  const bad = exportMarkdown(src({ diffError: 'git merge-base HEAD origin/main failed: fatal: bad object' }), ['diff'], W).md;
  assert.match(bad, /### Changes\n\nCould not read the diff: git merge-base HEAD origin\/main failed: fatal: bad object\n/);
  assert.doesNotMatch(exportMarkdown(src({}), ['diff'], W).md, /### Changes/);
  // The part not picked says nothing either way.
  assert.doesNotMatch(exportMarkdown(src({ diffError: 'x' }), ['chat'], W).md, /### Changes/);
  const found = exportMarkdown(src({ diff: [{ path: 'a.ts', added: 1, removed: 0, status: 'M', patch: '@@ -1 +1,2 @@\n a\n+b\n' }] }), ['diff'], W).md;
  assert.match(found, /### Changes/);
  assert.doesNotMatch(found, /Could not read/);
});

const view = (over: Partial<RepoStatusView>): RepoStatusView => ({
  repo: 'r', path: '/r', local: false, defaultBranch: 'main', base: 'origin/main',
  commits: [{ hash: 'abc1234def', subject: 'Fix it', date: '2026-12-19T10:20:00+09:00' }],
  branches: [], mergedBranches: 0, tree: { branch: 'main', changes: [] }, prs: [], ...over,
});

test('repo_status: what git could not read is named with why, never answered as none', () => {
  assert.match(repoStatusText(view({})), /Unmerged task branches: none\.\n/);
  const noList = repoStatusText(view({ branchesError: 'git for-each-ref failed: fatal: not a git repository' }));
  assert.match(noList, /Unmerged task branches: could not be read \(this is not "none"\): git for-each-ref failed: fatal: not a git repository/);
  assert.doesNotMatch(noList, /Unmerged task branches: none/);
  const noCount = repoStatusText(view({ unread: [{ name: 'agent/t-0009', reason: 'git rev-list failed: fatal: bad revision' }] }));
  assert.match(noCount, /Unmerged task branches: none among those that could be counted\.\n/);
  assert.match(noCount, /Task branches whose commits could not be counted \(1; merged or not is not known\):\n- agent\/t-0009: git rev-list failed: fatal: bad revision/);
  const some = repoStatusText(view({
    branches: [{ name: 'agent/t-0001', taskId: 'T-0001', taskStatus: 'done', ahead: 3, behind: 0, local: true, pushed: true }],
    unread: [{ name: 'agent/t-0009', reason: 'git rev-list failed: timeout' }],
  }));
  assert.match(some, /Unmerged task branches \(1; /);
  assert.match(some, /- agent\/t-0009: git rev-list failed: timeout/);
  const noLog = repoStatusText(view({ commits: [], commitsError: 'git log failed: fatal: bad revision', localDefaultError: 'git rev-list failed: fatal: bad revision' }));
  assert.match(noLog, /Head of origin\/main: could not be read: git log failed: fatal: bad revision/);
  assert.match(noLog, /Local main against origin\/main: could not be compared: git rev-list failed: fatal: bad revision/);
  assert.match(repoStatusText(view({ commits: [] })), /origin\/main has no commits\./);
});

const c = (id: string, over: Partial<PrComment> = {}): PrComment => ({ id, author: 'me', body: ' rename x ', where: 'conversation', at: null, ref: null, ...over });

test('prComments: the message says when the inline comments could not be read, and how to read them', () => {
  assert.equal(reviewBody([c('c:1'), c('i:2', { author: 'you', where: 'src/a.ts:4', body: 'why?' })]), '- @me (conversation): rename x\n- @you (src/a.ts:4): why?');
  const body = reviewBody([c('c:1')], 'gh api failed: HTTP 502', 'repos/o/r/pulls/7/comments');
  assert.match(body, /^- @me \(conversation\): rename x\n\nInline comments on the code could not be read \(gh api failed: HTTP 502\)/);
  assert.match(body, /This does not mean there are none\./);
  assert.match(body, /`gh api repos\/o\/r\/pulls\/7\/comments --paginate`/);
});

/** The looks a view following today takes from `start` until the day turns: when it turned, and how many looks. */
function follow(start: Date) {
  const drawn = dayKey(start);
  let now = start;
  let looks = 0;
  while (!dayTurned(drawn, now)) {
    const wait = dayLook(now);
    assert.ok(wait > 0 && wait <= DAY_LOOK_MS, `a look after ${wait} ms`);
    now = new Date(now.getTime() + wait);
    looks++;
  }
  return { at: now, looks, ms: now.getTime() - start.getTime() };
}

test('today: the day turns just past midnight, not at noon of the next day', () => {
  const r = follow(new Date(2026, 11, 22, 23, 58, 30));
  assert.equal(dayKey(r.at), '2026-12-23');
  assert.equal(r.at.getHours(), 0);
  assert.equal(r.at.getMinutes(), 0);
  assert.ok(r.ms >= 90_000 && r.ms < 91_000, `turned after ${r.ms} ms`);
  // Far from midnight it looks again within a minute; close to it, at midnight itself.
  assert.equal(dayLook(new Date(2026, 11, 22, 9)), DAY_LOOK_MS);
  assert.equal(dayLook(new Date(2026, 11, 22, 23, 59, 30)), 30_050);
});

test('today: a computer that slept through midnight shows the new day at its next look', () => {
  // Drawn at 23:00, asleep until 09:00: the timer that was due did not run, and the look after waking sees the day.
  const drawn = dayKey(new Date(2026, 11, 22, 23));
  assert.equal(dayTurned(drawn, new Date(2026, 11, 22, 23, 59, 59)), false);
  assert.equal(dayTurned(drawn, new Date(2026, 11, 23, 0, 0, 1)), true);
  assert.equal(dayTurned(drawn, new Date(2026, 11, 23, 9)), true);
  // Asleep for days, or the clock set back: any other day than the one drawn counts.
  assert.equal(dayTurned(drawn, new Date(2026, 11, 26, 9)), true);
  assert.equal(dayTurned(drawn, new Date(2026, 11, 21, 9)), true);
});

test('today: a day of 23 or 25 hours turns at its own midnight', () => {
  const was = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    // The zone is only used when this Node follows TZ (it does on every platform the app is built on).
    if (new Date(2026, 2, 8, 12).getTimezoneOffset() === new Date(2026, 2, 7, 12).getTimezoneOffset()) return;
    // 8 March 2026 has 23 hours, 1 November 2026 has 25: from the midnight before to the one after.
    for (const [day, hours] of [[new Date(2026, 2, 8, 0, 0, 0), 23], [new Date(2026, 10, 1, 0, 0, 0), 25]] as const) {
      const r = follow(day);
      assert.equal(r.at.getHours(), 0);
      assert.equal(dayKey(r.at), dayKey(new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)));
      assert.ok(Math.abs(r.ms - hours * 3_600_000) < 1000 + r.looks, `${hours} hours, turned after ${r.ms} ms`);
    }
  } finally {
    if (was === undefined) delete process.env.TZ; else process.env.TZ = was;
  }
});
