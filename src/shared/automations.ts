// Automations: work the Dispatcher is handed without the user typing it, on a schedule (every day, on weekdays, once a
// week, every N hours) or on an event (work merged, a PR opened, CI failing, a review asked of the user, an issue
// labelled, a PR comment, a PR in conflict, a security alert), at most a set number of times a day (T-0180, spec 9A).

import { branchPrOwned, type ListedPr } from './prOwner';
import { FINISHED } from './taskStatus';
import type { Automation, AutoTrigger, AutoEventKind, Repo, Task } from './types';

/** "9", "9:5", "09:30" as "HH:MM"; null when it is not a time of day. */
export function parseTime(text: string): string | null {
  const m = /^\s*(\d{1,2})(?:\s*[:.]\s*(\d{1,2}))?\s*$/.exec(text);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2] ?? 0);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** The trigger menu, in its order: the schedules, then the events. "weekdays" is a daily trigger on weekdays. */
export const SCHEDULE_CHOICES = ['daily', 'weekdays', 'weekly', 'every'] as const;
export const EVENT_CHOICES = ['merged', 'ciFailed', 'prOpened', 'reviewRequested', 'issueLabel', 'prComment', 'mergeConflict', 'securityAlert'] as const;
export type TriggerChoice = typeof SCHEDULE_CHOICES[number] | AutoEventKind;

export function isEventKind(kind: string): kind is AutoEventKind {
  return (EVENT_CHOICES as readonly string[]).includes(kind);
}

/** The menu entry a trigger shows as. */
export function choiceOf(t: AutoTrigger): TriggerChoice {
  return t.kind === 'daily' && t.weekdays ? 'weekdays' : t.kind;
}

/** Events that take a branch (the base of a PR, the branch CI ran on); an issue takes a label instead. */
export const takesBranch = (kind: string) => kind === 'merged' || kind === 'ciFailed' || kind === 'prOpened' || kind === 'mergeConflict';

/** The limits a day the form offers, and the default for a new automation. */
export const PER_DAY_MAX = 24;
export const PER_DAY_DEFAULT = 3;

/** A limit a day from a form or a tool: 1–24, else none (null). */
export function clampPerDay(v: unknown): number | null {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 1 ? Math.min(PER_DAY_MAX, n) : null;
}

export type TriggerError = 'badTime' | 'badHours' | 'badLabel' | 'badDay' | 'badKind';

/**
 * A trigger from the window or the Dispatcher, cleaned up: a time as "HH:MM", hours 1–24, a weekday 0 (Sunday)–6, a
 * label that is not empty, a repository and a branch trimmed (empty: any). An error says which field is wrong.
 */
export function normalizeTrigger(input: AutoTrigger): AutoTrigger | { error: TriggerError } {
  const k = input.kind;
  if (k === 'daily' || k === 'weekly') {
    const time = parseTime(input.time ?? '');
    if (!time) return { error: 'badTime' };
    if (k === 'daily') return { kind: 'daily', time, weekdays: !!input.weekdays };
    const day = Number(input.day);
    if (!Number.isInteger(day) || day < 0 || day > 6) return { error: 'badDay' };
    return { kind: 'weekly', time, day };
  }
  if (k === 'every') {
    const hours = Number(input.hours);
    if (!Number.isInteger(hours) || hours < 1 || hours > 24) return { error: 'badHours' };
    return { kind: 'every', hours };
  }
  if (!isEventKind(k)) return { error: 'badKind' };
  const repo = input.repo?.trim() || undefined;
  if (k === 'issueLabel') {
    const label = input.label?.trim();
    if (!label) return { error: 'badLabel' };
    return { kind: k, repo, label };
  }
  if (k === 'reviewRequested' || k === 'prComment' || k === 'securityAlert') return { kind: k, repo };
  if (k === 'merged' && !repo && !input.branch?.trim()) return { kind: 'merged' };
  return { kind: k, repo, branch: input.branch?.trim() || undefined };
}

/** Two triggers that run at the same times and on the same events. */
export function sameTrigger(a: AutoTrigger, b: AutoTrigger): boolean {
  return JSON.stringify(normalizeTrigger(a)) === JSON.stringify(normalizeTrigger(b));
}

/**
 * When a scheduled automation runs next after `after`, in local time. Daily: today at its time if that is still
 * ahead, else the next day, skipping Saturday and Sunday on weekdays only. Weekly: the next of its weekday at its
 * time. Every N hours: N hours after `after`. Null for an event trigger.
 */
export function nextRun(trigger: AutoTrigger, after: Date): Date | null {
  if (trigger.kind === 'every') return new Date(after.getTime() + Math.max(1, trigger.hours) * 3_600_000);
  if (trigger.kind !== 'daily' && trigger.kind !== 'weekly') return null;
  const [h, m] = (parseTime(trigger.time) ?? '09:00').split(':').map(Number);
  const at = new Date(after.getFullYear(), after.getMonth(), after.getDate(), h, m, 0, 0);
  if (at.getTime() <= after.getTime()) at.setDate(at.getDate() + 1);
  if (trigger.kind === 'weekly') while (at.getDay() !== trigger.day) at.setDate(at.getDate() + 1);
  else while (trigger.weekdays && (at.getDay() === 0 || at.getDay() === 6)) at.setDate(at.getDate() + 1);
  return at;
}

/** Is a scheduled automation due: switched on, and its time has come. */
export function isDue(a: Pick<Automation, 'enabled' | 'trigger' | 'nextRunAt'>, now: Date): boolean {
  return a.enabled && !isEventKind(a.trigger.kind) && !!a.nextRunAt && Date.parse(a.nextRunAt) <= now.getTime();
}

/** The local day of `d` as "YYYY-MM-DD", the period of the limit a day. */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** How many times it ran today. */
export function runsToday(a: Pick<Automation, 'runs'>, now: Date): number {
  return a.runs?.day === dayKey(now) ? a.runs.n : 0;
}

/** It ran as many times today as its limit allows: what sets it off now is skipped until tomorrow. */
export function atLimit(a: Pick<Automation, 'runs' | 'maxPerDay'>, now: Date): boolean {
  return !!a.maxPerDay && runsToday(a, now) >= a.maxPerDay;
}

/** The count after one more run at `now`. */
export function countRun(a: Pick<Automation, 'runs'>, now: Date): { day: string; n: number } {
  return { day: dayKey(now), n: runsToday(a, now) + 1 };
}

/** A name for the list when none is given: the first line of what it asks for. */
export function autoTitle(prompt: string, max = 48): string {
  const line = prompt.trim().split('\n')[0].replace(/\s+/g, ' ');
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/** It has a name given by hand, not its text's first line. */
export const hasOwnName = (a: Pick<Automation, 'title' | 'prompt'>) => a.title !== autoTitle(a.prompt);

/**
 * An automation after the user changed its text, when it runs or its limit. It stays on or off, and keeps when it
 * last ran. A name that was the text's first line follows the new text; one given by hand (by the Dispatcher) stays.
 * The next run is worked out again only when the trigger changed, so saving the same time does not skip a run.
 * `trigger` is a normalized one.
 */
export function editedAutomation(a: Automation, prompt: string, trigger: AutoTrigger, now: Date, maxPerDay: number | null = a.maxPerDay ?? null): Automation {
  const text = prompt.trim();
  const same = sameTrigger(a.trigger, trigger);
  return {
    ...a,
    title: hasOwnName(a) ? a.title : autoTitle(text),
    prompt: text,
    trigger,
    maxPerDay,
    nextRunAt: same ? a.nextRunAt : nextRun(trigger, now)?.toISOString() ?? null,
  };
}

/** What the Dispatcher is told when an automation fires. `context` says what set it off (the merged PR). */
export function automationMessage(a: Pick<Automation, 'title' | 'prompt'>, context = ''): string {
  return `[Automation: ${a.title.replace(/[\]\n]/g, ' ')}]\n${context ? `${context}\n` : ''}${a.prompt.trim()}`;
}

/** Something that happened on GitHub, or a task's work merged in a local-only repository, that an event automation can wait for. `id` is unique within its kind and repo. */
export interface AutoEvent {
  kind: AutoEventKind;
  repo: string;
  id: string;
  /** The PR's base, or the branch CI ran on. */
  branch?: string;
  /** The issue's labels. */
  labels?: string[];
  title?: string;
  url?: string;
  /** The branch merged in a local-only repository, which has no PR (`id`: the commit it was merged as). */
  head?: string;
  /** Who wrote a PR comment. */
  author?: string;
}

/** Does the event set off this trigger: same kind, and the repository, branch and label it names (none: any). */
export function matchesEvent(t: AutoTrigger, ev: AutoEvent): boolean {
  if (t.kind !== ev.kind || !isEventKind(t.kind)) return false;
  const e = t as Extract<AutoTrigger, { kind: AutoEventKind }>;
  if (e.repo && e.repo !== ev.repo) return false;
  if (e.branch && takesBranch(t.kind) && e.branch !== ev.branch) return false;
  if (t.kind === 'issueLabel' && !(ev.labels ?? []).some((l) => l.toLowerCase() === (e.label ?? '').toLowerCase())) return false;
  return true;
}

/** What the Dispatcher is told set the automation off. */
export function eventContext(ev: AutoEvent): string {
  const what = ev.url ?? `#${ev.id}`;
  const title = ev.title ? ` ("${ev.title}")` : '';
  const where = `repository ${ev.repo}${ev.branch ? `, branch ${ev.branch}` : ''}`;
  switch (ev.kind) {
    case 'merged': return ev.head ? `Branch ${ev.head}${title} was merged without a PR as commit ${ev.id.slice(0, 8)} (${where}).` : `PR ${what}${title} was merged (${where}).`;
    case 'ciFailed': return `CI failed: ${what}${title} (${where}). Read its log with \`gh run view --log-failed\`.`;
    case 'prOpened': return `PR ${what}${title} was opened (${where}).`;
    case 'reviewRequested': return `Your review was requested on PR ${what}${title} (${where}).`;
    case 'issueLabel': return `Issue ${what}${title} has the label ${(ev.labels ?? []).join(', ')} (${where}).`;
    case 'prComment': return `New PR comment ${what}${ev.author ? ` by @${ev.author}` : ''}${title} (${where}). Read the PR and its comments with gh.`;
    case 'mergeConflict': return `PR ${what}${title} has a merge conflict with its base (${where}).`;
    case 'securityAlert': return `Security alert ${what}${title} was opened (${where}). Read it with \`gh api\`.`;
  }
}

/** One watch on GitHub: an event kind in a repository (and a label for issues). */
export interface EventWatch { kind: Exclude<AutoEventKind, 'merged'>; repo: string; label?: string }

/** The key a watch keeps what it has seen under. */
export const watchKey = (w: EventWatch) => `${w.kind}|${w.repo}${w.label ? `|${w.label.toLowerCase()}` : ''}`;

/**
 * What to read from GitHub for the automations switched on: each event kind once per repository (and label). One that
 * names no repository watches every repository on GitHub. Merges come from the PR watch, not from here.
 */
export function eventWatches(list: readonly Pick<Automation, 'enabled' | 'trigger'>[], repos: readonly string[]): EventWatch[] {
  const out = new Map<string, EventWatch>();
  for (const a of list) {
    const t = a.trigger;
    if (!a.enabled || !isEventKind(t.kind) || t.kind === 'merged') continue;
    const e = t as Extract<AutoTrigger, { kind: AutoEventKind }>;
    for (const repo of e.repo ? [e.repo] : repos) {
      if (!repos.includes(repo)) continue;
      const w: EventWatch = { kind: t.kind, repo, ...(t.kind === 'issueLabel' ? { label: e.label } : {}) };
      out.set(watchKey(w), w);
    }
  }
  return [...out.values()];
}

/** How many ids a watch remembers, past those GitHub still lists. */
export const SEEN_MAX = 200;

/** How many rows a look at a watch reads: the newest ones (watchArgs). */
const rowsRead = (kind: EventWatch['kind']) => (kind === 'ciFailed' ? 20 : 30);

/**
 * A row of a look: an event; `known`, one that never sets anything off (the app's own PR); `unsure`, a PR whose
 * conflict GitHub has not worked out yet; `none`, nothing now (a run that passed or goes on, a PR without a conflict).
 */
export interface LookRow { ev: AutoEvent; is: 'event' | 'known' | 'unsure' | 'none' }

/** One look at a watch. `lowest`: the lowest number read, with older ones GitHub did not list below it; 0: it listed all. */
export interface Look { rows: LookRow[]; lowest: number }

/**
 * What a watch has seen: ids, newest first ("?" before one first seen `unsure`), and the number below which everything
 * is old (0: nothing is). State saved before T-0609 has no `floor`.
 */
export interface Seen { ids: string[]; floor?: number }

/** The number an id starts with: "4" of a conflict's "4@abc". */
const numberOf = (id: string) => Number.parseInt(id.replace('?', ''), 10) || 0;

/**
 * The events not seen before, and what is seen after them. The first look (`was` undefined) only takes note, so what
 * was already there when an automation was set up does not set it off. Neither does what was there but not listed
 * (T-0609): a look reads the newest rows only, and an older one comes in when a newer one is closed. A PR first seen
 * `unsure` that turns out to be in conflict was in conflict already; once it is seen without one, a conflict is new.
 */
export function freshEvents(was: Seen | undefined, look: Look): { fresh: AutoEvent[]; seen: Seen & { floor: number } } {
  const had = new Set(was?.ids);
  // No floor saved: with rows GitHub did not list, what is below every id seen was one of those.
  const floor = was?.floor ?? (look.lowest && had.size ? Math.min(...[...had].map(numberOf)) : 0);
  const fresh: AutoEvent[] = [];
  const listed: string[] = [];
  for (const { ev, is } of look.rows) {
    const quiet = !was || numberOf(ev.id) < floor || had.has(`?${ev.id}`);
    if (had.has(ev.id) || is === 'known') listed.push(ev.id);
    else if (is === 'event') { listed.push(ev.id); if (!quiet) fresh.push(ev); }
    else if (is === 'unsure' && quiet) listed.push(`?${ev.id}`);
  }
  // What is listed is kept whatever its age: only an id GitHub does not list now can fall off.
  const rows = new Set(look.rows.flatMap(({ ev }) => [ev.id, `?${ev.id}`]));
  const ids = [...listed, ...[...had].filter((id) => !rows.has(id))];
  // One that falls off below the rows read may still be open there, so it stays old.
  const off = ids.slice(SEEN_MAX).map(numberOf).filter((n) => n < look.lowest);
  return { fresh, seen: { ids: ids.slice(0, SEEN_MAX), floor: Math.max(Math.min(was?.floor ?? look.lowest, look.lowest), ...off.map((n) => n + 1)) } };
}

type Json = Record<string, unknown>;
const arr = (text: string): Json[] => { try { const v = JSON.parse(text); return Array.isArray(v) ? v : []; } catch { return []; } };
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);

const obj = (v: unknown): Json => (v && typeof v === 'object' ? v as Json : {});
/** A comment's first line, short enough for the Dispatcher's message. */
const firstLine = (v: unknown, max = 120) => {
  const line = (str(v) ?? '').trim().split('\n')[0].replace(/\s+/g, ' ');
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
};

/**
 * Is a PR of the repository one the app's own Workers opened: a task has its URL, or its head is the branch of a task
 * still open. The URL gets on the task only when the Worker's turn ends, so until then the branch tells (T-0609). From
 * the branch of a task that is over, it is the user who opened it.
 */
export function appsPr(tasks: readonly Pick<Task, 'kind' | 'repo' | 'branch' | 'status' | 'prUrl'>[], repo: Repo): (pr: ListedPr) => boolean {
  const urls = new Set(tasks.map((x) => x.prUrl));
  const open = tasks.filter((x) => !FINISHED.has(x.status) && x.repo?.toLowerCase() === repo.name.toLowerCase());
  return (pr) => urls.has(pr.url) || open.some((x) => branchPrOwned(pr, x, repo));
}

/** A row of `gh pr list`, for `own` (a PR comment names only its PR's URL). */
const listed = (r: Json, url = str(r.url)): ListedPr => ({ url: url ?? '', state: 'OPEN', headRefName: str(r.headRefName), isCrossRepository: r.isCrossRepository === true });

/**
 * GitHub's answer for a watch as a look at it, each row an event or not. `gh run list --json databaseId,conclusion,headBranch,displayTitle,url`
 * gives the failed runs; `gh pr list --json number,title,url,baseRefName` the PRs (`own`: a PR the app's own Workers
 * opened (appsPr), left out of "PR opened" and "Merge conflict", as the PR watch handles it); `gh issue list --json
 * number,title,url,labels` the issues. PR comments (T-0341) leave out the user's own (`me`), bots' and those on the app's
 * own PRs (their Workers hear them as review comments); a conflict is new again once the PR's head moved. What is left
 * out is `known`, so it is not news later either, when its task is gone or gh is signed in as somebody else.
 */
export function parseEvents(w: EventWatch, text: string, own: (pr: ListedPr) => boolean = () => false, me = ''): Look {
  const all = arr(text);
  const id = w.kind === 'ciFailed' ? 'databaseId' : w.kind === 'prComment' ? 'id' : 'number';
  const rows = all.filter((r) => r[id] != null);
  return {
    rows: rows.map((r) => readRow(w, r, own, me)),
    lowest: all.length < rowsRead(w.kind) ? 0 : Math.min(...rows.map((r) => Number(r[id]))),
  };
}

function readRow(w: EventWatch, r: Json, own: (pr: ListedPr) => boolean, me: string): LookRow {
  if (w.kind === 'prComment') {
    const url = str(r.html_url) ?? '';
    const user = obj(r.user);
    const theirs = /\/pull\/\d+/.test(url) && !own(listed(r, url.replace(/#.*$/, ''))) && user.type !== 'Bot' && (!me || str(user.login) !== me);
    return { is: theirs ? 'event' : 'known', ev: { kind: w.kind, repo: w.repo, id: String(r.id), title: firstLine(r.body), url: str(r.html_url), author: str(user.login) } };
  }
  if (w.kind === 'mergeConflict') {
    const is = r.mergeable === 'CONFLICTING' ? (own(listed(r)) ? 'known' : 'event') : r.mergeable === 'UNKNOWN' ? 'unsure' : 'none';
    return { is, ev: { kind: w.kind, repo: w.repo, id: `${r.number}@${(str(r.headRefOid) ?? '').slice(0, 12)}`, branch: str(r.baseRefName), title: str(r.title), url: str(r.url) } };
  }
  if (w.kind === 'securityAlert') {
    const sev = str(obj(r.security_vulnerability).severity) ?? str(obj(r.security_advisory).severity);
    const pkg = str(obj(obj(r.dependency).package).name);
    const what = [sev, pkg].filter(Boolean).join(' · ');
    const summary = str(obj(r.security_advisory).summary);
    return {
      is: r.state === undefined || r.state === 'open' ? 'event' : 'none',
      ev: { kind: w.kind, repo: w.repo, id: String(r.number), title: [what, summary].filter(Boolean).join(': ') || undefined, url: str(r.html_url) },
    };
  }
  if (w.kind === 'ciFailed') {
    return { is: r.conclusion === 'failure' ? 'event' : 'none', ev: { kind: w.kind, repo: w.repo, id: String(r.databaseId), branch: str(r.headBranch), title: str(r.displayTitle), url: str(r.url) } };
  }
  if (w.kind === 'issueLabel') {
    const labels = (Array.isArray(r.labels) ? r.labels : []).map((l: Json) => str(l?.name) ?? '').filter(Boolean);
    return { is: 'event', ev: { kind: w.kind, repo: w.repo, id: String(r.number), title: str(r.title), url: str(r.url), labels } };
  }
  const is = w.kind === 'prOpened' && own(listed(r)) ? 'known' : 'event';
  return { is, ev: { kind: w.kind, repo: w.repo, id: String(r.number), branch: str(r.baseRefName), title: str(r.title), url: str(r.url) } };
}

/** Watches that need the signed-in user's login (parseEvents `me`). */
export const needsLogin = (w: EventWatch) => w.kind === 'prComment';

/** The `gh` arguments that read a watch of the repository `slug` ("owner/name") on `host`. */
export function watchArgs(w: EventWatch, host: string, slug: string): string[] {
  const R = ['-R', `${host}/${slug}`];
  const n = String(rowsRead(w.kind));
  const api = (p: string) => ['api', `repos/${slug}/${p}`, '--hostname', host];
  switch (w.kind) {
    case 'ciFailed': return ['run', 'list', '--limit', n, '--json', 'databaseId,conclusion,headBranch,displayTitle,url', ...R];
    case 'prOpened': return ['pr', 'list', '--state', 'open', '--limit', n, '--json', 'number,title,url,baseRefName,headRefName,isCrossRepository', ...R];
    case 'reviewRequested': return ['pr', 'list', '--state', 'open', '--search', 'review-requested:@me', '--limit', n, '--json', 'number,title,url,baseRefName', ...R];
    case 'issueLabel': return ['issue', 'list', '--state', 'open', '--label', w.label ?? '', '--limit', n, '--json', 'number,title,url,labels', ...R];
    case 'mergeConflict': return ['pr', 'list', '--state', 'open', '--limit', n, '--json', 'number,title,url,baseRefName,mergeable,headRefOid,headRefName,isCrossRepository', ...R];
    case 'prComment': return api(`issues/comments?sort=created&direction=desc&per_page=${n}`);
    case 'securityAlert': return api(`dependabot/alerts?state=open&sort=created&direction=desc&per_page=${n}`);
  }
}
