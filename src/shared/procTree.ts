// Whose a process is (T-0663): the OS process table's rows, and the tree that remembers who started each one. A process
// is known by its pid AND its start time, so what a Worker started stays its own after the parent ended, and a program
// that got a reused pid never counts. Pure: main/resources.ts gives it the table's text and the processes it started.

/**
 * One process of the OS table. `start`: when it started (ms, 0 when not known). `cpuMs`: CPU time used since then, user
 * and kernel. `mem`: resident bytes. `group`: the pid of what it shares with the processes it starts, also after it
 * ended: its process group's leader (macOS, Linux) or its console's host (Windows). `gui`: it has no console (Windows),
 * as a program with a window of its own. `end`: when it ended, for one that is over and is told of once.
 */
export interface ProcRow { pid: number; ppid: number; start: number; cpuMs: number; mem: number; name: string; group?: number; gui?: boolean; end?: number }

/** A process of someone's, and the CPU time it used since it was last asked for. */
export interface ProcUse { row: ProcRow; usedMs: number }

/**
 * PowerShell that lists every process as parseWinProcs takes it: "pid,ppid,start,end,cpu,working set,console host,name",
 * times in 100 ns (since 1601), 0 as the host of one without a console. It knows no end and no host: main/procTable.ts has a way that does, and is cheaper;
 * this is for a computer that forbids it.
 */
export const WIN_QUERY = "Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate,KernelModeTime,UserModeTime,WorkingSetSize,Name | ForEach-Object { '{0},{1},{2},,{3},{4},,{5}' -f $_.ProcessId,$_.ParentProcessId,$(if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc() }),($_.KernelModeTime+$_.UserModeTime),$_.WorkingSetSize,$_.Name }";
export const WIN_END = '@@END';
/** ps's columns on macOS and Linux (in the C locale and UTC): pid, parent, process group, start, CPU time, resident KB, command. */
export const PS_ARGS = ['-axo', 'pid=,ppid=,pgid=,lstart=,time=,rss=,comm='];

/** Milliseconds from 1601 (Windows' file times) to 1970. */
const FILETIME_EPOCH_MS = 11_644_473_600_000;
const fileMs = (s: string) => (Number(s) ? Number(s) / 10_000 - FILETIME_EPOCH_MS : 0);
const exeName = (s: string) => s.replace(/\.exe$/i, '');

/** The Windows table's lines. Lines that do not read as a process are left out. */
export function parseWinProcs(text: string): ProcRow[] {
  const out: ProcRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\d+),(\d+),(\d*),(\d*),(\d*),(\d*),(\d*),(.*)$/.exec(line.trim());
    if (!m) continue;
    const r: ProcRow = { pid: Number(m[1]), ppid: Number(m[2]), start: fileMs(m[3]), cpuMs: Number(m[5]) / 10_000, mem: Number(m[6]), name: exeName(m[8].trim()) };
    if (Number(m[4])) r.end = fileMs(m[4]);
    if (Number(m[7])) r.group = Number(m[7]); else if (m[7]) r.gui = true;
    out.push(r);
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
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4})\s+(\S+)\s+(\d+)\s+(.+)$/.exec(line);
    if (!m) continue;
    const name = m[7].trim();
    out.push({
      pid: Number(m[1]), ppid: Number(m[2]), group: Number(m[3]), start: Date.parse(`${m[4]} UTC`) || 0, cpuMs: psTimeMs(m[5]) || 0,
      mem: Number(m[6]) * 1024, name: name.split('/').pop() || name,
    });
  }
  return out;
}

/** A tracked process's start and end are the app's own clock at the call: this much off the table's is still it. */
const SLACK_MS = 1000;
/** A program that runs this long without a console has none: one gets its own a moment after its start. */
const GUI_MS = 2000;

/**
 * What is remembered of a process. `owner`: the group it counts under, null for one that is not the app's. `root`: the
 * app said whose it is; `told`: and the table has not shown it yet, so `start` is when the app said so. `usedMs`: CPU
 * time not asked for yet. `row`: its last row. `app`: the app's own process. `top`: of what that started, the one it
 * all came from; `opened`: which is a program the app opened for the user. `limited`: it keeps to the processors of the
 * setting (T-0961), and so does all it starts.
 */
interface Known {
  pid: number; start: number; end?: number; owner: string | null; group?: number; root?: boolean; told?: boolean;
  cpuMs: number; usedMs: number; row?: ProcRow; app?: boolean; top?: Known; opened?: boolean; limited?: boolean;
}

/** It ran at that moment: a later program with its pid is not it. */
const ran = (k: Known, at: number) => k.start - (k.told ? SLACK_MS : 0) <= at && at <= (k.end ?? Infinity);
const counts = (k: Known) => k.owner !== null && !k.top?.opened;

/** The processes seen so far and whose they are. */
export class ProcTree {
  private known = new Map<number, Known[]>();
  private at = 0;
  private before = 0;

  /**
   * The app started this process for `owner` just now; null: a program of the user's, which is not counted. `app`: it is
   * the app's own, and a program with a window that it starts itself is one opened for the user (a link's browser).
   */
  track(pid: number, owner: string | null, at: number, app = false, limited = false) {
    this.add({ pid, start: at, owner, root: true, told: true, cpuMs: 0, usedMs: 0, app, limited });
  }

  /** A process the app started has ended. What it left running stays its owner's. */
  ended(pid: number, at: number) {
    const k = this.known.get(pid)?.filter((x) => x.end === undefined).at(-1);
    if (k) k.end = at;
  }

  /** One table, come at `at`: finds whose the new processes are, and adds up what each used since the last table. */
  read(rows: readonly ProcRow[], at: number) {
    // The first table has nothing to compare with.
    const first = this.at === 0;
    const seen = new Set<Known>();
    const fresh = new Map<number, ProcRow[]>();
    const see = (k: Known, r: ProcRow) => {
      seen.add(k);
      if (!first) k.usedMs += Math.max(0, r.cpuMs - k.cpuMs);
      Object.assign(k, { start: r.start, group: r.group, told: false, cpuMs: r.cpuMs, row: r, end: r.end });
      if (k.top === k && r.gui && r.end === undefined && at - r.start >= GUI_MS) k.opened = true;
    };
    // The latest first: of two that had one pid, the one the app told of is the later.
    for (const r of [...rows].sort((a, b) => b.start - a.start)) {
      const k = this.find(r);
      if (k) see(k, r); else fresh.set(r.pid, [...(fresh.get(r.pid) ?? []), r]);
    }
    // Gone since the last table: ended by now at the latest. Its children in this table still find it. One the app has
    // only just started may be missing in a table asked for before.
    for (const list of this.known.values()) for (const k of list) if (!seen.has(k) && !(k.told && k.start >= this.at)) k.end ??= at;
    for (const list of [...fresh.values()]) for (const r of [...list]) this.place(r, fresh, see);
    this.before = this.at;
    this.at = at;
    this.forget();
  }

  /**
   * The app's processes by owner, each with the CPU time it used since the last call (all of it for one that started
   * since). One that ended since then comes once more, with its end, when it used any.
   */
  take(): Map<string, ProcUse[]> {
    const out = new Map<string, ProcUse[]>();
    for (const list of this.known.values()) {
      for (const k of list) {
        if (!counts(k) || !k.row || (k.end !== undefined && !k.usedMs)) continue;
        const use = { row: k.end === undefined ? k.row : { ...k.row, end: k.end }, usedMs: k.usedMs };
        k.usedMs = 0;
        out.set(k.owner!, [...(out.get(k.owner!) ?? []), use]);
      }
    }
    return out;
  }

  /** The running processes that keep to the processors of the setting, as the last table had them. */
  limited(): ProcRow[] {
    return [...this.known.values()].flat().flatMap((k) => (k.limited && k.row && k.end === undefined ? [k.row] : []));
  }

  private add(k: Known) {
    this.known.set(k.pid, [...(this.known.get(k.pid) ?? []), k].sort((a, b) => a.start - b.start));
  }

  /** The remembered process this row is: the same pid and start, or the one the app told of when it started it. */
  private find(r: ProcRow): Known | undefined {
    return this.known.get(r.pid)?.find((k) => (k.told ? r.start <= k.start + SLACK_MS && (r.end ?? Infinity) >= k.start - SLACK_MS : k.start === r.start));
  }

  /** A process seen for the first time: those that say whose it is come before it. */
  private place(r: ProcRow, fresh: Map<number, ProcRow[]>, see: (k: Known, r: ProcRow) => void) {
    const list = fresh.get(r.pid)!;
    if (!list.includes(r)) return;
    // Taken off first: rows that name each other as parent end here.
    list.splice(list.indexOf(r), 1);
    const before = (rows: ProcRow[]) => { for (const p of rows) if (p.start <= r.start) this.place(p, fresh, see); };
    before([...(fresh.get(r.ppid) ?? [])]);
    let from = this.parentOf(r);
    if (!from && r.group !== undefined) {
      before([...fresh.values()].flat().filter((p) => p.pid === r.group || p.group === r.group));
      from = this.groupOf(r);
    }
    const k: Known = { pid: r.pid, start: r.start, owner: from?.owner ?? null, cpuMs: 0, usedMs: 0, limited: from?.limited };
    // The app's own other processes have its name.
    k.top = from?.app && r.name !== from.row?.name ? k : from?.top;
    this.add(k);
    see(k, r);
  }

  private ranAs(pid: number, at: number): Known | undefined {
    return this.known.get(pid)?.filter((k) => ran(k, at)).at(-1);
  }

  /** The one that had the parent's pid when this one started. macOS and Linux hand an orphan to process 1. */
  private parentOf(r: ProcRow): Known | undefined {
    return r.ppid > 1 ? this.ranAs(r.ppid, r.start) : undefined;
  }

  /**
   * For an orphan whose parent was never seen: its group's leader or its console's host, else (macOS, Linux) another one
   * of its group. The group of a process the app started itself says nothing: it is that of whoever started the app.
   */
  private groupOf(r: ProcRow): Known | undefined {
    const leader = this.ranAs(r.group!, r.start);
    if (leader) return leader;
    const same = [...this.known.values()].flat().filter((k) => k.group === r.group && ran(k, r.start));
    return same.some((k) => k.root) ? undefined : same.find((k) => k.owner !== null);
  }

  /** Lets go of what ended before the last table and is counted: whatever it started has been seen by now. */
  private forget() {
    for (const [pid, list] of this.known) {
      const keep = list.filter((k) => k.end === undefined || k.end >= this.before || (counts(k) && k.usedMs > 0));
      if (!keep.length) this.known.delete(pid); else if (keep.length < list.length) this.known.set(pid, keep);
    }
  }
}
