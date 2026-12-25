import { prSettled } from './taskStatus';
import type { Task } from './types';
import { pathMeets, promptPaths } from './overlap';
import { partLabel, screenOf } from './uiOverlap';

/**
 * predict_overlap (T-0483): before work is handed out, which tasks of the repository under way or waiting touch, or
 * are likely to touch, the same files or parts of the look, and whether to run it in parallel or after one of them.
 * create_task's overlap note (shared/overlap.ts) and the UI overlap at turn ends (shared/uiOverlap.ts) only see
 * branches that already changed files; this also reads what waiting tasks name in their prompt and scope.
 */

const LOCKFILES = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb|Cargo\.lock|poetry\.lock|Gemfile\.lock|composer\.lock|go\.sum)$/;
const OPEN = new Set(['running', 'waiting', 'pr_open', 'queued', 'blocked']);
const MAX_TASKS = 6;
const MAX_NAMES = 5;
/** Shared words of two targets that make them look like the same area. */
const MIN_WORDS = 2;
const STOP = new Set(['with', 'from', 'that', 'this', 'into', 'when', 'what', 'only', 'also', 'then', 'than', 'them', 'they', 'have', 'each', 'make', 'more', 'some', 'task', 'tasks', 'change', 'changes', 'should', 'would', 'could', 'there', 'their', 'which', 'where', 'other', 'about', 'after', 'before', 'like', 'just', 'keep', 'does', 'done', 'work', 'used', 'uses', 'using', 'none', 'over', 'under', 'same', 'very']);

/** What to compare: file paths, parts of the look, and the words of its target. */
export interface ForecastQuery {
  repo: string;
  files: string[];
  uiParts: string[];
  words: string[];
  /** The task asked about (task_id), left out, and the task it already waits for. */
  self?: string | null;
  after?: string | null;
  compareGroup?: string | null;
}

type Candidate = Pick<Task, 'id' | 'title' | 'prompt' | 'repo' | 'status' | 'prState' | 'workerId' | 'changedFiles' | 'uiParts' | 'scope' | 'compare'>;

const norm = (p: string) => p.trim().replace(/\\/g, '/').replace(/^(\.\/|\/)+/, '');
const meets = (a: string, b: string) => pathMeets(a, b) || pathMeets(b, a);
const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

/** An absolute path inside one of `roots` (the repository, its worktrees) as a repository path; others as they are. */
export function repoRelative(file: string, roots: readonly string[]): string {
  const f = file.trim().replace(/\\/g, '/');
  for (const r of roots) {
    const root = r.replace(/\\/g, '/').replace(/\/+$/, '');
    if (root && f.toLowerCase().startsWith(`${root.toLowerCase()}/`)) return f.slice(root.length + 1);
  }
  return f;
}

/** The words of a target that say what it is about: lower-case, four letters or more (two for Hangul), common ones left out. */
export function targetWords(text: string): string[] {
  const out = new Set<string>();
  for (const w of text.toLowerCase().split(/[^\p{L}\p{N}_]+/u)) {
    if (!w || STOP.has(w) || /^\d+$/.test(w)) continue;
    if (w.length >= 4 || (/[가-힣]/.test(w) && w.length >= 2)) out.add(w);
  }
  return [...out];
}

/**
 * The query for predict_overlap: the files given, the paths and words of the description, and for a task_id that
 * task's changed files, the paths its prompt and scope name, its parts of the look and its target's words.
 */
export function forecastQuery(repo: string, a: { files?: string[]; description?: string; task?: Candidate & Pick<Task, 'afterTaskId'> | null }): ForecastQuery {
  const t = a.task ?? null;
  const scope = t?.scope ? `${t.scope.target} ${t.scope.change}` : '';
  const files = new Set([
    ...(a.files ?? []).map(norm).filter(Boolean),
    ...promptPaths(a.description ?? ''),
    ...(t?.changedFiles ?? []),
    ...(t ? promptPaths(`${t.prompt}\n${scope}`) : []),
  ]);
  const ui = new Set(t?.uiParts ?? []);
  for (const f of files) { const s = screenOf(f); if (s) ui.add(`screen:${s}`); }
  const words = targetWords(`${a.description ?? ''} ${t ? `${t.title} ${scope}` : ''}`);
  return { repo, files: [...files].filter((f) => !LOCKFILES.test(f)), uiParts: [...ui], words, self: t?.id ?? null, after: t?.afterTaskId ?? null, compareGroup: t?.compare?.group ?? null };
}

/**
 * How sure: `files`, its branch already changes them (or a part of the look); `likely`, its prompt or scope names
 * them; `area`, the same folders or a target in the same words.
 */
export type ForecastLevel = 'files' | 'likely' | 'area';

export interface Forecast {
  taskId: string;
  level: ForecastLevel;
  /** Files its branch changes that the query names. */
  changed: string[];
  /** Files its prompt or scope names that the query names, its branch not changing them (yet), and files met only by a bare name. */
  planned: string[];
  parts: string[];
  folders: string[];
  words: string[];
}

const RANK: Record<ForecastLevel, number> = { files: 0, likely: 1, area: 2 };

/** The open tasks of the repository that meet the query, the surest and most files first. */
export function forecastOverlaps(q: ForecastQuery, tasks: readonly Candidate[]): Forecast[] {
  const out: Forecast[] = [];
  const qDirs = new Set(q.files.map(dirOf).filter((d) => d.includes('/')));
  const qWords = new Set(q.words);
  for (const t of tasks) {
    if (t.id === q.self || t.repo !== q.repo || !OPEN.has(t.status) || prSettled(t)) continue;
    if (q.compareGroup && t.compare?.group === q.compareGroup) continue;
    const mine = (t.changedFiles ?? []).filter((f) => !LOCKFILES.test(f));
    const named = promptPaths(`${t.prompt}\n${t.scope ? `${t.scope.target} ${t.scope.change}` : ''}`).filter((f) => !LOCKFILES.test(f));
    // A bare name ("index.ts") may be another folder's file: it makes an overlap likely, not sure.
    const met = mine.filter((f) => q.files.some((p) => meets(p, f)));
    const changed = met.filter((f) => q.files.some((p) => p.includes('/') && f.includes('/') && meets(p, f)));
    const planned = [...met.filter((f) => !changed.includes(f)), ...named.filter((f) => q.files.some((p) => meets(p, f)) && !met.some((c) => meets(c, f)))];
    const theirs = new Set(t.uiParts ?? []);
    const parts = q.uiParts.filter((p) => theirs.has(p));
    const folders = [...new Set([...mine, ...named].map(dirOf))].filter((d) => qDirs.has(d)).sort();
    const shared = targetWords(`${t.title} ${t.scope ? `${t.scope.target} ${t.scope.change}` : ''}`).filter((w) => qWords.has(w));
    const words = shared.length >= MIN_WORDS ? shared : [];
    const level: ForecastLevel | null = changed.length || parts.length ? 'files' : planned.length ? 'likely' : folders.length || words.length ? 'area' : null;
    if (level) out.push({ taskId: t.id, level, changed: changed.sort(), planned: planned.sort(), parts, folders, words });
  }
  const weight = (f: Forecast) => f.changed.length + f.parts.length + f.planned.length;
  return out.sort((a, b) => RANK[a.level] - RANK[b.level] || weight(b) - weight(a)).slice(0, MAX_TASKS);
}

const names = (xs: readonly string[], name: (x: string) => string = (x) => x) =>
  xs.slice(0, MAX_NAMES).map(name).join(', ') + (xs.length > MAX_NAMES ? ` +${xs.length - MAX_NAMES}` : '');

/** What predict_overlap returns: one line per task met, then what to do. */
export function forecastText(q: ForecastQuery, found: readonly Forecast[], tasks: readonly Candidate[]): string {
  if (!q.files.length && !q.uiParts.length && !q.words.length) return 'Nothing to compare: pass files, a task_id, or a description that names files or the target.';
  const what = q.files.length ? `${q.files.length} file(s): ${names(q.files)}` : 'no file paths, so only by target words';
  if (!found.length) return `Compared ${what}.\nNo running or waiting task of ${q.repo} touches them. Suggestion: run in parallel.`;
  const lines = found.map((f) => {
    const t = tasks.find((x) => x.id === f.taskId);
    const where = t ? ` "${t.title}" (${[t.workerId, t.status === 'pr_open' ? 'PR open' : t.status].filter(Boolean).join(', ')})` : '';
    const bits = [
      f.changed.length && `its branch changes ${names(f.changed)}`,
      f.parts.length && `the same UI: ${names(f.parts, partLabel)}`,
      f.planned.length && `its prompt names ${names(f.planned)}`,
      f.folders.length && `same folder ${names(f.folders)}`,
      f.words.length && `similar target (${names(f.words)})`,
    ].filter(Boolean);
    return `- ${f.taskId}${where} [${f.level}]: ${bits.join('; ')}`;
  });
  const sure = found.find((f) => f.level === 'files');
  const likely = found.find((f) => f.level === 'likely');
  const first = sure ?? likely;
  const tip = !first ? 'run in parallel; they share only an area, not files.'
    : q.after === first.taskId ? `it already waits for ${first.taskId} (after_task_id); run the rest in parallel.`
    : sure ? `chain it after ${sure.taskId} (create_task with after_task_id "${sure.taskId}"), or, if it does not build on that work, run in parallel and tell both Workers which files they share.`
    : `parallel works, but ${likely!.taskId} plans to change the same files: chain after it (after_task_id "${likely!.taskId}") if one needs the other's change, otherwise tell both Workers.`;
  return `Compared ${what}.\n${lines.join('\n')}\nSuggestion: ${tip}`;
}
