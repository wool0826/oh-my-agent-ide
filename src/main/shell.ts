import { randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { store } from './store';
import { ghEnv } from './repos';
import { paths } from './paths';
import { t } from './i18n';
import { log } from './log';
import { kill, OUTPUT_WAIT_MS, whenEnded } from './procs';
import { nowIso } from './util';
import type { PtyJob, PtyJobEvents, PtyJobSpec } from './pty';
import type { RunPipe } from './ptyHost';
import { loadSettings } from './settings';
import { dropRcNoise, errRows, lineCount, markErr, shellArgs, SHELL_KEEP, SHELL_KEEP_CHARS, SHELL_MAX, tailLines, type ShellSpawn } from '../shared/shell';
import { answerable, asksOnScreen, dropEcho, hideSecrets, holdSecret, isRunKey, runAsks, runKeyBytes } from '../shared/shellInput';
import { RunScreen, TtyText, WholeCodes } from '../shared/runScreen';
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

/** What the user typed for a run: a line, or a key by itself. `secret`: typed into the masked field. */
export interface RunInput { text?: string; key?: string; secret?: boolean }

/** A line on its way: Stop ends it and what it started (`quit`: the app is quitting). */
export interface Running { stop(quit?: boolean): void; /** Only a run started with a terminal takes it (`run.input`). */ input?(o: RunInput): void }

/** Starts a command whose input is a pseudo terminal (main/pty.ts job); null where there is none. */
export type OpenJob = (o: PtyJobSpec, on: PtyJobEvents) => Promise<PtyJob | null>;

/** The size of a run's terminal: as wide as the console a run had before, which PowerShell fits its tables to. */
const JOB_COLS = 120;
const JOB_ROWS = 50;
/**
 * After a line is sent, the run's own output waits this long at most for the terminal's echo of it: the two come on
 * different ways, and the answer belongs behind its question, before what it led to.
 */
const ECHO_WAIT_MS = 150;
/** A stopped run whose end never came is taken as over after this long. */
const STOP_WAIT_MS = 8000;

/**
 * What a run shows (`run.out`, its line count and stderr lines) as its output comes, for both ways to run it. The
 * secrets typed into it never get there.
 */
class RunOutput {
  private screen = new RunScreen(SHELL_MAX);
  // stderr lines by their number over all the output; the run keeps where they are in its kept end (G2).
  private errAbs: number[] = [];
  private secrets: string[] = [];
  /** What of a secret's echo is still to come. */
  private skip = '';
  constructor(private run: ShellRun) {}

  /** `moves`: the run has a terminal, so its cursor codes count. */
  add(text: string, err = false, moves = false, menu = false) {
    if (!text) return;
    const s = this.screen;
    // The line this chunk starts on (the one being written, or the next).
    const from = s.line;
    s.write(text, moves);
    if (err) {
      const to = s.out.endsWith('\n') ? s.breaks - 1 : s.breaks;
      if (to >= from) this.errAbs = markErr(this.errAbs, from, to, Math.max(0, s.breaks - SHELL_KEEP - 1));
    }
    this.show(true);
    if (!moves) return;
    const asks = runAsks(s.out, menu || s.moved);
    if (asks) this.run.asks = asks; else delete this.run.asks;
  }

  /** What the terminal shows by itself: the echo of what was typed, without a secret's. */
  tty(text: string, whole: boolean) {
    const r = dropEcho(text, this.skip);
    this.skip = r.skip;
    this.add(r.show, false, true, whole);
  }

  secret(text: string) {
    if (!text) return;
    this.secrets.push(text);
    this.skip = text;
  }

  /** The run is over; `note` is why it could not start. */
  end(note?: string) {
    if (note) this.screen.write(`${note}\n`);
    this.show(false);
    this.run.lines = Math.max(this.run.lines, lineCount(this.screen.out));
    // Why it could not start is an error line too: the last one.
    if (note) this.run.err = [...new Set([...(this.run.err ?? []), lineCount(this.run.out) - 1])];
    this.secrets = [];
  }

  /** Puts the output's end on the run, all of it without the secrets; `more`: some may still come. */
  private show(more: boolean) {
    const { run, screen: s, secrets } = this;
    let out = s.out;
    if (secrets.length) {
      // More than is kept, so none is cut in two where the kept end starts.
      out = hideSecrets(out.slice(-4 * SHELL_KEEP_CHARS), secrets);
      if (more) out = holdSecret(out, secrets);
    }
    run.out = tailLines(out);
    run.lines = s.breaks + (s.out && !s.out.endsWith('\n') ? 1 : 0);
    if (!this.errAbs.length) return;
    // The kept end drops the line breaks it ends with: its last line is the one before them.
    const lastAbs = s.breaks - (/\n*$/.exec(s.out)?.[0].length ?? 0);
    const rows = errRows(this.errAbs, lastAbs, lineCount(run.out));
    if (rows.length) run.err = rows; else delete run.err;
  }
}

/**
 * Runs `run.cmd` in `cwd` and keeps the end of its output on `run` as it comes (`output`), then its exit code and
 * time (`ended`, once). It is over when its own process is (main/procs.ts whenEnded).
 *
 * With `open` it can be answered (T-0870): its input is a pseudo terminal, its output stays on pipes. Without one, or
 * when that cannot start here, its input is closed as it always was, so nothing waits for an answer nobody can give.
 */
export function startLine(run: ShellRun, cwd: string, output: () => void, ended: () => void, open?: OpenJob | null): Running {
  const win = process.platform === 'win32';
  const profile = loadSettings().shellProfile !== false;
  const how = shellArgs({ platform: process.platform, shell: process.env.SHELL || '/bin/sh', cmd: run.cmd, profile, pwsh: win && profile ? findPwsh() : null });
  const env = ghEnv(run.repo ? store.repo(run.repo) : null);
  const show = new RunOutput(run);
  const started = Date.now();
  log.info(`shell run in ${cwd} (${how.file}${profile ? ', profile' : ''})`, run.cmd);
  const finish = (code: number | null, note?: string) => {
    show.end(note);
    delete run.input;
    delete run.asks;
    run.running = false;
    run.code = run.stopped ? null : code;
    run.ms = Date.now() - started;
    log.info(`shell run in ${cwd} ended`, run.code);
    ended();
  };
  const plain = () => startPlain(run, how, cwd, env, show, output, finish);
  return open ? startAnswerable(run, how, cwd, env, show, output, finish, open, plain) : plain();
}

type Finish = (code: number | null, note?: string) => void;

/** One stream of a run as it comes: a marked run's starts with what the rc files print, dropped up to its own RC_DONE. */
function rcFilter(how: ShellSpawn, keep: (text: string) => void) {
  let rc: string | null = how.marked ? '' : null;
  return (text: string, last = false) => {
    const r = dropRcNoise(rc, text, last);
    rc = r.pending;
    if (r.show) keep(r.show);
  };
}

/** The line with its input closed: a command that asks gets the end of input at once. */
function startPlain(run: ShellRun, how: ShellSpawn, cwd: string, env: NodeJS.ProcessEnv, show: RunOutput, output: () => void, finish: Finish): Running {
  const win = process.platform === 'win32';
  const proc: ChildProcess = spawn(how.file, how.args, {
    cwd, env, windowsHide: true,
    // Its own process group, so Stop also stops what it started.
    detached: !win,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let done = false;
  /** Shows what each stream still holds back: at its end, or when it is not waited for any longer. */
  const flush: (() => void)[] = [];
  // One decoder for each stream, so a character split between chunks stays whole.
  for (const [stream, err] of [[proc.stdout, false], [proc.stderr, true]] as const) {
    const dec = new StringDecoder('utf8');
    // What a program left in the background still prints is not this line's.
    const take = rcFilter(how, (text) => { if (!done) { show.add(text, err); output(); } });
    let open = true;
    const last = () => { if (open) { open = false; take(dec.end(), true); } };
    flush.push(last);
    stream?.on('data', (d: Buffer) => { if (open) take(dec.write(d)); });
    stream?.on('end', last);
  }
  const ending = whenEnded(proc, (code, note) => {
    for (const f of flush) f();
    done = true;
    finish(code, note);
  });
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

/** The line with a pseudo terminal as its input; `plain` runs it instead where that cannot be. */
function startAnswerable(run: ShellRun, how: ShellSpawn, cwd: string, env: NodeJS.ProcessEnv, show: RunOutput, output: () => void, finish: Finish, open: OpenJob, plain: () => Running): Running {
  const win = process.platform === 'win32';
  const whole = asksOnScreen(run.cmd);
  let dir = '';
  let job: PtyJob | null = null;
  let instead: Running | null = null;
  let over = false;
  /** The app quits: what does not end is ended for good sooner. */
  let quitting = false;
  /** Its own process ended, with this code; only the rest of its output is waited for. */
  let exit: { code: number | null } | null = null;
  let wait: NodeJS.Timeout | undefined;
  const waiting = new Set<RunPipe>(whole ? ['err'] : ['out', 'err']);
  const codes = { out: new WholeCodes(), err: new WholeCodes() };
  const take = {
    out: rcFilter(how, (text) => show.add(text, false, true)),
    err: rcFilter(how, (text) => show.add(text, true, true)),
  };
  const tty = new TtyText(JOB_ROWS, JOB_COLS, whole);
  let codeText = '';

  /** What came from the pipes since a line was sent whose echo is not here yet; null when nothing waits. */
  let held: (() => void)[] | null = null;
  let echo: NodeJS.Timeout | undefined;
  const letGo = () => {
    clearTimeout(echo);
    const fns = held ?? [];
    held = null;
    for (const f of fns) f();
  };
  const inTurn = (fn: () => void) => { if (held) held.push(fn); else fn(); };

  const end = (code: number | null, note?: string) => {
    if (over) return;
    letGo();
    // What was held may have ended it.
    if (over) return;
    over = true;
    clearTimeout(wait);
    for (const from of ['out', 'err'] as const) take[from]('', true);
    job?.forget(!run.stopped && waiting.size > 0);
    if (dir) fs.rm(dir, { recursive: true, force: true }, () => { /* the system clears its temporary folder */ });
    finish(code, note);
  };
  const exited = (code: number | null) => {
    if (exit || over) return;
    exit = { code };
    if (!waiting.size) end(code);
    // As in whenEnded: a program left in the background holds the output open.
    else wait = setTimeout(() => end(code), OUTPUT_WAIT_MS);
  };
  const on: PtyJobEvents = {
    data(d, from) {
      if (over) return;
      if (from === 'code') {
        codeText += d;
        if (codeText.includes('\n')) inTurn(() => exited(/^-?\d+/.test(codeText) ? Number.parseInt(codeText, 10) : 1));
        return;
      }
      if (from) inTurn(() => { take[from](codes[from].take(d)); output(); });
      else {
        const text = tty.take(d);
        show.tty(text, whole);
        output();
        if (held && text.includes('\n')) letGo();
      }
    },
    end: (from) => inTurn(() => {
      waiting.delete(from);
      if (exit && !waiting.size) end(exit.code);
    }),
    exit: (code, error) => inTurn(() => { if (error) end(1, error); else exited(code); }),
  };
  const begin = async () => {
    const id = randomUUID();
    if (!win) dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-run-'));
    const at = (name: string) => (win ? `\\\\.\\pipe\\oma-${id}-${name}` : path.join(dir, name));
    const pipes = { ...(whole ? {} : { out: at('out') }), err: at('err'), ...(win ? { code: at('code'), hold: at('hold') } : {}) };
    const line = answerable(how, process.platform, pipes);
    return line && open({ file: line.file, args: line.args, cwd, env: { ...env, ...line.env }, cols: JOB_COLS, rows: JOB_ROWS, pipes }, on);
  };
  const stopJob = () => {
    job!.kill(quitting);
    setTimeout(() => end(null), STOP_WAIT_MS).unref();
  };
  void begin().catch((e: Error) => { log.warn('shell run without a terminal', e.message); return null; }).then((j) => {
    if (over) { j?.kill(); j?.forget(false); return; }
    if (!j) {
      if (dir) fs.rm(dir, { recursive: true, force: true }, () => { /* as above */ });
      if (run.stopped) { over = true; finish(null); } else instead = plain();
      return;
    }
    job = j;
    if (run.stopped) { stopJob(); return; }
    run.input = true;
    output();
  });
  return {
    stop(quit = false) {
      if (instead) { instead.stop(quit); return; }
      if (over) return;
      if (exit) { if (!quit) end(exit.code); return; }
      run.stopped = true;
      quitting = quit;
      if (job) stopJob();
    },
    input(o) {
      if (!job || over || exit) return;
      if (isRunKey(o.key)) { job.write(runKeyBytes(o.key, process.platform)); return; }
      if (typeof o.text !== 'string') return;
      // One line: a break inside it would answer the next question too.
      const text = o.text.replace(/[\r\n]+/g, ' ');
      if (o.secret || run.asks === 'secret') show.secret(text);
      held ??= [];
      clearTimeout(echo);
      echo = setTimeout(letGo, ECHO_WAIT_MS);
      job.write(`${text}\r`);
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
  private open: OpenJob | null = null;

  /** Who passes a run's result on to a Worker (T-0314). */
  onRelay(fn: Relay) { this.relay = fn; }
  /** Where a run gets the terminal its questions are answered in (main/pty.ts); set by main/index.ts. */
  onOpen(fn: OpenJob) { this.open = fn; }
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
      // One the app starts by itself has nobody to answer it: its input stays closed.
    }, opts.merge ? null : this.open));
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

  /** What the user typed in a run's card. */
  input(id: string, o: RunInput) {
    if (store.data.chat.find((c) => c.id === id)?.shell?.running) this.procs.get(id)?.input?.(o);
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
        delete c.shell.input;
        delete c.shell.asks;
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
