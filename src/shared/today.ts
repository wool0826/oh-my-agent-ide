// The Today view (T-0444, option B of T-0443): a day's work as a digest, one section a topic, each with a short summary
// and links to its tasks and PRs. Topics come from the label the Dispatcher gives a task (`topic`); the summary of a
// topic is written by a quick model pass and kept with the signature of what it was written from, so only a topic
// whose tasks changed is written again. Until one exists, the tasks' own results stand in for it.
// T-0514 (option A of T-0508): the same pass writes each task's change (a short area tag and a "what" noun phrase),
// and the view draws topic cards of task rows, by topic or by area, with counts by repository.
import { partsNote } from './decisionParts';
import { answered, partSaid, withWords } from './opinion';
import { inProgress, taskPhase } from './taskPhase';
import { DELIVERED } from './taskStatus';
import { ALLOW, ALLOW_TASK, DENY, type Decision, type Task, type TaskChange, type TextEdit } from './types';

/** The model that writes the summaries: one short pass, for the topics that changed only. */
export const TODAY_MODEL = 'claude-haiku-5-5';
/** A topic label's longest length; a longer one is cut. */
export const TOPIC_MAX = 40;
/** A summary's longest length, in characters. */
export const NOTE_MAX = 400;
/** How long a result line stays in the prompt, in characters. */
const RESULT_MAX = 300;
/** Days the summaries are kept for. */
export const NOTES_KEPT_DAYS = 60;
/** How far back the day picker goes, in days. */
export const DAYS_SHOWN = 30;
/** Tasks in progress (shared/taskPhase.ts), which the day's Running block lists: at work, waiting for an answer or paused. */
const running = (x: Task) => inProgress(taskPhase(x));
/** Tasks not started yet, which today's topics list after their work. */
const waiting = (x: Task) => taskPhase(x) === 'queued';

/** A label as kept: one line, trimmed, at most TOPIC_MAX characters; null for nothing. */
export function cleanTopic(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim().slice(0, TOPIC_MAX).trim();
  return s || null;
}

/** Labels that differ only in case or spaces are one topic. */
export const topicKey = (name: string) => name.replace(/\s+/g, ' ').trim().toLowerCase();

const pad = (n: number) => String(n).padStart(2, '0');

/** The local day of a time, as YYYY-MM-DD. */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The local day of an ISO time, or null. */
export function dayOfIso(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : dayKey(d);
}

/** The day before or after `day`. */
export function dayStep(day: string, by: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + by));
}

/** Noon of a day, for writing its date. */
export function dayDate(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

/** Milliseconds to the next local midnight, when Today and Yesterday name other days. */
export function toMidnight(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();
}

/**
 * The longest a view that follows today waits before it looks at the date again. A timer stands still while the
 * computer sleeps and nothing tells the window it woke, so it never waits for midnight in one go.
 */
export const DAY_LOOK_MS = 60_000;

/**
 * Milliseconds until a view that follows today looks at the date again (T-0572): just past the next local midnight,
 * or DAY_LOOK_MS when that is further away. The midnight is the calendar's, so a day of 23 or 25 hours turns on time.
 */
export function dayLook(now: Date): number {
  return Math.min(Math.max(toMidnight(now), 0) + 50, DAY_LOOK_MS);
}

/** The day drawn is no longer today: midnight passed, awake or asleep, or the clock was set. */
export const dayTurned = (drawn: string, now: Date) => drawn !== dayKey(now);

/**
 * The label a task is grouped by: its own, else the one of the task it follows (its follow-up parent, the task it
 * runs again, the task it waited for), else none.
 */
export function topicOf(x: Task, byId: (id: string) => Task | undefined): string | null {
  const seen = new Set<string>();
  let cur: Task | undefined = x;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    const own = cleanTopic(cur.topic);
    if (own) return own;
    const next: string | null | undefined = cur.parentId ?? cur.rerunOf ?? cur.afterTaskId;
    cur = next ? byId(next) : undefined;
  }
  return null;
}

/** When a task last counted for a day: its merge, its finish, or for a failed one its last change. */
function lastAt(x: Task): string {
  return [x.mergedAt, x.finishedAt, x.status === 'failed' ? x.updatedAt : null].filter((v): v is string => !!v).sort().pop() ?? x.updatedAt;
}

/** A task of the day: it finished, failed (not stopped by the user) or had its PR merged that day; on today, one in progress too. */
function ofDay(x: Task, day: string, today: boolean): boolean {
  if (today && running(x)) return true;
  if (x.status === 'cancelled' || x.stopped) return false;
  if (dayOfIso(x.mergedAt) === day) return true;
  if (DELIVERED.has(x.status)) return dayOfIso(x.finishedAt) === day;
  if (x.status === 'failed') return dayOfIso(failedAt(x)) === day;
  return false;
}

/** A failed task's day: its end, or its last change when it has none. */
const failedAt = (x: Task) => x.finishedAt ?? x.updatedAt;

/** The days a task is part of, oldest first: when it ended, when its PR was merged, and today while it is not over. */
export function taskDays(x: Task, now: Date): string[] {
  const today = dayKey(now);
  const days = [dayOfIso(x.status === 'failed' ? failedAt(x) : x.finishedAt), dayOfIso(x.mergedAt)].filter((d): d is string => !!d && ofDay(x, d, d === today));
  if (running(x) || waiting(x)) days.push(today);
  return [...new Set(days)].sort();
}

export interface Topic {
  key: string;
  /** The label as the newest of its tasks spells it; a task with none is a topic of its own, named by its title. */
  name: string;
  /** From the Dispatcher's label (or a task it follows); false: the task's own title stands in. */
  labelled: boolean;
  /** Newest first. */
  tasks: Task[];
  /** Today only: its tasks not started yet (queued or waiting on another), oldest first. Not part of its summary. */
  waiting: Task[];
  /** The PRs of its tasks, newest first, each once. */
  prs: string[];
  /** The repositories its tasks are in, each once. */
  repos: string[];
  running: boolean;
  /** Its newest moment, for the order of the sections. */
  at: string;
  /** An earlier day only: the topic as it was before loops had their own (shared/todayLoops.ts), whose stored summary still stands. */
  was?: Topic;
  /** A loop on an earlier day: its summary stays as it is, or missing, unless the user asks. */
  settled?: boolean;
}

/** The section a task goes in. */
export type Place = Pick<Topic, 'key' | 'name' | 'labelled'>;

export interface Digest {
  day: string;
  topics: Topic[];
  /** Tasks in progress (today only), newest first. */
  running: Task[];
  /** Tasks that finished that day. */
  done: number;
  /** PRs merged that day. */
  merged: number;
}

/**
 * A day's work by topic: the topic in progress or touched last comes first. `own`: the section of a task that does not
 * go by its topic (a loop's, shared/todayLoops.ts); null: its topic.
 */
export function dayDigest(tasks: readonly Task[], day: string, now: Date, own?: (x: Task) => Place | null): Digest {
  const today = day === dayKey(now);
  const byId = new Map(tasks.map((x) => [x.id, x]));
  const mine = tasks.filter((x) => ofDay(x, day, today));
  const at = (x: Task) => running(x) ? now.toISOString() : lastAt(x);
  const place = (x: Task): Place => {
    const p = own?.(x);
    if (p) return p;
    const label = topicOf(x, (id) => byId.get(id));
    return { key: label ? `t:${topicKey(label)}` : `x:${x.id}`, name: label ?? x.title, labelled: !!label };
  };
  const groups = new Map<string, Topic>();
  for (const x of [...mine].sort((a, b) => at(b).localeCompare(at(a)))) {
    const p = place(x);
    let g = groups.get(p.key);
    if (!g) groups.set(p.key, g = { ...p, tasks: [], waiting: [], prs: [], repos: [], running: false, at: at(x) });
    g.tasks.push(x);
    if (x.prUrl && !g.prs.includes(x.prUrl)) g.prs.push(x.prUrl);
    if (x.repo && !g.repos.includes(x.repo)) g.repos.push(x.repo);
    if (running(x)) g.running = true;
  }
  // Today, the tasks still to start join their topic (or make one); they are not part of its summary.
  if (today) {
    for (const x of tasks.filter((y) => waiting(y)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
      const p = place(x);
      let g = groups.get(p.key);
      if (!g) groups.set(p.key, g = { ...p, tasks: [], waiting: [], prs: [], repos: [], running: false, at: x.createdAt });
      g.waiting.push(x);
      if (x.repo && !g.repos.includes(x.repo)) g.repos.push(x.repo);
    }
  }
  const topics = [...groups.values()].sort((a, b) => Number(b.running) - Number(a.running) || Number(a.tasks.length === 0) - Number(b.tasks.length === 0) || b.at.localeCompare(a.at));
  // PRs each once, and a local-only repository's merges by commit.
  const merged = new Set(tasks.filter((x) => (x.prUrl ? x.prState === 'MERGED' : !!x.mergeCommit) && dayOfIso(x.mergedAt) === day).map((x) => x.prUrl ?? x.mergeCommit));
  return {
    day,
    topics,
    running: mine.filter((x) => running(x)).sort((a, b) => (b.startedAt ?? b.createdAt).localeCompare(a.startedAt ?? a.createdAt)),
    done: mine.filter((x) => DELIVERED.has(x.status) && dayOfIso(x.finishedAt) === day).length,
    merged: merged.size,
  };
}

/** The days the picker offers, newest first: today, then each earlier day with work, back DAYS_SHOWN days. */
export function digestDays(tasks: readonly Task[], now: Date): string[] {
  const today = dayKey(now);
  const oldest = dayStep(today, -DAYS_SHOWN);
  const days = new Set<string>([today]);
  for (const x of tasks) {
    for (const d of taskDays(x, now)) if (d >= oldest && d <= today) days.add(d);
  }
  return [...days].sort().reverse();
}

/**
 * The day with work after (`by` 1) or before (-1) `day` among `days` (newest first), or null at the ends. A day not in
 * the list (cut by its age, or its work cancelled since) steps to its nearest neighbour that way.
 */
export function stepDay(days: readonly string[], day: string, by: 1 | -1): string | null {
  return (by > 0 ? [...days].reverse().find((d) => d > day) : days.find((d) => d < day)) ?? null;
}

// The summaries.

/**
 * A topic's summary, and the signature of the tasks it was written from. `edits`: the Dispatcher corrected it
 * (T-0512, shared/summaryEdit.ts), the text before each edit, the latest last; such a summary is marked as edited.
 */
export interface TopicNote { sig: string; text: string; at: string; edits?: TextEdit[] }

/** Edits kept for undo, the latest last. */
export const EDITS_KEPT = 20;

/** The edits a value holds (state file), the well-formed ones only; undefined for none. */
export function cleanEdits(v: unknown): TextEdit[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v.filter((e): e is TextEdit => !!e && typeof e === 'object' && (e.was === null || typeof e.was === 'string') && typeof e.at === 'string')
    .map((e) => ({ was: e.was, at: e.at }))
    .slice(-EDITS_KEPT);
  return out.length ? out : undefined;
}
export type DayNotes = Record<string, TopicNote>;
export type Notes = Record<string, DayNotes>;

/** A short, stable hash (FNV-1a) of a string, so a signature stays small. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36);
}

/**
 * What a summary is written from: each task's id, state, PR state and result. A task in progress counts by its id
 * and state only, so its steps going on write nothing again.
 */
export function topicSig(t: Topic): string {
  const parts = [...t.tasks].sort((a, b) => a.id.localeCompare(b.id))
    .map((x) => running(x) ? `${x.id}|run` : `${x.id}|${x.status}|${x.prState ?? (x.mergeCommit ? 'MERGED' : '')}|${hash(x.summary ?? '')}`);
  return hash(`${t.name}\n${parts.join('\n')}`);
}

/** A topic worth a model pass: one of its tasks reported a result. */
export const worthNote = (t: Topic) => t.tasks.some((x) => !!x.summary?.trim());

/**
 * The topics whose summary is missing or was written from other tasks, or with a task whose change is not written
 * for its result yet; every one worth it with `force`.
 */
export function staleTopics(d: Digest, notes: DayNotes | undefined, force = false): Topic[] {
  return d.topics.filter((t) => worthNote(t) && (force || (!t.settled && (!noteFor(t, notes) || t.tasks.some((x) => !!x.summary?.trim() && needsChange(x))))));
}

/**
 * The summary a topic shows: its note when it was written from these tasks, else the one of an earlier day it had with
 * a loop's tasks among them (`was`), else null (the results stand in). An earlier day's loop keeps the note it has.
 */
export function noteFor(t: Topic, notes: DayNotes | undefined): TopicNote | null {
  const n = notes?.[t.key];
  return n && (t.settled || n.sig === topicSig(t)) ? n : t.was ? noteFor(t.was, notes) : null;
}

const prNum = (url: string | null | undefined) => /\/pull\/(\d+)/.exec(url ?? '')?.[1] ?? null;

/** A piece of a summary: words, a task's id (opens its Worker) or a PR's number (opens the PR). */
export type NotePart = { text: string } | { task: string; text: string } | { pr: string; text: string };

/** A summary cut into words and links: only the ids of the topic's own tasks and PRs become links. */
export function noteParts(text: string, t: Topic): NotePart[] {
  const ids = new Set([...t.tasks, ...(t.was?.tasks ?? [])].map((x) => x.id));
  const prs = new Map([...t.prs, ...(t.was?.prs ?? [])].map((u) => [prNum(u), u]));
  const out: NotePart[] = [];
  let last = 0;
  for (const m of text.matchAll(/\bT-\d{3,}\b|(?:\bPR ?)?#\d+\b/g)) {
    const tok = m[0];
    // The model writes "#45" or "PR #45": the link reads "PR #45" either way.
    const pr = tok.split('#')[1];
    const link: NotePart | null = pr ? (prs.has(pr) ? { pr: prs.get(pr)!, text: `PR #${pr}` } : null) : ids.has(tok) ? { task: tok, text: tok } : null;
    if (!link) continue;
    if (m.index! > last) out.push({ text: text.slice(last, m.index) });
    out.push(link);
    last = m.index! + tok.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** The model's instructions. */
export function noteSystem(lang: string): string {
  return [
    'You write the Today view of a developer tool: a short digest of the work its agents did, one topic at a time.',
    'For each topic, write one or two plain sentences (at most 300 characters) on what was achieved or is under way, from the tasks\' titles and results.',
    'Put a task\'s id (T-0123) or its PR number (#45) right after what it did. Use only the ids and numbers given.',
    'A task marked merged is merged: say so (with its commit when it has no PR), whatever its result says about a branch still to merge.',
    `No Markdown, lists, headings, quotes or praise. Write in ${lang}; keep ids, code names and product names as they are.`,
    `Also, for every task, its change: "area", the part of the product it changes in 1 to 3 words (a screen, panel or subsystem, e.g. "Today view", "Merge queue"); reuse the exact name from "areas" of its repository when one fits, and keep a task's given "area". "what", what it changes as a noun phrase of at most 8 words, with no period (e.g. "Card grid with per-task rows"). Write both in ${lang}.`,
  ].join('\n');
}

/** A merged task's result without what it said about its branch waiting to be merged (a local-only repository's). */
function resultOf(x: Task): string {
  let s = x.summary ?? '';
  if (x.mergeCommit && x.branch) s = s.split(/(?<=[.!?。])\s+/).filter((part) => !part.includes(x.branch!)).join(' ');
  return s.replace(/\s+/g, ' ').trim().slice(0, RESULT_MAX);
}

/** The prompt for the topics to write: their tasks, with each result cut short, and each repository's areas in use. */
export function notePrompt(topics: readonly Topic[], areas: Record<string, string[]> = {}): string {
  const data = topics.map((t) => ({
    key: t.key,
    topic: t.name,
    tasks: [...t.tasks].reverse().map((x) => ({
      id: x.id,
      title: x.title,
      ...(x.repo ? { repo: x.repo } : {}),
      state: running(x) ? 'in progress' : x.status === 'failed' ? 'failed' : 'done',
      ...(prNum(x.prUrl) ? { pr: `#${prNum(x.prUrl)}`, merged: x.prState === 'MERGED' } : x.mergeCommit ? { merged: true, commit: x.mergeCommit.slice(0, 7) } : {}),
      ...(cleanArea(x.area) ? { area: cleanArea(x.area) } : {}),
      ...(x.scope?.target ? { target: x.scope.target.slice(0, 160) } : {}),
      ...(mainFiles(x.changedFiles).files.length ? { files: mainFiles(x.changedFiles).files } : {}),
      ...(resultOf(x) ? { result: resultOf(x) } : {}),
    })),
  }));
  const used = Object.fromEntries(Object.entries(areas).filter(([, v]) => v.length));
  return `Write the summary of each topic and the change of each of its tasks. Answer with the same keys and ids.\n\n${JSON.stringify(data)}${Object.keys(used).length ? `\n\nareas: ${JSON.stringify(used)}` : ''}`;
}

/** The answer's shape. */
export const NOTE_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['topics'],
  properties: {
    topics: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['key', 'text', 'tasks'],
        properties: {
          key: { type: 'string' }, text: { type: 'string' },
          tasks: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'area', 'what'], properties: { id: { type: 'string' }, area: { type: 'string' }, what: { type: 'string' } } } },
        },
      },
    },
  },
} as const;

/** A summary as kept: one line, no Markdown marks, cut at a sentence end before NOTE_MAX; null for nothing. */
export function cleanNote(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  // Markdown bold and code marks go; single _ and * stay, so code names (max_turns, __init__) keep their spelling.
  let s = v.replace(/`+|\*\*/g, '').replace(/\s+/g, ' ').trim();
  if (s.length > NOTE_MAX) {
    const cut = s.slice(0, NOTE_MAX);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('。'));
    s = end > NOTE_MAX / 2 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`;
  }
  return s || null;
}

/**
 * The topics as they are now, to ask the model about: their tasks change while it writes, and its answer is signed with
 * what it was asked (T-0608), so a topic that changed since is stale again.
 */
export const askedTopics = (topics: readonly Topic[]): Topic[] => topics.map((t) => ({ ...t, tasks: t.tasks.map((x) => ({ ...x })) }));

/**
 * The model's answer put into a day's notes: only the topics asked for, each with the signature it was written from.
 * A summary the Dispatcher edited stays while its tasks do, and so does one edited since the notes `before` the pass,
 * unless `force` (the user asked to summarize again).
 */
export function applyNotes(day: DayNotes | undefined, asked: readonly Topic[], answer: unknown, at: string, force = false, before: DayNotes | undefined = day): DayNotes {
  const out: DayNotes = { ...(day ?? {}) };
  const list = (answer as { topics?: unknown } | null)?.topics;
  if (!Array.isArray(list)) return out;
  for (const t of asked) {
    const hit = list.find((x) => (x as { key?: unknown })?.key === t.key) as { text?: unknown } | undefined;
    const text = cleanNote(hit?.text);
    const cur = out[t.key];
    if (!force && cur?.edits && (cur.sig === topicSig(t) || cur.at !== before?.[t.key]?.at)) continue;
    if (text) out[t.key] = { sig: topicSig(t), text, at };
  }
  return out;
}

/** Notes as saved, read tolerantly: a day or entry of another shape is dropped, and days older than NOTES_KEPT_DAYS go. */
export function cleanNotes(v: unknown, now: Date): Notes {
  const out: Notes = {};
  if (!v || typeof v !== 'object') return out;
  const oldest = dayStep(dayKey(now), -NOTES_KEPT_DAYS);
  for (const [day, notes] of Object.entries(v as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < oldest || !notes || typeof notes !== 'object') continue;
    const keep: DayNotes = {};
    for (const [k, n] of Object.entries(notes as Record<string, unknown>)) {
      const o = n as Partial<TopicNote> | null;
      if (o && typeof o.sig === 'string' && typeof o.text === 'string' && typeof o.at === 'string') {
        const edits = cleanEdits(o.edits);
        keep[k] = edits ? { sig: o.sig, text: o.text, at: o.at, edits } : { sig: o.sig, text: o.text, at: o.at };
      }
    }
    if (Object.keys(keep).length) out[day] = keep;
  }
  return out;
}

// Each task's change (T-0514).

/** An area tag's and a "what" phrase's longest lengths. */
export const AREA_MAX = 24;
export const WHAT_MAX = 80;

/** What a task's change is written from: its title and result, so a new result writes it again. */
export const changeSig = (x: Pick<Task, 'title' | 'summary'>) => hash(`${x.title}\n${x.summary ?? ''}`);

/** The change is missing or was written from another result. */
export const needsChange = (x: Task) => !x.change || x.change.sig !== changeSig(x);

/** One line, no quotes or end period, at most `max` characters; null for nothing. */
function phrase(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[`*"“”]+/g, '').replace(/\s+/g, ' ').trim().replace(/[.。]+$/, '');
  if (!s) return null;
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}
export const cleanArea = (v: unknown) => phrase(v, AREA_MAX);
export const cleanWhat = (v: unknown) => phrase(v, WHAT_MAX);

/** A task's area tag: the Dispatcher's, else the one the summary pass wrote; null when it has none. */
export const areaOf = (x: Task) => cleanArea(x.area) ?? x.change?.area ?? null;
/** A phrase that names a task by its id is the pass's working label, not words for a row. */
const NAMES_TASK = /\bT-\d{4,}\b/;
/** What a task changes: the phrase the pass wrote, else (none, or one naming a task id) its title. */
export const whatOf = (x: Task) => (x.change?.what && !NAMES_TASK.test(x.change.what) ? x.change.what : x.title);
/** The only row of a card that would say the card's name again (a topic named by its one task): the name stands in the head alone. */
export const saysCard = (x: Task, card: string, rows: number) => rows === 1 && whatOf(x).trim().toLowerCase() === card.trim().toLowerCase();
/** A row's area tag, unless it only repeats the card's name. */
export const areaTag = (x: Task, card: string) => {
  const a = areaOf(x);
  return a && a.toLowerCase() !== card.trim().toLowerCase() ? a : null;
};

/** The changes in a model answer for the tasks of the topics asked, each with the result it was written from. */
export function changesOf(asked: readonly Topic[], answer: unknown): Map<string, TaskChange> {
  const out = new Map<string, TaskChange>();
  const list = (answer as { topics?: unknown } | null)?.topics;
  if (!Array.isArray(list)) return out;
  const byId = new Map(asked.flatMap((t) => t.tasks.map((x) => [x.id, x] as const)));
  for (const topic of list) {
    const tasks = (topic as { tasks?: unknown } | null)?.tasks;
    if (!Array.isArray(tasks)) continue;
    for (const c of tasks as { id?: unknown; area?: unknown; what?: unknown }[]) {
      const x = typeof c?.id === 'string' ? byId.get(c.id) : undefined;
      const area = cleanArea(c?.area);
      const what = cleanWhat(c?.what);
      if (x && area && what) out.set(x.id, { area, what, sig: changeSig(x) });
    }
  }
  return out;
}

/** How far back a repository's area names are offered to the pass, and how many. */
const AREAS_DAYS = 30;
const AREAS_MAX = 30;

/** The area names each repository's tasks used lately, most used first, so a tag keeps its name from day to day. */
export function recentAreas(tasks: readonly Task[], repos: readonly string[], now: Date): Record<string, string[]> {
  const oldest = now.getTime() - AREAS_DAYS * 86_400_000;
  const out: Record<string, string[]> = {};
  for (const repo of repos) {
    const n = new Map<string, number>();
    for (const x of tasks) {
      if (x.repo !== repo || Date.parse(x.updatedAt) < oldest) continue;
      const a = areaOf(x);
      if (a) n.set(a, (n.get(a) ?? 0) + 1);
    }
    out[repo] = [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, AREAS_MAX).map(([a]) => a);
  }
  return out;
}

/** Files that say little about where a change is: tests, docs, translations, pictures, lockfiles. */
const MINOR = /(^|\/)(test|tests|__tests__|e2e|docs?|i18n|locales?)\/|\.(test|spec|e2e)\.[cm]?[jt]sx?$|\.(md|png|jpe?g|gif|svg|snap)$|(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/i;

/** A task's main files: up to `n` of its changed files that are not tests, docs or translations (the last two path parts), and how many more. */
export function mainFiles(files: readonly string[] | null | undefined, n = 3): { files: string[]; more: number } {
  const main = (files ?? []).map((f) => f.replace(/\\/g, '/')).filter((f) => !MINOR.test(f));
  return { files: main.slice(0, n).map((f) => f.split('/').slice(-2).join('/')), more: Math.max(0, main.length - n) };
}

/** What a row shows a task as. */
export type RowState = 'merged' | 'review' | 'running' | 'ask' | 'paused' | 'queued' | 'doc' | 'done' | 'failed';

/**
 * By the task's phase (shared/taskPhase.ts): one waiting for the user's decision is not drawn as running. `asking`: a
 * card of the task waits (rowCards), which holds a task in review up too.
 */
export function rowState(x: Task, asking = false): RowState {
  const p = taskPhase(x, asking);
  if (p === 'queued') return 'queued';
  if (p === 'ask' || p === 'paused') return p;
  if (p === 'run' || p === 'asked') return 'running';
  if (x.status === 'failed') return 'failed';
  if (p === 'merged' || p === 'review') return p;
  if (x.kind !== 'code') return 'doc';
  return 'done';
}

/** The counts a tile and a card's head show, in this order (T-0649). */
export const COUNTED = ['merged', 'review', 'running', 'ask', 'failed', 'paused', 'queued', 'doc'] as const;
export type Counts = Record<(typeof COUNTED)[number], number>;

export function countRows(list: readonly Task[], asking: (x: Task) => boolean = () => false): Counts {
  const c: Counts = { merged: 0, review: 0, running: 0, ask: 0, failed: 0, paused: 0, queued: 0, doc: 0 };
  for (const x of list) {
    const s = rowState(x, asking(x));
    if (s in c) c[s as keyof Counts]++;
  }
  return c;
}

/** A topic's rows: its work newest first, then what waits to start. */
export const rowsOf = (t: Topic) => [...t.tasks, ...t.waiting];

/** The repositories of a day's rows, in the order they first show. */
export const dayRepos = (d: Digest) => [...new Set(d.topics.flatMap((t) => rowsOf(t).map((x) => x.repo).filter((r): r is string => !!r)))];

/**
 * A card: a topic, or an area of one repository (`area` null: tasks with no area yet). `running`: one of its tasks is
 * in progress; that task is a row of the Running list only, not of the card.
 */
export interface Group { key: string; name: string; topic: Topic | null; area: string | null; repo: string | null; rows: Task[]; running: boolean }

/**
 * The cards: by topic (each topic's rows) or by area (each repository's area, in topic order), only `repo`'s rows when
 * given. A task in progress is left out (the Running list shows it), and a card left with no rows is not drawn.
 */
export function dayGroups(d: Digest, by: 'topic' | 'area', repo: string | null): Group[] {
  const keep = (x: Task) => !repo || x.repo === repo;
  const live = running;
  if (by === 'topic') {
    return d.topics.map((t) => {
      const all = rowsOf(t).filter(keep);
      return { key: t.key, name: t.name, topic: t, area: null, repo: null, rows: all.filter((x) => !live(x)), running: all.some(live) };
    }).filter((g) => g.rows.length);
  }
  const groups = new Map<string, Group>();
  for (const x of d.topics.flatMap(rowsOf).filter(keep)) {
    const area = areaOf(x);
    const key = `a:${x.repo ?? ''}|${area?.toLowerCase() ?? ''}`;
    let g = groups.get(key);
    if (!g) groups.set(key, g = { key, name: area ?? '', topic: null, area, repo: x.repo, rows: [], running: false });
    if (live(x)) g.running = true;
    else g.rows.push(x);
  }
  for (const [k, g] of groups) if (!g.rows.length) groups.delete(k);
  // Tasks with no area yet come last.
  return [...groups.values()].sort((a, b) => Number(!a.area) - Number(!b.area));
}

// A row's decisions (T-0581, option B of T-0577): the cards that wait for the user on a task's row, and the answer
// the row keeps once they are answered.

/** A card is on the row of its task; a Dispatcher's card that picks from a mock-up (T-0520) is on the mock-up task's row. */
const onRow = (d: Decision, id: string) => (d.taskId ? d.taskId === id : d.mockupTask === id);

/** The cards waiting for the user on a task's row, in the inbox's order. */
export const rowCards = (x: Pick<Task, 'id'>, decisions: readonly Decision[]): Decision[] =>
  decisions.filter((d) => d.status === 'pending' && onRow(d, x.id));

/** The tasks whose row has a card waiting. */
export const askingTasks = (decisions: readonly Decision[]): Set<string> =>
  new Set(decisions.flatMap((d) => (d.status !== 'pending' ? [] : d.taskId ? [d.taskId] : d.mockupTask ? [d.mockupTask] : [])));

/** The rows that stay unfolded: those whose task still has a card. One answered or withdrawn (here, in the inbox, on the phone) folds. */
export const keepUnfolded = (open: ReadonlySet<string>, asking: ReadonlySet<string>): Set<string> =>
  new Set([...open].filter((id) => asking.has(id)));

/** An answer chip holds this many characters; the whole answer is its tooltip. */
export const ANSWER_MAX = 32;

/** What an answer chip says: a button's name (`key`, an i18n key) or the answer's own words (`text`); `full` is the whole answer. */
export interface RowAnswer { id: string; key: string | null; text: string; full: string }

const ANSWER_KEYS: Partial<Record<Decision['source'], Record<string, string>>> = {
  permission: { [ALLOW]: 'allowOnce', [ALLOW_TASK]: 'allowTask', [DENY]: 'deny' },
  plan: { [ALLOW]: 'plan.approve', [DENY]: 'deny' },
  bot: { [ALLOW]: 'bot.approve', [DENY]: 'bot.reject' },
};

/**
 * The answer a row shows as a chip: the last answered card of the row, while none waits and the answer was given on
 * the day shown. A card with several questions shows each answer. A task that has ended shows its result instead,
 * but for a mock-up's pick, which is answered after the mock-up is done.
 */
export function rowAnswer(x: Task, decisions: readonly Decision[], day: string): RowAnswer | null {
  const mine = decisions.filter((d) => onRow(d, x.id));
  if (!mine.length || mine.some((d) => d.status === 'pending')) return null;
  const p = taskPhase(x);
  const ended = p === 'merged' || p === 'done' || p === 'failed' || p === 'stopped';
  const last = mine.filter((d) => d.status === 'answered' && d.answer !== null && d.answeredAt).sort((a, b) => a.answeredAt!.localeCompare(b.answeredAt!)).pop();
  if (!last || dayOfIso(last.answeredAt) !== day || (ended && last.taskId === x.id)) return null;
  const key = ANSWER_KEYS[last.source]?.[last.answer!] ?? null;
  const picked = last.parts?.length && last.parts.every(answered) ? last.parts.map(partSaid).join(' · ') : withWords(last.answer!, last.say);
  const note = partsNote(last.parts, last.answer!);
  const full = (note ? `${picked} · ${note}` : picked).replace(/\s+/g, ' ').trim();
  if (!key && !full) return null;
  return { id: last.id, key, text: full.length > ANSWER_MAX ? `${full.slice(0, ANSWER_MAX - 1).trimEnd()}…` : full, full };
}
