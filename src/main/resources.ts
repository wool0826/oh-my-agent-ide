// The resource monitor's readings (T-0390): the computer's CPU and memory, the drive, and the CPU, memory and process
// count of the IDE, the Dispatcher, Codex and each Worker. One reading a tick: the OS process table once, the cores'
// times, the memory in use (shared/sysMem.ts); sent to the window on its own channel (`res-sample`), never in the app's state, so nothing
// else is drawn again. Rules and numbers are in shared/resources.ts.
import os from 'node:os';
import fs from 'node:fs';
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { app, type BrowserWindow } from 'electron';
import { log } from './log';
import { paths } from './paths';
import { fakeMode } from './fake';
import { store } from './store';
import {
  DISK_EVERY_MS, DISPATCHER, EVERY_CHIP_MS, EVERY_FULL_MS, FAKE_CORES, FAKE_DISK, IDE,
  cpuTimes, diskRoot, fakeSample, groupsOf, machineCpu, pushRing,
  type CpuTimes, type ResDisk, type ResHistory, type ResPush, type ResSample,
} from '../shared/resources';
import { PS_ARGS, ProcTree, WIN_END, WIN_QUERY, parsePsProcs, parseWinProcs, type ProcRow, type ProcUse } from '../shared/procTree';
import { memFields, sysMem, type MemInput, type SysMem } from '../shared/sysMem';
import { QUEUED } from '../shared/taskStatus';

/** How long one process table may take before that reading goes without it. */
const TABLE_MS = 10_000;

/**
 * Windows: one PowerShell kept running and asked for the table each tick, as starting one costs far more than the
 * query (about 40 ms warm for 250 processes). It is started again after it fails or exits.
 */
class WinTable {
  private ps: ChildProcess | null = null;
  private buf = '';
  private wait: ((text: string | null) => void) | null = null;

  read(): Promise<string | null> {
    if (this.wait) return Promise.resolve(null);
    const ps = this.ps ?? this.start();
    if (!ps?.stdin) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.wait = null; this.stop(); resolve(null); }, TABLE_MS);
      timer.unref?.();
      this.wait = (text) => { clearTimeout(timer); this.wait = null; resolve(text); };
      this.buf = '';
      try { ps.stdin!.write(`${WIN_QUERY}\n`); } catch { this.wait(null); }
    });
  }

  private start(): ChildProcess | null {
    try {
      const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '-'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
      ps.stdout!.setEncoding('utf8');
      ps.stdout!.on('data', (d: string) => {
        this.buf += d;
        const end = this.buf.indexOf(WIN_END);
        if (end >= 0 && this.wait) this.wait(this.buf.slice(0, end));
      });
      ps.stdin!.on('error', () => { /* gone: the next read starts another */ });
      // Only the running one's end fails the read on its way: one stopped before may exit while the next is asked.
      const gone = () => { if (this.ps !== ps) return; this.ps = null; this.wait?.(null); };
      ps.on('error', (e) => { log.warn('[resources] powershell', e.message); gone(); });
      ps.on('exit', gone);
      this.ps = ps;
      return ps;
    } catch (e) {
      log.warn('[resources] powershell', (e as Error).message);
      return null;
    }
  }

  stop() {
    const ps = this.ps;
    this.ps = null;
    this.wait?.(null);
    try { ps?.stdin?.end(); ps?.kill(); } catch { /* already gone */ }
  }
}

/** macOS and Linux: ps, started each tick (cheap there). */
function psTable(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('ps', PS_ARGS, { env: { ...process.env, LC_ALL: 'C' }, timeout: TABLE_MS, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (err, out) => resolve(err ? null : out));
  });
}

/** A command's output, or null when it fails or takes more than 5 s. */
function run(cmd: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 5_000, windowsHide: true }, (err, out) => resolve(err ? null : out));
  });
}

/**
 * The computer's memory in use, as the system's own monitor counts it (shared/sysMem.ts): macOS from vm_stat and the
 * pressure sysctl, Linux from /proc/meminfo, Windows from Electron's total and available.
 */
let memFellBack = false;
async function readSysMem(): Promise<SysMem> {
  const sys = process.getSystemMemoryInfo();
  const platform = process.platform;
  const [vmStat, pressure, meminfo] = await Promise.all([
    platform === 'darwin' ? run('/usr/bin/vm_stat', []) : null,
    platform === 'darwin' ? run('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level']) : null,
    platform === 'linux' ? fs.promises.readFile('/proc/meminfo', 'utf8').catch(() => null) : null,
  ]);
  const m = sysMem({ platform, totalKb: sys.total, freeKb: sys.free, vmStat, pressure, meminfo });
  // Without vm_stat's counts the reading is Electron's total − free again, the file cache counted as used: said once.
  if (platform === 'darwin' && m.cached === undefined && !memFellBack) { memFellBack = true; log.warn('[resources] vm_stat unreadable: memory in use includes the file cache'); }
  return m;
}

/** Names for the IDE's own processes: what Electron calls each (its main process, a page, the GPU, a utility's name). */
function appNames(): Map<number, string> {
  const out = new Map<number, string>();
  try {
    for (const m of app.getAppMetrics()) {
      const name = m.type === 'Browser' ? 'Main' : m.type === 'Tab' ? 'Renderer' : m.type === 'Utility' ? (m.name || 'Utility') : m.type;
      out.set(m.pid, name);
    }
  } catch { /* no names */ }
  return out;
}

class Resources {
  private win: BrowserWindow | null = null;
  /** Whose each process is: the app's own from its start, a session's Claude Code (its label), the Codex server. */
  private tree = new ProcTree();
  private ring: ResSample[] = [];
  private last: ResPush | null = null;
  private prevCpu: CpuTimes | null = null;
  private prevAt = 0;
  /** When the last process table came. */
  private tableAt = 0;
  private disk: ResDisk | null = null;
  private diskAt = 0;
  private table = process.platform === 'win32' ? new WinTable() : null;
  private timer: NodeJS.Timeout | null = null;
  private full = false;
  private busy = false;
  private stopped = false;
  private fakeAt = 0;

  constructor() {
    this.tree.track(process.pid, IDE, Date.now());
  }

  /**
   * A process just started for `owner` (a session's label, CODEX): it and all it starts are that group's for as long as
   * they run. null: a program the user opened from the app, which is not the app's.
   */
  track(pid: number | undefined, owner: string | null) {
    if (pid) this.tree.track(pid, owner, Date.now());
  }

  /** It ended: its pid may be another program's from now on. */
  untrack(pid: number | undefined) {
    if (pid) this.tree.ended(pid, Date.now());
  }

  private fakeHooked = false;

  /** The window to read for and send to; a window made again (macOS re-activation) takes the old one's place. */
  start(win: BrowserWindow) {
    this.win = win;
    this.stopped = false;
    if (fakeMode()) {
      if (!this.fakeHooked) { this.fakeHooked = true; store.on('changed', () => this.fakeFill()); }
      this.fakeFill();
      return;
    }
    this.schedule(0);
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.table?.stop();
  }

  /** The popover or the Monitor view shows the readings (`full`), or only the chip: every 5 s or every 15 s. */
  want(full: boolean) {
    if (this.full === full) return;
    this.full = full;
    // Opened after a while of slow readings: one now, so what opens is up to date.
    if (full && !fakeMode() && Date.now() - this.prevAt > EVERY_FULL_MS) this.schedule(0);
  }

  history(): ResHistory {
    return { ring: this.ring, last: this.last ? { ...this.last, ring: undefined } : null };
  }

  private schedule(ms: number) {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.tick(); }, ms);
  }

  /** The window is on screen: readings nobody sees are not taken (a hidden or minimised window). */
  private seen() {
    const w = this.win;
    return !!w && !w.isDestroyed() && w.isVisible() && !w.isMinimized();
  }

  private async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      if (this.seen()) await this.read();
    } catch (e) {
      log.warn('[resources]', (e as Error).message);
    } finally {
      this.busy = false;
      this.schedule(this.full ? EVERY_FULL_MS : EVERY_CHIP_MS);
    }
  }

  /** One reading of everything, kept and sent. */
  async read(): Promise<ResPush> {
    const at = Date.now();
    const cores = Math.max(1, os.cpus().length);
    const times = cpuTimes(os.cpus());
    const cpu = machineCpu(this.prevCpu, times);
    this.prevCpu = times;
    const [m, text] = await Promise.all([readSysMem(), this.table ? this.table.read() : psTable()]);
    const rows: ProcRow[] = text === null ? [] : this.table ? parseWinProcs(text) : parsePsProcs(text);
    const names = appNames();
    // A failed table is no table: the next one compares with the last that came, over the time since then.
    const now = Date.now();
    const by = rows.length ? this.tree.read(rows, now) : new Map<string, ProcUse[]>();
    const { groups, procs } = groupsOf(by, this.tableAt ? now - this.tableAt : 0, cores, (r) => names.get(r.pid) ?? r.name);
    if (rows.length) this.tableAt = now;
    this.prevAt = at;
    await this.readDisk(at);
    const sample: ResSample = { at, cpu, ...memFields(m), groups };
    return this.send({ sample, procs, disk: this.disk, cores });
  }

  private async readDisk(at: number) {
    if (this.disk && at - this.diskAt < DISK_EVERY_MS) return;
    this.diskAt = at;
    const dir = paths().home;
    try {
      const s = await fs.promises.statfs(dir);
      this.disk = { root: diskRoot(dir), free: s.bavail * s.bsize, total: s.blocks * s.bsize };
    } catch { /* not this time */ }
  }

  private send(push: ResPush): ResPush {
    pushRing(this.ring, push.sample);
    this.last = push;
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send('res-sample', push);
    return push;
  }

  // ---------- fake agents: fixed readings, the same on every run ----------

  private fakeKey = '';

  /**
   * The groups a fake reading has: the IDE, the Dispatcher and each Worker (not archived) that has started a task. Its
   * session stays open after the task, as for real, so it keeps its group.
   */
  private fakeIds(): string[] {
    const live = new Set(store.data.workers.filter((w) => w.status !== 'archived').map((w) => w.id));
    const ws = new Set(store.data.tasks.filter((x) => x.workerId && live.has(x.workerId) && !QUEUED.has(x.status)).map((x) => x.workerId!));
    return [IDE, DISPATCHER, ...[...ws].sort()];
  }

  /**
   * The last 60 fake readings for the groups there are now, sent whole (`ring`): drawn again when a Worker starts or
   * ends, and one step on when a test asks (`next`).
   */
  fakeFill(next = false) {
    const ids = this.fakeIds();
    if (!next && this.fakeAt && ids.join() === this.fakeKey) return this.last;
    this.fakeKey = ids.join();
    if (next || !this.fakeAt) this.fakeAt += next ? 1 : 60;
    this.ring = [];
    let push: ResPush | null = null;
    for (let i = this.fakeAt - 60; i < this.fakeAt; i += 1) {
      const { sample, procs } = fakeSample(i, ids);
      pushRing(this.ring, sample);
      push = { sample, procs, disk: FAKE_DISK, cores: FAKE_CORES, ring: this.ring };
    }
    this.last = push;
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send('res-sample', push);
    return push;
  }

  /** Tests: the last fake reading again with the memory a system's text gives (a macOS vm_stat sample on any system). */
  fakeMem(input: MemInput) {
    const last = this.fakeFill();
    if (!last) return null;
    const { at, cpu, groups } = last.sample;
    const sample: ResSample = { at, cpu, groups, ...memFields(sysMem(input)) };
    this.ring[this.ring.length - 1] = sample;
    const push: ResPush = { ...last, sample, ring: this.ring };
    this.last = push;
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send('res-sample', push);
    return push;
  }
}

export const resources = new Resources();
