// A PR's failing checks against main's own (T-0424): a failure main has too does not hold the merge, a new one does,
// and one that cannot be told apart (no baseline, no test names, a flaky test) holds it as well. The rules only;
// src/main/ciGate.ts reads GitHub.

/** A job of a GitHub Actions run, as `gh run view --json jobs` gives it. */
export interface JobFacts { name: string; conclusion: string; steps?: { name: string; conclusion: string }[] }

/** A finished run on the default branch, newest first in a list. `log`: `gh run view --log-failed`, null when unread. */
export interface RunFacts {
  id: string;
  sha: string;
  workflow: string;
  /** success, failure, cancelled… (`gh run list`'s conclusion). */
  conclusion: string;
  /** The commit's subject line. */
  title?: string;
  jobs?: JobFacts[];
  log?: string | null;
  /** What failed, read already (runFailures of its jobs and log): a finished run's never changes. */
  failures?: Failures;
}

/** Each failing check (by its name with the shard taken out) and what failed in it: test names, or how it ended. */
export type Failures = Record<string, string[]>;

/** What main fails: the checks of its newest finished runs, each with the failures both of the last two runs had. */
export interface MainBaseline {
  /** The newest commit read. */
  sha: string;
  failing: Failures;
}

const FAILED = new Set(['failure', 'timed_out', 'startup_failure', 'cancelled', 'action_required']);

/**
 * The check a PR shows for a job (`workflow / job`, as shared parseChecks names it), without the shard: e2e flows
 * move between shards when files are added, so `e2e (windows-latest, 2/4)` and `… 3/4` compare as one.
 */
export function checkKey(name: string): string {
  return name.replace(/,\s*\d+\s*\/\s*\d+\s*\)/, ')').trim();
}

/**
 * The failing tests of each job in `gh run view --log-failed`: node:test's ✖ lines, with the time or (a reporter that
 * prints that) the file and line after the name, and TAP's `not ok`. Plain output, of no job, is under ''.
 */
export function failedTests(log: string): Map<string, string[]> {
  const out = new Map<string, Set<string>>();
  for (const raw of log.split(/\r?\n/)) {
    const parts = raw.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\ufeff/g, '').split('\t');
    const job = parts.length >= 3 ? parts[0] : '';
    const text = (parts.length >= 3 ? parts.slice(2).join('\t') : parts.join('\t')).replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '');
    const m = /^\s*[✖✗]\s+(.+?)\s+\((?:\d+(?:\.\d+)?m?s|[^()]+\.[cm]?[jt]sx?(?::\d+)?)\)\s*$/.exec(text) ?? /^\s*not ok \d+ - (.+?)(?:\s+#.*)?\s*$/.exec(text);
    if (!m) continue;
    if (!out.has(job)) out.set(job, new Set());
    out.get(job)!.add(m[1].trim());
  }
  return new Map([...out].map(([k, v]) => [k, [...v].sort()]));
}

/**
 * What failed in each failing job of a run. A job with test names is its tests (`test:<name>`); a job cancelled
 * before any step failed (no runner) is `cancelled`. A job that failed some other way, or whose log was not read,
 * has nothing: it cannot be told apart from another failure of the same job, so it never counts as main's.
 */
export function runFailures(run: Pick<RunFacts, 'workflow' | 'jobs' | 'log'>): Failures {
  const tests = run.log ? failedTests(run.log) : new Map<string, string[]>();
  const out: Failures = {};
  for (const j of run.jobs ?? []) {
    const c = j.conclusion.toLowerCase();
    if (!FAILED.has(c)) continue;
    const key = checkKey(`${run.workflow} / ${j.name}`);
    const names = tests.get(j.name) ?? [];
    const stepFailed = (j.steps ?? []).some((s) => s.conclusion.toLowerCase() === 'failure');
    const sig = names.length ? names.map((n) => `test:${n}`) : c === 'cancelled' && !stepFailed ? ['cancelled'] : [];
    out[key] = [...new Set([...(out[key] ?? []), ...sig])].sort();
  }
  return out;
}

/** The runs that say something: finished with a pass or a failure (a cancelled or skipped run says nothing). */
const telling = (r: RunFacts) => r.conclusion === 'success' || r.conclusion === 'failure';

/**
 * Main's baseline from its finished runs, newest first: for each workflow, the failures of its newest run that the
 * run before it had too, so a flaky failure seen once does not count. A workflow whose newest run passed fails
 * nothing; with one run only, that run is the baseline. Null when there is no run to go by.
 */
export function mainBaseline(runs: readonly RunFacts[]): MainBaseline | null {
  const byFlow = new Map<string, RunFacts[]>();
  for (const r of runs.filter(telling)) byFlow.set(r.workflow, [...(byFlow.get(r.workflow) ?? []), r]);
  if (!byFlow.size) return null;
  const failing: Failures = {};
  for (const [, list] of byFlow) {
    const [last, prev] = list;
    if (last.conclusion === 'success') continue;
    const now = last.failures ?? runFailures(last);
    const before = prev ? prev.failures ?? runFailures(prev) : null;
    for (const [k, sig] of Object.entries(now)) {
      const kept = before ? sig.filter((s) => (before[k] ?? []).includes(s)) : sig;
      if (kept.length) failing[k] = kept;
    }
  }
  return { sha: runs.find(telling)?.sha ?? '', failing };
}

/** How each failing check of a PR compares with main: also failing there the same way, new, or not known yet. */
export interface MainCompare { onMain: string[]; fresh: string[]; reading: string[] }

/**
 * Compare a PR's failing checks with main's baseline. `pr`: each failing check (its full name) with what failed in
 * it, or null while its run is still going (read once it ends). A check counts as main's only when everything that
 * failed in it failed on main too; no baseline, or nothing known of what failed, is new (it holds the merge).
 */
export function compareToMain(pr: Record<string, string[] | null>, base: MainBaseline | null): MainCompare {
  const out: MainCompare = { onMain: [], fresh: [], reading: [] };
  for (const [name, sig] of Object.entries(pr)) {
    if (sig === null) { out.reading.push(name); continue; }
    const main = base?.failing[checkKey(name)] ?? [];
    (sig.length && sig.every((s) => main.includes(s)) ? out.onMain : out.fresh).push(name);
  }
  return out;
}

/** A run of failures on main: the commit it started at, and whether a passing run before it was seen. */
export interface RedStreak { sha: string; title: string; runs: number; known: boolean }

/**
 * Main is red: its newest telling run of a workflow failed. The streak goes back to the run after the last pass, and
 * its first commit is the likely cause; `known` is false when no pass was in the list (it started earlier). Null
 * while the newest run passed.
 */
export function redStreak(runs: readonly RunFacts[], workflow?: string): RedStreak | null {
  const list = runs.filter((r) => telling(r) && (!workflow || r.workflow === workflow));
  if (!list.length || list[0].conclusion !== 'failure') return null;
  const pass = list.findIndex((r) => r.conclusion === 'success');
  const streak = pass < 0 ? list : list.slice(0, pass);
  const first = streak[streak.length - 1];
  return { sha: first.sha, title: first.title ?? '', runs: streak.length, known: pass >= 0 };
}

/** What a repository's red spell was offered as: its first commit, and whether that was the real start. */
export interface RepairSeen { sha: string; known?: boolean }

/**
 * Whether main's red streak is a new red spell to offer a repair task for, given the one offered before (kept over
 * restarts). The same spell: the same first commit, or one whose start was not in the runs read (`known` false) on
 * either side, since its first commit moves as the list of runs slides. A spell from before that the green between
 * them was not seen in (no PR was watched then) has another known first commit, so it is offered again.
 */
export function repairOffer(prev: RepairSeen | null | undefined, red: RedStreak): 'offer' | 'same' {
  if (!prev) return 'offer';
  if (prev.sha === red.sha || !red.known || !prev.known) return 'same';
  return 'offer';
}

/** The failing tests and checks, one line each, at most `max`. */
export function failingList(failing: Failures, max = 12): string[] {
  const lines = Object.entries(failing).flatMap(([k, sig]) => sig.map((s) => (s.startsWith('test:') ? `${k}: ${s.slice(5)}` : `${k} (${s})`)));
  return lines.length > max ? [...lines.slice(0, max), `… ${lines.length - max} more`] : lines;
}
