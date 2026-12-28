import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { store } from './store';
import { ghEnv } from './repos';
import { paths } from './paths';
import { t } from './i18n';
import { log } from './log';
import { kill, whenEnded } from './procs';
import { nowIso } from './util';
import { loadSettings } from './settings';
import { addOutput, dropRcNoise, errRows, lineCount, markErr, shellArgs, SHELL_KEEP, tailLines } from '../shared/shell';
import { RELAY_DISPATCHER, headBranch, relayLog, relayMessage, settleRun, startRelay, validRelay, worktreePlace, type RelayState, type RelayWorker } from '../shared/shellRelay';
import { openTask } from '../shared/currentTask';
import type { ChatItem, ShellRelayLog, ShellRun } from '../shared/types';

/**
 * Lines the user runs from the chat with "!" (shared/shell.ts). They run as the user: in their own shell, in the IDE
 * home or a registered repository's checkout, with no Worker, slot or permission card. Each run is a chat item that
 * keeps the end of its output; when it ends, that end goes to the Dispatcher with its next turn (no turn of its own).
 * The side terminal (main/terminal.ts) runs its lines the same way, kept apart from the chat.
 */
/** PowerShell 7 on Windows, when it is installed: on the PATH or in its usual folder. Looked up each time (cheap). */
export function findPwsh(): string | null {
  const dirs = [...(process.env.PATH ?? '').split(';'), path.join(process.env.ProgramFiles || 'C:\\Program Files', 'PowerShell', '7')];
  for (const d of dirs) {
    if (!d.trim()) continue;
    const f = path.join(d.trim(), 'pwsh.exe');
    try { if (fs.statSync(f).isFile()) return f; } catch { /* not here */ }
  }
  return null;
}

/**
 * Where a line runs: a registered repository's checkout, a Worker's worktree (`worktree`, its id), or the IDE home
 * ('' or null). Throws when it can't.
 */
export function shellCwd(repo: string | null, worktree?: string | null): { cwd: string; repo: string; worktree?: string } {
  if (worktree) {
    const w = store.worker(worktree);
    if (!w || !worktreePlace(w)) throw new Error(t('shell.err.noWorktree', { id: worktree }));
    if (!fs.existsSync(w.cwd)) throw new Error(t('shell.err.noDir', { dir: w.cwd }));
    return { cwd: w.cwd, repo: w.repo ?? '', worktree: w.id };
  }
  const r = repo ? store.repo(repo) : null;
  if (repo && !r) throw new Error(t('shell.err.noRepo', { name: repo }));
  const cwd = r ? r.path : paths().home;
  if (!fs.existsSync(cwd)) throw new Error(t('shell.err.noDir', { dir: cwd }));
  return { cwd, repo: r?.name ?? '' };
}

/** The branch checked out in `cwd` (shared/shellRelay.ts headBranch), read from its HEAD file; null outside git. */
export function branchAt(cwd: string): string | null {
  try {
    const dot = path.join(cwd, '.git');
    // A worktree's .git is a file naming its own git folder.
    const dir = fs.statSync(dot).isDirectory() ? dot : path.resolve(cwd, fs.readFileSync(dot, 'utf8').replace(/^gitdir:\s*/, '').trim());
    return headBranch(fs.readFileSync(path.join(dir, 'HEAD'), 'utf8'));
  } catch {
    return null;
  }
}

/** A line on its way: Stop ends it and what it started. */
/** `quit`: the app is quitting. */
export interface Running { stop(quit?: boolean): void }

/**
 * Runs `run.cmd` in `cwd` and keeps the end of its output on `run` as it comes (`output`), then its exit code and
 * time (`ended`, once). It is over when its own process is (main/procs.ts whenEnded).
 */
export function startLine(run: ShellRun, cwd: string, output: () => void, ended: () => void): Running {
  const win = process.platform === 'win32';
  const profile = loadSettings().shellProfile !== false;
  const how = shellArgs({ platform: process.platform, shell: process.env.SHELL || '/bin/sh', cmd: run.cmd, profile, pwsh: win && profile ? findPwsh() : null });
  const proc: ChildProcess = spawn(how.file, how.args, {
    cwd, env: ghEnv(run.repo ? store.repo(run.repo) : null), windowsHide: true,
    // Its own process group, so Stop also stops what it started.
    detached: !win,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  let done = false;
  // Line breaks seen in all: the count of lines, past what is kept.
  let breaks = 0;
  const count = () => breaks + (out && !out.endsWith('\n') ? 1 : 0);
  // stderr lines by their number over all the output; the run keeps where they are in its kept end (G2).
  let errAbs: number[] = [];
  const syncErr = () => {
    if (!errAbs.length) return;
    // The kept end drops the line breaks it ends with: its last line is the one before them.
    const lastAbs = breaks - (/\n*$/.exec(out)?.[0].length ?? 0);
    const rows = errRows(errAbs, lastAbs, lineCount(run.out));
    if (rows.length) run.err = rows; else delete run.err;
  };
  const keep = (text: string, err = false) => {
    // What a program left in the background still prints is not this line's.
    if (!text || done) return;
    // The line this chunk starts on (the one being written, or the next).
    const from = breaks;
    out = addOutput(out, text);
    run.out = tailLines(out);
    // Counted as kept: without terminal codes, with "\r\n" and "\r" as one break.
    breaks += (addOutput('', text, Infinity).match(/\n/g) ?? []).length;
    run.lines = count();
    if (err) {
      const to = out.endsWith('\n') ? breaks - 1 : breaks;
      if (to >= from) errAbs = markErr(errAbs, from, to, Math.max(0, breaks - SHELL_KEEP - 1));
    }
    syncErr();
    output();
  };
  /** Shows what each stream still holds back: at its end, or when it is not waited for any longer. */
  const flush: (() => void)[] = [];
  // One decoder for each stream, so a character split between chunks stays whole.
  // A marked run's output starts with what the rc files print; each pipe drops it up to its own RC_DONE.
  for (const [stream, err] of [[proc.stdout, false], [proc.stderr, true]] as const) {
    const dec = new StringDecoder('utf8');
    let rc: string | null = how.marked ? '' : null;
    const take = (text: string, last = false) => {
      const r = dropRcNoise(rc, text, last);
      rc = r.pending;
      keep(r.show, err);
    };
    let open = true;
    const last = () => { if (open) { open = false; take(dec.end(), true); } };
    flush.push(last);
    stream?.on('data', (d: Buffer) => { if (open) take(dec.write(d)); });
    stream?.on('end', last);
  }
  const started = Date.now();
  const ending = whenEnded(proc, (code, note) => {
    for (const f of flush) f();
    done = true;
    if (note) {
      out = addOutput(out, `${note}\n`);
      // Counted like any other output, so the stderr lines before it keep their place.
      breaks += (addOutput('', `${note}\n`, Infinity).match(/\n/g) ?? []).length;
    }
    run.out = tailLines(out);
    run.lines = Math.max(count(), lineCount(out));
    syncErr();
    // Why it could not start is an error line too: the last one.
    if (note) run.err = [...new Set([...(run.err ?? []), lineCount(run.out) - 1])];
    run.running = false;
    run.code = run.stopped ? null : code;
    run.ms = Date.now() - started;
    log.info(`shell run in ${cwd} ended`, run.code);
    ended();
  });
  log.info(`shell run in ${cwd} (${how.file}${profile ? ', profile' : ''})`, run.cmd);
  return {
    stop(quit = false) {
      if (done) return;
      // It ended by itself and only its output is waited for: it keeps its exit code. At quit nothing can take its
      // result any more, so it is left as it is, for settle() at the next start.
      if (ending.exited()) { if (!quit) ending.finish(); return; }
      run.stopped = true;
      kill(proc);
      // What ignores the stop signal is ended for good a little later, also when the shell itself is over by then.
      if (!win) {
        setTimeout(() => {
          if (proc.pid) try { process.kill(-proc.pid, 'SIGKILL'); } catch { /* gone */ }
        }, 3000).unref();
      }
    },
  };
}

/** A new run of `line` as it starts. */
export const newRun = (line: string, repo: string): ShellRun => ({ cmd: line, repo, running: true, stopped: false, code: null, startedAt: nowIso(), ms: 0, out: '', lines: 0, sent: 'wait' });

/** Gives a Worker a run's result (main/agents/workers/messages.ts relayShell); set by main/index.ts. */
export type Relay = (workerId: string, text: string, shell: ShellRelayLog) => Exclude<RelayState, 'skipped'>;

/** Windows and macOS compare folders without case. */
export const caseless = process.platform !== 'linux';

/** The Workers as the relay rule reads them (shared/shellRelay.ts RelayWorker). */
const relayWorkers = (): RelayWorker[] => store.data.workers.map((w) => ({ id: w.id, repo: w.repo, cwd: w.cwd, status: w.status, lastActiveAt: w.lastActiveAt, open: !!openTask(w, (id) => store.task(id)) }));

class Shell {
  private procs = new Map<string, Running>();
  private relay: Relay | null = null;

  /** Who passes a run's result on to a Worker (T-0314). */
  onRelay(fn: Relay) { this.relay = fn; }
  private pushTimer: NodeJS.Timeout | null = null;

  /** How many runs are still going: a restart or the sleep would cut them off (T-0606). */
  get going() { return this.procs.size; }

  /**
   * Starts `cmd` in `repo` ('' or null for the IDE home). Returns the chat item's id.
   * `ask`: when it ends, the Dispatcher takes a turn for the result (store 'shell-done'). Only the user's own runs
   * pass it, and the Dispatcher has no way to start one, so a run can never lead to another by itself.
   */
  run(cmd: string, repo: string | null, opts: { script?: string; ask?: boolean; worktree?: string | null; merge?: ShellRun['merge']; onEnd?: (run: ShellRun) => void } = {}): string {
    const { script, ask } = opts;
    const line = cmd.trim();
    if (!line) throw new Error(t('shell.err.empty'));
    const where = shellCwd(repo, opts.worktree);
    const branch = branchAt(where.cwd);
    // Its result goes to the Worker that works where it runs as well, as Settings shellRelay says, unless the user
    // picks another (shared/shellRelay.ts).
    // An after-merge run (main/afterMerge.ts) is the app's, not a line a Worker is waiting for: the Dispatcher only.
    const to = opts.merge ? { to: RELAY_DISPATCHER } : startRelay({ repo: where.repo, cwd: where.cwd }, relayWorkers(), loadSettings().shellRelay, caseless);
    const run: ShellRun = {
      ...newRun(line, where.repo), ...(script ? { script } : {}), ...(ask ? { ask } : {}), ...(opts.merge ? { merge: opts.merge } : {}), ...to,
      cwd: where.cwd, ...(branch ? { branch } : {}), ...(where.worktree ? { worktree: where.worktree } : {}),
    };
    const item: ChatItem = store.chat('shell', line);
    item.shell = run;
    this.procs.set(item.id, startLine(run, where.cwd, () => this.pushSoon(), () => {
      const end = settleRun(run, store.data.workers.find((w) => w.id === run.to), (id) => {
        const w = store.data.workers.find((x) => x.id === id)!;
        return this.relay?.(id, relayMessage(run, w, caseless), relayLog(run)) ?? 'gone';
      });
      run.sent = end.sent;
      if (end.relay) run.relay = end.relay;
      if (end.update) store.pushUpdate(end.update);
      store.changed();
      if (run.ask && run.sent !== 'off') store.emit('shell-done');
      // Still counted until the Dispatcher took its turn for it, so "sleep when done" sees no gap in between.
      this.procs.delete(item.id);
      store.emit('changed');
      opts.onEnd?.(run);
    }));
    return item.id;
  }

  /** The user picked where a run still going sends its result: a Worker, the Dispatcher only or none. */
  setTo(id: string, to: string) {
    const item = store.data.chat.find((c) => c.id === id);
    if (!item?.shell?.running || !validRelay(to, store.data.workers)) return;
    item.shell.to = to;
    // A pick is the user's: it goes whatever the run's end.
    delete item.shell.onFail;
    store.changed();
  }

  stop(id: string) {
    const e = this.procs.get(id);
    const item = store.data.chat.find((c) => c.id === id);
    if (!e || !item?.shell?.running) return;
    e.stop();
    store.changed();
  }

  /** The app is quitting. */
  stopAll() {
    if (!this.procs.size) return;
    for (const e of this.procs.values()) e.stop(true);
    store.changed();
  }

  /** Runs that were going when the app last quit (or crashed) are over: shown as stopped, not sent. */
  settle() {
    let any = false;
    for (const c of store.data.chat) {
      if (c.shell?.running) {
        Object.assign(c.shell, { running: false, stopped: true, sent: c.shell.sent === 'wait' ? 'off' : c.shell.sent });
        any = true;
      }
    }
    if (any) store.changed();
  }

  /** Output arrives in bursts; the window gets it at most a few times a second, without a save. */
  private pushSoon() {
    if (this.pushTimer) return;
    this.pushTimer = setTimeout(() => { this.pushTimer = null; store.emit('changed'); }, 250);
  }
}

export const shell = new Shell();
