// A command line run through the system's shell, with its whole process tree stopped after a time limit or on request
// (the merge queue's screen check, a main build for an update).

import { spawn, spawnSync } from 'node:child_process';

export interface LineOpts {
  /** Each piece of output as it comes (stdout and stderr). */
  out?: (text: string) => void;
  /** Stops the run (its whole process tree). */
  signal?: AbortSignal;
  /**
   * The signal that comes as the app quits: stopping is waited for then (T-0606), as Windows ends the app's own children
   * with it, the shell and a taskkill still at work among them, and what the shell had started would go on. Stopped by
   * `signal` alone, the app goes on and nothing waits.
   */
  atQuit?: AbortSignal;
  env?: NodeJS.ProcessEnv;
  /** The shell's process id, as soon as it runs. */
  started?: (pid: number) => void;
}

export interface LineResult {
  code: number | null;
  /** Its last 4000 characters of output. */
  out: string;
  /**
   * Stopped at the time limit. Read this, not the code: on Windows the stopped tree (taskkill /T /F) exits with code 1
   * like a failure, where POSIX gives null for the signal (T-0541).
   */
  timedOut: boolean;
}

/** Run a command line through the system's shell, its whole process tree stopped after `ms`. */
export function runLine(line: string, cwd: string, ms: number, o: LineOpts = {}): Promise<LineResult> {
  return new Promise((resolve) => {
    const win = process.platform === 'win32';
    const env: NodeJS.ProcessEnv = { ...process.env, ...(o.env ?? { CI: '1' }) };
    delete env.ELECTRON_RUN_AS_NODE;
    const p = spawn(win ? 'cmd.exe' : '/bin/sh', win ? ['/d', '/s', '/c', line] : ['-c', line], { cwd, env, windowsHide: true, detached: !win });
    if (p.pid) o.started?.(p.pid);
    let out = '';
    const keep = (b: Buffer) => { const s = b.toString(); out = (out + s).slice(-4000); o.out?.(s); };
    p.stdout?.on('data', keep);
    p.stderr?.on('data', keep);
    const stop = () => {
      // Once the shell is over, its id may be another program's.
      if (win && exited) return;
      const tree = ['/pid', String(p.pid), '/T', '/F'];
      if (win && o.atQuit?.aborted) spawnSync('taskkill', tree, { windowsHide: true, stdio: 'ignore', timeout: 5000 });
      else if (win) spawn('taskkill', tree, { windowsHide: true }).on('error', () => {});
      else try { process.kill(-p.pid!, 'SIGKILL'); } catch { /* already gone */ }
    };
    // A run that exited in time but whose output stays open (an orphaned child) did not time out.
    let timedOut = false;
    let exited = false;
    const timer = setTimeout(() => { if (!exited) timedOut = true; stop(); }, ms);
    const abort = () => { stop(); giveUp(null, 10_000); };
    if (o.signal?.aborted) queueMicrotask(abort);
    else o.signal?.addEventListener('abort', abort, { once: true });
    // A process the kill did not reach (one that left the group) can keep the output open, so 'close' never comes:
    // shortly after the exit, or after the kill, it is given up on.
    let ended = false;
    const end = (code: number | null) => {
      if (ended) return;
      ended = true; clearTimeout(timer); clearTimeout(grace);
      o.signal?.removeEventListener('abort', abort);
      resolve({ code, out, timedOut });
    };
    let grace: NodeJS.Timeout | undefined;
    const giveUp = (code: number | null, after: number) => { clearTimeout(grace); grace = setTimeout(() => end(code), after); };
    timer.unref?.();
    p.on('error', (e) => { out = e.message; end(null); });
    p.on('exit', (code) => { exited = true; giveUp(code, 10_000); });
    p.on('close', (code) => end(code));
    setTimeout(() => { if (exited) return; timedOut = true; giveUp(null, 10_000); }, ms).unref?.();
  });
}
