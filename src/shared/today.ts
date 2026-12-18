// The Today view (T-0444, option B of T-0443): a day's work as a digest, one section a topic, each with a short summary
// and links to its tasks and PRs. Topics come from the label the Dispatcher gives a task (`topic`); the summary of a
// topic is written by a quick model pass and kept with the signature of what it was written from, so only a topic
// whose tasks changed is written again. Until one exists, the tasks' own results stand in for it.
import type { Task } from './types';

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
/** Tasks in progress, which the day's Running block lists. */
const RUNNING = new Set<Task['status']>(['running', 'waiting']);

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
  if (today && RUNNING.has(x.status)) return true;
  if (x.status === 'cancelled' || x.stopped) return false;
  if (dayOfIso(x.mergedAt) === day) return true;
  if (x.status === 'done' || x.status === 'pr_open') return dayOfIso(x.finishedAt) === day;
  if (x.status === 'failed') return dayOfIso(failedAt(x)) === day;
  return false;
}

/** A failed task's day: its end, or its last change when it has none. */
const failedAt = (x: Task) => x.finishedAt ?? x.updatedAt;

export interface Topic {
  key: string;
  /** The label as the newest of its tasks spells it; a task with none is a topic of its own, named by its title. */
  name: string;
  /** From the Dispatcher's label (or a task it follows); false: the task's own title stands in. */
  labelled: boolean;
  /** Newest first. */
  tasks: Task[];
  /** The PRs of its tasks, newest first, each once. */
  prs: string[];
  /** The repositories its tasks are in, each once. */
  repos: string[];
  running: boolean;
  /** Its newest moment, for the order of the sections. */
  at: string;
}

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

/** A day's work by topic: the topic in progress or touched last comes first. */
export function dayDigest(tasks: readonly Task[], day: string, now: Date): Digest {
  const today = day === dayKey(now);
  const byId = new Map(tasks.map((x) => [x.id, x]));
  const mine = tasks.filter((x) => ofDay(x, day, today));
  const at = (x: Task) => RUNNING.has(x.status) ? now.toISOString() : lastAt(x);
  const groups = new Map<string, Topic>();
  for (const x of [...mine].sort((a, b) => at(b).localeCompare(at(a)))) {
    const label = topicOf(x, (id) => byId.get(id));
    const name = label ?? x.title;
    const key = label ? `t:${topicKey(label)}` : `x:${x.id}`;
    let g = groups.get(key);
    if (!g) groups.set(key, g = { key, name, labelled: !!label, tasks: [], prs: [], repos: [], running: false, at: at(x) });
    g.tasks.push(x);
    if (x.prUrl && !g.prs.includes(x.prUrl)) g.prs.push(x.prUrl);
    if (x.repo && !g.repos.includes(x.repo)) g.repos.push(x.repo);
    if (RUNNING.has(x.status)) g.running = true;
  }
  const topics = [...groups.values()].sort((a, b) => Number(b.running) - Number(a.running) || b.at.localeCompare(a.at));
  const merged = new Set(tasks.filter((x) => x.prUrl && x.prState === 'MERGED' && dayOfIso(x.mergedAt) === day).map((x) => x.prUrl));
  return {
    day,
    topics,
    running: mine.filter((x) => RUNNING.has(x.status)).sort((a, b) => (b.startedAt ?? b.createdAt).localeCompare(a.startedAt ?? a.createdAt)),
    done: mine.filter((x) => (x.status === 'done' || x.status === 'pr_open') && dayOfIso(x.finishedAt) === day).length,
    merged: merged.size,
  };
}

/** The days the picker offers, newest first: today, then each earlier day with work, back DAYS_SHOWN days. */
export function digestDays(tasks: readonly Task[], now: Date): string[] {
  const today = dayKey(now);
  const oldest = dayStep(today, -DAYS_SHOWN);
  const days = new Set<string>([today]);
  for (const x of tasks) {
    for (const d of [dayOfIso(x.status === 'failed' ? failedAt(x) : x.finishedAt), dayOfIso(x.mergedAt)]) if (d && d >= oldest && d <= today && ofDay(x, d, d === today)) days.add(d);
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

/** A topic's summary, and the signature of the tasks it was written from. */
export interface TopicNote { sig: string; text: string; at: string }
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
    .map((x) => RUNNING.has(x.status) ? `${x.id}|run` : `${x.id}|${x.status}|${x.prState ?? ''}|${hash(x.summary ?? '')}`);
  return hash(`${t.name}\n${parts.join('\n')}`);
}

/** A topic worth a model pass: one of its tasks reported a result. */
export const worthNote = (t: Topic) => t.tasks.some((x) => !!x.summary?.trim());

/** The topics whose summary is missing or was written from other tasks; every one worth it with `force`. */
export function staleTopics(d: Digest, notes: DayNotes | undefined, force = false): Topic[] {
  return d.topics.filter((t) => worthNote(t) && (force || notes?.[t.key]?.sig !== topicSig(t)));
}

/** The summary a topic shows: its note when it was written from these tasks, else null (the results stand in). */
export function noteFor(t: Topic, notes: DayNotes | undefined): TopicNote | null {
  const n = notes?.[t.key];
  return n && n.sig === topicSig(t) ? n : null;
}

/** The first sentence of a result, as a line of the stand-in summary. */
function firstSentence(s: string): string {
  const one = s.replace(/\s+/g, ' ').trim();
  const m = /^(.{12,}?[.!?。])(\s|$)/.exec(one);
  const cut = (m ? m[1] : one).slice(0, 200);
  return /[.!?。]$/.test(cut) ? cut : `${cut}.`;
}

/**
 * The stand-in for a topic with no summary yet: each task's first result sentence (its title while it has none),
 * followed by its id and PR, which the view turns into links.
 */
export function fallbackNote(t: Topic): string {
  return [...t.tasks].reverse().map((x) => {
    const line = x.summary?.trim() ? firstSentence(x.summary) : firstSentence(x.title);
    const pr = prNum(x.prUrl);
    return `${line} ${x.id}${pr ? ` #${pr}` : ''}`;
  }).join(' ');
}

const prNum = (url: string | null | undefined) => /\/pull\/(\d+)/.exec(url ?? '')?.[1] ?? null;

/** A piece of a summary: words, a task's id (opens its Worker) or a PR's number (opens the PR). */
export type NotePart = { text: string } | { task: string; text: string } | { pr: string; text: string };

/** A summary cut into words and links: only the ids of the topic's own tasks and PRs become links. */
export function noteParts(text: string, t: Topic): NotePart[] {
  const ids = new Set(t.tasks.map((x) => x.id));
  const prs = new Map(t.prs.map((u) => [prNum(u), u]));
  const out: NotePart[] = [];
  let last = 0;
  for (const m of text.matchAll(/\bT-\d{3,}\b|#\d+\b/g)) {
    const tok = m[0];
    const link: NotePart | null = tok.startsWith('#') ? (prs.has(tok.slice(1)) ? { pr: prs.get(tok.slice(1))!, text: tok } : null) : ids.has(tok) ? { task: tok, text: tok } : null;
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
    `No Markdown, lists, headings, quotes or praise. Write in ${lang}; keep ids, code names and product names as they are.`,
  ].join('\n');
}

/** The prompt for the topics to write: their tasks, with each result cut short. */
export function notePrompt(topics: readonly Topic[]): string {
  const data = topics.map((t) => ({
    key: t.key,
    topic: t.name,
    tasks: [...t.tasks].reverse().map((x) => ({
      id: x.id,
      title: x.title,
      state: RUNNING.has(x.status) ? 'in progress' : x.status === 'failed' ? 'failed' : 'done',
      ...(prNum(x.prUrl) ? { pr: `#${prNum(x.prUrl)}`, merged: x.prState === 'MERGED' } : {}),
      ...(x.summary?.trim() ? { result: x.summary.replace(/\s+/g, ' ').trim().slice(0, RESULT_MAX) } : {}),
    })),
  }));
  return `Write the summary of each topic. Answer with the same keys.\n\n${JSON.stringify(data)}`;
}

/** The answer's shape. */
export const NOTE_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['topics'],
  properties: { topics: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['key', 'text'], properties: { key: { type: 'string' }, text: { type: 'string' } } } } },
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

/** The model's answer put into a day's notes: only the topics asked for, each with the signature it was written from. */
export function applyNotes(day: DayNotes | undefined, asked: readonly Topic[], answer: unknown, at: string): DayNotes {
  const out: DayNotes = { ...(day ?? {}) };
  const list = (answer as { topics?: unknown } | null)?.topics;
  if (!Array.isArray(list)) return out;
  for (const t of asked) {
    const hit = list.find((x) => (x as { key?: unknown })?.key === t.key) as { text?: unknown } | undefined;
    const text = cleanNote(hit?.text);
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
      if (o && typeof o.sig === 'string' && typeof o.text === 'string' && typeof o.at === 'string') keep[k] = { sig: o.sig, text: o.text, at: o.at };
    }
    if (Object.keys(keep).length) out[day] = keep;
  }
  return out;
}
