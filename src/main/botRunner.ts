import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import { kill } from './procs';
import { cliCandidates, envValue, scrubPart, secretMargin } from '../shared/botWatch';

/** How one run of a bot's script went (T-0312). `spawnError`: it could not start (the runtime is not installed). */
export interface ScriptRun {
  exit: number | null;
  timedOut: boolean;
  ms: number;
  /** What it printed, up to the cap, secrets hidden. */
  stdout: string;
  /** All it printed, counted past the cap too. */
  bytes: number;
  truncated: boolean;
  /** The end of its error output, secrets hidden. */
  stderr: string;
  spawnError: string | null;
}

const ERR_KEEP = 8192;
/** After a time-out's stop, how long the script and its pipes get before the run ends without them. */
const GRACE_MS = 5000;
const live = new Set<ChildProcess>();

/**
 * Runs a bot's script once: no shell, no input, the environment it is given (shared/botWatch.ts scriptEnv), its own
 * folder as the working directory. Past `timeoutMs` the process tree is ended, and the run ends `GRACE_MS` later even
 * if something it started still holds its output; past `maxBytes` its output is no longer kept but still counted.
 * `secrets` are hidden in what it returns. Never throws.
 */
export function runScript(o: { cmd: string; args: string[]; cwd: string; env: Record<string, string>; timeoutMs: number; maxBytes: number; secrets: readonly string[] }): Promise<ScriptRun> {
  const start = Date.now();
  // Kept past the caps by the longest secret, so one cut at the edge is still whole when it is hidden (scrubPart).
  const margin = secretMargin(o.secrets);
  return new Promise((resolve) => {
    const out: Buffer[] = [];
    let kept = 0;
    let bytes = 0;
    const errText = new StringDecoder('utf8');
    let err = '';
    let errCut = false;
    let timedOut = false;
    let done = false;
    let grace: NodeJS.Timeout | undefined;
    let child: ChildProcess;
    const finish = (exit: number | null, spawnError: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(grace);
      live.delete(child);
      const raw = Buffer.concat(out);
      const text = scrubPart(raw.toString('utf8'), o.secrets, bytes > raw.length ? 'end' : null);
      const capped = Buffer.from(text);
      const stdout = capped.length > o.maxBytes ? capped.subarray(0, o.maxBytes).toString('utf8') : text;
      const stderr = scrubPart(err + errText.end(), o.secrets, errCut ? 'start' : null).slice(-ERR_KEEP);
      resolve({ exit, timedOut, ms: Date.now() - start, stdout, bytes, truncated: bytes > o.maxBytes, stderr, spawnError });
    };
    try {
      // Its own process group off Windows, so a time-out ends what it started too (runs.ts kill).
      child = spawn(o.cmd, o.args, { cwd: o.cwd, env: o.env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' });
    } catch (e) {
      resolve({ exit: null, timedOut: false, ms: Date.now() - start, stdout: '', bytes: 0, truncated: false, stderr: '', spawnError: (e as Error).message });
      return;
    }
    live.add(child);
    const timer = setTimeout(() => {
      timedOut = true;
      kill(child);
      // A script that ignores the stop, or something it started that keeps its pipes open, must not hold its slot.
      grace = setTimeout(() => {
        if (process.platform !== 'win32' && child.pid) { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ } }
        child.stdout?.destroy();
        child.stderr?.destroy();
        finish(null, null);
      }, GRACE_MS);
    }, o.timeoutMs);
    child.stdout?.on('data', (b: Buffer) => {
      bytes += b.length;
      const room = o.maxBytes + margin - kept;
      if (room <= 0) return;
      const part = b.length > room ? b.subarray(0, room) : b;
      out.push(part);
      kept += part.length;
    });
    child.stderr?.on('data', (b: Buffer) => {
      err += errText.write(b);
      if (err.length > ERR_KEEP + margin) { err = err.slice(-(ERR_KEEP + margin)); errCut = true; }
    });
    child.on('error', (e) => finish(null, e.message));
    child.on('close', (code) => finish(code, null));
  });
}

/** Whether a file is there and, off Windows, may be run. */
function runnable(file: string): boolean {
  try {
    if (!fs.statSync(file).isFile()) return false;
    if (process.platform !== 'win32') fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch { return false; }
}

/** The programs of `names` not found on the PATH of `env` (the environment the script gets), in their order (T-0340). */
export function missingClis(names: readonly string[], env: Readonly<Record<string, string | undefined>>): string[] {
  const o = { path: envValue(env, 'PATH', process.platform), pathext: envValue(env, 'PATHEXT', process.platform), platform: process.platform };
  return names.filter((n) => !cliCandidates(n, o).some(runnable));
}

/** The app is quitting: scripts still running are ended. */
export function stopScripts() {
  for (const c of live) kill(c);
  live.clear();
}
