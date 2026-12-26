// Parallel UI work (T-0427): two tasks in progress that change the same part of the look. A stylesheet is compared by
// its component groups (each starts with a top-level /* … */ comment, as CLAUDE.md asks), visual baselines by the
// screen they show. Read again whenever a Worker's turn ends (main/agents/workers/results.ts recordChanged); both
// Workers and the Dispatcher are told, and the later task is asked to rebase once the earlier PR merges. Warnings
// only: nothing here holds a task. The rules only; main reads git.

import { FINISHED } from './taskStatus';
import type { Task, UiOverlap } from './types';
import { inProgress } from './overlap';

/** A component group of a stylesheet: its name (the start of its comment) and the line it starts on (1-based). */
export interface CssGroup { name: string; line: number }

/** The lines a branch changed in a file: on the base's side and on its own, as [first, last] (1-based). */
export interface FileHunks { old: [number, number][]; new: [number, number][] }

/** Lines before the first group comment. */
export const TOP_GROUP = '(top)';

/** A group's name: its comment's first words, before a sentence, a colon or a parenthesis goes on. */
export function groupName(line: string): string {
  const text = line.replace(/^\/\*+/, '').replace(/\*+\/.*$/, '').trim();
  const cut = text.split(/:\s|\.\s|\s\(|\s—\s|\s-\s|;\s/)[0].replace(/[.:,;]+$/, '').trim();
  return (cut.length > 48 ? `${cut.slice(0, 47).trimEnd()}…` : cut) || TOP_GROUP;
}

/**
 * The component groups of a stylesheet: a comment that opens a line at the top level (not inside a rule or an
 * @media block, not inside another comment) starts one. Braces inside comments and strings do not count.
 */
export function cssGroups(css: string): CssGroup[] {
  const out: CssGroup[] = [];
  let depth = 0;
  let comment = false;
  let quote = '';
  css.split(/\r?\n/).forEach((l, i) => {
    if (depth === 0 && !comment && !quote && l.startsWith('/*')) out.push({ name: groupName(l), line: i + 1 });
    for (let j = 0; j < l.length; j++) {
      const c = l[j];
      if (comment) { if (c === '*' && l[j + 1] === '/') { comment = false; j++; } continue; }
      if (quote) { if (c === '\\') j++; else if (c === quote) quote = ''; continue; }
      if (c === '/' && l[j + 1] === '*') { comment = true; j++; } else if (c === '"' || c === "'") quote = c;
      else if (c === '{') depth++;
      else if (c === '}') depth = Math.max(0, depth - 1);
    }
    quote = '';
  });
  return out;
}

/**
 * The changed lines of each file in `git diff -U0` output, by its path on the branch (`+++ b/…`; the base's path for
 * a deleted file). A hunk that only adds has no lines on the base's side, and one that only deletes none on its own.
 */
export function diffHunks(diff: string): Map<string, FileHunks> {
  const out = new Map<string, FileHunks>();
  let from = '';
  let cur: FileHunks | null = null;
  for (const l of diff.split(/\r?\n/)) {
    if (l.startsWith('--- ')) { from = l.slice(4).replace(/^a\//, ''); continue; }
    if (l.startsWith('+++ ')) {
      const to = l.slice(4).replace(/^b\//, '');
      const name = to === '/dev/null' ? from : to;
      cur = out.get(name) ?? { old: [], new: [] };
      out.set(name, cur);
      continue;
    }
    const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (!m || !cur) continue;
    const span = (start: string, n?: string): [number, number] | null => {
      const count = n === undefined ? 1 : Number(n);
      return count > 0 ? [Number(start), Number(start) + count - 1] : null;
    };
    const o = span(m[1], m[2]);
    const n = span(m[3], m[4]);
    if (o) cur.old.push(o);
    if (n) cur.new.push(n);
  }
  return out;
}

/** The groups of a stylesheet that any of the line ranges falls in, sorted. */
export function touchedGroups(css: string | null, ranges: readonly [number, number][]): string[] {
  if (css === null || !ranges.length) return [];
  const groups = cssGroups(css);
  const out = new Set<string>();
  for (const [a, b] of ranges) {
    const at = (line: number) => [...groups].reverse().find((g) => g.line <= line)?.name ?? TOP_GROUP;
    out.add(at(a));
    for (const g of groups) if (g.line > a && g.line <= b) out.add(g.name);
  }
  return [...out].sort();
}

/** The screen a visual baseline shows (`test/e2e/visual/board-dark.png` → `board`); null for any other file. */
export function screenOf(file: string): string | null {
  const m = /(?:^|\/)visual\/([^/]+?)(?:-(?:dark|light))?\.png$/i.exec(file.replace(/\\/g, '/'));
  return m ? m[1] : null;
}

export const isCss = (file: string) => /\.css$/i.test(file);

/**
 * The parts of the look a branch changes: `css:<file>#<group>` for each stylesheet group it changed (`css`: the groups
 * of each changed stylesheet), `screen:<name>` for each visual baseline it changed. Sorted.
 */
export function uiParts(files: readonly string[], css: Readonly<Record<string, readonly string[]>>): string[] {
  const out = new Set<string>();
  for (const [file, groups] of Object.entries(css)) for (const g of groups) out.add(`css:${file}#${g}`);
  for (const f of files) { const s = screenOf(f); if (s) out.add(`screen:${s}`); }
  return [...out].sort();
}

/** A part as people read it: `styles.css "Chevrons"`, `screen chat`. */
export function partLabel(part: string): string {
  if (part.startsWith('screen:')) return `screen ${part.slice(7)}`;
  const m = /^css:(.*)#(.*)$/.exec(part);
  return m ? `${m[1].slice(m[1].lastIndexOf('/') + 1)} "${m[2]}"` : part;
}

const MAX_PARTS = 6;

/** The parts in one line, the first few by name. */
export function partsLine(parts: readonly string[]): string {
  return parts.slice(0, MAX_PARTS).map(partLabel).join(', ') + (parts.length > MAX_PARTS ? ` +${parts.length - MAX_PARTS}` : '');
}

type OverlapTask = Pick<Task, 'id' | 'repo' | 'status' | 'prState' | 'changedFiles' | 'uiParts' | 'compare'>;

/** The tasks in progress on the same repository whose branches change a part of the look this task's does. */
export function uiOverlaps(task: OverlapTask, tasks: readonly OverlapTask[]): UiOverlap[] {
  if (!task.repo || !task.uiParts?.length) return [];
  const mine = new Set(task.uiParts);
  const out: UiOverlap[] = [];
  for (const t of tasks) {
    if (t.id === task.id || t.repo !== task.repo || !t.uiParts?.length || !inProgress(t)) continue;
    if (task.compare?.group && t.compare?.group === task.compare.group) continue;
    const parts = t.uiParts.filter((p) => mine.has(p));
    if (parts.length) out.push({ taskId: t.id, parts });
  }
  return out;
}

/** The overlaps found now with a part not told of before (`told`: what the task was told already). */
export function newOverlaps(told: readonly UiOverlap[] | null | undefined, found: readonly UiOverlap[]): UiOverlap[] {
  return found.filter((o) => {
    const before = new Set(told?.find((x) => x.taskId === o.taskId)?.parts ?? []);
    return o.parts.some((p) => !before.has(p));
  });
}

/** The told overlaps with these added: per task, every part told so far. */
export function addTold(told: readonly UiOverlap[] | null | undefined, add: readonly UiOverlap[]): UiOverlap[] {
  const out = (told ?? []).map((o) => ({ ...o, parts: [...o.parts] }));
  for (const a of add) {
    const x = out.find((o) => o.taskId === a.taskId);
    if (x) x.parts = [...new Set([...x.parts, ...a.parts])].sort();
    else out.push({ taskId: a.taskId, parts: [...a.parts].sort() });
  }
  return out;
}

type Ordered = Pick<Task, 'id' | 'createdAt' | 'prUrl'>;

/** Of two overlapping tasks, the one to merge first: the one with a PR open, else the one made first. */
export function earlierOf<T extends Ordered>(a: T, b: T): T {
  if (!!a.prUrl !== !!b.prUrl) return a.prUrl ? a : b;
  const d = Date.parse(a.createdAt) - Date.parse(b.createdAt);
  if (d) return d < 0 ? a : b;
  return a.id < b.id ? a : b;
}

type Named = Pick<Task, 'id' | 'workerId' | 'prUrl'>;
const who = (t: Named) => `${t.id}${t.workerId ? ` (${t.workerId}${t.prUrl ? ', PR open' : ''})` : ''}`;

/**
 * The UI overlaps a task's Workers view shows: with tasks still in progress, as `T-1 styles.css "toolbar"`, joined
 * with " · ", and a tip with every part. Empty once the task is finished or has none.
 */
export function uiOverlapLine(task: Pick<Task, 'status' | 'uiOverlaps'>, tasks: readonly Pick<Task, 'id' | 'status' | 'prState' | 'changedFiles'>[]): { line: string; tip: string } {
  if (FINISHED.has(task.status)) return { line: '', tip: '' };
  const live = (task.uiOverlaps ?? []).filter((o) => { const x = tasks.find((t) => t.id === o.taskId); return !!x && inProgress(x); });
  return {
    line: live.map((o) => `${o.taskId} ${partsLine(o.parts)}`).join(' · '),
    tip: live.map((o) => `${o.taskId}: ${o.parts.map(partLabel).join(', ')}`).join('\n'),
  };
}

/** What a Worker is told when its task and another change the same part of the look. `local`: their repository has no PRs. */
export function workerOverlapNote(other: Named, parts: readonly string[], otherFirst: boolean, local = false): string {
  const list = partsLine(parts);
  const it = local ? 'branch' : 'PR';
  return otherFirst
    ? `[Overlap] ${who(other)} already changes the same UI as your task: ${list}. Go on; once its ${it} merges you will be told to rebase on the default branch, keep both changes in those parts, and regenerate the visual baselines of the screens you change.`
    : `[Overlap] ${who(other)} also changes the same UI as your task: ${list}. Keep your changes there to what your task needs; it rebases after your ${it} merges.`;
}

/** What the Dispatcher hears of an overlap, with the order it suggests. */
export function dispatcherOverlapNote(first: Named, later: Named, parts: readonly string[], local = false): string {
  return `UI overlap: ${later.id} and ${first.id} both change ${partsLine(parts)}. Suggested: ${later.id} rebases after the ${local ? 'branch' : 'PR'} of ${first.id} merges and regenerates its visual baselines; give new work on these parts after_task_id "${first.id}".`;
}

/** What was merged: the task's PR, or its branch in a local-only repository. */
const mergedWhat = (t: Named) => `The ${t.prUrl ? 'PR' : 'branch'} of ${t.id}`;

/** What the later task's Worker is told once the earlier one was merged. */
export function mergedOverlapNote(merged: Named, parts: readonly string[]): string {
  return `[Overlap] ${mergedWhat(merged)} was merged with changes to the same UI as your task: ${partsLine(parts)}. Rebase on the default branch now, keep both changes in those parts, regenerate the visual baselines of the screens you change, run the checks, and ${merged.prUrl ? 'push' : 'commit'}.`;
}

/** What the Dispatcher hears once the earlier one was merged, for each later task that shares its parts. */
export function dispatcherMergedNote(merged: Named, later: Named, parts: readonly string[], told: boolean): string {
  return `${mergedWhat(merged)} merged changes ${who(later)} also makes (${partsLine(parts)}). ${told ? `${later.workerId} was told to rebase and regenerate its visual baselines.` : `Ask ${later.workerId ?? 'its Worker'} to rebase on the default branch and regenerate its visual baselines (send_to_worker).`}`;
}
