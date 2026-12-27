import { store } from './store';
import { run, nowIso } from './util';
import { log } from './log';
import { t } from './i18n';
import { createDecision } from './decisions';
import { checkKey, compareToMain, failingList, mainBaseline, redStreak, repairOffer, runFailures, type Failures, type JobFacts, type MainBaseline, type RunFacts } from '../shared/ciBaseline';
import { TASK_WAIVER_DAYS, checksFor, clearPolicy, endOfDay, livePolicies, setChecks, setPolicy, waivers, withWaiver, type MergePolicy } from '../shared/mergePolicy';
import { dispatcherBrief } from '../shared/brief';
import { dispatcherReason } from '../shared/askWhy';
import { rankOptions } from '../shared/recommend';
import type { Check } from './prchecks';
import type { ChecksPolicy, CiWaiver, MergeChecks, PrChecks } from '../shared/types';

/**
 * CI against main's own (T-0424): which failed checks of a PR main fails the same way, main's red runs offered for
 * repair once per red spell, and the merge policy's waivers put on the PR checks. GitHub is read at a bounded pace:
 * the list of main's runs at most every BASELINE_TTL per repository, and each finished run's jobs and log once.
 */

/** How long a repository's read of main's runs is used before it is read again. */
const BASELINE_TTL = 3 * 60_000;
/** Main's runs read per look: enough to reach the run before the newest of each workflow, and the last pass. */
const RUNS_READ = 20;
/** Finished runs whose failures are kept. */
const RUNS_KEPT = 200;

export interface GhRepo { host: string; owner: string; repo: string }
const slug = (r: GhRepo) => `${r.host}/${r.owner}/${r.repo}`;

/**
 * What failed in each finished run, read once. Keyed by the run and its attempt (main's runs) or the failed job
 * (a PR's check): "Re-run failed jobs" keeps the run id, but gives a new attempt and new jobs.
 */
const failuresOf = new Map<string, Failures>();

async function runFailuresOnce(env: NodeJS.ProcessEnv, r: GhRepo, id: string, workflow: string, key: string): Promise<Failures | null> {
  const known = failuresOf.get(key);
  if (known) return known;
  const view = await run('gh', ['run', 'view', id, '-R', slug(r), '--json', 'jobs'], { env, timeoutMs: 60_000 });
  if (view.code !== 0) { log.warn('ci gate: run view failed', id, view.stderr.trim().slice(0, 200)); return null; }
  let jobs: JobFacts[];
  try { jobs = (JSON.parse(view.stdout) as { jobs?: JobFacts[] }).jobs ?? []; } catch { return null; }
  const failing = jobs.some((j) => j.conclusion && !['success', 'skipped', 'neutral'].includes(j.conclusion.toLowerCase()));
  const logOut = failing ? await run('gh', ['run', 'view', id, '-R', slug(r), '--log-failed'], { env, timeoutMs: 120_000 }) : null;
  // Not readable yet (a run that just ended often has no log for a moment): read again next time, not kept.
  if (logOut && logOut.code !== 0) { log.warn('ci gate: failed log not read', id, logOut.stderr.trim().slice(0, 200)); return null; }
  const f = runFailures({ workflow, jobs, log: logOut?.stdout ?? null });
  failuresOf.set(key, f);
  if (failuresOf.size > RUNS_KEPT) failuresOf.delete(failuresOf.keys().next().value!);
  return f;
}

interface MainRead { at: number; base: MainBaseline | null; runs: RunFacts[] }
const mainReads = new Map<string, MainRead>();
const reading = new Map<string, Promise<MainRead | null>>();

/** Main's finished runs and its baseline, read again only after BASELINE_TTL. Null when GitHub could not be read. */
export function mainCi(env: NodeJS.ProcessEnv, r: GhRepo, branch: string): Promise<MainRead | null> {
  const key = `${slug(r)}#${branch}`.toLowerCase();
  const had = mainReads.get(key);
  if (had && Date.now() - had.at < BASELINE_TTL) return Promise.resolve(had);
  const going = reading.get(key);
  if (going) return going;
  const p = (async (): Promise<MainRead | null> => {
    const list = await run('gh', ['run', 'list', '-R', slug(r), '-b', branch, '-e', 'push', '-L', String(RUNS_READ), '--json', 'databaseId,attempt,headSha,status,conclusion,workflowName,displayTitle'], { env, timeoutMs: 60_000 });
    if (list.code !== 0) { log.warn('ci gate: run list failed', slug(r), list.stderr.trim().slice(0, 200)); return null; }
    type Row = { databaseId: number; attempt?: number; headSha: string; status: string; conclusion: string; workflowName: string; displayTitle?: string };
    let rows: Row[];
    try { rows = JSON.parse(list.stdout) as Row[]; } catch { return null; }
    const runs: (RunFacts & { attempt: number })[] = rows.filter((x) => x.status === 'completed').map((x) => ({
      id: String(x.databaseId), attempt: x.attempt ?? 1, sha: x.headSha, workflow: x.workflowName, conclusion: x.conclusion, title: x.displayTitle ?? '',
    }));
    // The two newest telling runs of each workflow are what the baseline compares; only failed ones need reading.
    const seen = new Map<string, number>();
    for (const x of runs) {
      if (x.conclusion !== 'success' && x.conclusion !== 'failure') continue;
      const n = seen.get(x.workflow) ?? 0;
      if (n >= 2) continue;
      seen.set(x.workflow, n + 1);
      if (x.conclusion === 'failure') x.failures = (await runFailuresOnce(env, r, x.id, x.workflow, `${x.id}#${x.attempt}`)) ?? {};
    }
    const read = { at: Date.now(), base: mainBaseline(runs), runs };
    mainReads.set(key, read);
    return read;
  })().finally(() => reading.delete(key));
  reading.set(key, p);
  return p;
}

/**
 * The PR checks with how each failed check compares with main (`onMain`, `reading`) and the merge policy's waiver.
 * Only a failing PR is compared, so a green one costs no GitHub call.
 */
export async function withMainCompare(env: NodeJS.ProcessEnv, r: GhRepo, branch: string, checks: Check[], ready: PrChecks, taskId: string): Promise<PrChecks> {
  let out: PrChecks = ready;
  if (ready.ci === 'failing') {
    const main = await mainCi(env, r, branch);
    // A run still going has no failed log yet: its failed checks are compared once it ends.
    const busyRuns = new Set(checks.filter((c) => c.bucket === 'pending' && c.run).map((c) => c.run!.id));
    const pr: Record<string, string[] | null> = {};
    for (const c of checks.filter((x) => x.bucket === 'fail')) {
      if (!c.run) { pr[c.name] = []; continue; }
      if (busyRuns.has(c.run.id)) { pr[c.name] = null; continue; }
      const workflow = c.name.split(' / ')[0];
      const job = /\/job\/(\d+)/.exec(c.url)?.[1] ?? c.name;
      const f = await runFailuresOnce(env, r, c.run.id, workflow, `${c.run.id}:${job}`);
      pr[c.name] = f ? f[checkKey(c.name)] ?? [] : [];
    }
    const cmp = compareToMain(pr, main?.base ?? null);
    out = { ...ready, ...(cmp.onMain.length ? { onMain: cmp.onMain } : {}), ...(cmp.reading.length ? { reading: cmp.reading } : {}) };
  }
  return withWaiver(out, waivers(policies(), store.data.tasks).get(taskId) ?? null);
}

// ── Main turned red: one repair task offered per red spell, by a card the Dispatcher acts on. ──

/**
 * Look at main's newest runs: while it is red and no card was offered in this red spell, offer one repair task. The
 * spell ends with the next passing run, so a later break is offered again. Kept in the saved state over restarts.
 */
export async function checkMainRed(env: NodeJS.ProcessEnv, r: GhRepo, branch: string, repoName: string): Promise<void> {
  const main = await mainCi(env, r, branch);
  if (!main) return;
  // Each workflow on its own: the first one red.
  const red = [...new Set(main.runs.map((x) => x.workflow))].map((w) => redStreak(main.runs, w)).find((x) => x) ?? null;
  const seen = (store.data.mainRed ??= {});
  if (!red) {
    if (seen[repoName]) { delete seen[repoName]; store.changed(); }
    return;
  }
  if (repairOffer(seen[repoName], red) === 'same') {
    // The spell's start came into the runs read: keep it, so a later spell is told apart.
    if (red.known && !seen[repoName].known) { seen[repoName] = { ...seen[repoName], sha: red.sha, known: true }; store.changed(); }
    return;
  }
  // What the newest red run fails: just broken, main's baseline (two runs) has none of it yet.
  const newest = main.runs.find((x) => x.conclusion === 'failure' && x.sha && x.failures);
  const failing = failingList(newest?.failures ?? {});
  const short = red.sha.slice(0, 8);
  const cause = `${short}${red.title ? ` "${red.title}"` : ''}`;
  const create = t('ci.repair.create');
  const title = t('ci.repair.q', { repo: repoName });
  const card = createDecision({
    source: 'dispatcher', workerId: null, taskId: null, title,
    detail: [`${t('ci.repair.cause')}: ${red.known ? '' : '≤ '}${cause}`, `${t('ci.repair.runs')}: ${red.runs}`, ...failing.map((x) => `- ${x}`)].join('\n'),
    code: null, questionKey: null, msgs: [], userOnly: false,
    options: rankOptions([{ label: create }, { label: t('ci.repair.skip') }], create),
    reason: dispatcherReason(t, t('ci.repair.why', { n: red.runs })),
    brief: dispatcherBrief({ what: t('ci.repair.what', { cause }), why: t('ci.repair.why', { n: red.runs }), risk: '', outcome: '' }),
  });
  seen[repoName] = { sha: red.sha, known: red.known, card: card.id, at: nowIso() };
  store.changed();
  store.pushUpdate(`CI on ${repoName}'s ${branch} is red for ${red.runs} run(s) in a row since ${red.known ? '' : 'at least '}${cause}. Failing on ${branch}: ${failing.join('; ') || 'not readable (no test names in the logs)'}. The card "${title}" asks the user whether to create one repair task. If the answer is "${create}", create one code task on ${repoName} to make those checks pass on ${branch} again (start from the cause commit; effort medium), and no other task for the same failures.`);
}

// ── The merge policy: kept in the saved state, read by the PR checks, the Dispatcher and the Workers. ──

/** The policies in force now; ended ones are dropped from the saved state. */
export function policies(): MergePolicy[] {
  const live = livePolicies(store.data.mergePolicy, Date.now(), store.data.tasks);
  if (live.length !== (store.data.mergePolicy ?? []).length) { store.data.mergePolicy = live; store.changed(); }
  return live;
}

/** Put each task's waiver on its PR checks as the policy has it now (a policy set, cleared or ended). */
export function applyWaivers(): boolean {
  const w = waivers(policies(), store.data.tasks);
  let changed = false;
  for (const x of store.data.tasks) {
    if (!x.prChecks) continue;
    const next = withWaiver(x.prChecks, w.get(x.id) ?? null);
    if (next !== x.prChecks) { x.prChecks = next; changed = true; }
  }
  if (changed) store.changed();
  return changed;
}

/** Waive CI for one task's PR (until it is merged, a week at most) or for every PR until the end of today. */
export function waiveCi(scope: 'task' | 'today', taskId: string | undefined, by: CiWaiver['by']): CiWaiver {
  const now = new Date();
  const until = scope === 'today' ? endOfDay(now) : new Date(now.getTime() + TASK_WAIVER_DAYS * 864e5).toISOString();
  const p: CiWaiver = { scope, ...(scope === 'task' ? { taskId } : {}), until, by, at: now.toISOString() };
  store.data.mergePolicy = setPolicy(policies(), p);
  store.changed();
  applyWaivers();
  return p;
}

/** CI counts again: for one task's PR, or today's waiver. */
export function unwaiveCi(scope: 'task' | 'today', taskId?: string) {
  store.data.mergePolicy = clearPolicy(policies(), scope, taskId);
  store.changed();
  applyWaivers();
}

/** Which checks the merge queue runs on what it merges (T-0659), for one repository or all (null), until set again. */
export function setMergeChecks(checks: MergeChecks, repo: string | null, by: ChecksPolicy['by']) {
  store.data.mergePolicy = setChecks(policies(), { repo, checks, by, at: nowIso() });
  store.changed();
}

/** The merge queue runs no tests for the repository now: the merge policy is build only (T-0659). */
export const buildOnly = (repo: string | null | undefined) => checksFor(policies(), repo) === 'build';
