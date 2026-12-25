// Every PR of a task as a chip (T-0266, option A of item 2 in the T-0261 mock-up): its own PR and the other PRs its
// report names, each with where it stands, open ones first. A PR that another task opened takes that task's state
// (and its Merge button); the others' states are read by the PR monitor and kept on the task (prStates).
// A cited PR counts as the task's only when its repository is registered in the app or a task opened it; one of somebody
// else's repository, named as a source, stays a plain link and is never read (T-0601).
import { reportLinks } from './linkify';
import { prInRepo } from './prOwner';
import type { Repo } from './types';

export type PrSt = 'OPEN' | 'MERGED' | 'CLOSED';

/** What these rules read of a task. */
export interface PrTask {
  id: string;
  prUrl: string | null;
  prState: PrSt | null;
  summary?: string | null;
  links?: string[];
  prStates?: Record<string, PrSt>;
}

export interface TaskPr<T extends PrTask = PrTask> {
  url: string;
  num: string;
  state: PrSt | null;
  /** The task that opened it (this one for its own PR), or null when no task did. */
  owner: T | null;
}

/** What tells a registered repository's PRs. */
export type PrRepo = Pick<Repo, 'url' | 'local'>;

const registered = (url: string, repos: readonly PrRepo[]) => repos.some((r) => !r.local && prInRepo(url, r.url));

const PR = /^(https:\/\/[^/\s]+\/[^/\s]+\/[^/\s]+\/pull\/(\d+))/i;

/** A PR's number as its URL gives it, whatever the scheme. */
const prNumber = (url: string) => /\/pull\/(\d+)/i.exec(url)?.[1] ?? '';

/** A PR's URL without what follows its number ("/files", "#…"), or null when it is not a PR's. */
export function prBase(url: string | null | undefined): string | null {
  return PR.exec(String(url ?? ''))?.[1] ?? null;
}

/** The key a PR is matched by: its base URL in lower case. */
export const prKey = (url: string) => (prBase(url) ?? url).toLowerCase();

/**
 * The PRs a task's report names besides its own, once each, in the order named. `own` is the links one result card's
 * report named (follows T-0263): a card lists those; without it, the task's summary and links, added up over its turns.
 */
export function linkedPrs(x: PrTask, own?: readonly string[] | null): string[] {
  const seen = new Set<string>([x.prUrl ? prKey(x.prUrl) : '']);
  const out: string[] = [];
  for (const l of reportLinks((own ?? [x.summary, ...(x.links ?? [])]).filter(Boolean).join('\n'))) {
    const base = l.kind === 'pr' ? prBase(l.url) : null;
    if (!base || seen.has(base.toLowerCase())) continue;
    seen.add(base.toLowerCase());
    out.push(base);
  }
  return out;
}

const RANK: Record<PrSt, number> = { OPEN: 0, MERGED: 1, CLOSED: 2 };

/** A task's PRs, its own first among equals: open, then merged, then closed, then the ones not read yet. `own` as in linkedPrs. */
export function taskPrs<T extends PrTask>(x: T, tasks: readonly T[], repos: readonly PrRepo[], own?: readonly string[] | null): TaskPr<T>[] {
  // Two tasks on one PR (a follow-up fix): the one whose state was read owns it.
  const owners = new Map<string, T>();
  for (const o of tasks) if (o.prUrl && (o.prState || !owners.get(prKey(o.prUrl))?.prState)) owners.set(prKey(o.prUrl), o);
  const list: TaskPr<T>[] = [];
  if (x.prUrl) list.push({ url: x.prUrl, num: prNumber(x.prUrl), state: x.prState, owner: x });
  for (const url of linkedPrs(x, own)) {
    const owner = owners.get(url.toLowerCase()) ?? null;
    if (!owner && !registered(url, repos)) continue;
    list.push({ url, num: prNumber(url), state: owner?.prState ?? x.prStates?.[url.toLowerCase()] ?? null, owner });
  }
  const rank = (p: TaskPr<T>) => (p.state ? RANK[p.state] : 3);
  return list.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i).map(({ p }) => p);
}

/** The links listed beside a task's PR chips: all but the ones a chip shows already. */
export function notChips<L extends { kind: string; url: string }>(links: readonly L[], prs: readonly { url: string }[]): L[] {
  const shown = new Set(prs.map((p) => prKey(p.url)));
  return links.filter((l) => l.kind !== 'pr' || !shown.has(prKey(l.url)));
}

/** How many of those PRs one round reads at most, so PRs that are gone do not grow the query for good. */
export const EXTRA_PRS_MAX = 30;

/**
 * The PRs the monitor reads besides the tasks' own: the ones of registered repositories that reports name and no task
 * opened, until they are merged or closed. Lower-case keys, once each, the newest tasks' first, at most `max`.
 */
export function extraPrs(tasks: readonly PrTask[], repos: readonly PrRepo[], max = EXTRA_PRS_MAX): string[] {
  const own = new Set(tasks.flatMap((x) => (x.prUrl ? [prKey(x.prUrl)] : [])));
  const out = new Set<string>();
  for (const x of [...tasks].reverse()) {
    for (const url of linkedPrs(x)) {
      const k = url.toLowerCase();
      const st = x.prStates?.[k];
      if (!own.has(k) && st !== 'MERGED' && st !== 'CLOSED' && registered(url, repos)) out.add(k);
    }
  }
  return [...out].slice(0, max);
}

/** Rounds in a row one of those PRs could not be read (another host, no access) after which only full rounds ask for it. */
export const EXTRA_MISSES_MAX = 3;

/**
 * The misses in a row after a round that asked for `asked` out of `named` (all of `extraPrs`): a PR read clears its
 * count, one not read adds one, and a PR no longer named is forgotten.
 */
export function nextMisses(prev: ReadonlyMap<string, number>, named: readonly string[], asked: readonly string[], read: ReadonlySet<string>): Map<string, number> {
  const keep = new Set(named);
  const out = new Map([...prev].filter(([k]) => keep.has(k)));
  for (const k of asked) {
    if (read.has(k)) out.delete(k);
    else out.set(k, (out.get(k) ?? 0) + 1);
  }
  return out;
}

/** The PRs of `extraPrs` a round asks for: one that kept failing waits for a full round. */
export function extrasToAsk(extras: readonly string[], misses: ReadonlyMap<string, number>, full: boolean, max = EXTRA_MISSES_MAX): string[] {
  return full ? extras.slice() : extras.filter((k) => (misses.get(k) ?? 0) < max);
}

/** Keeps the states read for those PRs on each task that names them; true when one changed. */
export function keepPrStates(tasks: readonly PrTask[], states: ReadonlyMap<string, PrSt>): boolean {
  let changed = false;
  for (const x of tasks) {
    for (const url of linkedPrs(x)) {
      const k = url.toLowerCase();
      const st = states.get(k);
      if (!st || x.prStates?.[k] === st) continue;
      x.prStates = { ...x.prStates, [k]: st };
      changed = true;
    }
  }
  return changed;
}
