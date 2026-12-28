import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mergeTarget } from '../src/main/mergeRequest';
import { store } from '../src/main/store';
import { loadSettings } from '../src/main/settings';
import type { Repo, Task, Worker } from '../src/shared/types';

// request_merge on a branch a Worker named itself (T-0557): a real repository, and a gh stand-in that answers
// `gh pr view` with the PR in pr.json (none when the file is missing). As the real one does, it fails with a GH_HOST
// none of the remotes is on (T-0723).
function setup(local: boolean, url = 'https://github.com/o/r') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-mrq-'));
  const repoDir = path.join(dir, 'repo');
  fs.mkdirSync(repoDir);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repoDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  // Made long before any task: the reflog takes its time from the committer date.
  const gitOld = (...args: string[]) => execFileSync('git', args, { cwd: repoDir, stdio: 'ignore', env: { ...process.env, GIT_COMMITTER_DATE: '2020-01-01T00:00:00Z' } });
  const commit = (file: string) => { fs.writeFileSync(path.join(repoDir, file), file); git('add', '.'); git('commit', '-qm', file); };
  git('init', '-q', '-b', 'main'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't'); git('config', 'core.autocrlf', 'false');
  commit('a.txt');
  const prFile = path.join(dir, 'pr.json');
  const stub = path.join(dir, 'gh.mjs');
  fs.writeFileSync(stub, [
    "import fs from 'node:fs';",
    `const f = ${JSON.stringify(prFile)};`,
    "if (!fs.existsSync(f)) { process.stderr.write('no pull requests found for branch'); process.exit(1); }",
    'const pr = fs.readFileSync(f, "utf8");',
    'const host = process.env.GH_HOST;',
    'if (host && host !== new URL(JSON.parse(pr).url).host) { process.stderr.write("none of the git remotes configured for this repository correspond to the GH_HOST environment variable"); process.exit(1); }',
    'process.stdout.write(pr);',
  ].join('\n'));
  const name = `mrq-${path.basename(dir)}`;
  const repo = { name, url: local ? '' : url, path: repoDir, description: '', defaultBranch: 'main', addedAt: '', local } as Repo;
  store.data.repos.push(repo);
  const task = (id: string, o: Partial<Task> = {}) => {
    const t = { id, title: id, prompt: '', kind: 'code', repo: name, workerId: 'W-1', status: 'running', branch: `agent/${id.toLowerCase()}`, prUrl: null, prState: null,
      summary: null, files: [], createdAt: new Date(Date.now() - 60_000).toISOString(), updatedAt: '', finishedAt: null, reviewSyncedAt: null, seenCommentIds: [], mergeCommit: null, parentId: null, ...o } as Task;
    store.data.tasks.push(t);
    return t;
  };
  const pr = (o: Record<string, unknown>) => fs.writeFileSync(prFile, JSON.stringify({ url: 'https://github.com/o/r/pull/5', state: 'OPEN', isCrossRepository: false, headRefOid: git('rev-parse', 'HEAD'), ...o }));
  const w = { id: 'W-1', cwd: repoDir } as Worker;
  const was = process.env.OMA_GH_STUB;
  process.env.OMA_GH_STUB = stub;
  const done = () => {
    if (was === undefined) delete process.env.OMA_GH_STUB; else process.env.OMA_GH_STUB = was;
    store.data.repos = store.data.repos.filter((r) => r !== repo);
    store.data.tasks = store.data.tasks.filter((t) => t.repo !== name);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  };
  return { git, gitOld, commit, task, pr, w, done, prFile };
}

test('request_merge: a PR from feature/… on GitHub is queued and the branch becomes the task\'s', async () => {
  const s = setup(false);
  try {
    const t = s.task('T-0901');
    s.git('switch', '-qc', 'feature/login'); s.commit('b.txt');
    s.pr({ headRefName: 'feature/login' });
    const got = await mergeTarget(s.w, t);
    assert.deepEqual(got, { req: { taskId: 'T-0901', prUrl: 'https://github.com/o/r/pull/5' }, base: 'main' });
    assert.equal(t.branch, 'feature/login');
    assert.equal(t.prUrl, 'https://github.com/o/r/pull/5');
  } finally { s.done(); }
});

/** With this host in Settings and this GH_HOST in the app's own environment. */
async function withHosts(settings: string, ambient: string | undefined, fn: () => Promise<void>) {
  const was = { settings: loadSettings().githubHost, env: process.env.GH_HOST };
  const env = (v: string | undefined) => { if (v === undefined) delete process.env.GH_HOST; else process.env.GH_HOST = v; };
  loadSettings().githubHost = settings;
  env(ambient);
  try { await fn(); } finally { loadSettings().githubHost = was.settings; env(was.env); }
}

test('request_merge: the PR is looked up on the repository\'s own host, whatever Settings and the app\'s environment say (T-0723)', async () => {
  const COMPANY = 'github.company.com';
  const cases: [url: string, prHost: string, settings: string, ambient?: string][] = [
    ['https://github.com/o/r.git', 'github.com', COMPANY],
    [`git@${COMPANY}:o/r.git`, COMPANY, 'github.com'],
    [`https://${COMPANY}/o/r.git`, COMPANY, '', 'github.com'],
    ['ssh://git@github.com/o/r', 'github.com', '', COMPANY],
    // An ssh alias: no GH_HOST at all, so gh finds the host itself.
    ['git@github-work:o/r.git', 'github.com', COMPANY, COMPANY],
  ];
  for (const [url, prHost, settings, ambient] of cases) {
    const s = setup(false, url);
    try {
      await withHosts(settings, ambient, async () => {
        const t = s.task('T-0911');
        s.git('switch', '-qc', 'agent/t-0911'); s.commit('b.txt');
        const prUrl = `https://${prHost}/o/r/pull/5`;
        s.pr({ headRefName: 'agent/t-0911', url: prUrl });
        assert.deepEqual(await mergeTarget(s.w, t), { req: { taskId: 'T-0911', prUrl }, base: 'main' }, url);
      });
    } finally { s.done(); }
  }
});

test('request_merge: when no PR is found, the refusal names the host it looked on (T-0723)', async () => {
  const s = setup(false, 'git@github.company.com:o/r.git');
  try {
    await withHosts('github.com', undefined, async () => {
      const t = s.task('T-0912');
      s.git('switch', '-qc', 'agent/t-0912'); s.commit('b.txt');
      assert.match(await mergeTarget(s.w, t) as string, /^Refused: no PR was found for this task's branch agent\/t-0912 on github\.company\.com \(/);
    });
  } finally { s.done(); }
});

test('request_merge: a rename in mid-task is followed to the PR opened from the new name', async () => {
  const s = setup(false);
  try {
    const t = s.task('T-0902', { branch: 'feature/login' });
    s.git('switch', '-qc', 'feature/login'); s.commit('b.txt');
    s.git('branch', '-m', 'fix/login');
    s.pr({ headRefName: 'fix/login', url: 'https://github.com/o/r/pull/6' });
    const got = await mergeTarget(s.w, t);
    assert.equal(typeof got, 'object');
    assert.equal(t.branch, 'fix/login');
    assert.equal(t.prUrl, 'https://github.com/o/r/pull/6');
  } finally { s.done(); }
});

test('request_merge: a local-only repository queues the feature/… branch the Worker is on', async () => {
  const s = setup(true);
  try {
    const t = s.task('T-0903');
    s.git('switch', '-qc', 'feature/local'); s.commit('b.txt');
    assert.deepEqual(await mergeTarget(s.w, t), { req: { taskId: 'T-0903', branch: 'feature/local', repo: t.repo }, base: 'main' });
    assert.equal(t.branch, 'feature/local');
  } finally { s.done(); }
});

test('request_merge: the default branch, a protected one or another task\'s branch as the worktree\'s is refused with why', async () => {
  const s = setup(false);
  try {
    const t = s.task('T-0904');
    s.pr({ headRefName: 'main' });
    assert.match(await mergeTarget(s.w, t) as string, /^Refused: your worktree is on main, but this task's branch is agent\/t-0904 \(main is the repository's default branch\)/);
    s.git('switch', '-qc', 'master'); s.commit('m.txt');
    assert.match(await mergeTarget(s.w, t) as string, /^Refused: your worktree is on master, .*master is a protected branch name/);
    s.task('T-0905', { branch: 'feature/other' });
    s.git('switch', '-qc', 'feature/other'); s.commit('o.txt');
    assert.match(await mergeTarget(s.w, t) as string, /^Refused: your worktree is on feature\/other, .*feature\/other is the branch of T-0905/);
    assert.equal(t.branch, 'agent/t-0904');
    assert.equal(t.prUrl, null);
  } finally { s.done(); }
});

test('request_merge: a PR that is not the task\'s own is refused, naming what was expected and found', async () => {
  const s = setup(false);
  try {
    const t = s.task('T-0906');
    s.git('switch', '-qc', 'feature/mine'); s.commit('b.txt');
    s.pr({ headRefName: 'feature/mine', isCrossRepository: true });
    assert.match(await mergeTarget(s.w, t) as string, /is not this task's PR: expected a head branch in o\/r, found feature\/mine from a fork\.$/);
    s.pr({ headRefName: 'feature/mine', url: 'https://github.com/x/y/pull/1' });
    assert.match(await mergeTarget(s.w, t) as string, /is not this task's PR: expected a PR in o\/r, found one in x\/y\.$/);
    s.pr({ headRefName: 'feature/theirs' });
    assert.match(await mergeTarget(s.w, t) as string, /is not this task's PR: expected head branch feature\/mine, found feature\/theirs\.$/);
    s.pr({ headRefName: 'feature/mine', state: 'CLOSED' });
    assert.match(await mergeTarget(s.w, t) as string, /^Refused: https:\/\/github\.com\/o\/r\/pull\/5 is closed, not open\.$/);
    fs.rmSync(s.prFile);
    assert.match(await mergeTarget(s.w, t) as string, /^Refused: no PR was found for this task's branch feature\/mine/);
    assert.equal(t.prUrl, null);
  } finally { s.done(); }
});

test('request_merge: a branch the task did not make is refused: the user\'s own, or one fetched from origin', async () => {
  const s = setup(false);
  try {
    const t = s.task('T-0907');
    s.gitOld('branch', 'feature/users');
    s.git('switch', '-q', 'feature/users'); s.commit('u.txt');
    s.pr({ headRefName: 'feature/users' });
    assert.match(await mergeTarget(s.w, t) as string, /^Refused: your worktree is on feature\/users, .*feature\/users was there before this task/);
    s.git('switch', '-qc', 'feature/fetched'); s.commit('f.txt');
    s.git('update-ref', '-m', 'fetch: storing head', 'refs/remotes/origin/feature/fetched', 'HEAD');
    assert.match(await mergeTarget(s.w, t) as string, /origin\/feature\/fetched was not first pushed by this task/);
    assert.equal(t.branch, 'agent/t-0907');
    s.git('switch', '-qc', 'feature/pushed'); s.commit('p.txt');
    s.git('update-ref', '-m', 'update by push', 'refs/remotes/origin/feature/pushed', 'HEAD');
    s.pr({ headRefName: 'feature/pushed' });
    assert.equal(typeof await mergeTarget(s.w, t), 'object');
    assert.equal(t.branch, 'feature/pushed');
  } finally { s.done(); }
});
