// The processors the Workers and the merge queue's checks use (T-0961), as the setting says now; the rules are in
// shared/cpuLimit.ts. Binding the processes is the resource monitor's, which knows whose each one is (resources.ts).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runLine, type LineOpts, type LineResult } from './cmdLine';
import { resources } from './resources';
import { loadSettings } from './settings';
import { cargoThreads, checkLimit, cpuEnv, type RepoThreads } from '../shared/cpuLimit';
import { IDE } from '../shared/resources';

const all = os.cpus().length;

/** What cargo's configuration says for work in `dir`, as cargo finds it: the nearest file first, the user's own last. */
function repoThreads(dir: string): RepoThreads {
  const at: string[] = [];
  for (let d = path.resolve(dir); ; d = path.dirname(d)) { at.push(path.join(d, '.cargo')); if (d === path.dirname(d)) break; }
  at.push(process.env.CARGO_HOME ?? path.join(os.homedir(), '.cargo'));
  const out: RepoThreads = {};
  for (const d of at.reverse()) for (const name of ['config.toml', 'config']) {
    try { Object.assign(out, cargoThreads(fs.readFileSync(path.join(d, name), 'utf8'))); break; } catch { /* none there */ }
  }
  return out;
}

/** The variables of a process started in `dir` for a Worker or a check. */
export const limitEnv = (dir: string): Record<string, string> => cpuEnv(loadSettings().cpuCores, all, process.env, repoThreads(dir));

/** A check's time limit, longer with fewer processors. */
export const checkMs = (ms: number) => checkLimit(ms, loadSettings().cpuCores, all);

/** A command line of the merge queue's checks (runLine), within the processors of the setting. */
export const runCheck = (line: string, cwd: string, ms: number, o: LineOpts = {}): Promise<LineResult> => {
  let pid: number | undefined;
  return runLine(line, cwd, ms, {
    ...o,
    env: { ...(o.env ?? { CI: '1' }), ...limitEnv(cwd) },
    started: (p) => { pid = p; resources.track(p, IDE, true); },
  }).finally(() => resources.untrack(pid));
};
