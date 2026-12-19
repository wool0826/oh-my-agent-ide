// What a short or pointing request is most likely about (T-0423). "margin, padding 엉망" meant the resource chip just
// shipped, not every screen; "worker 사이드바에 안 보여" meant running Workers missing, not a new section. The Dispatcher
// hears the likely targets under such a message, pins one on create_task's scope, and the chat shows it in one line.

import { VIEWS } from './history';
import { splitMentions } from './mentions';
import { parseReply } from './reply';
import type { Task } from './types';

/** The screen the window showed when the message was sent. */
export interface OpenScreen { view: string; worker?: string | null; repo?: string | null }

/** create_task's scope: what the task is about, what it changes and what it leaves as it is. */
export interface TaskScope { target: string; change: string; keep: string }

export type ScopeTask = Pick<Task, 'id' | 'title' | 'status' | 'workerId' | 'repo' | 'finishedAt' | 'updatedAt'>;

/** At most this many characters make a request short, whatever it points at. */
export const SHORT_CHARS = 60;
/** A longer request that points ("this", "after") still needs it up to this length; past it, it says enough. */
export const POINTING_CHARS = 200;
/** Tasks finished or touched longer ago than this are not a likely target. */
export const RECENT_MS = 24 * 3600_000;
const MAX_TASKS = 3;

const IMAGE = /\.(png|jpe?g|gif|webp|bmp)$/i;
// Words that point at something instead of naming it, in English and Korean.
const POINTING = /\b(this|these|after|again|same|the new( one)?|just now)\b|이거|이것|이건|이게|저거|저것|그거|그것|그게|여기|거기|저기|방금|아까|새로|새 거|이후|후에|위에|아래에/i;


/** A screen sent from the window: a known view and short ids only. */
export function cleanScreen(raw: unknown): OpenScreen | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.view !== 'string' || !(VIEWS as readonly string[]).includes(r.view)) return null;
  const id = (v: unknown) => (typeof v === 'string' && v.length <= 100 ? v : null);
  return { view: r.view, worker: id(r.worker), repo: id(r.repo) };
}

/** The user's own words: without the quote a reply answers, the "[Mentioned]" block and the attached files. */
function words(text: string): string {
  const body = splitMentions(parseReply(text)?.body ?? text).text;
  const i = body.indexOf('\n\n[Attached files]\n');
  return (i < 0 ? body : body.slice(0, i)).trim();
}

/**
 * Whether a message needs its target pinned: it comes with a picture, is short, or points ("this", "after", "the new
 * one"). A message that mentions what it is about ("[Mentioned]") names its target already.
 */
export function needsScope(text: string, files: readonly string[]): boolean {
  if (splitMentions(text).mentions.length) return false;
  if (files.some((f) => IMAGE.test(f))) return true;
  const w = words(text);
  if (!w) return false;
  const n = [...w].length;
  return n <= SHORT_CHARS || (n <= POINTING_CHARS && POINTING.test(w));
}

const open = (s: Task['status']) => s === 'running' || s === 'waiting' || s === 'paused' || s === 'queued' || s === 'blocked';
const finished = (s: Task['status']) => s === 'done' || s === 'pr_open';
// A task that just failed is a likely target of "again" or "still broken", but it is no result.
const recentKind = (s: Task['status']) => open(s) || finished(s) || s === 'failed';

function taskLabel(x: ScopeTask): string {
  const who = [x.workerId, x.repo].filter(Boolean).join(', ');
  return `${x.id} "${x.title}" (${x.status}${who ? `, ${who}` : ''})`;
}

function screenLabel(s: OpenScreen): string {
  if (s.view === 'worker' && s.worker) return `the ${s.worker} conversation`;
  if (s.view === 'repo' && s.repo) return `the repository view of ${s.repo}`;
  return `the ${s.view} view`;
}

/**
 * The likely targets, most likely first: the task the message replies to, attached pictures, the last result, other
 * recent tasks, the open screen.
 */
export function scopeCandidates(a: { files: readonly string[]; tasks: readonly ScopeTask[]; screen: OpenScreen | null; now: number; reply?: ScopeTask | null }): string[] {
  const out: string[] = [];
  if (a.reply) out.push(`replied to: ${taskLabel(a.reply)}`);
  for (const f of a.files) if (IMAGE.test(f)) out.push(`attached picture: ${f}`);
  const at = (x: ScopeTask) => Date.parse(x.finishedAt ?? x.updatedAt) || 0;
  const recent = a.tasks.filter((x) => x !== a.reply && x.id !== a.reply?.id && recentKind(x.status) && a.now - at(x) <= RECENT_MS).sort((x, y) => at(y) - at(x));
  const last = recent.find((x) => finished(x.status) && x.finishedAt);
  if (last) out.push(`last result: ${taskLabel(last)}`);
  for (const x of recent.filter((x) => x !== last).slice(0, MAX_TASKS)) out.push(`recent task: ${taskLabel(x)}`);
  if (a.screen) out.push(`open screen: ${screenLabel(a.screen)}`);
  return out;
}

/** The note the Dispatcher hears under the message; empty when the message needs none or nothing is likely. */
export function scopeNote(a: { text: string; files: readonly string[]; tasks: readonly ScopeTask[]; screen: OpenScreen | null; now: number; reply?: ScopeTask | null }): string {
  if (!needsScope(a.text, a.files)) return '';
  const list = scopeCandidates(a);
  return list.length ? `[Request target] Likely targets, most likely first:\n${list.map((x) => `- ${x}`).join('\n')}` : '';
}

/** A scope given on create_task, trimmed; null when its target is empty. */
export function cleanScope(s: Partial<TaskScope> | null | undefined): TaskScope | null {
  const one = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
  const target = one(s?.target);
  return target ? { target, change: one(s?.change), keep: one(s?.keep) } : null;
}

/** The chat's line for a scope, with the labels in the app's language: "Target X · Change Y · Keep Z". */
export function scopeLine(s: TaskScope, label: { target: string; change: string; keep: string }): string {
  return [`${label.target} ${s.target}`, s.change && `${label.change} ${s.change}`, s.keep && `${label.keep} ${s.keep}`].filter(Boolean).join(' · ');
}

/** The scope at the top of the Worker's task prompt. */
export function scopePrompt(s: TaskScope): string {
  return `Scope: ${s.target}.${s.change ? ` Change: ${s.change}.` : ''}${s.keep ? ` Leave as it is: ${s.keep}.` : ''} Add or remove screen elements only where the request asks for it.`;
}
