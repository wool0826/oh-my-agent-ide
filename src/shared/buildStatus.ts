// Which main commit the running app was built from, and what has merged since (app_build_status, T-0511).
// build.mjs embeds the commit, its subject and the build time (__OMA_BUILD__); a main build also has omaCommit in its
// packaged package.json (T-0491).

import type { Task } from './types';
import { RELEASE_REPO } from './update';
import { failed, found, none, type Check, type FailCause } from './checkResult';

const SHA = /^[0-9a-f]{40}$/;

export interface BuildInfo {
  commit: string | null;
  subject: string | null;
  /** Built with changes not committed (a build by hand in a checkout). */
  dirty: boolean;
  builtAt: string | null;
}

/** What build.mjs embedded, checked; a main build's packaged commit when nothing was embedded (an older build). */
export function buildInfoFrom(raw: unknown, packaged: string | null): BuildInfo {
  const r = (raw ?? {}) as Partial<Record<keyof BuildInfo, unknown>>;
  const commit = typeof r.commit === 'string' && SHA.test(r.commit) ? r.commit : packaged;
  const embedded = commit !== null && commit === r.commit;
  return {
    commit,
    subject: embedded && typeof r.subject === 'string' ? r.subject : null,
    dirty: embedded && r.dirty === true,
    builtAt: typeof r.builtAt === 'string' && !Number.isNaN(Date.parse(r.builtAt)) ? r.builtAt : null,
  };
}

export interface MainCommit { sha: string; subject: string; at: string | null }

/** The separator of the `git log` format below (a unit separator: never in a subject). */
export const LOG_FORMAT = '--format=%H%x1f%s%x1f%cI';

/** `git log` lines in LOG_FORMAT, newest first. */
export function logCommits(stdout: string): MainCommit[] {
  return stdout.split(/\r?\n/).map((l) => l.split('\x1f')).filter((p) => SHA.test(p[0] ?? ''))
    .map(([sha, subject, at]) => ({ sha: sha!, subject: subject ?? '', at: at || null }));
}

/** GitHub's compare of the build's commit with main: main's head, the commits past the build (newest first), and whether the build is on main. */
export function compareCommits(answer: unknown): { head: MainCommit | null; between: MainCommit[]; total: number; onMain: boolean } | null {
  type Raw = { sha?: unknown; commit?: { message?: unknown; committer?: { date?: unknown } } };
  const a = (answer ?? {}) as { status?: unknown; commits?: unknown; ahead_by?: unknown; merge_base_commit?: Raw };
  if (!Array.isArray(a.commits) || typeof a.status !== 'string') return null;
  const one = (c: Raw | undefined): MainCommit | null => (typeof c?.sha === 'string' && SHA.test(c.sha)
    ? { sha: c.sha, subject: String(c.commit?.message ?? '').split('\n')[0]!, at: typeof c.commit?.committer?.date === 'string' ? c.commit.committer.date : null }
    : null);
  const between = (a.commits as Raw[]).map(one).filter((c): c is MainCommit => c !== null).reverse();
  // GitHub lists at most the oldest 250 commits: the count is ahead_by, and main's head is not among them past that.
  const total = typeof a.ahead_by === 'number' && Number.isInteger(a.ahead_by) && a.ahead_by >= between.length ? a.ahead_by : between.length;
  // Main's head is its newest commit past the build, or (nothing past it) the merge base: the build itself, or main
  // when the build is ahead of it. `ahead` and `identical` mean the build is on main.
  const head = total > between.length ? null : between[0] ?? one(a.merge_base_commit);
  if (!head && !between.length) return null;
  return { head, between, total, onMain: a.status === 'ahead' || a.status === 'identical' };
}

/** The GitHub API compare of a commit with main. */
export const buildCompareApi = (sha: string) => `https://api.github.com/repos/${RELEASE_REPO}/compare/${encodeURIComponent(sha)}...main`;

/** The PR a squash or merge commit names: `Subject (#123)` or `Merge pull request #123`. */
export function prOf(subject: string): number | null {
  const m = /\(#(\d+)\)\s*$/.exec(subject) ?? /^Merge pull request #(\d+)/.exec(subject);
  return m ? Number(m[1]) : null;
}

/** A registered repository is the app's own: its remote is the app's GitHub repository. */
export function isAppRepo(url: string): boolean {
  const m = /github\.com[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(url.trim());
  return !!m && `${m[1]}/${m[2]}`.toLowerCase() === RELEASE_REPO.toLowerCase();
}

/** The number of a PR in the app's own repository, from its URL; null for any other. */
export function appPr(prUrl: string | null | undefined): number | null {
  const own = `github.com/${RELEASE_REPO}/pull/`.toLowerCase();
  const url = (prUrl ?? '').toLowerCase();
  const at = url.indexOf(own);
  return at < 0 ? null : Number(/^\d+/.exec(url.slice(at + own.length))?.[0]) || null;
}

const prsOf = (commits: readonly MainCommit[]) => new Set(commits.map((c) => prOf(c.subject)).filter((n): n is number => n !== null));

/** The tasks whose PR, in the app's repository, is one of these commits'. */
export function tasksOf(commits: readonly MainCommit[], tasks: readonly Task[]): Map<number, Task> {
  const prs = prsOf(commits);
  const out = new Map<number, Task>();
  for (const t of tasks) {
    const n = appPr(t.prUrl);
    if (n !== null && prs.has(n)) out.set(n, t);
  }
  return out;
}

/**
 * The PRs merged into main that the running build does not have (T-0694); null when that is not known: main could not be
 * read, GitHub listed only a part of the commits, or the build is of a branch, which may hold a merged PR's work itself.
 */
export function prsBehind(m: Pick<MainRead, 'between' | 'total' | 'onMain' | 'problem'>): number[] | null {
  if (m.problem || m.onMain !== true || (m.total ?? 0) > m.between.length) return null;
  return [...prsOf(m.between)];
}

export interface BuildStatus {
  build: BuildInfo;
  /** Main's newest commit, or null when it could not be read. */
  head: MainCommit | null;
  /** Main's commits the build does not have, newest first (GitHub lists only the oldest 250). */
  between: MainCommit[];
  /** How many commits main has past the build, listed or not (default: between's length). */
  total?: number;
  /** The build's commit is on main (false: built from a branch); null when not known. */
  onMain: boolean | null;
  /** Where main was read: a local clone (as of its last fetch when the fetch failed) or GitHub. */
  source: string;
  tasks: Map<number, Task>;
  /** Why main could not be read. */
  problem?: string;
}

/** Main as it was read for a build's commit (main/buildStatus.ts readMain). */
export interface MainRead extends Omit<BuildStatus, 'build' | 'tasks'> {
  /** Read from a clone whose fetch failed: main as of its last fetch. */
  stale?: boolean;
  /** What kind of failure `problem` is, and GitHub's status when it refused (shared/checkResult.ts). */
  cause?: FailCause;
  status?: number;
}

/** Main ahead of the build: its head (short of GitHub's 250 listed commits) and how many commits, when the build's is known. */
export interface MainAhead { sha: string; commits: number | null }

/**
 * The update check's answer from the reading app_build_status shows (T-0566): both tell the same facts. `known`: the
 * build's commit is known, so main was compared with it; otherwise main's head alone means a newer build may exist.
 * A reading that failed, or one from a clone that could not fetch and shows nothing new, is a failed check, never
 * "current": found (main is ahead), none (the build is current) or failed (shared/checkResult.ts, T-0571).
 */
export function updateCheckOf(m: MainRead, known: boolean): Check<MainAhead> {
  const n = m.total ?? m.between.length;
  // Main's head, or none: past GitHub's 250 listed commits the newest listed one is not it.
  const sha = m.head?.sha ?? (n === m.between.length ? m.between[0]?.sha : undefined) ?? '';
  if (m.problem || (!m.head && !n)) return failed(m.problem ?? 'main could not be read', m.cause, m.status);
  if (!known) return found({ sha, commits: null });
  if (n > 0) return found({ sha, commits: n });
  if (m.stale) return failed(`git fetch failed (${m.source})`, 'git');
  if (m.onMain === null) return failed(`the build's commit could not be compared with main (${m.source})`);
  return none;
}

/** Is a rebuild needed? Yes, no, or unknown, with why. */
export function rebuildVerdict(s: BuildStatus): string {
  if (!s.build.commit) return 'Unknown: this build has no commit recorded (built before T-0511, or without git).';
  if ((!s.head && !s.between.length) || s.onMain === null) return `Unknown: main could not be read${s.problem ? ` (${s.problem})` : ''}.`;
  const n = s.total ?? s.between.length;
  const dirty = s.build.dirty ? ' It was built with changes not committed.' : '';
  if (!s.onMain) return `${n ? 'Yes' : 'Maybe'}: the app was built from a commit not on main${n ? `, and main has ${n} commit(s) it lacks` : ''}.${dirty}`;
  return n ? `Yes: ${n} commit(s) merged since the build.${dirty}` : `No: the build has main's newest commit.${dirty}`;
}

const MAX_LINES = 40;

/** `how`: how this app is updated (shared/updateApp.ts updateHow), said unless the build is current. */
export function buildStatusText(s: BuildStatus, time: (iso: string) => string, how?: string): string {
  const b = s.build;
  const out = [b.commit
    ? `Built from ${b.commit.slice(0, 8)}${b.subject ? ` "${b.subject}"` : ''}${b.builtAt ? `, built ${time(b.builtAt)}` : ''}${b.dirty ? ' (with uncommitted changes)' : ''}.`
    : `Built ${b.builtAt ? time(b.builtAt) : 'at an unknown time'}; commit unknown.`];
  if (s.head) out.push(`origin/main: ${s.head.sha.slice(0, 8)}${s.head.subject ? ` "${s.head.subject}"` : ''}${s.head.at ? `, ${time(s.head.at)}` : ''} (${s.source}).`);
  const verdict = rebuildVerdict(s);
  out.push(`Rebuild: ${verdict}`);
  if (how && !verdict.startsWith('No')) out.push(`To update: ${how}`);
  if (s.between.length) {
    out.push('Merged since:');
    for (const c of s.between.slice(0, MAX_LINES)) {
      const pr = prOf(c.subject);
      const t = pr === null ? undefined : s.tasks.get(pr);
      out.push(`- ${c.sha.slice(0, 8)} ${c.subject}${t ? ` · ${t.id}` : ''}${c.at ? ` · ${time(c.at)}` : ''}`);
    }
    const shown = Math.min(MAX_LINES, s.between.length);
    if ((s.total ?? s.between.length) > shown) out.push(`… and ${(s.total ?? s.between.length) - shown} more not listed.`);
  }
  return out.join('\n');
}
