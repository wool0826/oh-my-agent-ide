// The files Workers made (item 8 of T-0215, decision 320): every task's reported files (Task.files, from FILE: lines)
// as one list, newest first, for the right sidebar's Files tab. Nothing new is stored: the list is made from the tasks.
import type { Task } from './types';

export interface FileEntry {
  path: string;
  /** The file name, without its folders. */
  name: string;
  taskId: string;
  taskTitle: string;
  workerId: string | null;
  /** When its task finished (or last changed, while it has not). */
  at: string;
}

export type FileGroupBy = 'date' | 'worker' | 'task';
export const FILE_GROUPS: FileGroupBy[] = ['date', 'worker', 'task'];

/** A day bucket for the date grouping, from the newest. */
export type FileDay = 'today' | 'yesterday' | 'week' | 'older';

export interface FileGroup {
  /** The day bucket, the Worker id ('' for none) or the task id. */
  key: string;
  /** For a task group, its title. */
  title?: string;
  items: FileEntry[];
}

export const fileName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

/** Windows paths differ in case and slashes only: the same file reported twice is one row. */
const sameKey = (p: string) => (/^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('\\\\') ? p.replace(/\//g, '\\').toLowerCase() : p);

/** Every task's files as one list, newest first. A file reported by more than one task is listed once, with its newest task. */
export function fileEntries(tasks: Pick<Task, 'id' | 'title' | 'workerId' | 'files' | 'finishedAt' | 'updatedAt'>[]): FileEntry[] {
  const out = new Map<string, FileEntry>();
  for (const x of tasks) {
    const at = x.finishedAt ?? x.updatedAt;
    for (const raw of x.files ?? []) {
      const p = raw.trim();
      if (!p) continue;
      const key = sameKey(p);
      const had = out.get(key);
      if (had && had.at >= at) continue;
      out.set(key, { path: p, name: fileName(p), taskId: x.id, taskTitle: x.title, workerId: x.workerId, at });
    }
  }
  return [...out.values()].sort((a, b) => b.at.localeCompare(a.at) || a.name.localeCompare(b.name));
}

/** The files whose name, folder, task id or title, or Worker holds every word typed (any case). */
export function filterFiles(list: FileEntry[], query: string): FileEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((f) => {
    const hay = `${f.path} ${f.taskId} ${f.taskTitle} ${f.workerId ?? ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Which day bucket `at` falls in, by the local calendar: today, yesterday, the 5 days before, or earlier. */
export function fileDay(at: string, now: Date): FileDay {
  const t = Date.parse(at);
  const today = startOfDay(now);
  if (t >= today) return 'today';
  const day = 24 * 3600_000;
  // A day's length changes with daylight saving: count calendar days, not hours.
  const yesterday = startOfDay(new Date(today - day / 2));
  if (t >= yesterday) return 'yesterday';
  let week = yesterday;
  for (let i = 0; i < 5; i++) week = startOfDay(new Date(week - day / 2));
  return t >= week ? 'week' : 'older';
}

/** The list in groups, in the list's order (newest first): each group where its newest file is. */
export function groupFiles(list: FileEntry[], by: FileGroupBy, now: Date): FileGroup[] {
  const groups = new Map<string, FileGroup>();
  for (const f of list) {
    const key = by === 'date' ? fileDay(f.at, now) : by === 'worker' ? f.workerId ?? '' : f.taskId;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, items: [], ...(by === 'task' ? { title: f.taskTitle } : {}) }));
    g.items.push(f);
  }
  return [...groups.values()];
}
