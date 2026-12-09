// Where a "!" run's result goes when it ends, besides the Dispatcher (T-0314): the Worker that works where it ran.
// The run keeps its receiver (ShellRun.to); main/shell.ts hands the result over, main/agents/workers/messages.ts
// relayShell delivers it, and ui/shell.ts draws the chip and its menu.
import { handOver, SHELL_FOLDED, tailLines } from './shell';
import type { ShellRelayLog, ShellRun, WorkerStatus } from './types';

/** ShellRun.to: the Dispatcher only. */
export const RELAY_DISPATCHER = 'dispatcher';
/** ShellRun.to: the result goes nowhere, not even to the Dispatcher. */
export const RELAY_NONE = 'none';
/** How a relayed result starts, in the Worker's session: a note, not a task (it reopens nothing). */
export const SHELL_RESULT_TAG = '[Shell result]';

/** What the rule reads of a Worker. */
export interface RelayWorker { id: string; repo: string | null; cwd: string; status: WorkerStatus; lastActiveAt: string }

/** A Worker that can still take a result: any but an archived one. */
export const relayable = (w: Pick<RelayWorker, 'status'>) => w.status !== 'archived';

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

/**
 * The Worker a run's result goes to by default, or null for the Dispatcher only: of the Workers still going, one whose
 * worktree holds the folder the run ran in, else one of the run's repository; the most recently active first.
 */
export function defaultRelay(run: { repo: string; cwd: string }, workers: readonly RelayWorker[], caseless: boolean): string | null {
  const rank = (w: RelayWorker) => (contains(w.cwd, run.cwd, caseless) ? 2 : run.repo && w.repo === run.repo ? 1 : 0);
  const best = workers.filter((w) => relayable(w) && rank(w) > 0)
    .sort((a, b) => rank(b) - rank(a) || Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt));
  return best[0]?.id ?? null;
}

/** One choice of the receiver menu: a Worker (with whether it is in the run's repository), the Dispatcher only, or none. */
export type RelayChoice = { value: string; worker: string; same: boolean } | { value: typeof RELAY_DISPATCHER | typeof RELAY_NONE; worker: null; same: false };

/** The menu's choices: Workers of the run's repository, then the others (each by id), then the Dispatcher only and none. */
export function relayChoices(repo: string, workers: readonly RelayWorker[]): RelayChoice[] {
  const same = (w: RelayWorker) => !!repo && w.repo === repo;
  const ws = workers.filter(relayable).sort((a, b) => Number(same(b)) - Number(same(a)) || a.id.localeCompare(b.id, undefined, { numeric: true }));
  return [
    ...ws.map((w) => ({ value: w.id, worker: w.id, same: same(w) })),
    { value: RELAY_DISPATCHER, worker: null, same: false },
    { value: RELAY_NONE, worker: null, same: false },
  ];
}

/** A receiver the user picked: a Worker's id that is there, the Dispatcher only or none; anything else is refused. */
export function validRelay(to: string, workers: readonly Pick<RelayWorker, 'id' | 'status'>[]): boolean {
  return to === RELAY_DISPATCHER || to === RELAY_NONE || workers.some((w) => w.id === to && relayable(w));
}

/**
 * Where a run's result goes as it ends. `to` unset (a run from before T-0314) is the Dispatcher only. A Worker that
 * was archived or removed meanwhile is `gone`: the Dispatcher still gets it.
 */
export function relayEnd(to: string | undefined, worker: Pick<RelayWorker, 'status'> | undefined): { dispatcher: boolean; worker: string | null; gone: boolean } {
  if (to === RELAY_NONE) return { dispatcher: false, worker: null, gone: false };
  if (!to || to === RELAY_DISPATCHER) return { dispatcher: true, worker: null, gone: false };
  if (!worker || !relayable(worker)) return { dispatcher: true, worker: null, gone: true };
  return { dispatcher: true, worker: to, gone: false };
}

type RunPart = Pick<ShellRun, 'cmd' | 'repo' | 'code' | 'ms' | 'out' | 'lines' | 'script'>;

/** What the Worker is sent: the Dispatcher's hand-over (same limits, HANDOVER_MAX), marked as a result passed on. */
export function relayMessage(r: RunPart, home = 'the IDE home'): string {
  const body = handOver(r, home).replace(/^\[Shell run\] /, '');
  return `${SHELL_RESULT_TAG} The Dispatcher passed on a command the user ran themselves, where you work. Use it if it bears on your work; it is not a new task, so do not reply only to acknowledge it.\n\n${body}`;
}

/** What the Worker's conversation keeps to draw the item: the run's header and its last lines. */
export function relayLog(r: RunPart): ShellRelayLog {
  return { cmd: r.cmd, repo: r.repo, code: r.code, ms: r.ms, out: tailLines(r.out, SHELL_FOLDED), lines: r.lines, ...(r.script ? { script: r.script } : {}) };
}
