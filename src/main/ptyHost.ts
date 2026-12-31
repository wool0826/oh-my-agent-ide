import { execFile } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { IPty } from 'node-pty';
import { killTree } from './killTree';
import type { RunPipes } from '../shared/shellInput';
import { Flow, OutBatch, PTY_KILL_GRACE } from '../shared/pty';

/**
 * The PTY host (T-0165): a utility process main/pty.ts starts, holding the side terminal's shells in pseudo terminals
 * with node-pty. A native crash or a stuck shell ends only this process, never the main one where the Dispatcher
 * and the Workers run. It is built on its own (dist/ptyHost.cjs) and kept out of the asar, beside node-pty.
 * It never logs what is typed or printed.
 */
export type HostIn =
  | { t: 'spawn'; id: string; file: string; args: string[] | string; cwd: string; env: Record<string, string>; cols: number; rows: number; /** A "!" run: its own output comes through these, not through the terminal (shared/shellInput.ts). */ pipes?: RunPipes }
  | { t: 'write'; id: string; d: string }
  | { t: 'resize'; id: string; cols: number; rows: number }
  | { t: 'drawn'; id: string; n: number }
  | { t: 'reset'; id: string }
  /** Nobody reads what a run left behind still prints; it is read on, since a closed pipe would end it. */
  | { t: 'forget'; id: string; /** Such a program is there: its console stays. */ left: boolean }
  | { t: 'kill'; id: string; grace?: number };

export type HostOut =
  | { t: 'ready' }
  | { t: 'unavailable'; reason: string }
  | { t: 'started'; id: string; pid: number }
  /** `from`: which of a run's pipes; none for the terminal itself. */
  | { t: 'data'; id: string; d: string; from?: RunPipe }
  /** That pipe is over. */
  | { t: 'end'; id: string; from: RunPipe }
  | { t: 'fg'; id: string; name: string }
  | { t: 'exit'; id: string; code: number | null; error?: string; detail?: string };

export type RunPipe = Exclude<keyof RunPipes, 'hold'>;

interface Tab { pty: IPty; batch: OutBatch; flow: Flow; fg: string; ended: boolean; job?: Job }
/** A run's pipes, read here. */
interface Job { socks: net.Socket[]; over: boolean; close(): void }

const port = process.parentPort;
const post = (m: HostOut) => port.postMessage(m);
const tabs = new Map<string, Tab>();
const timers = { set: (fn: () => void, ms: number) => setTimeout(fn, ms), clear: (t: unknown) => clearTimeout(t as NodeJS.Timeout) };
const win = process.platform === 'win32';

/**
 * For the log when a shell could not start on macOS or Linux: node-pty's spawn-helper, which every shell starts
 * through, where node-pty keeps it (beside its native module) and whether it can run (T-0210).
 */
function helperState(): string | undefined {
  if (win) return undefined;
  try {
    const pkg = path.join(path.dirname(require.resolve('node-pty')), '..');
    const dir = [path.join(pkg, 'build', 'Release'), path.join(pkg, 'prebuilds', `${process.platform}-${process.arch}`)].find((d) => fs.existsSync(path.join(d, 'pty.node')));
    if (!dir) return `no pty.node in ${pkg}`;
    const helper = path.join(dir, 'spawn-helper');
    try { fs.accessSync(helper, fs.constants.X_OK); } catch (e) { return `spawn-helper ${helper}: ${(e as Error).message}`; }
    return `spawn-helper ${helper}: executable`;
  } catch (e) {
    return `spawn-helper: ${(e as Error).message}`;
  }
}

/** Opens a run's pipes before it starts, so it finds them: named pipes on Windows, FIFOs elsewhere. */
async function openPipes(id: string, pipes: RunPipes): Promise<Job> {
  const closers: (() => void)[] = [];
  const job: Job = { socks: [], over: false, close: () => { for (const f of closers.splice(0)) f(); } };
  const read = (sock: net.Socket, from: RunPipe) => {
    job.socks.push(sock);
    sock.setEncoding('utf8');
    sock.on('data', (d) => {
      if (job.over) return;
      post({ t: 'data', id, from, d: String(d) });
      const tab = tabs.get(id);
      if (tab && !tab.ended && tab.flow.sent(d.length)) pause(tab, true);
    });
    let open = true;
    const end = () => { if (open) { open = false; if (!job.over) post({ t: 'end', id, from }); } };
    sock.on('end', end).on('close', end).on('error', end);
  };
  try {
    if (pipes.hold) {
      const waits: net.Socket[] = [];
      const srv = net.createServer((sock) => { waits.push(sock.on('error', () => { /* its cmd is gone */ })); });
      await new Promise<void>((ok, no) => srv.once('error', no).listen(pipes.hold, () => ok()));
      closers.push(() => { srv.close(); for (const w of waits) w.end(); });
    }
    for (const from of ['out', 'err', 'code'] as const) {
      const at = pipes[from];
      if (!at) continue;
      if (win) {
        const srv = net.createServer((sock) => read(sock, from));
        await new Promise<void>((ok, no) => srv.once('error', no).listen(at, () => ok()));
        closers.push(() => srv.close());
      } else {
        await new Promise<void>((ok, no) => execFile('mkfifo', ['-m', '600', at], (e) => (e ? no(e) : ok())));
        const fd = fs.openSync(at, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
        // Without a writer of our own, the pipe would read as over before the run has opened it.
        const w = fs.openSync(at, fs.constants.O_WRONLY | fs.constants.O_NONBLOCK);
        closers.push(() => fs.closeSync(w));
        read(new net.Socket({ fd, readable: true, writable: false }), from);
      }
    }
  } catch (e) {
    job.close();
    for (const s of job.socks) s.destroy();
    throw e;
  }
  return job;
}

/** Holds a tab's output back, or lets it go on: its terminal's and its pipes'. */
function pause(tab: Tab, on: boolean) {
  if (on) tab.pty.pause(); else tab.pty.resume();
  for (const s of tab.job?.socks ?? []) if (on) s.pause(); else s.resume();
}

function spawn(m: Extract<HostIn, { t: 'spawn' }>, pty: typeof import('node-pty'), job?: Job) {
  let p: IPty;
  try {
    p = pty.spawn(m.file, m.args, { name: 'xterm-256color', cols: m.cols, rows: m.rows, cwd: m.cwd, env: m.env, ...(win ? { useConpty: true } : {}) });
  } catch (e) {
    job?.close();
    post({ t: 'exit', id: m.id, code: null, error: (e as Error).message, detail: helperState() });
    return;
  }
  const tab: Tab = { pty: p, batch: new OutBatch((d) => post({ t: 'data', id: m.id, d }), timers), flow: new Flow(), fg: '', ended: false, ...(job ? { job } : {}) };
  tabs.set(m.id, tab);
  post({ t: 'started', id: m.id, pid: p.pid });
  p.onData((d) => {
    // A run's echo must not come after the output it is answered with: its pipes are not gathered either.
    if (job) post({ t: 'data', id: m.id, d }); else tab.batch.push(d);
    if (tab.flow.sent(d.length)) pause(tab, true);
  });
  p.onExit(({ exitCode, signal }) => {
    tab.ended = true;
    tab.batch.flush();
    if (job) {
      // A program left in the background may still hold the pipes; its output does not wait for the window any more.
      if (tab.flow.reset()) for (const s of job.socks) s.resume();
      job.close();
    } else tabs.delete(m.id);
    // One that a signal ended has no code of its own; node-pty says 0, which would read as all well.
    post({ t: 'exit', id: m.id, code: job && signal ? null : exitCode });
  });
  // The program in the foreground ("vim", or the shell again) names the tab. Only Unix tells it; on Windows it is
  // always the shell.
  if (win || job) return;
  const poll = setInterval(() => {
    if (tab.ended) { clearInterval(poll); return; }
    let name = '';
    try { name = p.process; } catch { /* gone */ }
    if (name && name !== tab.fg) { tab.fg = name; post({ t: 'fg', id: m.id, name }); }
  }, 1000);
  poll.unref();
}

/**
 * Stop: a hang-up, as when a terminal window closes, then for good if the shell is still there `grace` ms later
 * (PTY_KILL_GRACE, or PTY_QUIT_GRACE when the app quits and this process goes soon after).
 */
function kill(id: string, grace = PTY_KILL_GRACE) {
  const tab = tabs.get(id);
  if (!tab || tab.ended) return;
  // A run: what it started that is not on its console any more goes too, as when it had none.
  if (win && tab.job) { killTree(tab.pty.pid, () => endConsole(tab), () => endConsole(tab)); return; }
  // On Windows node-pty ends every process on the pseudo console with it.
  if (win) { try { tab.pty.kill(); } catch { /* gone */ } return; }
  const hangUp = () => { try { tab.pty.kill('SIGHUP'); } catch { /* gone */ } };
  if (tab.job) endOnTerminal(tab, grace, hangUp); else hangUp();
  setTimeout(() => {
    if (tab.ended) return;
    try { process.kill(-tab.pty.pid, 'SIGKILL'); } catch { try { tab.pty.kill('SIGKILL'); } catch { /* gone */ } }
  }, grace).unref();
}

function endConsole(tab: Tab) { if (!tab.ended) try { tab.pty.kill(); } catch { /* gone */ } }

/**
 * An interactive shell gives each program it starts a process group of its own, so ending the shell's group is not
 * enough: every process on the run's terminal is asked to end, and ended for good `grace` ms later.
 */
function endOnTerminal(tab: Tab, grace: number, then: () => void) {
  const tty = (tab.pty as unknown as { ptsName?: string }).ptsName?.replace(/^\/dev\//, '');
  if (!tty) { then(); return; }
  execFile('ps', ['-o', 'pid=', '-t', tty], (_e, out) => {
    const pids = String(out ?? '').split(/\s+/).map(Number).filter((n) => n > 1);
    const all = (sig: NodeJS.Signals) => { for (const p of pids) try { process.kill(p, sig); } catch { /* gone */ } };
    all('SIGTERM');
    // Only now: once the shell is gone, nothing says which processes were on its terminal.
    then();
    setTimeout(() => all('SIGKILL'), grace).unref();
  });
}

async function main() {
  let pty: typeof import('node-pty');
  try {
    pty = await import('node-pty');
  } catch (e) {
    post({ t: 'unavailable', reason: (e as Error).message });
    return;
  }
  port.on('message', (e: { data: HostIn }) => {
    const m = e.data;
    if (m.t === 'spawn') {
      if (!m.pipes) { spawn(m, pty); return; }
      void openPipes(m.id, m.pipes).then((job) => spawn(m, pty, job), (err: Error) => post({ t: 'exit', id: m.id, code: null, error: err.message }));
      return;
    }
    const tab = tabs.get(m.id);
    if (m.t === 'forget') {
      if (!tab?.job) return;
      tab.job.over = true;
      for (const s of tab.job.socks) s.resume();
      if (win && !m.left) endConsole(tab);
      tab.job.close();
      tabs.delete(m.id);
      return;
    }
    if (!tab || tab.ended) return;
    try {
      if (m.t === 'write') tab.pty.write(m.d);
      else if (m.t === 'resize') tab.pty.resize(m.cols, m.rows);
      else if (m.t === 'drawn') { if (tab.flow.drawn(m.n)) pause(tab, false); }
      else if (m.t === 'reset') { if (tab.flow.reset()) pause(tab, false); }
      else if (m.t === 'kill') kill(m.id, m.grace);
    } catch { /* the shell ended in between: its exit comes */ }
  });
  post({ t: 'ready' });
}

void main();
