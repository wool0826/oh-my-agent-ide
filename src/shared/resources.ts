// The resource monitor (T-0390): what the computer and the app's own processes use, read by main/resources.ts and drawn
// by the top bar's chip, its popover and the Monitor view (renderer/ui/resources.ts). Pure: the readings come in as
// text and numbers, the window gets samples, paths and labels.
import type { MemPressure } from './sysMem';

/** One process of the OS table. `cpuMs`: CPU time used since it started, user and kernel. `mem`: resident bytes. */
export interface ProcRow { pid: number; ppid: number; cpuMs: number; mem: number; name: string }

/** A kind of process group: the IDE itself (and helpers it starts), the Dispatcher, the shared Codex server, a Worker. */
export type GroupKind = 'ide' | 'dispatcher' | 'codex' | 'worker';

/** Processes of one group by name: how many, their CPU % and memory. */
export interface ResProc { name: string; n: number; cpu: number; mem: number }

/** One group at one moment. `cpu`: % of the whole computer (every core is 100). `mem`: bytes. `n`: processes. */
export interface ResGroup { id: string; kind: GroupKind; cpu: number; mem: number; n: number }

/**
 * One reading: the computer's CPU % and memory in use, and the app's groups. `memCache`: the file cache, not in `mem`
 * (macOS, Linux); `memPressure`: macOS's memory pressure (shared/sysMem.ts).
 */
export interface ResSample { at: number; cpu: number; mem: number; memTotal: number; memCache?: number; memPressure?: MemPressure; groups: ResGroup[] }

/** The drive the app keeps its data and worktrees on. `root`: as shown ("C:", "/"). */
export interface ResDisk { root: string; free: number; total: number }

/**
 * What the window gets with each reading: the sample, the processes of each group as now, the drive and the core
 * count. `ring`: every reading kept, which replaces the window's (fake readings only).
 */
export interface ResPush { sample: ResSample; procs: Record<string, ResProc[]>; disk: ResDisk | null; cores: number; ring?: ResSample[] }

/** Everything the window needs when it starts listening. */
export interface ResHistory { ring: ResSample[]; last: ResPush | null }

/** The group of the IDE's own processes and of everything it starts that is no one else's. */
export const IDE = 'IDE';
export const DISPATCHER = 'Dispatcher';
export const CODEX = 'Codex';

/** Readings kept: an hour. */
export const KEEP_MS = 60 * 60_000;
/** Seconds between readings while the popover or the Monitor view shows them, and while only the chip does. */
export const EVERY_FULL_MS = 5_000;
export const EVERY_CHIP_MS = 15_000;
/** The drive is read again after this long. */
export const DISK_EVERY_MS = 60_000;

export const groupKind = (id: string): GroupKind => (id === IDE ? 'ide' : id === DISPATCHER ? 'dispatcher' : id === CODEX ? 'codex' : 'worker');

/** The PowerShell line that lists every process as "pid,ppid,cpu (100 ns),working set,name", then an end mark. */
export const WIN_QUERY = "Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,KernelModeTime,UserModeTime,WorkingSetSize,Name | ForEach-Object { '{0},{1},{2},{3},{4}' -f $_.ProcessId,$_.ParentProcessId,($_.KernelModeTime+$_.UserModeTime),$_.WorkingSetSize,$_.Name }; '@@END'";
export const WIN_END = '@@END';
/** ps's columns on macOS and Linux: pid, parent, CPU time, resident KB, command. */
export const PS_ARGS = ['-axo', 'pid=,ppid=,time=,rss=,comm='];

const num = (s: string | undefined) => { const n = Number(s); return Number.isFinite(n) ? n : NaN; };
const exeName = (s: string) => s.replace(/\.exe$/i, '');

/** The Windows query's lines. Lines that do not read as a process are left out. */
export function parseWinProcs(text: string): ProcRow[] {
  const out: ProcRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\d+),(\d+),(\d*),(\d*),(.*)$/.exec(line.trim());
    if (!m) continue;
    out.push({ pid: num(m[1]), ppid: num(m[2]), cpuMs: (num(m[3]) || 0) / 10_000, mem: num(m[4]) || 0, name: exeName(m[5].trim()) });
  }
  return out;
}

/** ps's CPU time: "[[dd-]hh:]mm:ss[.cc]" in ms. */
export function psTimeMs(s: string): number {
  const m = /^(?:(\d+)-)?(.+)$/.exec(s.trim());
  if (!m) return NaN;
  const parts = m[2].split(':').map(Number);
  if (!parts.length || parts.length > 3 || parts.some((p) => !Number.isFinite(p))) return NaN;
  const secs = parts.reduce((a, p) => a * 60 + p, 0);
  return (secs + (m[1] ? Number(m[1]) * 86_400 : 0)) * 1000;
}

/** ps's lines (PS_ARGS). The command is the rest of the line; its file name is kept. */
export function parsePsProcs(text: string): ProcRow[] {
  const out: ProcRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\d+)\s+(.+)$/.exec(line);
    if (!m) continue;
    const cpuMs = psTimeMs(m[3]);
    out.push({ pid: num(m[1]), ppid: num(m[2]), cpuMs: Number.isFinite(cpuMs) ? cpuMs : 0, mem: num(m[4]) * 1024, name: m[5].trim().split('/').pop() ?? m[5].trim() });
  }
  return out;
}

/**
 * The app's processes by group: the IDE's process and all it started, each under the nearest started root that
 * belongs to someone (`roots`: pid → group, a session's process or the Codex server) and else under the IDE.
 */
export function groupProcs(rows: readonly ProcRow[], mainPid: number, roots: ReadonlyMap<number, string>): Map<string, ProcRow[]> {
  const byPid = new Map(rows.map((r) => [r.pid, r]));
  const kids = new Map<number, ProcRow[]>();
  for (const r of rows) {
    if (r.pid === r.ppid) continue;
    const list = kids.get(r.ppid);
    if (list) list.push(r); else kids.set(r.ppid, [r]);
  }
  const out = new Map<string, ProcRow[]>();
  const main = byPid.get(mainPid);
  if (!main) return out;
  const seen = new Set<number>();
  const stack: [ProcRow, string][] = [[main, IDE]];
  while (stack.length) {
    const [r, g0] = stack.pop()!;
    if (seen.has(r.pid)) continue;
    seen.add(r.pid);
    const g = roots.get(r.pid) ?? g0;
    const list = out.get(g);
    if (list) list.push(r); else out.set(g, [r]);
    for (const k of kids.get(r.pid) ?? []) stack.push([k, g]);
  }
  return out;
}

/** The groups' order: the IDE, the Dispatcher, Codex, then the Workers by number. */
export function groupOrder(a: string, b: string): number {
  const rank = (id: string) => ['ide', 'dispatcher', 'codex', 'worker'].indexOf(groupKind(id));
  return rank(a) - rank(b) || a.localeCompare(b, 'en', { numeric: true });
}

/**
 * CPU % of the whole computer a process used since the last reading: its CPU time's growth over the time passed on
 * every core. A process that was not there last time started since; the first reading has nothing to compare.
 */
export function procCpu(r: ProcRow, prev: ReadonlyMap<number, number> | null, dtMs: number, cores: number): number {
  if (!prev || dtMs <= 0 || cores <= 0) return 0;
  const was = prev.get(r.pid) ?? 0;
  return clampPct((Math.max(0, r.cpuMs - was) / (dtMs * cores)) * 100);
}

const clampPct = (v: number) => Math.min(100, Math.max(0, v));

/** The groups of one reading, in order, with their processes by name (most CPU first, then most memory). */
export function groupsOf(by: ReadonlyMap<string, ProcRow[]>, prev: ReadonlyMap<number, number> | null, dtMs: number, cores: number, label: (r: ProcRow) => string = (r) => r.name): { groups: ResGroup[]; procs: Record<string, ResProc[]> } {
  const groups: ResGroup[] = [];
  const procs: Record<string, ResProc[]> = {};
  for (const id of [...by.keys()].sort(groupOrder)) {
    const rows = by.get(id)!;
    const names = new Map<string, ResProc>();
    let cpu = 0;
    let mem = 0;
    for (const r of rows) {
      const c = procCpu(r, prev, dtMs, cores);
      cpu += c;
      mem += r.mem;
      const name = label(r);
      const p = names.get(name);
      if (p) { p.n += 1; p.cpu += c; p.mem += r.mem; } else names.set(name, { name, n: 1, cpu: c, mem: r.mem });
    }
    groups.push({ id, kind: groupKind(id), cpu: clampPct(cpu), mem, n: rows.length });
    procs[id] = [...names.values()].sort((a, b) => b.cpu - a.cpu || b.mem - a.mem || a.name.localeCompare(b.name));
  }
  return { groups, procs };
}

/** The cores' times summed: what os.cpus() gives. */
export interface CpuTimes { busy: number; total: number }
export function cpuTimes(cpus: readonly { times: { user: number; nice: number; sys: number; idle: number; irq: number } }[]): CpuTimes {
  let busy = 0;
  let total = 0;
  for (const { times: t } of cpus) { busy += t.user + t.nice + t.sys + t.irq; total += t.user + t.nice + t.sys + t.irq + t.idle; }
  return { busy, total };
}

/** The computer's CPU % between two readings of the cores' times. */
export function machineCpu(prev: CpuTimes | null, now: CpuTimes): number {
  if (!prev) return 0;
  const total = now.total - prev.total;
  return total > 0 ? clampPct(((now.busy - prev.busy) / total) * 100) : 0;
}

/** Adds a reading and lets those older than KEEP_MS go. */
export function pushRing(ring: ResSample[], s: ResSample, keepMs = KEEP_MS): ResSample[] {
  ring.push(s);
  let drop = 0;
  while (drop < ring.length - 1 && ring[drop].at < s.at - keepMs) drop += 1;
  if (drop) ring.splice(0, drop);
  return ring;
}

/** The ranges a chart shows. */
export type ResRange = '5m' | '1h';
export const RANGE_MS: Record<ResRange, number> = { '5m': 5 * 60_000, '1h': 60 * 60_000 };

/** The readings in the range that ends at the last one, with the one just before it so the line starts at the edge. */
export function inRange(ring: readonly ResSample[], range: ResRange): ResSample[] {
  if (!ring.length) return [];
  const from = ring[ring.length - 1].at - RANGE_MS[range];
  let i = ring.length - 1;
  while (i > 0 && ring[i - 1].at >= from) i -= 1;
  return ring.slice(Math.max(0, i - 1));
}

/** A value of one reading for a chart: the computer's CPU or memory, or one group's. */
export type Metric = 'cpu' | 'mem';
export function valueOf(s: ResSample, metric: Metric, group?: string): number {
  if (group === undefined) return metric === 'cpu' ? s.cpu : s.mem;
  const g = s.groups.find((x) => x.id === group);
  return g ? (metric === 'cpu' ? g.cpu : g.mem) : 0;
}

const f1 = (v: number) => (Math.round(v * 10) / 10).toString();

/** The readings' points over `w`×`h`: time across (the range ending at the last reading) and 0..max up. */
function points(pts: readonly { at: number; v: number }[], rangeMs: number, max: number, w: number, h: number): string[] {
  if (!pts.length) return [];
  const end = pts[pts.length - 1].at;
  const y = (v: number) => f1(h - (max > 0 ? Math.min(1, Math.max(0, v / max)) : 0) * (h - 2) - 1);
  if (pts.length === 1) return [`${f1(w - 1)} ${y(pts[0].v)}`, `${f1(w)} ${y(pts[0].v)}`];
  return pts.map((p) => `${f1(Math.max(0, w - ((end - p.at) / rangeMs) * w))} ${y(p.v)}`);
}

/** A line through the readings (see points). */
export function linePath(pts: readonly { at: number; v: number }[], rangeMs: number, max: number, w: number, h: number): string {
  const xy = points(pts, rangeMs, max, w, h);
  return xy.length ? `M${xy.join('L')}` : '';
}

/** The area under a line from linePath, down to the bottom. */
export function areaPath(line: string, w: number, h: number): string {
  if (!line) return '';
  const first = /^M([\d.]+)/.exec(line)?.[1] ?? '0';
  return `${line}L${f1(w)} ${f1(h)}L${first} ${f1(h)}Z`;
}

/** A sparkline's line and area for one series. */
export function spark(ring: readonly ResSample[], range: ResRange, metric: Metric, max: number, w: number, h: number, group?: string): { line: string; area: string } {
  const pts = inRange(ring, range).map((s) => ({ at: s.at, v: valueOf(s, metric, group) }));
  const line = linePath(pts, RANGE_MS[range], max, w, h);
  return { line, area: areaPath(line, w, h) };
}

/**
 * The groups stacked: each one's band from the sum of those before it to that sum plus its own, in `ids`' order, as
 * closed paths. A group missing from a reading counts 0 there.
 */
export function stackPaths(ring: readonly ResSample[], range: ResRange, metric: Metric, ids: readonly string[], max: number, w: number, h: number): string[] {
  const rows = inRange(ring, range);
  if (!rows.length) return ids.map(() => '');
  const ms = RANGE_MS[range];
  let base = rows.map(() => 0);
  return ids.map((id) => {
    const top = rows.map((s, i) => base[i] + valueOf(s, metric, id));
    const upper = points(rows.map((s, i) => ({ at: s.at, v: top[i] })), ms, max, w, h);
    const lower = points(rows.map((s, i) => ({ at: s.at, v: base[i] })), ms, max, w, h).reverse();
    base = top;
    return upper.length ? `M${upper.join('L')}L${lower.join('L')}Z` : '';
  });
}

/** The y axis' top for the CPU chart: the computer's most in the range, a tenth more, at 10, 25, 50 or 100%. */
export function cpuAxisMax(ring: readonly ResSample[], range: ResRange): number {
  const most = Math.max(0, ...inRange(ring, range).map((s) => Math.max(s.cpu, s.groups.reduce((a, g) => a + g.cpu, 0))));
  return [10, 25, 50, 100].find((m) => most * 1.1 <= m) ?? 100;
}

/** The y axis' top for a stacked memory chart: the most the groups used together, rounded up to a whole GB. */
export function memAxisMax(ring: readonly ResSample[], range: ResRange): number {
  const gb = 1024 ** 3;
  const most = Math.max(0, ...inRange(ring, range).map((s) => s.groups.reduce((a, g) => a + g.mem, 0)));
  return Math.max(1, Math.ceil(most / gb)) * gb;
}

/** "12%"; under 1 but not 0, "<1%". */
export const pctText = (v: number) => (v > 0 && v < 1 ? '<1%' : `${Math.round(v)}%`);

/** "612 MB", "2.1 GB", "182 GB" (binary units, the way Task Manager and Activity Monitor count). */
export function bytesText(b: number): string {
  const mb = b / 1024 ** 2;
  if (mb < 1000) return `${Math.round(mb)} MB`;
  const gb = b / 1024 ** 3;
  return `${gb < 100 ? gb.toFixed(1) : Math.round(gb)} GB`;
}

/**
 * The chip's short form, as bytesText's figure without the space and the B: "612M", "3.4G", "20.4G", "128G" (T-0412:
 * was "20G" from 10 GB, against the Monitor's "20.4 GB"; "99.9G" measures as wide as "999M").
 */
export function bytesShort(b: number): string {
  const mb = b / 1024 ** 2;
  if (mb < 999.5) return `${Math.round(mb)}M`;
  const gb = b / 1024 ** 3;
  if (gb < 99.95) return `${gb.toFixed(1)}G`;
  // A terabyte or more: "1.5T", no wider than the "99.9G" the chip is sized for.
  return gb < 999.5 ? `${Math.round(gb)}G` : `${(gb / 1024).toFixed(1)}T`;
}

/** The app's groups added up. */
export function appTotal(s: ResSample): { cpu: number; mem: number; n: number } {
  return s.groups.reduce((a, g) => ({ cpu: a.cpu + g.cpu, mem: a.mem + g.mem, n: a.n + g.n }), { cpu: 0, mem: 0, n: 0 });
}

/**
 * The computer is near its limit: CPU at 90% or more, or memory under pressure (macOS: its pressure level; elsewhere
 * 90% in use). The chip takes the warning tone.
 */
export const resHigh = (s: ResSample) => s.cpu >= 90
  || (s.memPressure ? s.memPressure !== 'ok' : s.memTotal > 0 && s.mem / s.memTotal >= 0.9);

/**
 * The chip shows only whole (T-0446): when the strip gives it less room than its figures take, it leaves the strip
 * (no blank gap where it was). Half a pixel of rounding passes.
 */
export const chipCut = (room: number, need: number) => room + 0.5 < need;

/**
 * The font the chip's width was measured in, with the screen's scale (zoom, another display), which rounds the glyphs
 * differently. The width is measured again when it changes (UI font, text size): on macOS the first reading is there
 * before the window's first draw applies the user's text settings, and the chip measured in the default font stayed
 * cut until the app restarted (T-0446).
 */
export const chipFontKey = (s: { fontFamily: string; fontSize: string; fontWeight: string }, scale = 1) =>
  `${s.fontFamily}|${s.fontSize}|${s.fontWeight}|${scale}`;

/** The used share of a drive, 0..100. */
export const diskUsedPct = (d: ResDisk) => (d.total > 0 ? Math.round((1 - d.free / d.total) * 100) : 0);

/** The drive as shown: "C:" for a Windows path, "/" for the others' root. */
export function diskRoot(p: string): string {
  const m = /^([a-zA-Z]:)[\\/]/.exec(p);
  return m ? m[1].toUpperCase() : '/';
}

/** A group's colour slot (c0..c4) in the Monitor's chart and table: the IDE, the Dispatcher, then by turns. */
export function groupSlot(id: string, i: number): string {
  const k = groupKind(id);
  if (k === 'ide') return 'c0';
  if (k === 'dispatcher') return 'c1';
  return `c${2 + (i % 3)}`;
}

// ---------- fake readings (OMA_FAKE_AGENT=1): the same every run, so the screens' pictures hold still ----------

/** The fake computer: 16 cores, 32 GB, a drive with 182 GB of 954 GB free. */
export const FAKE_CORES = 16;
export const FAKE_MEM = 32 * 1024 ** 3;
export const FAKE_DISK: ResDisk = { root: 'C:', free: 182 * 1024 ** 3, total: 954 * 1024 ** 3 };
/** The first fake reading's time: fixed, so the readings and their charts are the same on every run. */
export const FAKE_T0 = Date.UTC(2026, 0, 1);

const wave = (i: number, seed: number, base: number, amp: number) => base + amp * (Math.sin(i / 3 + seed) * 0.6 + Math.sin(i / 7 + seed * 2) * 0.4);

/** The fake reading number `i` (5 s apart) for these groups: made-up values that move, the same for the same `i`. */
export function fakeSample(i: number, ids: readonly string[]): { sample: ResSample; procs: Record<string, ResProc[]> } {
  const MB = 1024 ** 2;
  const procs: Record<string, ResProc[]> = {};
  const groups = [...ids].sort(groupOrder).map((id, k): ResGroup => {
    const kind = groupKind(id);
    const cpu = Math.max(0.2, kind === 'ide' ? wave(i, 1, 3.5, 1.5) : kind === 'dispatcher' ? wave(i, 2, 1, 0.8) : wave(i, 3 + k, 5 + k * 2, 3));
    const mem = Math.round(kind === 'ide' ? 612 : kind === 'dispatcher' ? 310 : 480 + k * 170 + wave(i, k, 20, 10)) * MB;
    const list: ResProc[] = kind === 'ide'
      ? [{ name: 'Main', n: 1, cpu: cpu * 0.35, mem: 210 * MB }, { name: 'Renderer', n: 1, cpu: cpu * 0.5, mem: 290 * MB }, { name: 'GPU', n: 1, cpu: cpu * 0.15, mem: 84 * MB }, { name: 'Terminal', n: 1, cpu: 0, mem: 28 * MB }]
      : [{ name: 'claude', n: 1, cpu: cpu * 0.6, mem: mem * 0.6 }, { name: 'node', n: kind === 'worker' ? 2 : 1, cpu: cpu * 0.4, mem: mem * 0.4 }];
    procs[id] = list;
    return { id, kind, cpu, mem, n: list.reduce((a, p) => a + p.n, 0) };
  });
  const app = groups.reduce((a, g) => a + g.cpu, 0);
  const sample: ResSample = { at: FAKE_T0 + i * EVERY_FULL_MS, cpu: Math.min(100, app + wave(i, 9, 9, 4)), mem: Math.round(wave(i, 5, 20.6, 0.4) * 1024) * MB, memTotal: FAKE_MEM, memCache: Math.round(wave(i, 6, 6.2, 0.2) * 1024) * MB, memPressure: 'ok', groups };
  return { sample, procs };
}
