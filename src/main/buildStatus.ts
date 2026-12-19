// app_build_status (T-0511): the commit the running app was built from, main of the app's own repository, and what
// merged between them. Main is read from a registered clone of the app's repository (fetched first), or else from
// GitHub's public API, as the update check does (T-0491).

import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { store } from './store';
import { log } from './log';
import { run } from './util';
import { gitEnv } from './repos';
import { MAIN_API, installedCommit } from '../shared/update';
import { LOG_FORMAT, buildCompareApi, buildInfoFrom, compareCommits, isAppRepo, logCommits, tasksOf, type BuildInfo, type BuildStatus } from '../shared/buildStatus';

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
async function fromClone(dir: string, commit: string, name: string): Promise<Omit<BuildStatus, 'build' | 'tasks'> | null> {
  const fetched = (await git(dir, ['fetch', '-q', 'origin', 'main'], 60_000)).code === 0;
  if ((await git(dir, ['cat-file', '-e', `${commit}^{commit}`])).code !== 0) return null;
  const head = logCommits((await git(dir, ['log', '-1', LOG_FORMAT, 'origin/main'])).stdout)[0];
  if (!head) return null;
  const between = logCommits((await git(dir, ['log', LOG_FORMAT, `${commit}..origin/main`])).stdout);
  const anc = (await git(dir, ['merge-base', '--is-ancestor', commit, 'origin/main'])).code;
  return { head, between, onMain: anc === 0 ? true : anc === 1 ? false : null, source: `clone of ${name}${fetched ? '' : ', as of its last fetch'}` };
}

const getJson = async (url: string) => fetch(url, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'oh-my-agent-ide' }, signal: AbortSignal.timeout(15_000) });

async function fromGitHub(commit: string): Promise<Omit<BuildStatus, 'build' | 'tasks'>> {
  try {
    const res = await getJson(buildCompareApi(commit));
    const c = res.ok ? compareCommits(await res.json()) : null;
    // Over 250 commits behind, the compare does not reach main's head: it is read on its own.
    if (c && !c.head) c.head = compareCommits({ status: 'ahead', commits: [await (await getJson(MAIN_API)).json()] })?.head ?? null;
    if (c) return { ...c, source: 'GitHub' };
    return { head: null, between: [], onMain: null, source: 'GitHub', problem: res.ok ? 'an answer it could not read' : `GitHub said ${res.status}` };
  } catch (e) {
    log.warn('build status', (e as Error).message);
    return { head: null, between: [], onMain: null, source: 'GitHub', problem: 'GitHub could not be reached' };
  }
}

export async function appBuildStatus(): Promise<BuildStatus> {
  const build = thisBuild();
  const repo = store.data.repos.find((r) => !r.local && isAppRepo(r.url) && fs.existsSync(r.path)) ?? null;
  if (!build.commit) return { build, head: null, between: [], onMain: null, source: '', tasks: new Map() };
  const main = (repo && await fromClone(repo.path, build.commit, repo.name)) || await fromGitHub(build.commit);
  return { build, ...main, tasks: tasksOf(main.between, store.data.tasks) };
}
