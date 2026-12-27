// The files Workers made (item 8 of T-0215, decision 321): every task's reported files (Task.files, from FILE: lines)
// as one list, newest first, for the right sidebar's Files tab: a day a heading, and in it a group a task (T-0563).
// Nothing new is stored: the list is made from the tasks, and from when each file was made as the disk says.
import { firstPage } from './paging';
import { dayKey, dayOfIso, dayStep } from './today';
import type { Task } from './types';

export interface FileEntry {
  path: string;
  /** The file name, without its folders. */
  name: string;
  taskId: string;
  taskTitle: string;
  workerId: string | null;
  /** When it was made (datedFiles), or, while that is not known, when its task finished (or last changed, while it has not). */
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
export const sameKey = (p: string) => (/^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('\\\\') ? p.replace(/\//g, '\\').toLowerCase() : p);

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
  return newestFirst([...out.values()]);
}

const newestFirst = (list: FileEntry[]) => list.sort((a, b) => b.at.localeCompare(a.at) || a.name.localeCompare(b.name));

/**
 * The list by when each file was made, newest first. `born`: each path's creation time as main read it; one with none
 * (the file is gone, or its disk keeps no such time) stays at its task's time.
 */
export function datedFiles(list: FileEntry[], born: ReadonlyMap<string, string | null>): FileEntry[] {
  return newestFirst(list.map((f) => { const at = born.get(f.path); return at ? { ...f, at } : f; }));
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

/** A day of the list: its files in groups a task. A task whose files were made on two days is in both, with that day's files. */
export interface FileDay {
  /** The local day, YYYY-MM-DD. */
  key: string;
  /** All its files, loaded or not. */
  n: number;
  open: boolean;
  /** The files on screen; none while the day is folded. */
  groups: FileGroup[];
  /** Files of an open day that wait behind the day's own "Show more". */
  left: number;
}

export interface FileDaysView {
  now: Date;
  /** The days the user opened or folded; the others follow the rule: today and yesterday are open. */
  picked: ReadonlyMap<string, boolean>;
  /** With a search: the days folded since it was typed. Every other day with a match is open. Null without one. */
  folded: ReadonlySet<string> | null;
  /** How many files are loaded: of a day, or of the whole list with a search (`null`). */
  shown: (day: string | null) => number;
}

/** A day opens by itself while it is today or yesterday (or, by a clock put back, later). */
export const dayStartsOpen = (day: string, now: Date) => day >= dayStep(dayKey(now), -1);

/** Where the days the user folded or opened are kept across restarts (T-0581), beside the window's layout keys. */
export const FILE_DAYS_KEY = 'oma.fileDays';

/**
 * The kept days as read back: a JSON object of day (YYYY-MM-DD) to open or folded. A value that is missing, broken or
 * of another shape gives none, and an entry that is not a day and a yes/no is left out, so the rule stands in.
 */
export function storedFileDays(raw: string | null | undefined): Map<string, boolean> {
  const out = new Map<string, boolean>();
  if (!raw) return out;
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return out; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [day, open] of Object.entries(v)) if (/^\d{4}-\d{2}-\d{2}$/.test(day) && typeof open === 'boolean') out.set(day, open);
  return out;
}

/**
 * What is kept: only the days the user pressed (`picked`; a day open by the rule is not one, so it folds once it is
 * older), and of those only the days the list (`list`, without a search) still has. `list` is null while the files'
 * days are not all known (their creation times are still being read): no day is dropped then.
 */
export function fileDaysToStore(picked: ReadonlyMap<string, boolean>, list: readonly FileEntry[] | null): string {
  const days = list && new Set(list.map((f) => dayOfIso(f.at) ?? ''));
  return JSON.stringify(Object.fromEntries([...picked].filter(([day]) => !days || days.has(day)).sort(([a], [b]) => a.localeCompare(b))));
}

/**
 * The list (newest first) as days. Each open day loads its files in pages of its own, so a folded day uses none of what
 * is loaded and a day opened far down shows its files at once. A search has one page over every match, as it opens all
 * the days: the days past it wait behind the list's "Show more" (`left`).
 */
export function fileDays(list: FileEntry[], v: FileDaysView): { days: FileDay[]; left: number } {
  const byDay = new Map<string, FileEntry[]>();
  for (const f of list) {
    const key = dayOfIso(f.at) ?? '';
    const had = byDay.get(key);
    if (had) had.push(f); else byDay.set(key, [f]);
  }
  const days: FileDay[] = [];
  let room = v.folded ? v.shown(null) : 0;
  let left = 0;
  for (const [key, files] of byDay) {
    const open = v.folded ? !v.folded.has(key) : v.picked.get(key) ?? dayStartsOpen(key, v.now);
    if (!open) { if (!left) days.push({ key, n: files.length, open, groups: [], left: 0 }); continue; }
    if (v.folded && !room) { left += files.length; continue; }
    // In the order they are drawn (a task's files together), so the next page goes on below this one.
    const page = firstPage(groupFiles(files).flatMap((g) => g.items), v.folded ? room : v.shown(key));
    if (v.folded) { room -= page.items.length; left += page.left; }
    days.push({ key, n: files.length, open, groups: groupFiles(page.items), left: v.folded ? 0 : page.left });
  }
  return { days, left };
}

/**
 * Every file of the list in the order the Files tab draws it, as if every day were open and fully loaded: the order
 * Left and Right step through in the viewer (T-0558), so they go on into a folded day or past a "Show more".
 */
export const filesOrder = (list: FileEntry[], now: Date): string[] =>
  fileDays(list, { now, picked: new Map(), folded: new Set(), shown: () => Infinity }).days.flatMap((d) => d.groups.flatMap((g) => g.items.map((f) => f.path)));
