// app_build_status (T-0511): the commit the running app was built from, main of the app's own repository, and what
// merged between them. Main is read from a registered clone of the app's repository (fetched first), or else from
// GitHub's public API. The update check reads main here too (T-0566).

import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { store } from './store';
import { log } from './log';
import { run } from './util';
import { gitEnv } from './repos';
import { MAIN_API, installedCommit } from '../shared/update';
import { LOG_FORMAT, buildCompareApi, buildInfoFrom, compareCommits, isAppRepo, logCommits, tasksOf, type BuildInfo, type BuildStatus, type MainRead } from '../shared/buildStatus';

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
  const between = logCommits((await git(dir, ['log', LOG_FORMAT, `${commit}..origin/main`])).stdout);
  const anc = (await git(dir, ['merge-base', '--is-ancestor', commit, 'origin/main'])).code;
  return { head, between, onMain: anc === 0 ? true : anc === 1 ? false : null, source, stale: !fetched };
}

const getJson = async (url: string) => fetch(url, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'oh-my-agent-ide' }, signal: AbortSignal.timeout(15_000) });

/** Main's newest commit from GitHub's public API. */
const headOf = (answer: unknown) => compareCommits({ status: 'ahead', commits: [answer] })?.head ?? null;

async function fromGitHub(commit: string | null): Promise<MainRead> {
  const failed = (problem: string): MainRead => ({ head: null, between: [], onMain: null, source: 'GitHub', problem });
  // 404 is also GitHub's answer for a private repository asked without an account.
  const said = (status: number) => `GitHub said ${status}${status === 404 ? ' (the repository is private, or the commit is not on GitHub)' : ''}`;
  try {
    const res = await getJson(commit ? buildCompareApi(commit) : MAIN_API);
    if (!res.ok) return failed(said(res.status));
    if (!commit) {
      const head = headOf(await res.json());
      return head ? { head, between: [], onMain: null, source: 'GitHub' } : failed('an answer it could not read');
    }
    const c = compareCommits(await res.json());
    // Over 250 commits behind, the compare does not reach main's head: it is read on its own.
    if (c && !c.head) c.head = headOf(await (await getJson(MAIN_API)).json());
    return c ? { ...c, source: 'GitHub' } : failed('an answer it could not read');
  } catch (e) {
    log.warn('build status', (e as Error).message);
    return failed('GitHub could not be reached');
  }
}

/**
 * Main for a build's commit (null: not known, so main's head only): from a registered clone of the app's repository,
 * else GitHub. app_build_status and the update check both read it here (T-0566).
 */
export async function readMain(commit: string | null): Promise<MainRead> {
  const repo = store.data.repos.find((r) => !r.local && isAppRepo(r.url) && fs.existsSync(r.path)) ?? null;
  return (repo && await fromClone(repo.path, commit, repo.name)) || await fromGitHub(commit);
}

export async function appBuildStatus(): Promise<BuildStatus> {
  const build = thisBuild();
  if (!build.commit) return { build, head: null, between: [], onMain: null, source: '', tasks: new Map() };
  const main = await readMain(build.commit);
  return { build, ...main, tasks: tasksOf(main.between, store.data.tasks) };
}
