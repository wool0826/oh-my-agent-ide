// A Worker's tool calls as the work pane's Activity shows them (T-0254): kept per Worker, grouped by turn, summed up
// for the thread's chip. Pure: main records the calls, the window draws them.
import { shellTook } from './shell';

/** One tool call: when it started and ended, what it was, and why it failed. */
export interface ToolCall {
  id: string;
  at: string;
  end?: string;
  name: string;
  summary: string;
  err?: string;
  /** The Worker's turn it ran in, counted from 1. */
  turn: number;
}

/** How many calls a Worker keeps, and how long a summary or an error may be. */
export const TOOL_KEEP = 300;
export const TOOL_TEXT_MAX = 200;

const cut = (s: string) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > TOOL_TEXT_MAX ? `${one.slice(0, TOOL_TEXT_MAX - 1)}…` : one;
};

/** The list with a new call at the end, its summary cut, and only the latest TOOL_KEEP kept. */
export function addTool(list: ToolCall[], call: ToolCall): ToolCall[] {
  const next = [...list, { ...call, summary: cut(call.summary) }];
  return next.length > TOOL_KEEP ? next.slice(next.length - TOOL_KEEP) : next;
}

/** The list with the call `id` ended at `at`, failed with `err` when there is one. An unknown id changes nothing. */
export function endTool(list: ToolCall[], id: string, at: string, err?: string | null): ToolCall[] {
  const i = list.findIndex((c) => c.id === id && !c.end);
  if (i < 0) return list;
  const next = list.slice();
  next[i] = { ...list[i], end: at, ...(err ? { err: cut(err) } : {}) };
  return next;
}

/** The list with every call still open ended at `at` (its session stopped or closed), failed with `err` when given. */
export function endOpen(list: ToolCall[], at: string, err?: string | null): ToolCall[] {
  if (!list.some((c) => !c.end)) return list;
  return list.map((c) => (c.end ? c : { ...c, end: at, ...(err ? { err: cut(err) } : {}) }));
}

/** Whether a call that edits files ended between two lists of the same Worker. */
export function editsEnded(was: ToolCall[], now: ToolCall[]): boolean {
  const open = new Set(was.filter((c) => !c.end).map((c) => c.id));
  return now.some((c) => c.end && toolKind(c.name) === 'edit' && (open.has(c.id) || !was.some((x) => x.id === c.id)));
}

/** The words of a tool result (a string, or text blocks), for the error of a failed call. */
export function toolResultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((b) => (b && typeof b === 'object' && typeof (b as { text?: unknown }).text === 'string' ? (b as { text: string }).text : '')).filter(Boolean).join('\n');
}

/** Why a finished Codex item failed ("exit 1", "declined"), or null when it did not. */
export function codexItemError(item: { status?: string; exitCode?: number | null }): string | null {
  if (typeof item.exitCode === 'number' && item.exitCode !== 0) return `exit ${item.exitCode}`;
  return item.status === 'failed' || item.status === 'declined' ? item.status : null;
}

/** The calls of one turn with what the chip says about them. */
export interface ToolTurn {
  turn: number;
  at: string;
  end: string | null;
  calls: ToolCall[];
  failed: number;
  /** From the first start to the last end; null while a call still runs. */
  ms: number | null;
}

/** The calls grouped by turn, in the order they ran. */
export function toolTurns(list: ToolCall[]): ToolTurn[] {
  const out: ToolTurn[] = [];
  for (const c of list) {
    let t = out[out.length - 1];
    if (!t || t.turn !== c.turn) out.push((t = { turn: c.turn, at: c.at, end: null, calls: [], failed: 0, ms: null }));
    t.calls.push(c);
  }
  for (const t of out) {
    t.failed = t.calls.filter((c) => c.err).length;
    const open = t.calls.some((c) => !c.end);
    t.end = open ? null : t.calls.map((c) => c.end!).sort().at(-1)!;
    t.ms = t.end ? Math.max(0, Date.parse(t.end) - Date.parse(t.at)) : null;
  }
  return out;
}

/** "Read 3 · Edit · Bash 2": the names in the order first used, with how often when more than once. */
export function toolNames(calls: ToolCall[], max = 3): string {
  const n = new Map<string, number>();
  for (const c of calls) n.set(c.name, (n.get(c.name) ?? 0) + 1);
  const parts = [...n].map(([name, k]) => (k > 1 ? `${name} ${k}` : name));
  return parts.length > max ? `${parts.slice(0, max).join(' · ')} · +${parts.length - max}` : parts.join(' · ');
}

/** The time a turn's calls took, as the shell line writes it ("12.4s", "2m 05s"); '' while one runs. */
export const turnTook = (t: ToolTurn): string => (t.ms === null ? '' : shellTook(t.ms));

/**
 * Where the thread draws each turn's chip: before the first line said after the turn's last call started, so it
 * stands just above what the Worker said when it was done. `lineTs` are the times of the lines loaded; a turn from
 * before the first of them (an older page not loaded) is left out unless `whole`. Keys are indexes into `lineTs`,
 * `lineTs.length` for after the last line.
 */
export function turnPlaces(lineTs: string[], turns: ToolTurn[], whole: boolean): Map<number, ToolTurn[]> {
  const out = new Map<number, ToolTurn[]>();
  for (const t of turns) {
    const last = t.calls[t.calls.length - 1].at;
    if (!whole && lineTs.length && last < lineTs[0]) continue;
    let i = lineTs.findIndex((ts) => ts > last);
    if (i < 0) i = lineTs.length;
    out.set(i, [...(out.get(i) ?? []), t]);
  }
  return out;
}

/** One line of a Worker's conversation as the log view reads it (`workerLogLines`). */
export interface ToolLogLine { from: string; text: string; ts: string }

/**
 * A Worker's conversation and its tool calls as plain lines for the log view, in time order: the user's words start
 * with "> ", the Dispatcher's with "» ", the Worker's stand as they are; a tool call is indented with its time, its
 * name and summary, and "✗" and its error when it failed. Blank lines split the items; a run of calls stays together.
 */
export function workerLogLines(log: ToolLogLine[], calls: ToolCall[], clock: (ts: string) => string): string[] {
  type Row = { ts: string; tool: boolean; lines: string[] };
  const rows: Row[] = log.map((l) => {
    const one = l.text.replace(/\s*\n\s*/g, ' ').trim();
    const line = l.from === 'user' ? `> ${l.text.trim()}` : l.from === 'dispatcher' ? `» ${l.text.trim()}` : l.from === 'worker' ? l.text.trim() : `  ${clock(l.ts)}  ${one}`;
    return { ts: l.ts, tool: false, lines: [line] };
  });
  for (const c of calls) rows.push({ ts: c.at, tool: true, lines: [`  ${clock(c.at)}  ${c.name}  ${c.summary}`, ...(c.err ? [`        ✗ ${c.err}`] : [])] });
  // Stable: a call and a line at the same time keep the line first.
  rows.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  const out: string[] = [];
  rows.forEach((r, i) => {
    if (out.length && !(r.tool && rows[i - 1].tool)) out.push('');
    out.push(...r.lines);
  });
  return out;
}

export type ToolKind ='read' | 'edit' | 'run' | 'search' | 'web' | 'agent' | 'other';

/** The kind of a tool by its name, for its icon: Claude's names and Codex's. */
export function toolKind(name: string): ToolKind {
  const n = name.toLowerCase();
  if (/^(read|notebookread|view)$/.test(n)) return 'read';
  if (/^(edit|multiedit|write|notebookedit|filechange|apply_patch)$/.test(n)) return 'edit';
  if (/^(bash|powershell|shell|commandexecution|exec)$/.test(n)) return 'run';
  if (/^(grep|glob|ls|toolsearch)$/.test(n)) return 'search';
  if (/^(webfetch|websearch|websearchcall)$/.test(n)) return 'web';
  if (/^(agent|task)$/.test(n)) return 'agent';
  return 'other';
}
