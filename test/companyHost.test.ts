// A repository on a company GitHub whose address does not say "github" (T-0726), along the paths it takes in the app:
// open PRs of repo_status, the PR of a report, its links and chips, the state calls, and what events are read from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { automations } from '../src/main/automations';
import { actionsRun } from '../src/main/prchecks';
import { checkPrs, mergeNow, pollAutomationEvents } from '../src/main/prmonitor';
import { ghTarget } from '../src/main/repos';
import { repoStatus } from '../src/main/repoStatus';
import { loadSettings } from '../src/main/settings';
import { store } from '../src/main/store';
import { reportLinks, resultLinkList, shortUrls } from '../src/shared/linkify';
import { pickTaskPr, prCandidates, prInRepo, prMismatch } from '../src/shared/prOwner';
import { parsePrUrl, prStateQueries } from '../src/shared/prPoll';
import { extraPrs, taskPrs, type PrTask } from '../src/shared/taskPrs';
import type { Repo, Task } from '../src/shared/types';

const HOST = 'git.example.com';
const REPO = { url: `https://${HOST}/o/r.git`, local: false };
const PR = `https://${HOST}/o/r/pull/7`;

/**
 * repo_status of a repository on `url`, with a gh stand-in signed in to `signedIn`: what it says, and the GH_HOST and
 * first two words of each gh call. `noRemote`: gh finds no GitHub behind the remote.
 */
async function status(url: string, o: { settings?: string; signedIn?: string[]; noRemote?: boolean } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-company-'));
  const log = path.join(dir, 'calls.txt');
  const stub = path.join(dir, 'gh.mjs');
  const auth = (o.signedIn ?? []).map((h) => `${h}\n  - Token: gho_****\n`).join('\n');
  fs.writeFileSync(stub, [
    "import fs from 'node:fs';",
    `fs.appendFileSync(${JSON.stringify(log)}, [process.env.GH_HOST ?? '-', ...process.argv.slice(2, 4)].join(' ') + '\\n');`,
    `if (process.argv[2] === 'auth') process.stdout.write(${JSON.stringify(auth)});`,
    ...(o.noRemote ? ["else { process.stderr.write('none of the git remotes configured for this repository point to a known GitHub host.'); process.exit(1); }"]
      : [`else process.stdout.write(${JSON.stringify(JSON.stringify([{ number: 7, title: 'Add login', headRefName: 'agent/t-1', url: PR }]))});`]),
  ].join('\n'));
  execFileSync('git', ['init', '-q', '-b', 'main', dir]);
  const was = { gh: process.env.OMA_GH_STUB, host: loadSettings().githubHost, ambient: process.env.GH_HOST };
  process.env.OMA_GH_STUB = stub;
  delete process.env.GH_HOST;
  loadSettings().githubHost = o.settings ?? '';
  try {
    const text = await repoStatus({ name: 'company', url, path: dir, description: '', defaultBranch: 'main', addedAt: '' } as Repo, []);
    return { text, calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [] };
  } finally {
    if (was.gh === undefined) delete process.env.OMA_GH_STUB; else process.env.OMA_GH_STUB = was.gh;
    if (was.ambient !== undefined) process.env.GH_HOST = was.ambient;
    loadSettings().githubHost = was.host;
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

test('company host: repo_status lists the open PRs with the host in Settings, on that host', async () => {
  const s = await status(REPO.url, { settings: HOST });
  assert.match(s.text, /Open PRs \(1\):\n- #7 Add login/);
  assert.deepEqual(s.calls, [`${HOST} pr list`]);
});

test('company host: an ssh alias is left to gh, and one that is no GitHub gets no list and no error', async () => {
  const found = await status('git@work:o/r.git');
  assert.match(found.text, /Open PRs \(1\):/);
  assert.deepEqual(found.calls, ['- pr list']);
  assert.doesNotMatch((await status('git@work:o/r.git', { noRemote: true })).text, /Open PRs/);
});

// One test: the hosts gh is signed in to are kept between calls.
test('company host: with Settings empty a gh sign-in on the host is enough, read once, and GitLab gets no PR call', async () => {
  const first = await status(REPO.url, { signedIn: ['github.com', HOST] });
  assert.match(first.text, /Open PRs \(1\):/);
  assert.deepEqual(first.calls, ['- auth status', `${HOST} pr list`]);
  assert.deepEqual((await status(REPO.url)).calls, [`${HOST} pr list`]);
  const lab = await status('https://gitlab.com/o/r.git');
  assert.deepEqual(lab.calls, []);
  assert.doesNotMatch(lab.text, /Open PRs/);
});

test('company host: the PR watch, its CI, the merge and the event triggers all ask the company host', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-company-'));
  const log = path.join(dir, 'calls.txt');
  const stub = path.join(dir, 'gh.mjs');
  const view = { state: 'OPEN', headRefName: 'agent/t-1', headRefOid: 'abc', baseRefName: 'main', mergeable: 'MERGEABLE', comments: [], reviews: [],
    statusCheckRollup: [{ __typename: 'CheckRun', name: 'test', workflowName: 'CI', status: 'COMPLETED', conclusion: 'SUCCESS', detailsUrl: `https://${HOST}/o/r/actions/runs/1/job/2` }] };
  const issue = { number: 3, title: 'Fix login', url: `https://${HOST}/o/r/issues/3`, labels: [{ name: 'bug' }] };
  fs.writeFileSync(stub, [
    "import fs from 'node:fs';",
    'const [a, b] = process.argv.slice(2);',
    `fs.appendFileSync(${JSON.stringify(log)}, [process.env.GH_HOST ?? '-', a, b].join(' ') + '\\n');`,
    `const issues = ${JSON.stringify(path.join(dir, 'issues'))};`,
    `const said = { 'api graphql': { data: { r0: { p7: { state: 'OPEN', headRefName: 'agent/t-1' } } } }, 'pr view': ${JSON.stringify(view)}, 'repo view': { squashMergeAllowed: true },`,
    `  'issue list': fs.existsSync(issues) ? [${JSON.stringify(issue)}] : [] };`,
    "process.stdout.write(JSON.stringify(said[a + ' ' + b] ?? []));",
  ].join('\n'));
  const was = { gh: process.env.OMA_GH_STUB, onEvent: automations.onEvent, tasks: store.data.tasks, repos: store.data.repos, automations: store.data.automations, seen: store.data.autoSeen, host: loadSettings().githubHost };
  process.env.OMA_GH_STUB = stub;
  loadSettings().githubHost = 'github.com';
  const now = new Date().toISOString();
  const task = { id: 'T-1', title: 'Add login', prompt: '', kind: 'code', repo: 'company', workerId: null, status: 'pr_open', branch: 'agent/t-1', prUrl: PR, prState: 'OPEN', summary: null, files: [],
    createdAt: now, updatedAt: now, startedAt: now, finishedAt: now, reviewSyncedAt: null, seenCommentIds: [] } as Task;
  Object.assign(store.data, { tasks: [task], automations: [], autoSeen: {}, repos: [{ name: 'company', url: REPO.url, path: dir, description: '', defaultBranch: 'main', addedAt: now }] });
  const fired: (string | undefined)[] = [];
  automations.onEvent = (ev) => { fired.push(ev.url); };
  automations.add({ prompt: 'Look at it', trigger: { kind: 'issueLabel', repo: 'company', label: 'bug' } });
  try {
    await checkPrs({ full: true });
    assert.equal(task.prChecks?.ci, 'passing');
    assert.equal(await mergeNow(PR, { ...process.env, GH_HOST: HOST }, parsePrUrl(PR)!, 'abc', () => true), null);
    await pollAutomationEvents();
    fs.writeFileSync(path.join(dir, 'issues'), '');
    await pollAutomationEvents();
    assert.deepEqual(fired, [issue.url]);
    const calls = fs.readFileSync(log, 'utf8').trim().split('\n');
    for (const c of ['api graphql', 'pr view', 'pr merge', 'issue list']) assert.ok(calls.includes(`${HOST} ${c}`), `${c}: ${calls.join(', ')}`);
    assert.deepEqual(calls.filter((c) => !c.startsWith(`${HOST} `)), []);
  } finally {
    automations.onEvent = was.onEvent;
    loadSettings().githubHost = was.host;
    Object.assign(store.data, { tasks: was.tasks, repos: was.repos, automations: was.automations, autoSeen: was.seen });
    if (was.gh === undefined) delete process.env.OMA_GH_STUB; else process.env.OMA_GH_STUB = was.gh;
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});

test('company host: a report\'s PR is the task\'s, and the same owner and name on github.com is not', () => {
  const task = { kind: 'code' as const, branch: 'agent/t-1' };
  const other = 'https://github.com/o/r/pull/7';
  assert.equal(pickTaskPr(prCandidates(`RESULT: done\nPR: ${PR}\nsee ${other}`), task, REPO), PR);
  assert.equal(prInRepo(other, REPO.url), false);
  assert.equal(prMismatch({ url: PR, state: 'OPEN', headRefName: 'agent/t-1' }, task, REPO), null);
});

test('company host: a PR in a report is named, kept and shown as one', () => {
  assert.deepEqual(reportLinks(`See ${PR}.`), [{ url: PR, kind: 'pr', name: '7' }]);
  assert.deepEqual(resultLinkList(`RESULT: done\nFollows ${PR}`), [PR]);
  assert.equal(shortUrls(`Opened ${PR}.`, 'Artifact'), 'Opened PR #7.');
  assert.equal(reportLinks(`https://${HOST}/o/r/pulls`)[0].kind, 'link');
  const x: PrTask = { id: 'T-1', prUrl: `https://${HOST}/o/r/pull/8`, prState: 'OPEN', summary: null, links: [PR] };
  assert.deepEqual(extraPrs([x], [REPO]), [PR]);
  assert.deepEqual(taskPrs(x, [x], [REPO]).map((p) => p.num), ['8', '7']);
});

test('company host: PR states, CI runs, issues and events are read from the host itself', async () => {
  assert.deepEqual(prStateQueries([PR, 'https://github.com/o/r/pull/7']).map((q) => q.host), [HOST, 'github.com']);
  assert.deepEqual(actionsRun(`https://${HOST}/o/r/actions/runs/12/job/3`), { repo: `${HOST}/o/r`, id: '12' });
  assert.deepEqual(await ghTarget({ ...REPO, path: '' }), { host: HOST, slug: 'o/r' });
});
