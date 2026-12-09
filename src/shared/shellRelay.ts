// Where a "!" run's result goes when it ends, besides the Dispatcher (T-0314): the Worker that works where it ran.
// The run keeps its receiver (ShellRun.to); main/shell.ts hands the result over, main/agents/workers/messages.ts
// relayShell delivers it, and ui/shell.ts draws the chip and its menu. T-0320: the Worker is told exactly where the
// run was, only a Worker on a task is picked by itself, Settings shellRelay says when, and settleRun decides the end.
import { handOver, SHELL_FOLDED, tailLines } from './shell';
import type { ShellRelayLog, ShellRun, WorkerStatus } from './types';

/** ShellRun.to: the Dispatcher only. */
export const RELAY_DISPATCHER = 'dispatcher';
/** ShellRun.to: the result goes nowhere, not even to the Dispatcher. */
export const RELAY_NONE = 'none';
/** How a relayed result starts, in the Worker's session: a note, not a task (it reopens nothing). */
export const SHELL_RESULT_TAG = '[Shell result]';

/** Settings shellRelay: when a run's result goes on to a Worker by itself. The chip of a run still going overrides it. */
export type RelayWhen = 'always' | 'failed' | 'off';
export const RELAY_WHEN: readonly RelayWhen[] = ['always', 'failed', 'off'];
export const RELAY_WHEN_DEFAULT: RelayWhen = 'failed';
export const cleanRelayWhen = (v: unknown): RelayWhen => (RELAY_WHEN as readonly unknown[]).includes(v) ? v as RelayWhen : RELAY_WHEN_DEFAULT;

/** What the rule reads of a Worker. `open`: it has a task open (shared/currentTask.ts openTask). */
export interface RelayWorker { id: string; repo: string | null; cwd: string; status: WorkerStatus; lastActiveAt: string; open: boolean }

/** A Worker that can still take a result: any but an archived one. */
export const relayable = (w: Pick<RelayWorker, 'status'>) => w.status !== 'archived';

/** A Worker whose worktree is offered as a place to run in: one still there, of a repository. */
export const worktreePlace = (w: Pick<RelayWorker, 'status' | 'repo' | 'cwd'>) => relayable(w) && !!w.repo && !!w.cwd;

const norm = (p: string, caseless: boolean) => {
  const s = p.replace(/\\/g, '/').replace(/\/+$/, '');
  return caseless ? s.toLowerCase() : s;
};

/** `dir` is `p` or a folder above it. `caseless` on Windows and macOS. */
export function contains(dir: string, p: string, caseless: boolean): boolean {
  if (!dir || !p) return false;
  const d = norm(dir, caseless);
  const x = norm(p, caseless);
  return x === d || x.startsWith(`${d}/`);
}

/** The branch a checkout's HEAD file names, or its commit's first 7 characters when detached; null when unreadable. */
export function headBranch(head: string): string | null {
  const s = head.trim();
  const ref = /^ref:\s*refs\/heads\/(.+)$/.exec(s);
  if (ref) return ref[1];
  return /^[0-9a-f]{40,64}$/i.test(s) ? s.slice(0, 7) : null;
}

/**
 * The Worker a run's result goes to by default, or null for the Dispatcher only: one whose worktree holds the folder
 * the run ran in, else one of the run's repository that has a task open; the most recently active first. A Worker
 * with no task open is never picked by itself for a run outside its worktree (T-0320).
 */
export function defaultRelay(run: { repo: string; cwd: string }, workers: readonly RelayWorker[], caseless: boolean): string | null {
  const rank = (w: RelayWorker) => (contains(w.cwd, run.cwd, caseless) ? 2 : run.repo && w.repo === run.repo && w.open ? 1 : 0);
  const best = workers.filter((w) => relayable(w) && rank(w) > 0)
    .sort((a, b) => rank(b) - rank(a) || Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt));
  return best[0]?.id ?? null;
}

/** A run's receiver as it starts: the default Worker (only if it fails, with `failed`), else the Dispatcher only. */
export function startRelay(run: { repo: string; cwd: string }, workers: readonly RelayWorker[], when: RelayWhen, caseless: boolean): { to: string; onFail?: true } {
  const w = when === 'off' ? null : defaultRelay(run, workers, caseless);
  if (!w) return { to: RELAY_DISPATCHER };
  return when === 'failed' ? { to: w, onFail: true } : { to: w };
}

/**
 * One choice of the receiver menu: a Worker (with whether it is in the run's repository, and `later` when it has no
 * task open, so the result waits for its next message), the Dispatcher only, or none.
 */
export type RelayChoice = { value: string; worker: string; same: boolean; later: boolean } | { value: typeof RELAY_DISPATCHER | typeof RELAY_NONE; worker: null; same: false; later: false };

/** The menu's choices: Workers of the run's repository, then the others (each by id), then the Dispatcher only and none. */
export function relayChoices(repo: string, workers: readonly RelayWorker[]): RelayChoice[] {
  const same = (w: RelayWorker) => !!repo && w.repo === repo;
  const ws = workers.filter(relayable).sort((a, b) => Number(same(b)) - Number(same(a)) || a.id.localeCompare(b.id, undefined, { numeric: true }));
  return [
    ...ws.map((w) => ({ value: w.id, worker: w.id, same: same(w), later: !w.open })),
    { value: RELAY_DISPATCHER, worker: null, same: false, later: false },
    { value: RELAY_NONE, worker: null, same: false, later: false },
  ];
}

/** A receiver the user picked: a Worker's id that is there, the Dispatcher only or none; anything else is refused. */
export function validRelay(to: string, workers: readonly Pick<RelayWorker, 'id' | 'status'>[]): boolean {
  return to === RELAY_DISPATCHER || to === RELAY_NONE || workers.some((w) => w.id === to && relayable(w));
}

/**
 * How a relayed result reached its Worker: given now (`sent`), held for a slot or a usage limit, kept for its next
 * message because it had no task open (`later`), `gone` (archived or removed meanwhile), or `skipped` because it was
 * to go only if the run failed and it did not.
 */
export type RelayState = 'sent' | 'held' | 'later' | 'gone' | 'skipped';

type RunPart = Pick<ShellRun, 'cmd' | 'repo' | 'code' | 'ms' | 'out' | 'lines' | 'script' | 'cwd' | 'branch' | 'worktree'>;
type EndPart = RunPart & Pick<ShellRun, 'stopped' | 'to' | 'onFail'>;

/** What a run's end comes to: the hand-over to the Dispatcher (`update`, null when nothing goes) and its Worker's part. */
export interface RunEnd { sent: 'off' | 'queued'; relay?: { worker: string; state: RelayState }; update: string | null }

/**
 * What happens as a run ends. Stopped, or "Don't send": nothing goes. Else the Dispatcher gets it, and its Worker
 * too unless that one was archived or removed meanwhile (`gone`), or it was to go only on a failure and the run
 * passed (`skipped`). `give` passes it on (main: relayShell) and says how; `to` unset (before T-0314) is the
 * Dispatcher only.
 */
export function settleRun(run: EndPart, worker: Pick<RelayWorker, 'status'> | undefined, give: (id: string) => Exclude<RelayState, 'skipped'>): RunEnd {
  if (run.stopped || run.to === RELAY_NONE) return { sent: 'off', update: null };
  const update = handOver(run);
  const to = run.to;
  if (!to || to === RELAY_DISPATCHER) return { sent: 'queued', update };
  if (!worker || !relayable(worker)) return { sent: 'queued', relay: { worker: to, state: 'gone' }, update };
  if (run.onFail && run.code === 0) return { sent: 'queued', relay: { worker: to, state: 'skipped' }, update };
  const state = give(to);
  const also = state === 'gone' ? '' : ` It was also passed on to ${to}${state === 'later' ? ', for when it next gets a message' : ''}.`;
  return { sent: 'queued', relay: { worker: to, state }, update: update + also };
}

/** Where the run was, said to the Worker: its folder and branch, and plainly when that is not the Worker's worktree. */
export function relayWhere(r: Pick<RunPart, 'repo' | 'cwd' | 'branch' | 'worktree'>, worker: Pick<RelayWorker, 'id' | 'cwd'>, caseless: boolean): string {
  if (!r.cwd) return '';
  const on = r.branch ? ` on branch ${r.branch}` : '';
  if (contains(worker.cwd, r.cwd, caseless)) return `It ran in your worktree (${r.cwd})${on}.`;
  const place = r.worktree ? `${r.worktree}'s worktree` : r.repo ? `the main checkout of ${r.repo}` : 'the IDE home';
  return `It ran in ${place} (${r.cwd})${on}, not in your worktree (${worker.cwd}): what it shows is not about your branch unless you check.`;
}

/** What the Worker is sent: the Dispatcher's hand-over (same limits, HANDOVER_MAX), marked as passed on, and where it ran. */
export function relayMessage(r: RunPart, worker: Pick<RelayWorker, 'id' | 'cwd'>, caseless: boolean, home = 'the IDE home'): string {
  const body = handOver(r, home).replace(/^\[Shell run\] /, '');
  const where = relayWhere(r, worker, caseless);
  return `${SHELL_RESULT_TAG} The Dispatcher passed on a command the user ran themselves.${where ? ` ${where}` : ''} Use it if it bears on your work; it is not a new task, so do not reply only to acknowledge it.\n\n${body}`;
}

/** What the Worker's conversation keeps to draw the item: the run's header and its last lines. */
export function relayLog(r: RunPart): ShellRelayLog {
  return { cmd: r.cmd, repo: r.repo, code: r.code, ms: r.ms, out: tailLines(r.out, SHELL_FOLDED), lines: r.lines, ...(r.script ? { script: r.script } : {}), ...(r.worktree ? { worktree: r.worktree } : {}) };
}
