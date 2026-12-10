import { spawn, type ChildProcess } from 'node:child_process';
import { kill } from './runs';

/** How one run of a bot's script went (T-0312). `spawnError`: it could not start (the runtime is not installed). */
export interface ScriptRun {
  exit: number | null;
  timedOut: boolean;
  ms: number;
  /** What it printed, up to the cap. */
  stdout: string;
  /** All it printed, counted past the cap too. */
  bytes: number;
  truncated: boolean;
  /** The end of its error output. */
  stderr: string;
  spawnError: string | null;
}

const ERR_KEEP = 8192;
const live = new Set<ChildProcess>();

/**
 * Runs a bot's script once: no shell, no input, the environment it is given (shared/botWatch.ts scriptEnv), its own
 * folder as the working directory. Past `timeoutMs` the process tree is ended; past `maxBytes` its output is no longer
 * kept but still counted. Never throws.
 */
export function runScript(o: { cmd: string; args: string[]; cwd: string; env: Record<string, string>; timeoutMs: number; maxBytes: number }): Promise<ScriptRun> {
  const start = Date.now();
  return new Promise((resolve) => {
    const out: Buffer[] = [];
    let kept = 0;
    let bytes = 0;
    let truncated = false;
    let err = '';
    let timedOut = false;
    let done = false;
    let child: ChildProcess;
    const finish = (exit: number | null, spawnError: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      live.delete(child);
      resolve({ exit, timedOut, ms: Date.now() - start, stdout: Buffer.concat(out).toString('utf8'), bytes, truncated, stderr: err, spawnError });
    };
    try {
      // Its own process group off Windows, so a time-out ends what it started too (runs.ts kill).
      child = spawn(o.cmd, o.args, { cwd: o.cwd, env: o.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' });
    } catch (e) {
      resolve({ exit: null, timedOut: false, ms: Date.now() - start, stdout: '', bytes: 0, truncated: false, stderr: '', spawnError: (e as Error).message });
      return;
    }
    live.add(child);
    const timer = setTimeout(() => { timedOut = true; kill(child); }, o.timeoutMs);
    child.stdout?.on('data', (b: Buffer) => {
      bytes += b.length;
      const room = o.maxBytes - kept;
      if (b.length > room) truncated = true;
      if (room <= 0) return;
      const part = b.length > room ? b.subarray(0, room) : b;
      out.push(part);
      kept += part.length;
    });
    child.stderr?.on('data', (b: Buffer) => { err = (err + b.toString('utf8')).slice(-ERR_KEEP); });
    child.on('error', (e) => finish(null, e.message));
    child.on('close', (code) => finish(code, null));
  });
}

/** The app is quitting: scripts still running are ended. */
export function stopScripts() {
  for (const c of live) kill(c);
  live.clear();
}
