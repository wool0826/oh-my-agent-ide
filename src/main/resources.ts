// The resource monitor's readings (T-0390): the computer's CPU and memory, the drive, and the CPU, memory and process
// count of the IDE, the Dispatcher, Codex and each Worker. One reading a tick: the OS process table once, the cores'
// times, the memory in use (shared/sysMem.ts); sent to the window on its own channel (`res-sample`), never in the app's state, so nothing
// else is drawn again. Rules and numbers are in shared/resources.ts. Whose each process is (T-0663) is remembered in
// shared/procTree.ts from the table (main/procTable.ts), which is therefore read for a hidden window too.
import os from 'node:os';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { app, type BrowserWindow } from 'electron';
import { log } from './log';
import { paths } from './paths';
import { ProcTable } from './procTable';
import { fakeMode } from './fake';
import { store } from './store';
import { loadSettings } from './settings';
import {
  DISK_EVERY_MS, DISPATCHER, EVERY_CHIP_MS, EVERY_FULL_MS, FAKE_CORES, FAKE_DISK, FOLLOW_MS, IDE,
  cpuTimes, diskRoot, fakeSample, groupsOf, machineCpu, pushRing,
  type CpuTimes, type ResDisk, type ResHistory, type ResPush, type ResSample,
} from '../shared/resources';
import { ProcTree } from '../shared/procTree';
import { coresMask, type Bound } from '../shared/cpuLimit';
import { memFields, sysMem, type MemInput, type SysMem } from '../shared/sysMem';
import { QUEUED } from '../shared/taskStatus';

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

/** A timer may fire this much early: the reading it is for is due. */
const DUE_SLACK_MS = 100;

class Resources {
  private win: BrowserWindow | null = null;
  /** Whose each process is: the app's own from its start, a session's Claude Code (its label), the Codex server. */
  private tree = new ProcTree();
  private ring: ResSample[] = [];
  private last: ResPush | null = null;
  private prevCpu: CpuTimes | null = null;
  private prevAt = 0;
  /** Since when the processes' CPU time counts for the next reading. */
  private takenAt = 0;
  private disk: ResDisk | null = null;
  private diskAt = 0;
  private table = new ProcTable();
  private timer: NodeJS.Timeout | null = null;
  private full = false;
  private busy = false;
  private stopped = false;
  private fakeAt = 0;

  constructor() {
    this.tree.track(process.pid, IDE, Date.now(), true);
  }

  /**
   * A process just started for `owner` (a session's label, CODEX): it and all it starts are that group's for as long as
   * they run. null: a program the user opened from the app, which is not the app's. `limited`: they keep to the
   * processors of the setting (T-0961), as a Worker's session and the merge queue's checks do.
   */
  track(pid: number | undefined, owner: string | null, limited = false) {
    if (!pid) return;
    this.tree.track(pid, owner, Date.now(), false, limited);
    if (limited && this.limits()) { this.bind([{ pid, start: 0 }]); this.soon(); }
  }

  /** It ended: its pid may be another program's from now on. */
  untrack(pid: number | undefined) {
    if (pid) this.tree.ended(pid, Date.now());
  }

  // ---------- the processors of the Workers and the merge queue (T-0961) ----------

  /** The masks given so far, the one in use last. */
  private masks: bigint[] = [];
  private hurry = false;

  /** Whether processes are bound now: a run of the tests with fake agents has no process table unless it asks for one. */
  private limits() {
    return this.table.keeps && !!this.win && !this.stopped && (!fakeMode() || process.env.OMA_E2E_CPU === '1');
  }

  /** The setting changed: what runs now gets the new number too. */
  cpuChanged() {
    if (this.limits()) this.soon();
  }

  /** Takes a table now: a process that started something before it was bound left that on all processors. */
  private soon() {
    this.hurry = true;
    if (!this.busy) this.schedule(0);
  }

  /** Every table does it again for all of them: cheap, and nothing is missed when PowerShell had to be started anew. */
  private bind(list: readonly Bound[]) {
    const all = os.cpus().length;
    const mask = coresMask(loadSettings().cpuCores, all);
    // With all of them nothing is bound, unless something was before.
    if (mask === null || (mask === coresMask(all, all) && !this.masks.length)) return;
    if (mask !== this.masks.at(-1)) this.masks = [...this.masks.filter((m) => m !== mask), mask];
    this.table.bind(list, mask, this.masks);
  }

  private fakeHooked = false;

  /** The window to read for and send to; a window made again (macOS re-activation) takes the old one's place. */
  start(win: BrowserWindow) {
    this.win = win;
    this.stopped = false;
    if (fakeMode()) {
      if (!this.fakeHooked) { this.fakeHooked = true; store.on('changed', () => this.fakeFill()); }
      this.fakeFill();
      if (!this.limits()) return;
    }
    this.schedule(0);
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.table.stop();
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

  /** The window is on screen: for a hidden or minimised one there are no readings, only the processes are followed. */
  private seen() {
    const w = this.win;
    return !!w && !w.isDestroyed() && w.isVisible() && !w.isMinimized();
  }

  private async tick() {
    if (this.busy) return;
    this.busy = true;
    this.hurry = false;
    try {
      if (!this.seen() || fakeMode()) await this.skip();
      else if (Date.now() >= this.prevAt + this.every() - DUE_SLACK_MS) await this.read();
      else await this.follow();
    } catch (e) {
      log.warn('[resources]', (e as Error).message);
    } finally {
      this.busy = false;
      const left = this.prevAt + this.every() - Date.now();
      this.schedule(this.hurry ? 0 : this.table.keeps ? this.every() : left > DUE_SLACK_MS ? Math.min(left, FOLLOW_MS) : FOLLOW_MS);
    }
  }

  private every() {
    return this.full ? EVERY_FULL_MS : EVERY_CHIP_MS;
  }

  /** Takes the process table, so what starts next is known by who started it. False when it could not be read. */
  private async follow(): Promise<boolean> {
    const rows = await this.table.read();
    if (rows.length) this.tree.read(rows, Date.now());
    if (rows.length && this.limits()) this.bind(this.tree.limited());
    return rows.length > 0;
  }

  /** Nobody sees the window: whose each process is stays known, and the next reading counts from here. */
  private async skip() {
    if (!(await this.follow())) return;
    this.tree.take();
    this.takenAt = Date.now();
    this.prevCpu = cpuTimes(os.cpus());
  }

  /** One reading of everything, kept and sent. */
  async read(): Promise<ResPush> {
    const at = Date.now();
    const cores = Math.max(1, os.cpus().length);
    const times = cpuTimes(os.cpus());
    const cpu = machineCpu(this.prevCpu, times);
    this.prevCpu = times;
    const [m, ok] = await Promise.all([readSysMem(), this.follow()]);
    const names = appNames();
    // A failed table gives no groups: the next one counts from the last that came, over the time since then.
    const now = Date.now();
    const { groups, procs } = groupsOf(ok ? this.tree.take() : new Map(), this.takenAt ? now - this.takenAt : 0, cores, (r) => names.get(r.pid) ?? r.name);
    if (ok) this.takenAt = now;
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
