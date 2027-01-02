// Starting a session's Claude Code ourselves (T-0390): the same way the Agent SDK does (its pipes, cwd, env, abort
// signal, no console window), and the process is told to the resource monitor under the session's label until it
// exits, so the monitor counts its tree as that Worker's (or the Dispatcher's).
import { spawn } from 'node:child_process';
import type { SpawnedProcess, SpawnOptions } from '@anthropic-ai/claude-agent-sdk';
import { resources } from '../resources';

/** `stderr`: Claude Code's error output, as the SDK's own `stderr` option would get it. `limited`: it keeps to the processors of the setting (T-0961). */
export function spawnTracked(owner: string, stderr: (text: string) => void, track = resources, limited = false) {
  return (o: SpawnOptions): SpawnedProcess => {
    const child = spawn(o.command, o.args, { cwd: o.cwd, env: o.env as NodeJS.ProcessEnv, signal: o.signal, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d: string) => stderr(d));
    child.stderr.on('error', () => { /* the process is gone */ });
    const pid = child.pid;
    track.track(pid, owner, limited);
    // Let go once, whichever comes first: the exit, or an error (a failed start, an abort) reported to the SDK
    // through its own listener.
    let gone = false;
    const release = () => { if (!gone) { gone = true; track.untrack(pid); } };
    child.once('exit', release);
    child.once('error', release);
    return child;
  };
}
