// Whose a process is (T-0663): the OS process table's rows, and the tree that remembers who started each one. A process
// is known by its pid AND its start time, so what a Worker started stays its own after the parent ended, and a program
// that got a reused pid never counts. Pure: main/resources.ts gives it the table's text and the processes it started.

/**
 * One process of the OS table. `start`: when it started (ms, 0 when not known). `cpuMs`: CPU time used since then, user
 * and kernel. `mem`: resident bytes. `group`: its process group (macOS, Linux). `end`: when it ended, for one that is
 * over and is told of once.
 */
export interface ProcRow { pid: number; ppid: number; start: number; cpuMs: number; mem: number; name: string; group?: number; end?: number }

/** A process of someone's, and the CPU time it used since the last reading. */
export interface ProcUse { row: ProcRow; usedMs: number }

/**
 * The PowerShell line that lists every process as "pid,ppid,start (100 ns since 1601),cpu (100 ns),working set,name",
 * then an end mark.
 */
export const WIN_QUERY = "Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate,KernelModeTime,UserModeTime,WorkingSetSize,Name | ForEach-Object { '{0},{1},{2},{3},{4},{5}' -f $_.ProcessId,$_.ParentProcessId,$(if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc() }),($_.KernelModeTime+$_.UserModeTime),$_.WorkingSetSize,$_.Name }; '@@END'";
export const WIN_END = '@@END';
/** ps's columns on macOS and Linux: pid, parent, process group, start, CPU time, resident KB, command. */
export const PS_ARGS = ['-axo', 'pid=,ppid=,pgid=,lstart=,time=,rss=,comm='];

/** Milliseconds from 1601 (Windows' file times) to 1970. */
const FILETIME_EPOCH_MS = 11_644_473_600_000;
const exeName = (s: string) => s.replace(/\.exe$/i, '');

/** The Windows query's lines. Lines that do not read as a process are left out. */
export function parseWinProcs(text: string): ProcRow[] {
  const out: ProcRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\d+),(\d+),(\d*),(\d*),(\d*),(.*)$/.exec(line.trim());
    if (!m) continue;
    const start = Number(m[3]) ? Number(m[3]) / 10_000 - FILETIME_EPOCH_MS : 0;
    out.push({ pid: Number(m[1]), ppid: Number(m[2]), start, cpuMs: Number(m[4]) / 10_000, mem: Number(m[5]), name: exeName(m[6].trim()) });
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

/** ps's lines (PS_ARGS, in the C locale). The command is the rest of the line; its file name is kept. */
export function parsePsProcs(text: string): ProcRow[] {
  const out: ProcRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4})\s+(\S+)\s+(\d+)\s+(.+)$/.exec(line);
    if (!m) continue;
    const name = m[7].trim();
    out.push({
      pid: Number(m[1]), ppid: Number(m[2]), group: Number(m[3]), start: Date.parse(m[4]) || 0, cpuMs: psTimeMs(m[5]) || 0,
      mem: Number(m[6]) * 1024, name: name.split('/').pop() || name,
    });
  }
  return out;
}

/** A tracked process's start and end are the app's own clock at the call: this much off the table's is still it. */
const SLACK_MS = 1000;

/**
 * What is remembered of a process. `owner`: the group it counts under, null for one that is not the app's. `told`: the
 * app said whose it is, and the table has not shown it yet, so `start` is when the app said so.
 */
interface Known { pid: number; start: number; end?: number; owner: string | null; cpuMs: number; group?: number; told?: boolean }

const last = (list: readonly Known[] | undefined, is: (k: Known) => boolean) => list?.filter(is).at(-1);

/** The processes seen so far and whose they are. */
export class ProcTree {
  private known = new Map<number, Known[]>();
  private at = 0;
  private before = 0;

  /** The app started this process for `owner` just now; null: a program of the user's, which is not counted. */
  track(pid: number, owner: string | null, at: number) {
    this.add({ pid, start: at, owner, cpuMs: 0, told: true });
  }

  /** A process the app started has ended. What it left running stays its owner's. */
  ended(pid: number, at: number) {
    const k = last(this.known.get(pid), (x) => x.end === undefined);
    if (k) k.end = at;
  }

  /**
   * One table: the app's processes by owner, each with the CPU time it used since the last table (all of it for one
   * that started since; none on the first table, which has nothing to compare). `at`: when the table came.
   */
  read(rows: readonly ProcRow[], at: number): Map<string, ProcUse[]> {
    const first = this.at === 0;
    const seen = new Map<Known, ProcRow>();
    const fresh = new Map<number, ProcRow[]>();
    for (const r of rows) {
      const k = this.find(r);
      if (k) { k.start = r.start; k.told = false; k.group = r.group; seen.set(k, r); } else fresh.set(r.pid, [...(fresh.get(r.pid) ?? []), r]);
    }
    // Gone since the last table: ended by now at the latest. Its children in this table still find it. One the app has
    // only just started may be missing in a table asked for before.
    for (const list of this.known.values()) for (const k of list) if (!seen.has(k) && !(k.told && k.start >= this.at)) k.end ??= at;
    for (const list of [...fresh.values()]) for (const r of list) this.place(r, fresh, seen);

    const out = new Map<string, ProcUse[]>();
    for (const [k, row] of seen) {
      const usedMs = first ? 0 : Math.max(0, row.cpuMs - k.cpuMs);
      k.cpuMs = row.cpuMs;
      if (row.end !== undefined) k.end = row.end;
      if (k.owner === null) continue;
      const list = out.get(k.owner);
      if (list) list.push({ row, usedMs }); else out.set(k.owner, [{ row, usedMs }]);
    }
    this.before = this.at;
    this.at = at;
    this.forget();
    return out;
  }

  private add(k: Known) {
    const list = this.known.get(k.pid);
    if (list) { list.push(k); list.sort((a, b) => a.start - b.start); } else this.known.set(k.pid, [k]);
  }

  /** The remembered process this row is: the same pid and start, or the one the app told of when it started it. */
  private find(r: ProcRow): Known | undefined {
    return this.known.get(r.pid)?.find((k) => (k.told ? r.start <= k.start + SLACK_MS && (r.end ?? Infinity) >= k.start - SLACK_MS : k.start === r.start));
  }

  /** A process seen for the first time, its parent first: it is its parent's owner's. */
  private place(r: ProcRow, fresh: Map<number, ProcRow[]>, seen: Map<Known, ProcRow>): void {
    const list = fresh.get(r.pid);
    if (!list?.includes(r)) return;
    // Taken off before the parent is placed: rows that name each other as parent end here.
    list.splice(list.indexOf(r), 1);
    for (const p of [...(fresh.get(r.ppid) ?? [])]) if (p.start <= r.start) this.place(p, fresh, seen);
    if (r.group !== undefined) for (const p of [...(fresh.get(r.group) ?? [])]) if (p.start <= r.start) this.place(p, fresh, seen);
    const k: Known = { pid: r.pid, start: r.start, owner: this.ownerOf(r), cpuMs: 0, group: r.group };
    this.add(k);
    seen.set(k, r);
  }

  private ownerOf(r: ProcRow): string | null {
    // The one that had the parent's pid when this one started: a later program with that pid is not its parent.
    const parent = last(this.known.get(r.ppid), (k) => k.start - (k.told ? SLACK_MS : 0) <= r.start && r.start <= (k.end ?? Infinity));
    // macOS and Linux hand an orphan to process 1. Its group is still that of the shell line it came from.
    if (parent && r.ppid > 1) return parent.owner;
    if (r.group === undefined) return null;
    for (const list of this.known.values()) for (const k of list) if (k.owner !== null && (k.group === r.group || k.pid === r.group) && k.start <= r.start) return k.owner;
    return null;
  }

  /** Lets go of what ended before the last table: whatever it started has been seen by now. */
  private forget() {
    for (const [pid, list] of this.known) {
      const keep = list.filter((k) => k.end === undefined || k.end >= this.before);
      if (!keep.length) this.known.delete(pid); else if (keep.length < list.length) this.known.set(pid, keep);
    }
  }
}
