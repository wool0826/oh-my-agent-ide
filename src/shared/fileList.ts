// The files Workers made (item 8 of T-0215, decision 321): every task's reported files (Task.files, from FILE: lines)
// as one list, newest first, in a group a task, for the right sidebar's Files tab. Nothing new is stored: the list is made from the tasks.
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

export interface FileGroup {
  /** The task id. */
  key: string;
  /** The task's title. */
  title: string;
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

/** The list in groups a task, in the list's order (newest first): each group where its newest file is. */
export function groupFiles(list: FileEntry[]): FileGroup[] {
  const groups = new Map<string, FileGroup>();
  for (const f of list) {
    let g = groups.get(f.taskId);
    if (!g) groups.set(f.taskId, (g = { key: f.taskId, title: f.taskTitle, items: [] }));
    g.items.push(f);
  }
  return [...groups.values()];
}
