// The after-merge script (T-0580): one saved script a repository runs by itself after one of its PRs is merged by the
// app's merge queue. It runs unasked only while everything the user approved is as it was: which script, its command
// text, its folder, and the files the command names. Anything else is a "not run" block and waits for the user.
// The rules are here; main/afterMerge.ts reads the files, starts the run and keeps the state.

import { dayKey } from './automations';
import { isAppRepo } from './buildStatus';
import type { AfterMerge, AfterMergeFile, Repo, ShellScript } from './types';

/** The daily limits the user picks from, and the one a new approval starts with. */
export const AM_LIMITS = [3, 5, 10] as const;
export const AM_LIMIT_DEFAULT = 5;
/** Merges remembered for each repository, so one seen again does not run again. */
export const AM_SEEN_MAX = 50;
/** The most paths of one command that are checked. */
export const AM_FILES_MAX = 40;
/** A file past this size is told apart by its size alone. */
export const AM_FILE_BYTES = 20_000_000;

/** The limit as stored: one of AM_LIMITS, else the default. */
export function amLimit(v: unknown): number {
  const n = Number(v);
  return (AM_LIMITS as readonly number[]).includes(n) ? n : AM_LIMIT_DEFAULT;
}

/** A repository that can have the setting: not the app's own, which has the update card. Local-only ones can. */
export const amOffered = (r: Pick<Repo, 'url' | 'local'>): boolean => !!r.local || !isAppRepo(r.url);

/**
 * The paths a command names, as written: every word that could be a file, and the files that say what `npm run x` or
 * `make x` does. Words with a variable, a glob or a home sign are left out, as is anything inside the files.
 */
export function namedPaths(cmd: string): string[] {
  const out = new Set<string>();
  for (const raw of cmd.split(/[\s;|&()<>{}`]+/)) {
    let w = raw.replace(/^['"]+|['",]+$/g, '');
    // --config=path and NAME=path: the part after the sign.
    const eq = w.lastIndexOf('=');
    if (eq >= 0) w = w.slice(eq + 1).replace(/^['"]+/, '');
    if (!w || w.startsWith('-') || w.length > 260 || /[*?$%~[\]!#]/.test(w) || /^[a-z][a-z0-9+.-]*:\/\//i.test(w)) continue;
    out.add(w);
  }
  if (/(^|[\s;&|(])(npm|pnpm|yarn|bun)(\.cmd)?\s/im.test(cmd)) out.add('package.json');
  if (/(^|[\s;&|(])make(\s|$)/im.test(cmd)) out.add('Makefile');
  return [...out].slice(0, AM_FILES_MAX);
}

/** What a name with no extension may start: itself with a script's ending, or the index file of a folder. */
const AM_ENDINGS = ['.js', '.mjs', '.cjs', '.ts', '.ps1', '.cmd', '.bat', '.exe', '.sh', '/index.js', '/index.mjs', '/index.cjs', '/index.ts'];

/** The files a named path may stand for when it has no extension (`node scripts/deploy`, `.\\deploy`). */
export function namedCandidates(p: string): string[] {
  const last = p.split(/[\\/]/).pop() ?? '';
  return !last || last === '.' || last === '..' || last.lastIndexOf('.') > 0 ? [] : AM_ENDINGS.map((e) => p.replace(/[\\/]+$/, '') + e);
}

/** The paths whose content is not what was approved: changed, gone, or there now and not then. */
export function filesChanged(approved: readonly AfterMergeFile[], now: readonly AfterMergeFile[]): string[] {
  const was = new Map(approved.map((f) => [f.path, f]));
  const is = new Map(now.map((f) => [f.path, f]));
  const out: string[] = [];
  for (const p of new Set([...was.keys(), ...is.keys()])) {
    const a = was.get(p);
    const b = is.get(p);
    if ((a?.tree ?? null) !== (b?.tree ?? null) || (a?.merged ?? null) !== (b?.merged ?? null)) out.push(p);
  }
  return out.sort();
}

/**
 * Why an approval no longer holds: the script is gone, its command or folder differs, a named file changed, or the
 * merged state could not be read (`unread`), so nothing is known to be as approved.
 */
export type AmChange = 'gone' | 'cmd' | 'folder' | 'files' | 'unread';

/**
 * What changed since the approval, from what is known without reading files: the script (by id) as it is now, where
 * its folder is now (`cwd`, null when it cannot be found), and what the last check at a merge wrote down.
 */
export function amChange(a: AfterMerge, script: Pick<ShellScript, 'cmd' | 'repo'> | null | undefined, cwd?: string | null): AmChange | null {
  if (!script) return 'gone';
  if (script.cmd !== a.cmd) return 'cmd';
  if (script.repo !== a.folder || (cwd !== undefined && cwd !== a.cwd)) return 'folder';
  return a.changed ? a.changed.why ?? (a.changed.files.length ? 'files' : null) : null;
}

export type AmState = 'set' | 'changed' | 'paused';

/** The state the pane and the repository row show. A change comes before a pause: it needs the approval again. */
export function amState(a: AfterMerge, script: Pick<ShellScript, 'cmd' | 'repo'> | null | undefined): AmState {
  if (amChange(a, script)) return 'changed';
  return a.paused ? 'paused' : 'set';
}

/** Runs started today (the user's day). */
export function amToday(a: Pick<AfterMerge, 'runs'>, now: Date): number {
  return a.runs?.day === dayKey(now) ? a.runs.n : 0;
}

/** A merge the queue made: its repository, the task, the PR (none for a local-only repository) and the merge's key. */
export interface AmMerge { repo: string; task: string; pr?: string; key: string }

/** One merge's key: the PR, or the task and commit of a local merge. */
export const mergeKey = (m: { pr?: string | null; task: string; commit?: string | null }): string => m.pr || `local:${m.task}:${m.commit ?? ''}`;

export type AmNotRun = 'changed' | 'paused' | 'limit';

/**
 * What one merge does. `skip`: nothing is set, or this merge was handled before. `notRun`: something approved changed,
 * a failure paused it, or today's limit is reached; `say` is false when a block for that cause is already in the
 * thread, so a row of merges leaves one block. `run`: everything is as approved.
 * `change`: what main found on reading the script and the named files now.
 */
export function amDecide(a: AfterMerge | null | undefined, m: AmMerge, change: AmChange | null, now: Date):
  { do: 'skip' } | { do: 'run' } | { do: 'notRun'; why: AmNotRun; say: boolean } {
  if (!a || a.seen.includes(m.key)) return { do: 'skip' };
  const why: AmNotRun | null = change ? 'changed' : a.paused ? 'paused' : amToday(a, now) >= amLimit(a.limit) ? 'limit' : null;
  if (!why) return { do: 'run' };
  const cause = why === 'limit' ? `limit:${dayKey(now)}` : why;
  return { do: 'notRun', why, say: a.said !== cause };
}

/** The cause a "not run" block was posted for (amDecide `say`). */
export const amSaid = (why: AmNotRun, now: Date): string => (why === 'limit' ? `limit:${dayKey(now)}` : why);

/** The record with this merge remembered. */
export function amSeen(a: AfterMerge, key: string): AfterMerge {
  return { ...a, seen: [...a.seen.filter((k) => k !== key), key].slice(-AM_SEEN_MAX) };
}

/** The record with one more run today. */
export function amCounted(a: AfterMerge, now: Date): AfterMerge {
  return { ...a, runs: { day: dayKey(now), n: amToday(a, now) + 1 } };
}

/**
 * The record after a run ended. The first failure pauses it until the user resumes; a run the user stopped, or one
 * the app's quit cut short, is not a failure.
 */
export function amEnded(a: AfterMerge, r: { code: number | null; stopped: boolean }, at: string, pr?: string): AfterMerge {
  const last = { at, code: r.code, ...(r.stopped ? { stopped: true as const } : {}) };
  if (r.stopped || r.code === 0) return { ...a, last };
  return { ...a, last, paused: { at, code: r.code, ...(pr ? { pr } : {}) } };
}

/** The script's lines as the pane shows a changed command: the approved lines that are gone, then the new ones, in place. */
export function cmdDiff(approved: string, now: string): { text: string; mark: '' | 'del' | 'add' }[] {
  const a = approved.split('\n');
  const b = now.split('\n');
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return [
    ...a.slice(0, head).map((text) => ({ text, mark: '' as const })),
    ...a.slice(head, a.length - tail).map((text) => ({ text, mark: 'del' as const })),
    ...b.slice(head, b.length - tail).map((text) => ({ text, mark: 'add' as const })),
    ...a.slice(a.length - tail).map((text) => ({ text, mark: '' as const })),
  ];
}
