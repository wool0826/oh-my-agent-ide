// How the commands the app starts through a shell end (T-0606): when their own process does, and by force with
// everything they started. "!" lines, run commands, setup commands and a preview's build steps use it.

import { spawn, type ChildProcess } from 'node:child_process';
import { log } from './log';

/** After a command's own process ended, how long the rest of its output gets when something else keeps it open. */
export const OUTPUT_WAIT_MS = 2000;

export interface Ending {
  /** Its own process is over; only the rest of its output is waited for. */
  exited(): boolean;
  /** Stops waiting for that output: `done` is called now. Nothing happens while the process still runs. */
  finish(): void;
}

/**
 * Calls `done` once, when the command's own process has ended and its output is in. A program it left in the background
 * holds that output open ('close' comes only when that one ends too), so the wait for it is short. That program is left
 * alone and its output is still read, not kept: a closed pipe would end it at its next line.
 * `error` is why the command could not start; `code` is null for one ended by a signal.
 */
export function whenEnded(proc: ChildProcess, done: (code: number | null, error?: string) => void): Ending {
  let over = false;
  let exit: { code: number | null } | null = null;
  let wait: NodeJS.Timeout | undefined;
  const end = (code: number | null, error?: string) => {
    if (over) return;
    over = true;
    clearTimeout(wait);
    done(code, error);
  };
  proc.on('error', (e) => end(1, e.message));
  proc.on('exit', (code) => { exit = { code }; wait = setTimeout(() => end(code), OUTPUT_WAIT_MS); });
  proc.on('close', (code) => end(code));
  return { exited: () => !!exit, finish: () => { if (exit) end(exit.code); } };
}

/** Stop the process and everything it started. */
export function kill(proc: ChildProcess, signal: 'SIGTERM' | 'SIGKILL' = 'SIGTERM') {
  if (!proc.pid) return;
  try {
    if (process.platform === 'win32') {
      // Once it is over, its id may be another program's.
      if (proc.exitCode != null || proc.signalCode != null) return;
      // taskkill that cannot start reports it later, as an event: without a listener it would end the app.
      spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true }).on('error', (e) => {
        log.warn('stopping a run failed', e.message);
        try { proc.kill(); } catch { /* already gone */ }
      });
    } else process.kill(-proc.pid, signal);
  } catch (e) {
    log.warn('stopping a run failed', (e as Error).message);
    try { proc.kill(); } catch { /* already gone */ }
  }
}
