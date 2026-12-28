// The host is part of what a PR or a repository is told by (T-0728): the same cases on github.com and on a company
// GitHub whose address does not say "github", from the reading of a line to the answer Away gives.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { awayAct, selfMergeGate } from '../src/main/agents/permissions';
import { away } from '../src/main/away';
import { createDecision, onDecisionSettled } from '../src/main/decisions';
import { loadSettings } from '../src/main/settings';
import { store } from '../src/main/store';
import { awayVerdict } from '../src/shared/awayMode';
import { sessionHosts, type GhHosts } from '../src/shared/ghHost';
import { ALLOW, DENY, type Decision, type PrChecks, type Repo, type Task } from '../src/shared/types';

const WT = 'D:/work/repo';
const HOSTS = ['github.com', 'git.example.com'];
const other = (host: string) => HOSTS.find((h) => h !== host)!;
/** The address of a host's API: github.com's has its own name. */
const api = (host: string) => (host === 'github.com' ? 'https://api.github.com' : `https://${host}/api/v3`);
const graphql = (host: string) => (host === 'github.com' ? 'https://api.github.com/graphql' : `https://${host}/api/graphql`);
const pr = (host: string, n = 12, repo = 'o/r') => `https://${host}/${repo}/pull/${n}`;
const green: PrChecks = { ci: 'passing', failed: [], conflicts: false, review: null };

/** What Away says to a merge by the task whose PR is number 12 of o/r on `host`, green. */
const verdict = (command: string, host: string, hosts: GhHosts | null = sessionHosts(host)) =>
  awayVerdict({ source: 'permission' }, { limited: false, rules: {}, act: awayAct('Bash', { command }, WT), prUrl: pr(host), pr: green, hosts });
const goes = (command: string, host: string, hosts?: GhHosts | null) => assert.deepEqual(verdict(command, host, hosts), { kind: 'auto', answer: ALLOW }, `${host}: ${command}`);
const stays = (command: string, host: string, hosts?: GhHosts | null) => assert.equal(verdict(command, host, hosts).kind, 'refuse', `${host}: ${command}`);

/** Ways to merge a PR with a green check, by its number, its address, its repository and the API. */
const merges = (host: string, n = 12, repo = 'o/r') => [
  `gh pr merge ${pr(host, n, repo)} --squash`, `gh pr merge ${n} --squash -R ${host}/${repo}`, `gh pr merge ${n} -R https://${host}/${repo}.git`,
  `gh api -X PUT ${api(host)}/repos/${repo}/pulls/${n}/merge`,
];
/** The same with no host in the line. */
const bare = (n = 12, repo = 'o/r') => [`gh pr merge ${n} --squash -R ${repo}`, `gh api -X PUT repos/${repo}/pulls/${n}/merge`];

test('awayHosts: the task\'s own green PR is merged on its host, however the line names it', () => {
  for (const host of HOSTS) for (const line of ['gh pr merge 12 --squash', ...merges(host), ...bare()]) goes(line, host);
});

test('awayHosts: another PR and another repository are refused on either host', () => {
  for (const host of HOSTS) {
    for (const line of ['gh pr merge 13 --squash', ...merges(host, 13), ...bare(13), ...merges(host, 12, 'o/other'), ...bare(12, 'o/other')]) stays(line, host);
  }
});

test('awayHosts: the same owner/repo and number on the other host is another PR', () => {
  for (const host of HOSTS) for (const line of merges(other(host))) stays(line, host);
});

test('awayHosts: a name without a host is on the host of the session, not of the PR', () => {
  for (const host of HOSTS) for (const line of ['gh pr merge 12 --squash', ...bare()]) stays(line, host, sessionHosts(other(host)));
});

test('awayHosts: a line that sets the host or the repository itself is refused, its own host too', () => {
  for (const host of HOSTS) {
    for (const h of HOSTS) {
      for (const line of [
        `GH_HOST=${h} gh pr merge 12 --squash`, `export GH_HOST=${h}; gh pr merge 12`, `GH_REPO=${h}/o/r gh pr merge 12`,
        `gh api --hostname ${h} -X PUT repos/o/r/pulls/12/merge`,
      ]) stays(line, host);
    }
  }
});

test('awayHosts: a host the line does not write out is refused', () => {
  for (const host of HOSTS) {
    for (const line of ['gh pr merge 12 -R "$H/o/r"', 'gh pr merge "https://$H/o/r/pull/12"', 'gh api -X PUT "https://$H/api/v3/repos/o/r/pulls/12/merge"', 'gh api --hostname "$H" -X PUT repos/o/r/pulls/12/merge']) stays(line, host);
  }
});

test('awayHosts: an address that only contains the host\'s name is on another host', () => {
  for (const host of HOSTS) {
    for (const line of [
      `gh pr merge https://evil.example/${host}/o/r/pull/12`, `gh pr merge https://${host}.evil.example/o/r/pull/12`, `gh pr merge https://${host}@evil.example/o/r/pull/12`,
      `gh pr merge 12 -R ${host}.evil.example/o/r`, `gh api -X PUT https://${host}.evil.example/api/v3/repos/o/r/pulls/12/merge`,
    ]) stays(line, host);
  }
});

test('awayHosts: another port of the host may be another server', () => {
  for (const host of HOSTS) {
    for (const line of [`gh pr merge 12 -R ${host}:8443/o/r`, `gh api -X PUT https://${host}:8443/api/v3/repos/o/r/pulls/12/merge`, `gh api --hostname ${host}:8443 -X PUT repos/o/r/pulls/12/merge`]) stays(line, host);
  }
});

test('awayHosts: with no host known nothing is the task\'s own', () => {
  for (const host of HOSTS) for (const hosts of [null, sessionHosts(null)]) for (const line of ['gh pr merge 12 --squash', ...merges(host), ...bare()]) stays(line, host, hosts);
});

test('awayHosts: behind an ssh alias the folder\'s host tells a number and an address, not a bare repository name', () => {
  for (const host of HOSTS) {
    const hosts = { named: null, folder: host };
    for (const line of ['gh pr merge 12 --squash', ...merges(host)]) goes(line, host, hosts);
    for (const line of [...bare(), ...merges(other(host)), 'gh pr merge 13']) stays(line, host, hosts);
  }
});

/** Whether the gate keeps the line for request_merge, for a Worker whose PR is number 12 of o/r on `host`. */
const gated = async (command: string, host: string, session: string | null = host) =>
  !!(await selfMergeGate('Bash', { command }, () => ({ why: 'Refused.', branch: 'agent/t-1', host: session, prUrl: async () => pr(host) })));

test('awayHosts: a Worker\'s own PR goes through request_merge on either host', async () => {
  for (const host of HOSTS) {
    const node = `gh api ${graphql(host)} -f query='mutation { mergePullRequest(input: {pullRequestId: "X"}) { clientMutationId } }'`;
    for (const line of ['gh pr merge 12', ...merges(host), ...bare(), node]) assert.equal(await gated(line, host), true, `${host}: ${line}`);
  }
});

test('awayHosts: an address of the Worker\'s PR with a sign-in or a port, or one that cannot be read, goes through request_merge too', async () => {
  for (const host of HOSTS) {
    for (const at of [`@${host}`, `a@b@${host}`, `a:b@${host}`, `${host}:8443`, `x?@${host}`]) assert.equal(await gated(`gh pr merge "https://${at}/o/r/pull/12"`, host), true, at);
    for (const line of [`gh pr merge 12 -R ${host}:8443/o/r`, `gh api -X PUT https://${host}:8443/api/v3/repos/o/r/pulls/12/merge`]) assert.equal(await gated(line, host), true, line);
  }
});

test('awayHosts: another PR, and the same one on the other host by its address, are left to the merge rule', async () => {
  for (const host of HOSTS) {
    for (const line of ['gh pr merge 13', ...merges(host, 13), ...bare(13), `gh pr merge ${pr(other(host))}`]) assert.equal(await gated(line, host), false, `${host}: ${line}`);
  }
});

test('awayHosts: with the session\'s host not known, the same PR on any host may be the Worker\'s own', async () => {
  for (const host of HOSTS) {
    for (const line of ['gh pr merge 12', ...merges(host), ...merges(other(host)), ...bare()]) assert.equal(await gated(line, host, null), true, `${host}: ${line}`);
    for (const line of ['gh pr merge 13', ...merges(host, 13)]) assert.equal(await gated(line, host, null), false, `${host}: ${line}`);
  }
});

let count = 0;
const settled = new Map<string, () => void>();
let started = false;

/**
 * The answer Away gives to each line of a Worker, from the permission card to the lookup with gh: the task is on branch
 * agent/t-1 of a repository on `url`, and its PR is number 12 of o/r on `host`. The gh stand-in has a PR 12 of the
 * task's branch on every host, and a PR 13 of another task. `recorded`: the PR and its checks are on the task already.
 */
async function answers(url: string, host: string, lines: string[], recorded = false): Promise<(string | null)[]> {
  if (!started) { started = true; away.init(); onDecisionSettled((d) => { settled.get(d.id)?.(); }); }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-awayhosts-'));
  const stub = path.join(dir, 'gh.mjs');
  fs.writeFileSync(stub, [
    'const a = process.argv.slice(2);',
    `const host = ${JSON.stringify(host)};`,
    "if (a[0] === 'repo') process.stdout.write(JSON.stringify({ url: `https://${host}/o/r` }));",
    'else {',
    "  const url = /^https:\\/\\/([^/]+)\\/.*\\/(\\d+)$/.exec(a[2]);",
    "  const n = url ? url[2] : a[2] === 'agent/t-1' ? '12' : a[2];",
    "  process.stdout.write(JSON.stringify({ url: `https://${url ? url[1] : host}/o/r/pull/${n}`, state: 'OPEN', headRefName: n === '12' ? 'agent/t-1' : 'agent/t-2', isCrossRepository: false, mergeable: 'MERGEABLE', reviewDecision: '', statusCheckRollup: [{ __typename: 'CheckRun', name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' }] }));",
    '}',
  ].join('\n'));
  execFileSync('git', ['init', '-q', '-b', 'agent/t-1', dir]);
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'x'], { cwd: dir });
  const name = `hosts-${++count}`;
  const repo = { name, url, path: dir, description: '', defaultBranch: 'main', addedAt: '' } as Repo;
  const at = new Date().toISOString();
  const task = {
    id: `T-${name}`, title: name, prompt: '', kind: 'code', repo: name, workerId: null, status: 'running', branch: 'agent/t-1', prUrl: recorded ? pr(host) : null, prState: null,
    ...(recorded ? { prChecks: green } : {}), summary: null, files: [], createdAt: at, updatedAt: at, finishedAt: null, reviewSyncedAt: null, seenCommentIds: [],
  } as Task;
  const was = { gh: process.env.OMA_GH_STUB, ambient: process.env.GH_HOST, host: loadSettings().githubHost };
  process.env.OMA_GH_STUB = stub;
  delete process.env.GH_HOST;
  // The other host in Settings: the repository's own one counts, not this.
  loadSettings().githubHost = 'other.example.com';
  store.data.repos.push(repo);
  store.data.tasks.push(task);
  away.set(true);
  try {
    const out: (string | null)[] = [];
    for (const command of lines) {
      const act = awayAct('Bash', { command }, dir);
      const d: Decision = createDecision({ source: 'permission', workerId: null, taskId: task.id, title: command, detail: '', code: command, options: [], questionKey: null }, act);
      if (d.status === 'pending') await new Promise<void>((done) => settled.set(d.id, done));
      settled.delete(d.id);
      out.push(d.answer);
    }
    return out;
  } finally {
    away.set(false);
    if (was.gh === undefined) delete process.env.OMA_GH_STUB; else process.env.OMA_GH_STUB = was.gh;
    if (was.ambient !== undefined) process.env.GH_HOST = was.ambient;
    loadSettings().githubHost = was.host;
    store.data.repos = store.data.repos.filter((r) => r !== repo);
    store.data.tasks = store.data.tasks.filter((x) => x !== task);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** Each line with its answer, so a wrong one is named. */
async function check(url: string, host: string, own: string[], foreign: string[], recorded = false) {
  const got = await answers(url, host, [...own, ...foreign], recorded);
  assert.deepEqual([...own, ...foreign].map((l, i) => [l, got[i]]), [...own.map((l) => [l, ALLOW]), ...foreign.map((l) => [l, DENY])]);
}
const FOREIGN = (host: string) => ['gh pr merge 13 --squash', `gh pr merge 12 -R o/other`, `gh pr merge ${pr(host, 12, 'o/other')}`, ...merges(other(host)), `GH_HOST=${other(host)} gh pr merge 12`];

test('awayHosts: from the card to the answer, only the task\'s own PR is merged, on record or looked up', async () => {
  for (const host of HOSTS) {
    for (const recorded of [true, false]) await check(`https://${host}/o/r.git`, host, ['gh pr merge 12 --squash', ...merges(host), ...bare()], FOREIGN(host), recorded);
  }
});

test('awayHosts: behind an ssh alias gh says the host, and only the task\'s own PR there is merged', async () => {
  for (const host of HOSTS) {
    for (const recorded of [true, false]) await check(`git@work-${host.split('.')[0]}:o/r.git`, host, ['gh pr merge 12 --squash', ...merges(host)], [...FOREIGN(host), ...bare()], recorded);
  }
});
