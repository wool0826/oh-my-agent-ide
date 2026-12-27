// app_build_status (T-0511): the commit the running app was built from, main of the app's own repository, and what
// merged between them. Main is read from a registered clone of the app's repository (fetched first), or else from
// GitHub's public API. The update check reads main here too (T-0566).

import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { store } from './store';
import { fakeMode } from './fake';
import { run } from './util';
import { gitEnv } from './repos';
import { MAIN_API, installedCommit } from '../shared/update';
import { askGitHub } from './githubApi';
import { LOG_FORMAT, appPr, buildCompareApi, buildInfoFrom, compareCommits, isAppRepo, logCommits, prsBehind, tasksOf, type BuildInfo, type BuildStatus, type MainRead } from '../shared/buildStatus';

/** Embedded by build.mjs; missing under the unit tests' bundle. */
declare const __OMA_BUILD__: unknown;

export function thisBuild(): BuildInfo {
  let packaged: string | null = null;
  try { packaged = installedCommit(JSON.parse(fs.readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8'))); } catch { /* none */ }
  return buildInfoFrom(typeof __OMA_BUILD__ === 'undefined' ? null : __OMA_BUILD__, packaged);
}

// No credential prompt or window: a clone that needs one fails its fetch and answers as of its last fetch.
const git = (cwd: string, args: string[], timeoutMs = 20_000) => run('git', args, { cwd, timeoutMs, env: gitEnv() });

/** Main of a local clone, after a fetch (as of the last fetch when it fails). Null when the build's commit is not in it. */
async function fromClone(dir: string, commit: string | null, name: string): Promise<MainRead | null> {
  const fetched = (await git(dir, ['fetch', '-q', 'origin', 'main'], 60_000)).code === 0;
  if (commit && (await git(dir, ['cat-file', '-e', `${commit}^{commit}`])).code !== 0) return null;
  const head = logCommits((await git(dir, ['log', '-1', LOG_FORMAT, 'origin/main'])).stdout)[0];
  if (!head) return null;
  const source = `clone of ${name}${fetched ? '' : ', as of its last fetch'}`;
  if (!commit) return { head, between: [], onMain: null, source, stale: !fetched };
  // A git that failed or timed out is a failed reading: its empty output is not "nothing new".
  const failed = (problem: string): MainRead => ({ head, between: [], onMain: null, source, stale: !fetched, problem, cause: 'git' });
  const past = await git(dir, ['log', LOG_FORMAT, `${commit}..origin/main`]);
  if (past.code !== 0) return failed('git log failed in the clone');
  const base = await git(dir, ['merge-base', commit, 'origin/main']);
  const at = base.stdout.trim();
  if (base.code !== 0 || !at) return failed('git merge-base failed in the clone');
  return { head, between: logCommits(past.stdout), onMain: at === commit, source, stale: !fetched };
}

/** Main's newest commit from GitHub's public API. */
const headOf = (answer: unknown) => compareCommits({ status: 'ahead', commits: [answer] })?.head ?? null;

async function fromGitHub(commit: string | null): Promise<MainRead> {
  const failed = (problem: string, cause: MainRead['cause'] = 'other', status?: number): MainRead => ({ head: null, between: [], onMain: null, source: 'GitHub', problem, cause, status });
  // 404 is also GitHub's answer for a private repository asked without an account: it is asked again through gh (T-0571).
  const res = await askGitHub(commit ? buildCompareApi(commit) : MAIN_API, 'the repository is private, or the commit is not on GitHub');
  if (res.kind !== 'found') return res.kind === 'failed' ? failed(res.reason, res.cause, res.status) : failed('an answer it could not read');
  if (!commit) {
    const head = headOf(res.value);
    return head ? { head, between: [], onMain: null, source: 'GitHub' } : failed('an answer it could not read');
  }
  const c = compareCommits(res.value);
  // Over 250 commits behind, the compare does not reach main's head: it is read on its own.
  if (c && !c.head) c.head = await askGitHub(MAIN_API).then((r) => (r.kind === 'found' ? headOf(r.value) : null));
  return c ? { ...c, source: 'GitHub' } : failed('an answer it could not read');
}

/**
 * Main for a build's commit (null: not known, so main's head only): from a registered clone of the app's repository,
 * else GitHub. app_build_status and the update check both read it here (T-0566).
 */
export function readMain(commit: string | null): Promise<MainRead> {
  // One reading at a time per commit: the timed check, update_app and app_build_status never fetch the clone at once.
  const key = commit ?? '';
  let p = reading.get(key);
  if (!p) {
    p = readMainNow(commit).then((m) => { keepBehind(commit, m); return m; }).finally(() => reading.delete(key));
    reading.set(key, p);
  }
  return p;
}
const reading = new Map<string, Promise<MainRead>>();

/** The app's own PRs that merged after the running build (AppState.appBehind), as of the last reading; null: not known. */
let behind: number[] | null = null;
export const appBehind = () => behind;

function keepBehind(commit: string | null, m: MainRead) {
  if (!commit || commit !== thisBuild().commit) return;
  // A reading that failed says nothing new; the PRs behind before it still are.
  const next = m.problem ? behind : prsBehind(m);
  if (JSON.stringify(next) === JSON.stringify(behind)) return;
  behind = next;
  store.emit('changed');
}

/** Read it at the start and after a merge, when a task's merged PR is the app's own. */
export function refreshBehind() {
  const { commit } = thisBuild();
  if (fakeMode() || !commit || !store.data.tasks.some((x) => x.mergedAt && appPr(x.prUrl))) return;
  void readMain(commit).catch(() => {});
}

async function readMainNow(commit: string | null): Promise<MainRead> {
  const repo = store.data.repos.find((r) => !r.local && isAppRepo(r.url) && fs.existsSync(r.path)) ?? null;
  const clone = repo && await fromClone(repo.path, commit, repo.name);
  if (clone) return clone;
  const hub = await fromGitHub(commit);
  // The clone had no answer (the build's commit is not in it, or it has no origin/main): said beside GitHub's failure.
  return repo && hub.problem ? { ...hub, problem: `${hub.problem}; the clone of ${repo.name} does not have the build's commit or main` } : hub;
}

export async function appBuildStatus(): Promise<BuildStatus> {
  const build = thisBuild();
  if (!build.commit) return { build, head: null, between: [], onMain: null, source: '', tasks: new Map() };
  const main = await readMain(build.commit);
  return { build, ...main, tasks: tasksOf(main.between, store.data.tasks) };
}
