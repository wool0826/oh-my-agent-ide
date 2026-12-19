import type { Task } from './types';
import { pathMeets, promptPaths } from './overlap';
import { targetWords } from './overlapForecast';
import { searchWords, textMatches } from './textSearch';

/**
 * The Dispatcher's board tools (T-0510): list_tasks (a compact, paged listing), broadcast_instruction (one
 * instruction to many open tasks, each by the way its state takes it) and find_similar_tasks (the closest tasks to a
 * description, before work is created).
 */

/** A task's place on the board: a held task is held whatever it waits for; the rest go by status. */
export type BoardState = Task['status'] | 'held';
export const BOARD_FILTERS = ['open', 'running', 'waiting', 'queued', 'blocked', 'held', 'paused', 'pr_open', 'done', 'failed', 'cancelled'] as const;
export type BoardFilter = typeof BOARD_FILTERS[number];

const FINISHED = new Set<string>(['done', 'failed', 'cancelled']);

export const boardState = (t: Pick<Task, 'status' | 'held'>): BoardState =>
  t.held && (t.status === 'queued' || t.status === 'blocked') ? 'held' : t.status;

/** `open` is every task not finished (a PR still open counts); the others name one state. */
export function inState(t: Pick<Task, 'status' | 'held'>, f: BoardFilter): boolean {
  return f === 'open' ? !FINISHED.has(t.status) : boardState(t) === f;
}

const same = (a: string | null | undefined, b: string) => (a ?? '').trim().toLowerCase() === b.trim().toLowerCase();

/** A day ("2026-12-18", local) or a moment (ISO); a day as `to` takes in the whole day. NaN when unreadable. */
export function dayBound(s: string, end: boolean): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return Date.parse(s);
  // The next midnight, not 24 hours on: a day that changes the clock is 23 or 25 hours long.
  const at = (day: number) => new Date(Number(m[1]), Number(m[2]) - 1, day).getTime();
  return end ? at(Number(m[3]) + 1) - 1 : at(Number(m[3]));
}

export interface TaskQuery {
  status?: BoardFilter[];
  repo?: string;
  topic?: string;
  worker?: string;
  /** Which date `from` and `to` bound: when it was created (default) or when it finished or merged. */
  date?: 'created' | 'finished';
  from?: string;
  to?: string;
  /** Words that all have to be in the title. */
  query?: string;
}

export type BoardTask = Pick<Task, 'id' | 'title' | 'status' | 'held' | 'repo' | 'workerId' | 'topic' | 'prUrl' | 'createdAt' | 'finishedAt' | 'mergedAt'>;

/** The tasks a query picks, newest first. Throws on a date it cannot read. */
export function filterTasks<T extends BoardTask>(tasks: readonly T[], q: TaskQuery): T[] {
  const from = q.from ? dayBound(q.from, false) : null;
  const to = q.to ? dayBound(q.to, true) : null;
  if (Number.isNaN(from) || Number.isNaN(to)) throw new Error('Dates are YYYY-MM-DD or ISO times.');
  const words = q.query ? searchWords(q.query) : [];
  return tasks.filter((t) => {
    if (q.status?.length && !q.status.some((f) => inState(t, f))) return false;
    if (q.repo && !same(t.repo, q.repo)) return false;
    if (q.topic && !same(t.topic, q.topic)) return false;
    if (q.worker && !same(t.workerId, q.worker)) return false;
    if (words.length && !textMatches(t.title, words)) return false;
    if (from !== null || to !== null) {
      const at = Date.parse((q.date === 'finished' ? t.mergedAt ?? t.finishedAt : t.createdAt) ?? '');
      if (Number.isNaN(at) || (from !== null && at < from) || (to !== null && at > to)) return false;
    }
    return true;
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

const prLabel = (url: string) => { const n = /\/pull\/(\d+)/.exec(url); return n ? `PR #${n[1]}` : url; };

/** One line per task: id, state, title, then Worker, repository, topic, PR and when it merged or finished. */
export function taskRow(t: BoardTask, time: (iso: string) => string): string {
  const end = t.mergedAt ? `merged ${time(t.mergedAt)}` : t.finishedAt ? `finished ${time(t.finishedAt)}` : '';
  const parts = [t.workerId ?? 'no Worker', t.repo ?? 'general', t.topic ? `"${t.topic}"` : '', t.prUrl ? prLabel(t.prUrl) : '', end];
  return `- ${t.id} [${boardState(t)}] ${t.title} · ${parts.filter(Boolean).join(' · ')}`;
}

export const PAGE_SIZE = 25;
export const PAGE_MAX = 100;

/** One page of rows, and where the next one starts. */
export function taskPage(tasks: readonly BoardTask[], page: number, size: number, time: (iso: string) => string): string {
  if (!tasks.length) return 'No task matches.';
  const pages = Math.ceil(tasks.length / size);
  const p = Math.min(Math.max(1, page), pages);
  const rows = tasks.slice((p - 1) * size, p * size).map((t) => taskRow(t, time));
  return `${rows.join('\n')}\n${tasks.length} task(s), page ${p} of ${pages}${p < pages ? ` (next: page ${p + 1})` : ''}.`;
}

/**
 * How an instruction reaches each task (broadcast_instruction): running or waiting, as a message to its Worker;
 * paused, as a message that waits for the resume; queued, blocked or held, added to its prompt so its Worker reads
 * it when it starts. A PR still open takes it as a message, but only when asked for by status or id. A finished
 * task is not reached.
 */
export type Delivery = 'message' | 'onResume' | 'prompt' | 'finished';

export function deliveryOf(t: Pick<Task, 'status' | 'held'>): Delivery {
  const s = boardState(t);
  if (s === 'running' || s === 'waiting' || s === 'pr_open') return 'message';
  if (s === 'paused') return 'onResume';
  if (s === 'queued' || s === 'blocked' || s === 'held') return 'prompt';
  return 'finished';
}

/** What a broadcast reaches with no status: every task not finished and not only waiting for its PR to merge. */
export const BROADCAST_DEFAULT: BoardFilter[] = ['running', 'waiting', 'paused', 'queued', 'blocked', 'held'];

export interface BroadcastQuery { status?: BoardFilter[]; repo?: string; topic?: string; task_ids?: string[] }

/** The tasks a broadcast is for, oldest first; the ids it was given that are no task, and those the other filters left out. */
export function broadcastTargets<T extends BoardTask>(tasks: readonly T[], q: BroadcastQuery): { targets: T[]; unknown: string[]; filtered: string[] } {
  const ids = q.task_ids?.map((x) => x.trim().toUpperCase()).filter(Boolean) ?? [];
  // Ids named alone pick those tasks whatever their state (a finished one is then reported, not reached).
  const status = q.status?.length ? q.status : ids.length ? null : BROADCAST_DEFAULT;
  const targets = tasks.filter((t) => (!ids.length || ids.includes(t.id.toUpperCase()))
    && (!status || status.some((f) => inState(t, f)))
    && (!q.repo || same(t.repo, q.repo)) && (!q.topic || same(t.topic, q.topic)))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const unknown = ids.filter((id) => !tasks.some((t) => t.id.toUpperCase() === id));
  const filtered = ids.filter((id) => !unknown.includes(id) && !targets.some((t) => t.id.toUpperCase() === id));
  return { targets, unknown, filtered };
}

/**
 * Why a message for `task` does not go to its Worker now, or null: the Worker is on another task (a queued one chained
 * after it gets the instruction in its prompt), or it asked the Dispatcher something, which any message would answer.
 */
export function messageBlock(task: Pick<Task, 'id' | 'workerId'>, current: string | null | undefined, asked: boolean): string | null {
  if (!task.workerId) return 'no Worker yet';
  if (current !== task.id) return `${task.workerId} is on ${current ?? 'no task'}`;
  return asked ? `${task.workerId} asked you something: answer it with send_to_worker, then send this` : null;
}

export type Reached = { id: string; title: string; how: Delivery | 'failed'; worker?: string | null; why?: string };

const HOW: Record<Reached['how'], string> = {
  message: 'sent to', onResume: 'waits for the resume on', prompt: 'added to its prompt', finished: 'not reached: it is finished', failed: 'not reached',
};

export function broadcastText(rs: readonly Reached[], unknown: readonly string[], filtered: readonly string[] = []): string {
  const lines = rs.map((r) => {
    const on = (r.how === 'message' || r.how === 'onResume') && r.worker ? ` ${r.worker}` : '';
    return `- ${r.id} ${r.title}: ${HOW[r.how]}${on}${r.why ? ` (${r.why})` : ''}`;
  });
  if (unknown.length) lines.push(`No such task: ${unknown.join(', ')}`);
  if (filtered.length) lines.push(`Not in the status, repo or topic given: ${filtered.join(', ')}`);
  const n = rs.filter((r) => r.how !== 'failed' && r.how !== 'finished').length;
  return rs.length ? `Reached ${n} of ${rs.length} task(s).\n${lines.join('\n')}` : ['No task matched.', ...lines].join('\n');
}

/**
 * find_similar_tasks: the tasks closest to a description. Each word shared with a task counts by where it is in that
 * task (title and topic most, then scope, then prompt) and by how rare it is among all tasks, so words every prompt
 * has count for little; a file both name, or that the task's branch changed, counts most.
 */
export type SimilarTask = BoardTask & Pick<Task, 'prompt' | 'scope' | 'changedFiles'>;
export interface Similar { task: SimilarTask; score: number; words: string[]; files: string[] }

const WEIGHT = { title: 3, topic: 3, scope: 2, prompt: 1 } as const;
type Field = keyof typeof WEIGHT;
const FILE_SCORE = 4;
export const SIMILAR_DEFAULT = 5;
export const SIMILAR_MAX = 15;

function fields(t: SimilarTask): Record<Field, Set<string>> {
  return {
    title: new Set(targetWords(t.title)),
    topic: new Set(targetWords(t.topic ?? '')),
    scope: new Set(targetWords(t.scope ? `${t.scope.target} ${t.scope.change}` : '')),
    prompt: new Set(targetWords(t.prompt)),
  };
}

export function similarTasks(description: string, tasks: readonly SimilarTask[], o: { repo?: string; limit?: number } = {}): Similar[] {
  const words = new Set(targetWords(description));
  const paths = promptPaths(description);
  const pool = tasks.filter((t) => !o.repo || same(t.repo, o.repo));
  const fs = pool.map(fields);
  // How many tasks have each word, for its rarity.
  const df = new Map<string, number>();
  for (const f of fs) for (const w of new Set([...f.title, ...f.topic, ...f.scope, ...f.prompt])) df.set(w, (df.get(w) ?? 0) + 1);
  const out: Similar[] = [];
  pool.forEach((t, i) => {
    const f = fs[i]!;
    let score = 0;
    const hit: { w: string; at: number; s: number }[] = [];
    for (const w of words) {
      const at = Math.max(...(Object.keys(WEIGHT) as Field[]).map((k) => (f[k].has(w) ? WEIGHT[k] : 0)));
      if (!at) continue;
      const s = at * Math.log(1 + pool.length / (df.get(w) ?? 1));
      score += s;
      hit.push({ w, at, s });
    }
    const theirs = [...(t.changedFiles ?? []), ...promptPaths(`${t.prompt}\n${t.scope?.target ?? ''}`)];
    const files = paths.filter((p) => theirs.some((x) => pathMeets(p, x) || pathMeets(x, p)));
    // A path with a folder says which file; a bare name (index.ts) is shared by many.
    const pathsMet = files.filter((p) => p.includes('/')).length;
    score += pathsMet * FILE_SCORE + (files.length - pathsMet);
    // One word alone is chance, unless it is in the title or topic and few tasks have it; two words or a path are not.
    const rare = (h: { w: string; at: number }) => h.at >= WEIGHT.topic && (df.get(h.w) ?? 0) <= Math.max(2, pool.length / 10);
    if (!pathsMet && hit.length < 2 && !hit.some(rare)) return;
    out.push({ task: t, score, words: hit.sort((a, b) => b.s - a.s).map((h) => h.w), files });
  });
  return out.sort((a, b) => b.score - a.score || b.task.createdAt.localeCompare(a.task.createdAt))
    .slice(0, Math.min(Math.max(1, o.limit ?? SIMILAR_DEFAULT), SIMILAR_MAX));
}

export function similarText(found: readonly Similar[], time: (iso: string) => string): string {
  if (!found.length) return 'No similar task.';
  return found.map((s) => {
    const why = [s.words.length ? `words: ${s.words.slice(0, 6).join(', ')}` : '', s.files.length ? `files: ${s.files.slice(0, 4).join(', ')}` : ''].filter(Boolean).join('; ');
    return `${taskRow(s.task, time)}\n  Why: ${why}`;
  }).join('\n');
}
