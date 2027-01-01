// The full run after build-only merges (T-0675, rules in shared/fullRun.ts): what the merge queue merged on its build
// alone is noted here, and once no code task of the repository is open the app runs every check once on the default
// branch, in a worktree of its own (main/mergeTests.ts), and sets the merge checks back to full. A failure becomes one
// repair task. The records are saved, so a run cut off by a restart is counted and made again, and a commit that had its
// run gets no second one.

import fs from 'node:fs';
import path from 'node:path';
import { fetchMerged } from './afterMerge';
import { buildOnly, setMergeChecks } from './ciGate';
import { checkMs } from './cpuLimit';
import { withdraw } from './decisions';
import { t } from './i18n';
import { log } from './log';
import { postHeld, stuckWhy } from './mergeHoldCard';
import { checksBusy, fullRunKey, onChecksIdle, startFullRun, startedMs, testForget, testResult, type CheckGit } from './mergeTests';
import { flushNow, store } from './store';
import { nowIso, run } from './util';
import { compareScreens } from './visualCheck';
import { afterRun, again, alreadyTested, askedFor, begun, dropped, errorLines, fullRunStep, mayRetry, noteMerge, openWork, repairPrompt, repairTitle, sameFailure, settled, shortSha, untestedMerge, type FullRunResult } from '../shared/fullRun';
import { baseRefFull } from '../shared/localRepo';
import { cutOff, triedAgain, unfinishedText } from '../shared/mergeRetry';
import { VISUAL_MAX_MS, VISUAL_OUT, VISUAL_SCRIPT, VISUAL_TRIES, visualRelevant } from '../shared/visualGate';
import type { Decision, FullRun, MergeQueueEntry, Repo, Task, UnfinishedCheck } from '../shared/types';

interface Hooks {
  /** Make the repair task. `created` is called with it before anything else happens to it. */
  repair(a: { title: string; prompt: string; repo: string }, created: (task: Task) => void): Promise<unknown>;
  /** The merge queue may go on: the run left the checks free, and the policy may have changed. */
  runQueue(): void;
}

/** How long nothing may be open before the run starts: the next task of a batch is often made right after a merge. */
const quietMs = () => Number(process.env.OMA_FULL_RUN_QUIET_MS ?? 60_000);
/** When the default branch could not be read (offline), it is tried again after this long. */
const AGAIN_MS = 5 * 60_000;
/** Changes come in bursts: the records are looked at once for all of one. */
const LOOK_MS = 200;

let hooks: Hooks | null = null;
/** When each repository's run may start. fault: put off, as its branch could not be read. */
const due = new Map<string, { at: number; fault?: boolean }>();
/** Repositories whose run is being prepared. */
const going = new Set<string>();
let timer: { at: number; id: NodeJS.Timeout } | null = null;

const rec = (repo: string): FullRun | undefined => store.data.fullRuns?.[repo];
function put(repo: string, r: FullRun | null) {
  const all = { ...(store.data.fullRuns ?? {}) };
  if (r) all[repo] = r; else delete all[repo];
  store.data.fullRuns = all;
  store.changed();
}

const cardsOf = (repo: string) => store.data.decisions.filter((d) => d.status === 'pending' && d.fullRun?.repo === repo);
const stepOf = (repo: string) => fullRunStep(rec(repo), { buildOnly: buildOnly(repo), open: openWork(repo, store.data.tasks, store.data.mergeQueue ?? []) });

/** A queue entry whose task is merged: noted when that was into the default branch on its build alone. Twice is once. */
export function recordUntested(e: MergeQueueEntry, task: Pick<Task, 'id' | 'title' | 'repo' | 'prState' | 'mergeCommit'>) {
  const repo = task.repo ? store.repo(task.repo) : undefined;
  const m = repo && untestedMerge(e, task);
  if (m) recordMerge(repo, task, m.at, m.from);
}

function recordMerge(repo: Repo, task: Pick<Task, 'id' | 'title'>, at: { pr: string } | { commit: string }, from: string) {
  put(repo.name, noteMerge(rec(repo.name), { taskId: task.id, title: task.title, ...at, at: nowIso() }, from, nowIso(), { cardOpen: !!cardsOf(repo.name).length, buildOnly: buildOnly(repo.name) }));
}

function lookAt(at: number) {
  if (!hooks || (timer && timer.at <= at)) return;
  if (timer) clearTimeout(timer.id);
  timer = { at, id: setTimeout(() => { timer = null; look(); }, Math.max(0, at - Date.now())) };
  timer.id.unref();
}

/** Something changed: worth a look only while a merge waits for its run. */
const changed = () => {
  if (Object.values(store.data.fullRuns ?? {}).some((r) => r.merges.length)) lookAt(Date.now() + LOOK_MS);
};

/** Go over the records: drop a run nobody wants any more, start one whose time has come. */
function look() {
  if (!hooks) return;
  for (const name of Object.keys(store.data.fullRuns ?? {})) {
    const repo = store.repo(name);
    const step = repo ? stepOf(name) : 'none';
    if (step === 'drop') {
      log.info('full run: not needed, the merge checks were set back to full', name);
      for (const d of cardsOf(name)) withdraw(d.id);
      put(name, dropped(rec(name)!, nowIso()));
    }
    if (step !== 'run') { due.delete(name); continue; }
    const d = due.get(name) ?? { at: Date.now() + quietMs() };
    due.set(name, d);
    if (d.at > Date.now()) lookAt(d.at);
    // While a check of the merge queue is on, its end calls here again (onChecksIdle).
    else if (!checksBusy() && !going.has(name)) void begin(repo!);
  }
}

/** Start the run on the default branch as it is now. */
async function begin(repo: Repo) {
  const name = repo.name;
  const later = (why: string) => {
    log.warn('full run: put off', name, why);
    due.set(name, { at: Date.now() + AGAIN_MS, fault: true });
    lookAt(Date.now() + AGAIN_MS);
  };
  going.add(name);
  try {
    const git = (args: string[]) => run('git', args, { cwd: repo.path, timeoutMs: 60_000 });
    const commitOf = async (ref: string) => {
      const r = await git(['rev-parse', '--verify', '-q', `${ref}^{commit}`]);
      return r.code === 0 ? r.stdout.trim() || null : null;
    };
    const tip = (await fetchMerged(repo)) ? await commitOf(baseRefFull(repo)) : null;
    if (!tip) return later('the default branch could not be read');
    const since = rec(name)?.from;
    const from = (since ? await commitOf(since) : null) ?? (await commitOf(`${tip}~1`)) ?? tip;
    const files = (await git(['diff', '--name-only', '--no-renames', from, tip, '--'])).stdout.split(/\r?\n/).filter(Boolean);
    // Nothing is awaited from here on: work that began while git ran holds the run back.
    if (!hooks || stepOf(name) !== 'run' || checksBusy()) return;
    const r = rec(name)!;
    if (alreadyTested(r, tip)) {
      log.info('full run: tested already', name, tip);
      put(name, dropped(r, nowIso()));
      backToFull(name);
      return;
    }
    due.delete(name);
    put(name, begun(r, tip, nowIso()));
    // On disk first, so a restart in the middle knows of the run and counts it.
    if (!flushNow() && !store.readOnly) { put(name, r); return later('the state could not be saved'); }
    log.info('full run: started', name, tip, `${r.merges.length} merges since ${from}`);
    const extra = (dir: string, g: CheckGit, signal: AbortSignal) => screens(repo, dir, { from, commit: tip, files }, g, signal);
    if (!startFullRun(repo, { commit: tip, base: from, extra }, () => void finish(name, tip))) put(name, r);
  } catch (e) {
    later((e as Error).message);
  } finally {
    going.delete(name);
  }
}

/** The screen comparison of the whole batch, when it touched the UI. One that could not compare runs once more (T-0569). */
async function screens(repo: Repo, dir: string, a: { from: string; commit: string; files: string[] }, git: CheckGit, signal: AbortSignal): Promise<FullRunResult | null> {
  if (!visualRelevant(a.files)) return null;
  const cmd = `npm run ${VISUAL_SCRIPT}`;
  const compare = () => compareScreens(repo, dir, { base: a.from, files: a.files, label: `${repo.name} ${a.commit}` }, git, signal);
  let v = await compare();
  for (let n = 1; n < VISUAL_TRIES && v.state === 'error' && !v.timedOut && !signal.aborted; n++) {
    fs.rmSync(path.join(dir, VISUAL_OUT), { recursive: true, force: true });
    if ((await git(['reset', '-q', '--hard', a.commit], dir)).code !== 0) break;
    v = await compare();
  }
  if (v.state === 'diff') {
    const tests = [...(v.outside ?? []), ...(v.lost ?? [])];
    return { state: 'fail', cmd, tail: `Screens that differ from their pictures: ${tests.join(', ')}`, tests };
  }
  if (v.state !== 'error') return null;
  const unfinished: UnfinishedCheck | undefined = v.timedOut ? { by: 'limit', cmd, minutes: Math.round(checkMs(VISUAL_MAX_MS) / 60_000) } : undefined;
  return { state: 'error', cmd, detail: unfinished ? unfinishedText(unfinished) : `${cmd}: ${v.detail ?? 'failed'}`, ...(unfinished ? { unfinished } : {}) };
}

/** Whether the checks were build only until now. Only this repository's: the others under "*" keep theirs. */
function backToFull(name: string): boolean {
  if (!buildOnly(name)) return false;
  setMergeChecks('full', name, 'app');
  return true;
}

/** The run of `commit` ended. */
async function finish(name: string, commit: string) {
  const key = fullRunKey(name, commit);
  const found = testResult(key);
  testForget(key);
  const repo = store.repo(name);
  const r = rec(name);
  // Removed meanwhile, or not the run the record is about.
  if (!found || !repo || r?.phase !== 'testing' || r.commit !== commit) return;
  // A commit tested as it is has no conflict and no card of its own about the e2e files: an error like any other.
  const x: FullRunResult = found.state === 'conflict' || found.state === 'e2eError' ? { state: 'error', detail: found.state } : found;
  switch (afterRun(x)) {
    case 'pass': passed(repo, r, x.state === 'skip'); break;
    case 'repair':
      if (x.state === 'fail' || x.state === 'error') await repair(repo, r, { cmd: x.cmd, tests: x.tests ?? [], output: x.tail, ...(x.state === 'error' ? { detail: x.detail } : {}) });
      break;
    case 'retry':
    case 'ask': if (x.state === 'error') notDone(repo, r, x.detail, x.unfinished); break;
  }
  flushNow();
  hooks?.runQueue();
}

const count = (n: number) => `${n} merge${n === 1 ? '' : 's'}`;
/** The row names the repository and the commit that was tested. */
const about = (repo: Repo, commit: string) => ({ title: `${repo.name} ${shortSha(commit)}` });

function passed(repo: Repo, r: FullRun, nothing: boolean) {
  const commit = r.commit!;
  put(repo.name, settled(r, nowIso()));
  const back = backToFull(repo.name);
  const args = { repo: repo.name, commit: shortSha(commit) };
  store.event(t(nothing ? 'ev.fullNone' : back ? 'ev.fullPassBack' : 'ev.fullPass', args), { k: 'fullPass', ...about(repo, commit) });
  store.pushUpdate(`[Merge policy] ${nothing ? `${repo.name} has no checks to run` : `The full checks of ${repo.name} passed on ${repo.defaultBranch} at ${commit}`}, for the ${count(r.taken ?? r.merges.length)} made on the build alone.${back ? ' Its merge checks are full again.' : ''}`);
}

/** A try that said nothing of the commit: once more by itself where that may help, then a card asks (shared/mergeRetry.ts). */
function notDone(repo: Repo, r: FullRun, detail: string, unfinished?: UnfinishedCheck) {
  const next = triedAgain(r, nowIso());
  log.info(`full run: did not finish (try ${next.unfinished})`, repo.name, r.commit ?? '', detail);
  if (unfinished && mayRetry(next)) {
    due.set(repo.name, { at: Date.now() });
    put(repo.name, next);
    return;
  }
  put(repo.name, askedFor(next, detail, nowIso(), unfinished));
  postHeld({ fullRun: { repo: repo.name, commit: r.commit! } }, {
    title: t(unfinished ? 'mq.full.q' : 'mq.full.qError', { repo: repo.name }),
    where: `${repo.defaultBranch} ${shortSha(r.commit!)}`,
    why: unfinished ? stuckWhy(unfinished) : detail,
    // In the order answerFullRunCard reads them.
    options: [t('mq.stuck.again'), t('mq.full.repair')],
    what: t('mq.full.what', { repo: repo.name }),
    risk: t('mq.full.risk'),
  });
}

/** What a run found, or what stopped it when the user asked for a repair. */
interface Found { cmd?: string; tests: string[]; output?: string; detail?: string; stuck?: boolean }

/** One task repairs it, and the checks are full again; the same failure as last time gets no second one. */
async function repair(repo: Repo, r: FullRun, f: Found) {
  const name = repo.name;
  const commit = r.commit!;
  const what = { cmd: f.cmd ?? '', tests: f.tests, lines: errorLines(f.output ?? '') };
  const args = { repo: name, commit: shortSha(commit) };
  const facts = `The full checks of ${name} ${f.stuck ? 'did not finish' : 'failed'} on ${repo.defaultBranch} at ${commit}${f.cmd ? ` (${f.cmd})` : ''}, for the ${count(r.taken ?? r.merges.length)} made on the build alone.`;
  const say = (text: string, news: string, task?: string) => {
    const back = backToFull(name);
    store.event(text, { k: 'fullFail', ...about(repo, commit), ...(task ? { task } : {}) });
    store.pushUpdate(`[Merge policy] ${facts} ${news}${back ? ' Its merge checks are full again.' : ''}`);
  };
  const prev = r.failure;
  if (prev && sameFailure(prev, what, store.task(prev.taskId), r.since)) {
    put(name, settled(r, nowIso(), prev));
    say(t('ev.fullFailSame', { ...args, id: prev.taskId }), `It is the failure ${prev.taskId} was made for, so no second task was made: tell the user if nobody works on it.`, prev.taskId);
    return;
  }
  const prompt = repairPrompt({ repo, commit, from: r.from, merges: r.merges.slice(0, r.taken ?? r.merges.length), cmd: f.cmd, tests: f.tests, detail: f.detail, output: f.output });
  let made = false;
  try {
    await hooks!.repair({ title: repairTitle(repo, commit), prompt, repo: name }, (task) => {
      // With the task in one write: a stop of the app here leaves either both or neither.
      made = true;
      put(name, settled(rec(name) ?? r, nowIso(), { ...what, taskId: task.id }));
      say(t(f.stuck ? 'ev.fullStuck' : 'ev.fullFail', { ...args, id: task.id }), `${task.id} "${task.title}" repairs it; do not make another task for it.`, task.id);
      flushNow();
    });
  } catch (e) {
    log.warn('full run: repair task', name, (e as Error).message);
    // Made but not started: it shows as failed, with its reason.
    if (made) return;
    put(name, settled(rec(name) ?? r, nowIso()));
    say(t('ev.fullFailNoTask', args), `A task to repair it could not be made (${(e as Error).message}). Make one with this text:\n${prompt}`);
  }
}

/** The answer on the card of a run that did not finish: run it again, or a task to find out why; neither when words came with
 * the answer (`back`, T-0682). `heard`: as the Dispatcher hears it. */
export function answerFullRunCard(d: Decision, answer: string, back = false): { heard: string } {
  const { repo: name, commit } = d.fullRun!;
  const repo = store.repo(name);
  const r = rec(name);
  if (!repo || r?.phase !== 'asked' || r.commit !== commit) return { heard: `${answer} (nothing was done: that full run is not waiting any more)` };
  // No card is left then, so the Dispatcher hears how each of the two is done.
  if (back) return { heard: `${answer} (not done yet: the user wrote words with it, so nothing ran and no task was made; follow the words: set_merge_policy with checks "build" for ${name} runs its full checks again, checks "full" ends the wait without them, and a repair task is one you create)` };
  switch (d.options.findIndex((o) => o.label === answer)) {
    case 0:
      due.set(name, { at: Date.now() });
      put(name, again(r, nowIso()));
      return { heard: `${answer} (the app runs the full checks of ${name} again)` };
    case 1: {
      const u = r.stopped?.unfinished;
      void repair(repo, r, { cmd: u?.cmd, tests: u?.file ? [u.file] : [], output: u?.out, detail: r.stopped?.detail, stuck: true }).then(() => { flushNow(); hooks?.runQueue(); });
      return { heard: `${answer} (the app makes a task for it, and the merge checks of ${name} are full again)` };
    }
    default: return { heard: `${answer} (the full checks of ${name} are not run again by themselves until something more is merged there)` };
  }
}

export const fullRuns = {
  start(h: Hooks) {
    hooks = h;
    onChecksIdle(changed);
    store.off('changed', changed);
    store.on('changed', changed);
    // A run the last start of the app was in: it has no result.
    for (const [name, r] of Object.entries(store.data.fullRuns ?? {})) {
      const repo = store.repo(name);
      if (repo && cutOff(r, startedMs())) notDone(repo, r, unfinishedText({ by: 'restart' }), { by: 'restart' });
    }
    changed();
  },
  /** The app is quitting: nothing more starts. A run going on ends with main/mergeTests.ts stopMergeChecks. */
  stop() {
    hooks = null;
    if (timer) clearTimeout(timer.id);
    timer = null;
    due.clear();
  },
  /** Build only was set once more, for one repository or all (null): a run that waits for an answer with no card left starts over. */
  startOver(name: string | null) {
    for (const [n, r] of Object.entries(store.data.fullRuns ?? {})) if ((name === null || n === name) && r.phase === 'asked' && !cardsOf(n).length) put(n, again(r, nowIso()));
  },
  /** A removed repository's record goes, with the card about it. */
  forget(name: string) {
    for (const d of cardsOf(name)) withdraw(d.id);
    due.delete(name);
    if (rec(name)) put(name, null);
  },
  /** A run is on now. */
  get running(): boolean {
    return Object.values(store.data.fullRuns ?? {}).some((r) => r.phase === 'testing');
  },
  /** 1 while a run is on or about to start: a restart or the sleep would cut it off. Not while one is put off. */
  get commands(): number {
    return this.running || Object.keys(store.data.fullRuns ?? {}).some((name) => !due.get(name)?.fault && !!store.repo(name) && stepOf(name) === 'run') ? 1 : 0;
  },
};
