// Correcting spend counted before T-0495 (T-0532). The old meter charged a resumed session's whole running total to
// the task, so a Worker that kept one session for weeks gave its tasks $100–230 each. Once, the app recounts those
// tasks from Claude Code's transcripts: each assistant message's tokens, given to the task the Worker was on then (its
// log says), priced at what the task's own record paid per weighted token. Pure: main/spendFix.ts reads the files.

import { hasSpend, spendWeight, type Spend } from './spend';
import type { SpendFix, Task } from './types';

/** A stored count this many times the recount is taken for one that held a session's totals. */
export const FIX_RATIO = 1.5;

/** A task the fix looks at: spend from the old meter (no `spendV`), not looked at yet. */
export function needsFix(t: Pick<Task, 'spend' | 'spendV' | 'spendFix'>): boolean {
  return hasSpend(t.spend) && !t.spendV && !t.spendFix;
}

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/**
 * One request's tokens from a transcript line (no cost in it); null for any other line. An assistant message carries
 * its usage. A compaction leaves only its boundary with the tokens it read (`preTokens`), sent as uncached input.
 */
export function transcriptUsage(line: string): { id: string; at: number; tokens: Spend } | null {
  const compact = line.includes('"compact_boundary"');
  if (!compact && (!line.includes('"assistant"') || !line.includes('"usage"'))) return null;
  let j: { type?: unknown; subtype?: unknown; timestamp?: unknown; uuid?: unknown; compactMetadata?: { preTokens?: unknown }; message?: { id?: unknown; usage?: Record<string, unknown> } };
  try { j = JSON.parse(line); } catch { return null; }
  if (compact && j?.type === 'system' && j.subtype === 'compact_boundary') {
    const at = typeof j.timestamp === 'string' ? Date.parse(j.timestamp) : NaN;
    const pre = n(j.compactMetadata?.preTokens);
    if (typeof j.uuid !== 'string' || !Number.isFinite(at) || !pre) return null;
    return { id: j.uuid, at, tokens: { costUsd: 0, input: pre, output: 0, cacheRead: 0, cacheWrite: 0 } };
  }
  const u = j?.message?.usage;
  if (j?.type !== 'assistant' || !u || typeof u !== 'object') return null;
  const at = typeof j.timestamp === 'string' ? Date.parse(j.timestamp) : NaN;
  const id = typeof j.message?.id === 'string' ? j.message.id : typeof j.uuid === 'string' ? j.uuid : '';
  if (!id || !Number.isFinite(at)) return null;
  const tokens: Spend = { costUsd: 0, input: n(u.input_tokens), output: n(u.output_tokens), cacheRead: n(u.cache_read_input_tokens), cacheWrite: n(u.cache_creation_input_tokens) };
  return { id, at, tokens };
}

/**
 * When a Worker turned to a task: the "[Task T-…]" prompt in its transcript, or a line of its log that names the task
 * (its steps, its result). `handed`: the "[Task T-…]" the log got when the task was handed over, which counts only when
 * its prompt follows soon (HANDED_MS): a task that waits for another is handed over long before it starts. The
 * compaction that makes room for a task comes between the two.
 */
export interface TaskMark { at: number; task: string; handed?: true }

/** How soon after a hand-over its prompt must come for the hand-over to mark the task's start. */
export const HANDED_MS = 10 * 60_000;

/** The marks in a Worker's log (data/workers/W-xx.jsonl lines): its hand-overs and the lines that name their task. */
export function taskMarks(lines: readonly { ts?: unknown; from?: unknown; text?: unknown; task?: unknown }[]): TaskMark[] {
  const out: TaskMark[] = [];
  for (const l of lines) {
    const at = typeof l.ts === 'string' ? Date.parse(l.ts) : NaN;
    if (!Number.isFinite(at)) continue;
    const handed = l.from === 'dispatcher' && typeof l.text === 'string' ? /^\[Task (T-\d+)\]/.exec(l.text)?.[1] : undefined;
    if (handed) out.push({ at, task: handed, handed: true });
    else if (typeof l.task === 'string' && /^T-\d+$/.test(l.task)) out.push({ at, task: l.task });
  }
  return out;
}

/** The marks that count, oldest first: a hand-over only when the task's prompt follows within HANDED_MS. */
export function startMarks(marks: readonly TaskMark[]): TaskMark[] {
  const prompts = new Map<string, number[]>();
  for (const m of marks) if (!m.handed) prompts.set(m.task, [...(prompts.get(m.task) ?? []), m.at]);
  return marks.filter((m) => !m.handed || (prompts.get(m.task) ?? []).some((p) => p >= m.at && p - m.at <= HANDED_MS)).sort((a, b) => a.at - b.at);
}

/** A task's prompt in a transcript line: a user message that starts with "[Task T-…]"; null for any other line. */
export function transcriptTask(line: string): TaskMark | null {
  if (!line.includes('"[Task T-')) return null;
  let j: { type?: unknown; timestamp?: unknown; message?: { content?: unknown } };
  try { j = JSON.parse(line); } catch { return null; }
  if (j?.type !== 'user') return null;
  const c = j.message?.content;
  const text = typeof c === 'string' ? c : Array.isArray(c) ? (c.find((x) => x && typeof x === 'object' && (x as { type?: unknown }).type === 'text') as { text?: unknown } | undefined)?.text : undefined;
  const task = typeof text === 'string' ? /^\[Task (T-\d+)\]/.exec(text)?.[1] : undefined;
  const at = typeof j.timestamp === 'string' ? Date.parse(j.timestamp) : NaN;
  return task && Number.isFinite(at) ? { at, task } : null;
}

/** The task the Worker was on at `at`: the last mark at or before it; null before the first. */
export function taskAt(marks: readonly TaskMark[], at: number): string | null {
  let lo = 0, hi = marks.length - 1, hit = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (marks[mid]!.at <= at) { hit = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return hit < 0 ? null : marks[hit]!.task;
}

/** The Worker a transcript folder belongs to: a project folder under the app's home ending in its id. */
export function folderWorker(folder: string, homeSlug: string): string | null {
  if (!folder.startsWith(`${homeSlug}-`)) return null;
  return /-(W-\d+)$/.exec(folder)?.[1] ?? null;
}

const ZERO: Spend = { costUsd: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/**
 * The messages and marks read, by Worker, then summed by task. A message is counted once by its id (Claude Code writes
 * one line per content block), with the largest figure any of its lines gave.
 */
export class Recount {
  private msgs = new Map<string, { worker: string; at: number; tokens: Spend }>();
  private marks = new Map<string, TaskMark[]>();

  mark(worker: string, m: TaskMark) {
    const list = this.marks.get(worker) ?? [];
    list.push(m);
    this.marks.set(worker, list);
  }

  add(worker: string, m: { id: string; at: number; tokens: Spend }) {
    const had = this.msgs.get(m.id);
    if (!had) { this.msgs.set(m.id, { worker, at: m.at, tokens: { ...m.tokens } }); return; }
    const t = had.tokens;
    t.input = Math.max(t.input, m.tokens.input); t.output = Math.max(t.output, m.tokens.output);
    t.cacheRead = Math.max(t.cacheRead, m.tokens.cacheRead); t.cacheWrite = Math.max(t.cacheWrite, m.tokens.cacheWrite);
    had.at = Math.min(had.at, m.at);
  }

  /** The tokens by task, from messages up to `until` (later ones are the fixed meter's to count). */
  byTask(until = Infinity): Map<string, Spend> {
    const sorted = new Map([...this.marks].map(([w, list]) => [w, startMarks(list)]));
    const out = new Map<string, Spend>();
    for (const m of this.msgs.values()) {
      if (m.at > until) continue;
      const task = taskAt(sorted.get(m.worker) ?? [], m.at);
      if (!task) continue;
      const s = out.get(task) ?? { ...ZERO };
      s.input += m.tokens.input; s.output += m.tokens.output; s.cacheRead += m.tokens.cacheRead; s.cacheWrite += m.tokens.cacheWrite;
      out.set(task, s);
    }
    return out;
  }
}

/**
 * The task's spend after the fix. The recount's tokens are priced at the stored record's cost per weighted token (the
 * stored one is mostly the session's own totals, so its price is the session's mix of models). It replaces the stored
 * spend only when that is clearly more (FIX_RATIO), as a session's totals were; else the stored one was right (`kept`).
 * No tokens found (no transcript left, a Codex Worker): `none`, the stored spend stays and is shown as unsure.
 */
export function fixedSpend(stored: Spend, found: Spend | null | undefined, at: string): { spend: Spend; fix: SpendFix } {
  const w = spendWeight(stored);
  if (!found || !(spendWeight(found) > 0) || !(w > 0) || !(stored.costUsd > 0)) return { spend: stored, fix: { how: 'none', at } };
  const est: Spend = { ...found, costUsd: spendWeight(found) * (stored.costUsd / w) };
  if (stored.costUsd > FIX_RATIO * est.costUsd) return { spend: est, fix: { how: 'fixed', at, was: { ...stored } } };
  return { spend: stored, fix: { how: 'kept', at } };
}

/** What the task's spend grew by since the recount read it (a turn while it ran): added to the fixed spend. */
export function grownSince(now: Spend, then: Spend): Spend | null {
  const keys: (keyof Spend)[] = ['costUsd', 'input', 'output', 'cacheRead', 'cacheWrite'];
  if (keys.every((k) => now[k] === then[k])) return null;
  return { costUsd: Math.max(0, now.costUsd - then.costUsd), input: Math.max(0, now.input - then.input), output: Math.max(0, now.output - then.output), cacheRead: Math.max(0, now.cacheRead - then.cacheRead), cacheWrite: Math.max(0, now.cacheWrite - then.cacheWrite) };
}

/** The totals before and after for the log and the report: tasks fixed, kept and left unsure, and their cost. */
export function fixSummary(rows: readonly { before: Spend; after: Spend; how: SpendFix['how'] }[]) {
  const sum = (k: 'before' | 'after') => rows.reduce((a, r) => a + r[k].costUsd, 0);
  const count = (how: SpendFix['how']) => rows.filter((r) => r.how === how).length;
  return { before: sum('before'), after: sum('after'), fixed: count('fixed'), kept: count('kept'), none: count('none') };
}
