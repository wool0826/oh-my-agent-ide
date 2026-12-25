// Several tasks can record the same PR: a follow-up that resolves conflicts or adds to an
// open PR pushes to its branch and reports the same URL. The PR is still one thing, so the
// lists show it once and the PR monitor handles it once.
// Shared by the main process (PR monitor) and the renderer (sidebar, repositories).

import type { Task } from './types';
import { adoptCommentMemo } from './prComments';

type PrTask = Pick<Task, 'prUrl' | 'prState' | 'status'>;

/** Identifies a PR whatever the URL's scheme, case or trailing path (`/files`, `#issuecomment-…`). */
export function prKey(url: string): string {
  const m = url.match(/^https?:\/\/([^/]+)\/([^/]+)\/([^/]+)\/pull\/(\d+)/i);
  return (m ? `${m[1]}/${m[2]}/${m[3]}/${m[4]}` : url.trim()).toLowerCase();
}

const settled = (t: PrTask) => t.prState === 'MERGED' || t.prState === 'CLOSED';

/** Working on the PR, or about to: fixing review comments or CI, a follow-up, or that work paused by a limit. */
const working = (t: PrTask) => t.status === 'running' || t.status === 'waiting' || t.status === 'paused' || t.status === 'queued' || t.status === 'blocked';

/** Tasks grouped by PR, in the order given. In store order the first task of each group is the one that opened the PR. */
export function byPr<T extends PrTask>(tasks: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const t of tasks) {
    if (!t.prUrl) continue;
    const k = prKey(t.prUrl);
    const g = out.get(k);
    if (g) g.push(t);
    else out.set(k, [t]);
  }
  return out;
}

/** Some task is working on this open PR, so new review comments and failed CI wait. */
export function prBusy(all: PrTask[]): boolean {
  return all.some((t) => !settled(t) && working(t));
}

/**
 * PRs in review, one task each: the first one that recorded the PR (it opened the PR, and its title says what the PR is).
 * A PR that a task is working on again is left out, like a single task fixing review comments: that work shows under Running or Queue.
 */
export function prsInReview<T extends PrTask>(tasks: T[]): T[] {
  const out: T[] = [];
  for (const group of byPr(tasks).values()) {
    if (prBusy(group)) continue;
    const first = group.find((t) => t.status === 'pr_open' && !settled(t));
    if (first) out.push(first);
  }
  return out;
}

/**
 * How a PR a task reports ended already, as recorded by it or another task on the same PR: nobody watches it any more,
 * so the task has no review to wait for (T-0601). A merge is final; a close counts only while no task has it open again.
 */
export function endedPr(tasks: readonly Pick<Task, 'prUrl' | 'prState' | 'mergedAt'>[], url: string): { state: 'MERGED' | 'CLOSED'; mergedAt: string | null } | null {
  const key = prKey(url);
  const same = tasks.filter((x) => x.prUrl && prKey(x.prUrl) === key);
  const by = same.find((x) => x.prState === 'MERGED');
  if (by) return { state: 'MERGED', mergedAt: by.mergedAt ?? null };
  return same.some((x) => x.prState === 'CLOSED') && !same.some((x) => x.prState === 'OPEN') ? { state: 'CLOSED', mergedAt: null } : null;
}

export interface PrWatch<T> {
  url: string;
  /** Tasks to check, settle on merge and keep readiness on: open PR, in review or being fixed. The first one gets comments and CI. */
  tasks: T[];
  /** Every task that recorded the PR, finished ones included. */
  all: T[];
  /** Another task already saw this PR merged or closed: settle the rest without announcing it again. */
  announced: boolean;
}

/** The PRs the monitor checks, each once. */
export function prsToWatch<T extends PrTask>(tasks: T[]): PrWatch<T>[] {
  const out: PrWatch<T>[] = [];
  for (const all of byPr(tasks).values()) {
    const open = all.filter((t) => !settled(t) && (t.status === 'pr_open' || t.status === 'running'));
    if (open.length) out.push({ url: open[0].prUrl!, tasks: open, all, announced: all.some(settled) });
  }
  return out;
}

type Seen = Pick<Task, 'seenCommentIds' | 'seenCiRuns' | 'ciFixAttempts' | 'ownCommentRefs' | 'commentReads'>;

/**
 * Before the first task handles new comments or failed CI, give it what every task on the PR already handled,
 * so a follow-up that recorded the PR later never gets old comments or runs again.
 */
export function adoptSeen(owner: Seen, all: Seen[]) {
  owner.seenCommentIds = [...new Set([...owner.seenCommentIds, ...all.flatMap((t) => t.seenCommentIds ?? [])])];
  // The Worker's own comments and its last read of them, by whichever task's turn it was (T-0364).
  adoptCommentMemo(owner, all);
  const runs = [...new Set([...(owner.seenCiRuns ?? []), ...all.flatMap((t) => t.seenCiRuns ?? [])])];
  if (runs.length) owner.seenCiRuns = runs.slice(-200);
  // Only while the owner has no count of its own: "Keep fixing" sets it to 0, and that must not be undone.
  if (owner.ciFixAttempts == null) {
    const attempts = Math.max(0, ...all.map((t) => t.ciFixAttempts ?? 0));
    if (attempts) owner.ciFixAttempts = attempts;
  }
}

/** `gh api --paginate` prints one JSON array per page, back to back. All their items; null when any page is not JSON. */
export function parsePages<T = unknown>(text: string): T[] | null {
  const out: T[] = [];
  let depth = 0, start = -1, inStr = false, esc = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '[' || c === '{') { if (depth++ === 0) start = i; }
    else if (c === ']' || c === '}') {
      if (--depth < 0) return null;
      if (depth === 0) {
        try {
          const page = JSON.parse(text.slice(start, i + 1));
          if (!Array.isArray(page)) return null;
          out.push(...page);
        } catch { return null; }
      }
    } else if (depth === 0 && !/\s/.test(c)) return null;
  }
  return depth === 0 && !inStr ? out : null;
}

/** Apps whose comments are reports (CI, previews, coverage, dependency updates), not review. */
const BOT_LOGINS = new Set(['github-actions', 'dependabot', 'renovate', 'codecov', 'sonarcloud', 'sonarqubecloud', 'vercel', 'netlify', 'changeset-bot', 'mergify', 'gitguardian']);

/** A bot's comment. The REST API gives apps a "[bot]" login and type Bot; `gh pr view` (GraphQL) gives the bare app name. */
export function isBot(login: string, type?: string | null): boolean {
  return type === 'Bot' || /\[bot\]$/i.test(login) || BOT_LOGINS.has(login.toLowerCase());
}

/**
 * The PR was merged or closed while its Worker was in a turn, so its branch cleanup waited for the turn to end. The
 * branch is kept when that turn added to it: commits after the tip it had then (null: they cannot be read, so they
 * may be there) or uncommitted changes. Deleting it would lose work the PR does not have.
 */
export function keepAfterSettle(since: { commits: number | null; dirty: boolean }): boolean {
  return since.commits === null || since.commits > 0 || since.dirty;
}
