// The merge queue's screen check (T-0427, rules in shared/visualGate.ts): the repository's own visual e2e run locally
// on the PR merged over its base, in a worktree of its own beside the app's data, before the queue merges it. One
// run at a time; each head is checked once, and content that passed is not compared again (main/checkReuse.ts, T-0880). A run that could
// not compare is made once more before the head counts as not compared (T-0569).

import { passOnce } from './checkReuse';
import { checkMs, runCheck } from './cpuLimit';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { log } from './log';
import { run } from './util';
import { alive, quitSignal, type CheckGit } from './mergeTests';
import { VISUAL_MAX_FILES, VISUAL_MAX_MS, VISUAL_OUT, VISUAL_SCRIPT, VISUAL_TRIES, baselineNames, errorDetail, intentScreens, staleCheckDirs, visualRelevant, visualScript, visualVerdict, type VisualVerdict } from '../shared/visualGate';
import type { Repo } from '../shared/types';

type Verdict = { state: VisualVerdict['state'] | 'skip'; detail?: string; screens?: string[]; outside?: string[]; fresh?: string[]; lost?: string[]; final?: boolean; timedOut?: boolean; minutes?: number; reused?: string };
type Result = { state: 'running' } | Verdict;

/** By PR and head: `<url>#<sha>`. A head checked once keeps its result; a new head (the base taken in) is checked again. */
const results = new Map<string, Result>();
const MAX_KEPT = 100;
let running: string | null = null;

const keyOf = (url: string, head: string) => `${url.toLowerCase()}#${head}`;

/** What the queue knows of a PR head's check: null when it is not checked; `todo` to start it. */
export function visualFacts(repo: Repo | null, url: string, head: string, files: readonly string[]): { state: 'todo' | 'running' | 'pass' | 'diff' | 'error' } | null {
  if (!repo || !head || !visualRelevant(files)) return null;
  const r = results.get(keyOf(url, head));
  if (!r) return running ? { state: 'running' } : { state: 'todo' };
  if (r.state === 'skip') return null;
  return { state: r.state };
}

/**
 * Whether a PR head's screens will be compared, before its check starts: by what it changes and the script in the
 * repository's checkout, then by what the check itself found in the merged tree.
 */
export function visualPlanned(repo: Repo | null, url: string, head: string, files: readonly string[]): boolean {
  if (!repo || !visualRelevant(files)) return false;
  const r = results.get(keyOf(url, head));
  return r ? r.state !== 'skip' : hasScript(repo.path) !== 'no';
}

/** Forget a head's result, so that the PR put back in the queue is compared again (on the base it then has). */
export function visualForget(url: string, head: string) {
  const key = keyOf(url, head);
  if (running !== key) results.delete(key);
}

/** Forget every pass in memory (mergeTests.ts testForgetPasses). */
export function visualForgetPasses() {
  for (const [key, r] of results) if (r.state === 'pass') results.delete(key);
}

/** When the pass of a head was made by an earlier run of the same content (T-0880); undefined for a run of its own. */
export function visualReused(url: string, head: string): string | undefined {
  const r = results.get(keyOf(url, head));
  return r?.state === 'pass' ? r.reused : undefined;
}

/** The screens a finished check found outside the PR's intent, for the queue's note. */
export function visualOutside(url: string, head: string): string[] {
  const r = results.get(keyOf(url, head));
  return r && r.state !== 'running' ? r.outside ?? [] : [];
}

/** The new screens a finished check found (no baseline picture yet), for the queue's note after the merge. */
export function visualFresh(url: string, head: string): string[] {
  const r = results.get(keyOf(url, head));
  return r && r.state !== 'running' ? r.fresh ?? [] : [];
}

const GIT_USER = ['-c', 'user.name=Oh My Agent IDE', '-c', 'user.email=visual-check@localhost'];
const ROOT = path.join(os.tmpdir(), 'oma-visual');
/** This process's own folder there: another app (an e2e run's) never clears it during a check (T-0569). */
const OWN = path.join(ROOT, String(process.pid));

/**
 * Take the repository's node_modules link out of a check's worktree. Whether the folder can now be removed: never
 * while the link is still there, or removing it would reach into the repository's own node_modules.
 */
function unlinked(dir: string): boolean {
  const link = path.join(dir, 'node_modules');
  const isLink = () => { try { return fs.lstatSync(link).isSymbolicLink(); } catch { return false; } };
  if (!isLink()) return true;
  try { fs.unlinkSync(link); } catch { /* checked below */ }
  if (!isLink()) return true;
  log.warn('visual check: node_modules link not removed; worktree kept', dir);
  return false;
}

/** Whether the checkout has the screen check's npm script; `unreadable` when its package.json is there and cannot be read. */
function hasScript(dir: string): ReturnType<typeof visualScript> {
  let text: string | null;
  try { text = fs.readFileSync(path.join(dir, 'package.json'), 'utf8'); } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return 'unreadable';
    text = null;
  }
  return visualScript(text);
}

/**
 * Worktrees an earlier run left (the app closed during it): their links taken out, then the folders and git's note of
 * them. Only this process's own and those of processes that ended (shared/visualGate.ts staleCheckDirs).
 */
async function sweep(repo: Repo) {
  let names: string[];
  try { names = fs.readdirSync(ROOT); } catch { return; }
  const age = (n: string) => { try { return Date.now() - fs.statSync(path.join(ROOT, n)).mtimeMs; } catch { return 0; } };
  for (const n of staleCheckDirs(names.map((name) => ({ name, ageMs: age(name) })), process.pid, alive)) {
    const at = path.join(ROOT, n);
    const byPid = /^\d+$/.test(n);
    let dirs = [at];
    if (byPid) try { dirs = fs.readdirSync(at).map((d) => path.join(at, d)); } catch { continue; }
    for (const dir of dirs) if (unlinked(dir)) try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* in use */ }
    if (byPid && n !== String(process.pid)) try { fs.rmdirSync(at); } catch { /* not empty */ }
  }
  await run('git', ['worktree', 'prune'], { cwd: repo.path, timeoutMs: 60_000 });
}

/**
 * The screen check itself, in a worktree at the commit to check: the repository's node_modules linked, then
 * `npm run e2e:visual`, and where screens differ once more at `base`, whose own differences do not count. `files`: what
 * changed since then. Used for a PR here, and by the full run after build-only merges (main/fullRun.ts).
 */
export async function compareScreens(repo: Repo, dir: string, a: { base: string; files: readonly string[]; label: string }, git: CheckGit, signal: AbortSignal): Promise<Verdict> {
  const script = hasScript(dir);
  if (script === 'unreadable') return { state: 'error', detail: 'package.json could not be read' };
  if (script === 'no') return { state: 'skip' };
  const modules = path.join(repo.path, 'node_modules');
  if (fs.existsSync(modules) && !fs.existsSync(path.join(dir, 'node_modules'))) fs.symlinkSync(modules, path.join(dir, 'node_modules'), 'junction');
  const outDir = path.join(dir, VISUAL_OUT);
  const shots = () => fs.existsSync(outDir) ? fs.readdirSync(outDir) : [];
  // The pictures the checkout tracks, read before the run: one the run does not find though it is tracked was lost,
  // not new.
  const tracked = await git(['ls-files', '--', '*.png'], dir);
  if (tracked.code !== 0) return { state: 'error', detail: 'baseline pictures not listed' };
  const baselines = baselineNames(tracked.stdout.split(/\r?\n/));
  if (signal.aborted) return { state: 'error', detail: 'the app quit' };
  const ms = checkMs(VISUAL_MAX_MS), minutes = Math.round(ms / 60_000);
  const r = await runCheck(`npm run ${VISUAL_SCRIPT}`, dir, ms, { signal, atQuit: quitSignal });
  // A run stopped at the limit left only some pictures: not a verdict on the PR (on Windows its code is 1, T-0541).
  if (r.timedOut) return { state: 'error', screens: [], outside: [], detail: 'did not finish', timedOut: true, minutes };
  const actual = shots();
  let v = visualVerdict(r.code, actual, intentScreens(a.files), [], baselines);
  if (v.state === 'diff' && !signal.aborted) {
    // Run once more on the base alone: a screen that differs there too is not this PR's doing.
    fs.rmSync(outDir, { recursive: true, force: true });
    if ((await git(['reset', '-q', '--hard', a.base], dir)).code === 0) {
      if (hasScript(dir) === 'yes') {
        const b = await runCheck(`npm run ${VISUAL_SCRIPT}`, dir, ms, { signal, atQuit: quitSignal });
        if (b.timedOut) return { state: 'error', screens: [], outside: [], detail: 'did not finish', timedOut: true, minutes };
        v = visualVerdict(r.code, actual, intentScreens(a.files), b.code === 0 ? [] : shots(), baselines);
      }
    }
  }
  if (v.state === 'error') log.warn('visual check: no screen compared', a.label, r.out.slice(-600));
  return { ...v, detail: v.state === 'error' ? errorDetail(v, r.code) : undefined };
}

/**
 * Check a PR head: a worktree at its base (fetched), the PR merged in (the head the queue read, from GitHub or already here),
 * the repository's node_modules linked, then `npm run e2e:visual`. `done` is called once it has a result.
 */
export function startVisual(repo: Repo, a: { url: string; head: string; base: string; num: number; files: readonly string[] }, done: () => void) {
  const key = keyOf(a.url, a.head);
  if (quitSignal.aborted || running || results.has(key)) return;
  running = key;
  results.set(key, { state: 'running' });
  const once = async (): Promise<Verdict> => {
    const dir = path.join(OWN, `${repo.name}-${a.num}-${Date.now()}`);
    let added = false;
    const git = (args: string[], cwd = repo.path) => run('git', args, { cwd, timeoutMs: 120_000 });
    try {
      await sweep(repo);
      if (a.files.length >= VISUAL_MAX_FILES) return { state: 'error', detail: 'too many files to read what it changes', final: true };
      if ((await git(['fetch', '-q', 'origin', a.base])).code !== 0) return { state: 'error', detail: 'base not fetched' };
      // The very commit the queue read: fetched by its PR (or by itself), else already here (a local branch).
      const have = async () => (await git(['cat-file', '-e', `${a.head}^{commit}`])).code === 0;
      if (!(await have())) await git(['fetch', '-q', 'origin', `pull/${a.num}/head`]);
      if (!(await have())) await git(['fetch', '-q', 'origin', a.head]);
      if (!(await have())) return { state: 'error', detail: 'PR head not found' };
      const ref = a.head;
      fs.mkdirSync(path.dirname(dir), { recursive: true });
      if ((await git(['worktree', 'add', '-q', '--detach', dir, `origin/${a.base}`])).code !== 0) return { state: 'error', detail: 'worktree not made' };
      added = true;
      const merge = await git([...GIT_USER, 'merge', '-q', '--no-ff', '--no-edit', ref], dir);
      if (merge.code !== 0) return { state: 'error', detail: 'does not merge cleanly' };
      const compare = () => compareScreens(repo, dir, { base: `origin/${a.base}`, files: a.files, label: a.url }, git, quitSignal);
      // A pass with new screens in it is told of after the merge, so only one with nothing to tell stands for another.
      return await passOnce<Verdict>(repo, dir, { kind: 'screens', cmds: [`npm run ${VISUAL_SCRIPT}`], base: `origin/${a.base}`, files: a.files }, git, quitSignal, compare, (r) => r.state === 'pass' && !r.fresh?.length);
    } catch (e) {
      return { state: 'error', detail: (e as Error).message.slice(0, 200) };
    } finally {
      if (added) {
        // The link first: removing the worktree must never reach into the repository's own node_modules.
        if (unlinked(dir)) await git(['worktree', 'remove', '--force', dir]);
      }
    }
  };
  void (async (): Promise<Verdict> => {
    let r = await once();
    // It could not compare: once more, in a new worktree, before the PR is held for it (T-0569).
    for (let n = 1; n < VISUAL_TRIES && r.state === 'error' && !r.final && !quitSignal.aborted; n++) {
      log.info('visual check: could not compare, running it once more', a.url, r.detail ?? '');
      r = await once();
    }
    return r;
  })().then((r) => {
    // Cut off by the quit: no result, so the head is compared again after the start (mergeTests.ts stopMergeChecks).
    if (quitSignal.aborted) { results.delete(key); running = null; return; }
    results.set(key, r);
    while (results.size > MAX_KEPT) results.delete(results.keys().next().value!);
    running = null;
    log.info('visual check', a.url, r.state, 'detail' in r && r.detail ? r.detail : '', 'outside' in r && r.outside?.length ? r.outside.join(',') : '', 'fresh' in r && r.fresh?.length ? `new: ${r.fresh.join(',')}` : '', r.state === 'pass' && r.reused ? `reused: the same content passed at ${r.reused}` : '');
    done();
  });
}

/** A result's reason when the check could not say anything (shown to the Dispatcher). */
export function visualError(url: string, head: string): string | null {
  const r = results.get(keyOf(url, head));
  return r && r.state === 'error' ? r.detail ?? 'failed' : null;
}
