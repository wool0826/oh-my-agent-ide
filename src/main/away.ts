// Away mode (T-0316): while it is on, new decisions go through the policy in shared/awayMode.ts. What it allows is
// answered at once, what the Dispatcher judges is answered once it has, and the rest waits for the user as usual. A
// permission never waits (T-0717): what is not allowed or judged is refused, and the Worker goes on without it.
import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { store } from './store';
import { loadSettings, updateSettings } from './settings';
import { accounts } from './accounts';
import { answer, gateDecisions, onDecisionSettled, releaseDecision, sayDecision } from './decisions';
import { applyStep, partsShown } from '../shared/decisionParts';
import { judgeDecision } from './agents/awayJudge';
import { t } from './i18n';
import { log } from './log';
import { outputRoot } from './paths';
import { ghEnv, ghTarget } from './repos';
import { parseChecks, readiness, type RollupItem } from './prchecks';
import { nowIso, oneLine, run } from './util';
import {
  type AwayAct, type AwayChoice, type AwayFolders, type AwayInput, type AwayOwn, type AwayVerdict, AwayFlights, awayCardAnswered, awayExpired, awayMergeRef, awayOwnBranch, awayPathWords, awayUntil,
  awayVerdict, cleanAwayHours, endRun, insideDir, insideWork, lateJudgment, refusalText, refusedForUser, withEntry, withHeld,
} from '../shared/awayMode';
import { sessionHosts } from '../shared/ghHost';
import { answerLabel } from '../shared/grants';
import { mockupNote } from '../shared/mockupPick';
import { branchPrOwned, type ListedPr } from '../shared/prOwner';
import { cardRequest } from '../shared/requests';
import { shellOf } from '../shared/shellWords';
import { askLine, decisionName } from '../shared/workerState';
import { DENY, type AwayMark, type AwayRun, type AwayView, type Decision, type PrChecks, type Task } from '../shared/types';

const kept = () => (store.data.away ??= { on: null, last: null });
let timer: NodeJS.Timeout | null = null;
/** One judge at a time for a decision (decision 367): Away turned off and on again does not start a second one. */
const flights = new AwayFlights();
/** The call each open permission card is about, so turning Away on settles it by the same rules (T-0717). */
const acts = new Map<string, AwayAct>();

function arm() {
  if (timer) clearTimeout(timer);
  timer = null;
  const until = kept().on?.until;
  if (!until) return;
  // A timer holds at most about 24 days; the half-minute check covers anything past that and a computer that slept.
  timer = setTimeout(check, Math.min(2 ** 31 - 1, Math.max(0, Date.parse(until) - Date.now())));
  timer.unref?.();
}

/** No account can start anything now (each at its limit, paused or off): Away settles nothing. */
const paused = () => accounts.allLimited();
/** Whether Away was found paused: when that ends, what it held meanwhile is looked at again. */
let wasPaused = false;
let liftTimer: NodeJS.Timeout | null = null;

/** Ends the run when its time is up; when a pause for usage limits is over, takes what came in during it (T-0387 F4). */
function check() {
  if (awayExpired(kept().on, Date.now())) { end(); return; }
  const now = !!kept().on && paused();
  if (wasPaused && !now) retake();
  wasPaused = now;
  if (now) armLift();
}

/** A check just after the first account is free again, so what waited is not left for the half-minute check. */
function armLift() {
  if (liftTimer) return;
  const w = accounts.wait();
  if (!w || w.kind === 'off') return;
  liftTimer = setTimeout(() => { liftTimer = null; check(); }, Math.min(2 ** 31 - 1, Math.max(0, w.at - Date.now()) + 1000));
  liftTimer.unref?.();
}

/** The plans, Worker questions and Dispatcher cards held for the user in this run, taken again as if they came in now. */
function retake() {
  const run = kept().on;
  if (!run) return;
  for (const d of [...store.data.decisions]) {
    if (d.status === 'pending' && !d.away?.judging && run.held.includes(d.id) && retakable(d)) take(d, null, true);
  }
}

const retakable = (d: Decision) => d.source === 'plan' || d.source === 'question' || d.source === 'dispatcher';

function setRun(run: AwayRun) {
  kept().on = run;
  store.changed();
}

/** Away ended: by the user, or because its time is up. The run stays as the last one until the user marks it seen. */
function end() {
  const run = kept().on;
  if (!run) return;
  // Decisions still being judged go to the user now, and the digest lists them as waiting.
  const judging = store.data.decisions.filter((d) => d.status === 'pending' && d.away?.judging);
  kept().on = null;
  kept().last = endRun(judging.reduce((r, d) => withHeld(r, d.id), run), nowIso());
  wasPaused = false;
  if (liftTimer) clearTimeout(liftTimer);
  liftTimer = null;
  arm();
  told(false);
  for (const d of judging) { d.away = null; releaseDecision(d); }
  log.info('away: off', kept().last?.endedAt);
  store.changed();
}

/** The Dispatcher hears that Away went on or off with its next turn, and its limits for turns of its own follow (T-0335). */
function told(on: boolean) {
  const until = kept().on?.until;
  // Emitted first: the Dispatcher wakes for news already waiting, not for this notice alone.
  store.emit('away', on);
  store.pushUpdate(on
    ? `The user turned Away on${until ? ` until ${new Date(until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}: decide ordinary choices yourself from now on (see "[Away]").`
    : 'The user is back: Away is off. Ask with request_decision as usual.');
}

/** What an answer reads as in a Worker's conversation. */
const shown = (d: Decision, ans: string) => (d.source === 'permission' ? answerLabel(t, ans) : d.source === 'plan' ? t('log.awayPlan') : ans);

/**
 * The decision is settled for the user: recorded with it, in the run, and in the Worker's conversation. One of the
 * Dispatcher's own cards goes in the chat as a user's answer does; settled after its turn ended (`late`), the
 * Dispatcher hears it in a turn of its own.
 */
function settle(d: Decision, ans: string, mark: AwayMark, late: boolean) {
  const { by, userOnly } = mark;
  const reason = mark.reason ?? null;
  d.away = mark;
  // A card with several questions keeps the recommendations it was settled with (T-0500).
  if (d.parts?.length) d.parts = applyStep(d, { act: 'rec' })?.parts ?? d.parts;
  // Every plan card is titled "Plan review": its own first line says which one it was.
  const title = d.source === 'plan' ? askLine(d) : d.title;
  const run = kept().on;
  if (run) setRun(withEntry(run, { id: d.id, source: d.source, workerId: d.workerId, taskId: d.taskId, title, code: d.code, at: nowIso(), by, answer: ans, reason, ...(userOnly ? { userOnly } : {}) }));
  if (d.workerId) {
    const what = oneLine(d.source === 'permission' ? d.code ?? title : title, 140);
    store.log(d.workerId, 'auto', by === 'dispatcher'
      ? t('log.awayJudged', { what, a: shown(d, ans), why: reason || '—' })
      : reason ? t('log.awayRefused', { what, a: shown(d, ans), why: reason }) : t('log.awayRule', { what, a: shown(d, ans) }));
  }
  answer(d.id, ans, late);
  if (d.source === 'dispatcher') {
    sayDecision(t('awm.decided', { q: oneLine(decisionName(d), 80), a: d.parts?.length ? partsShown(d.parts) : ans }), d, ans, 'away');
    const mockup = mockupNote(d, ans, store.data.tasks);
    if (late) store.pushUpdate(awayCardAnswered(d.title, ans, reason) + (mockup ? `\n${mockup}` : ''), true, undefined, cardRequest(d));
  }
}

function hold(d: Decision) {
  const run = kept().on;
  if (run) setRun(withHeld(run, d.id));
}

/** A permission is refused, with why in a few words: no card waits for the user (T-0717). */
function refuse(d: Decision, v: Parameters<typeof refusalText>[1], late: boolean) {
  settle(d, DENY, { by: 'rule', reason: refusalText(t, v), ...(refusedForUser(v.why) ? { userOnly: true } : {}), ...(v.lock ? { lock: v.lock } : {}) }, late);
}

/**
 * The Dispatcher judges the decision; when it cannot, a permission is refused and any other decision goes to the
 * user. A result that comes back after the decision was settled, or after Away ended or started over, is dropped.
 */
async function judge(d: Decision, act: AwayAct | null, token: number) {
  const since = kept().on?.since;
  d.away = { by: 'dispatcher', judging: true };
  store.changed();
  const r = await judgeDecision(d, act).catch((e) => { log.warn('away judge', (e as Error).message); return null; });
  const mine = flights.finish(d.id, token);
  const cur = store.data.decisions.find((x) => x.id === d.id);
  const next = lateJudgment({ mine, pending: cur?.status === 'pending', since, runSince: kept().on?.since, ok: !!r });
  if (!cur || next === 'drop') return;
  if (next === 'release' || !r) {
    if (cur.source === 'permission') refuse(cur, { why: paused() ? 'limit' : 'failed' }, true);
    else if (cur.away?.judging) {
      cur.away = null;
      hold(cur);
      releaseDecision(cur);
      store.changed();
    }
    return;
  }
  settle(cur, r.answer, { by: 'dispatcher', reason: r.reason || null, ...(r.userOnly ? { userOnly: true } : {}) }, true);
}

/** The folder with its links followed, or null when it is not there. */
const realDir = (p: string) => { try { return realpathSync.native(p); } catch { return null; } };

/**
 * The Worker's folders besides its worktree: its workspace, and the temp folder, where its scratchpad is. On Windows
 * only Git Bash takes `/tmp` for it: a file tool or PowerShell would write to `C:\tmp`.
 */
function otherFolders(workerId: string | null, tool: string): string[] {
  const temp = [tmpdir(), realDir(tmpdir()), ...(process.platform !== 'win32' ? ['/tmp', '/private/tmp'] : shellOf(tool) === 'bash' ? ['/tmp'] : [])];
  return [...new Set([workerId ? outputRoot(workerId) : null, ...temp].filter((p): p is string => !!p))];
}

/** A path as Node opens it: Git Bash writes the temp folder as `/tmp` and a drive as `/c/`. */
function onDisk(p: string): string {
  if (process.platform !== 'win32') return p;
  return p.replace(/^\/tmp(?=\/|$)/, () => tmpdir()).replace(/^\/([A-Za-z])(?=\/|$)/, '$1:');
}

/**
 * A path of the call that is inside the Worker's folders as written but leads out of them through a link: each word
 * that names something on disk (or the nearest folder above it that exists) is looked up with realpath. A relative
 * word is looked up from the worktree and from each other folder of the Worker's the line names (`cd` there).
 */
function escapes(act: AwayAct): boolean {
  if (!act.cwd) return false;
  const root = realDir(act.cwd);
  if (!root) return false;
  const real: AwayFolders = { cwd: root, also: (act.also ?? []).map((p) => realDir(onDisk(p))).filter((p): p is string => !!p), session: act.session };
  const words = awayPathWords(act.tool, act.input).filter((w) => insideWork(act, w));
  const bases = [act.cwd, ...words.filter((w) => !insideDir(act.cwd, w)).map(onDisk)];
  for (const w of words) {
    for (const base of bases) {
      let p = resolve(base, onDisk(w));
      while (!existsSync(p) && dirname(p) !== p) p = dirname(p);
      const at = realDir(p);
      if (at && !insideWork(real, at)) return true;
    }
  }
  return false;
}

/** Why the Dispatcher recommended the option it is settled with: its own reason on the card, or "Recommended option". */
function cardWhy(d: Decision): string {
  const why = d.reason?.why?.trim();
  return why && why !== t('why.dispatcherDefault') ? why : t('awm.v.recommended');
}

/** The branch checked out in the worktree, read at once (a few ms), or null. */
function branchNow(cwd: string): string | null {
  try {
    const out = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, encoding: 'utf8', timeout: 2000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return out && out !== 'HEAD' ? out : null;
  } catch {
    return null;
  }
}

/**
 * The task's own branch for a push or a merge (T-0518), read when the call comes in: a PR it made or a branch it
 * pushed earlier in the same turn is on record only when the turn ends, so the branch checked out now tells.
 */
function ownOf(task: Task | null, act: AwayAct | null): AwayOwn | null {
  if (!task || !act?.cwd) return null;
  const branch = awayOwnBranch(task, task.repo ? store.repo(task.repo)?.defaultBranch : null);
  if (!branch || !/\b(push|merge)\b/.test(String((act.input as { command?: unknown } | null)?.command ?? ''))) return null;
  return { branch, current: branchNow(act.cwd) };
}

const repoOf = (task: Task | null) => (task?.repo ? store.repo(task.repo) ?? null : null);

/**
 * The open PR `ref` names when it is the task's own (its repository, its branch, not a fork's), with its checks now, and
 * the host the repository is on: of an ssh alias gh has to say it (T-0728).
 */
async function ownOpenPr(task: Task, cwd: string, ref: string): Promise<{ url: string; checks: PrChecks; host: string | null } | null> {
  const repo = repoOf(task);
  const r = await run('gh', ['pr', 'view', ref, '--json', 'url,state,headRefName,isCrossRepository,mergeable,reviewDecision,statusCheckRollup'], { cwd, env: ghEnv(repo), timeoutMs: 60_000 });
  if (r.code !== 0) return null;
  let j: ListedPr & { mergeable?: string; reviewDecision?: string; statusCheckRollup?: RollupItem[] };
  try { j = JSON.parse(r.stdout); } catch { return null; }
  if (j.state !== 'OPEN' || !repo || !branchPrOwned(j, task, repo)) return null;
  return { url: j.url, checks: readiness(parseChecks(j.statusCheckRollup), j.mergeable, j.reviewDecision), host: sessionHosts((await ghTarget(repo))?.host).folder };
}

/**
 * A merge whose PR is not on record yet, or whose checks are not (T-0518): the PR is looked up by what the line names,
 * and when it is the task's own open PR the merge goes by its checks now. Anything else is refused (`v` says why).
 */
async function lookUpMerge(d: Decision, x: AwayInput, refused: Refusal, task: Task, ref: string, token: number) {
  const since = kept().on?.since;
  d.away = { by: 'rule', judging: true };
  store.changed();
  const pr = await ownOpenPr(task, x.act!.cwd!, ref).catch((e) => { log.warn('away merge lookup', (e as Error).message); return null; });
  const mine = flights.finish(d.id, token);
  const cur = store.data.decisions.find((y) => y.id === d.id);
  // Read again: an account may have hit its limit, or the branch changed, while gh answered.
  const v = pr ? awayVerdict(d, { ...x, limited: paused(), own: ownOf(task, x.act ?? null), prUrl: pr.url, pr: pr.checks, hosts: { named: x.hosts?.named ?? null, folder: pr.host } }) : refused;
  const next = lateJudgment({ mine, pending: cur?.status === 'pending', since, runSince: kept().on?.since, ok: true });
  if (!cur || next === 'drop') return;
  if (v.kind === 'auto') log.info(`away: ${task.id} merges its own PR ${pr!.url} on ${x.own?.branch}`);
  carryOut(cur, x.act ?? null, v, true);
}

type Refusal = Extract<AwayVerdict, { kind: 'refuse' }>;

/** Does what the verdict says. False when the decision is left to the user. */
function carryOut(d: Decision, act: AwayAct | null, v: AwayVerdict, late: boolean): boolean {
  if (v.kind === 'auto') { settle(d, v.answer, { by: v.by ?? 'rule', reason: v.reason === 'recommended' ? cardWhy(d) : null }, late); return true; }
  if (v.kind === 'refuse') { refuse(d, v, late); return true; }
  if (v.kind === 'judge') {
    // A judge from before Away was turned off and on is still out for it: no second one, it waits for the user. A
    // permission does not wait: the new judge takes the place of the one that is out.
    const token = flights.start(d.id, d.source === 'permission');
    if (token !== null) { void judge(d, act, token); return true; }
  }
  hold(d);
  return false;
}

/** A decision as it comes in: true when Away takes it (answered now, or judged and answered later). */
function take(d: Decision, act: AwayAct | null, late: boolean): boolean {
  if (!kept().on) return false;
  if (awayExpired(kept().on, Date.now())) { end(); return false; }
  const task = d.taskId ? store.task(d.taskId) ?? null : null;
  const all = act ? { ...act, also: otherFolders(d.workerId, act.tool), session: d.workerId ? store.worker(d.workerId)?.sessionId : null } : null;
  const real = all ? { ...all, escapes: escapes(all) } : null;
  const limited = paused();
  if (limited) { wasPaused = true; armLift(); }
  const own = d.source === 'permission' ? ownOf(task, real) : null;
  const hosts = sessionHosts(ghEnv(repoOf(task)).GH_HOST);
  const x: AwayInput = { limited, rules: loadSettings().awayRules, act: real, pr: task?.prChecks ?? null, prUrl: task?.prUrl ?? null, own, hosts,
    botPlan: !!task?.botId && store.data.bots?.find((b) => b.id === task.botId)?.permission === 'plan' };
  const v = awayVerdict(d, x);
  // A merge of a PR not on record yet, or whose checks are not: looked up before it is refused (T-0518).
  if (v.kind === 'refuse' && (v.why === 'pr' || v.why === 'ci') && task && real) {
    const ref = awayMergeRef(real, own, hosts.named);
    if (ref) { void lookUpMerge(d, x, v, task, ref, flights.start(d.id, true)!); return true; }
  }
  return carryOut(d, real, v, late);
}

export const away = {
  /** Watches new decisions and the end time. Called once at start, after the state is loaded. */
  init() {
    onDecisionSettled((d) => { acts.delete(d.id); });
    gateDecisions((d, act) => { if (act) acts.set(d.id, act); return take(d, act, false); });
    check();
    // A judge that was out when the app closed never answers: the decision is judged again, or waits for the user (T-0387 F8).
    for (const d of [...store.data.decisions]) {
      if (d.status !== 'pending' || !d.away?.judging) continue;
      d.away = null;
      if (!kept().on || !retakable(d) || !take(d, null, true)) hold(d);
    }
    store.changed();
    arm();
    setInterval(check, 30_000).unref();
  },

  view(): AwayView {
    const a = store.data.away;
    return { on: a?.on ?? null, last: a?.last ?? null, paused: !!a?.on && paused() };
  },

  /** Turns Away on or off. On, the permissions, plans, Worker questions and Dispatcher's cards already waiting are taken as if they came in now. */
  set(on: boolean) {
    if (!on) return end();
    if (kept().on) return;
    const now = Date.now();
    kept().last = null;
    setRun({ since: new Date(now).toISOString(), until: awayUntil(now, loadSettings().awayHours), handled: [], held: [] });
    arm();
    log.info('away: on', kept().on?.until ?? 'until off');
    told(true);
    wasPaused = paused();
    if (wasPaused) armLift();
    for (const d of [...store.data.decisions]) {
      if (d.status !== 'pending') continue;
      if (d.source === 'permission') take(d, acts.get(d.id) ?? null, true);
      else if (retakable(d)) take(d, null, true);
      else hold(d);
    }
  },

  /** The user wrote or answered at the desk while Away is on: the window offers to turn it off (T-0387 F5). */
  userHere() {
    const run = kept().on;
    if (run) setRun({ ...run, here: nowIso() });
  },

  /** How long a run lasts; a run going now is given the new length from when it began. */
  setHours(hours: number) {
    const h = cleanAwayHours(hours);
    updateSettings({ awayHours: h });
    const run = kept().on;
    if (run) { setRun({ ...run, until: awayUntil(Date.parse(run.since), h) }); arm(); check(); } else store.changed();
  },

  setRule(rule: string, choice: AwayChoice) {
    updateSettings({ awayRules: { ...loadSettings().awayRules, [rule]: choice } });
    store.changed();
  },

  /** The return digest was read. */
  seen() {
    kept().last = null;
    store.changed();
  },

  e2e: {
    /** The run's time is up now. */
    expire() {
      const run = kept().on;
      if (!run) return;
      kept().on = { ...run, until: new Date(Date.now() - 1).toISOString() };
      check();
    },
  },
};
