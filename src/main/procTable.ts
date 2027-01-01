// Reading the OS process table for the resource monitor (T-0663). Whose a process is and what it used is worked out in
// shared/procTree.ts; here is only how the rows are read.
// Windows: one PowerShell kept running with a few lines of C# in it, which looks at the system's process list many
// times a second (0.05 ms a look) and keeps a handle on each new process, so one that ended before the app asked is
// still told of, with its whole CPU time. macOS and Linux: ps.
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { log } from './log';
import { bindLine, type Bound } from '../shared/cpuLimit';
import { PS_ARGS, WIN_END, WIN_QUERY, parsePsProcs, parseWinProcs, type ProcRow } from '../shared/procTree';

/** How long one process table may take before that reading goes without it. */
const TABLE_MS = 10_000;
/** The first one waits for PowerShell to start and compile, which takes long on a busy computer. */
const FIRST_MS = 60_000;

/**
 * The C# (version 5, what Windows' own compiler takes). It only reads, with offsets for 64-bit Windows:
 * - `Full` goes through SYSTEM_PROCESS_INFORMATION (class 5): every process with its CPU time and memory, 3 to 5 ms.
 * - `Quick` goes through SYSTEM_BASICPROCESS_INFORMATION (class 252, Windows 11 24H2 and later): only who runs. An
 *   older Windows has `Full` for its looks, less often.
 * - 0x1000 is PROCESS_QUERY_LIMITED_INFORMATION. A handle is closed at the first look after its process ended.
 * - `Host` (49) asks for the process's console host, which the processes it starts share also after it ended. The low
 *   bits are 1 once it has a console, which a new one gets a moment after its start: asked again for its first 2 s.
 * - `Read` gives the lines parseWinProcs takes, those that ended since the last `Read` once (OVER_MAX at most, should
 *   nobody read).
 */
const CS = `
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text; using System.Threading;
public static class OmaProcs {
  [DllImport("ntdll.dll")] static extern int NtQuerySystemInformation(int c, IntPtr b, int n, out int need);
  [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr p, int c, out IntPtr v, int n, out int got);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(int access, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr p, out long c, out long e, out long k, out long u);
  class P { public int pid, ppid, round, born; public long seq, start, end, cpu, mem, host; public string name; public IntPtr h; }
  static Dictionary<int, P> live = new Dictionary<int, P>();
  static List<P> over = new List<P>();
  static IntPtr buf = IntPtr.Zero; static int size = 1 << 20; static int round; static int freshAt;
  static object gate = new object();
  static int List(int c) {
    int need, st;
    if (buf == IntPtr.Zero) buf = Marshal.AllocHGlobal(size);
    while ((st = NtQuerySystemInformation(c, buf, size, out need)) == unchecked((int)0xC0000004)) { size = need + 262144; Marshal.FreeHGlobal(buf); buf = Marshal.AllocHGlobal(size); }
    return st;
  }
  static void Host(P p) {
    IntPtr v; int got;
    if ((p.host & 3) != 1 && p.h != IntPtr.Zero && unchecked(Environment.TickCount - p.born) < 2000 && NtQueryInformationProcess(p.h, 49, out v, 8, out got) == 0) p.host = v.ToInt64();
  }
  static P New(int pid, IntPtr q, int ppidAt, int nameAt) {
    P p = new P(); long e, k, u;
    p.pid = pid; p.born = Environment.TickCount; p.ppid = (int)Marshal.ReadInt64(q, ppidAt);
    p.name = Marshal.PtrToStringUni(Marshal.ReadIntPtr(q, nameAt + 8), Marshal.ReadInt16(q, nameAt) / 2);
    p.h = OpenProcess(0x1000, false, pid);
    if (p.h != IntPtr.Zero && GetProcessTimes(p.h, out p.start, out e, out k, out u)) p.cpu = k + u;
    live[pid] = p; freshAt = p.born;
    return p;
  }
  static void End(P p) {
    long c, e, k, u;
    p.end = DateTime.UtcNow.ToFileTimeUtc();
    if (p.h != IntPtr.Zero) { if (GetProcessTimes(p.h, out c, out e, out k, out u)) { p.cpu = k + u; if (e != 0) p.end = e; } CloseHandle(p.h); }
    if (p.start == 0) p.start = p.end;
    live.Remove(p.pid); if (over.Count < OVER_MAX) over.Add(p);
  }
  static void Gone() {
    List<P> gone = new List<P>();
    foreach (P p in live.Values) if (p.round != round) gone.Add(p);
    foreach (P p in gone) End(p);
  }
  static void Full() {
    if (List(5) != 0) return;
    round++;
    for (long at = buf.ToInt64(); ; ) {
      IntPtr q = new IntPtr(at); P p; int next = Marshal.ReadInt32(q, 0);
      int pid = (int)Marshal.ReadInt64(q, 80); long start = Marshal.ReadInt64(q, 32);
      if (pid != 0) {
        if (live.TryGetValue(pid, out p) && p.start != start && p.start != 0) { End(p); p = null; }
        if (p == null) p = New(pid, q, 88, 56);
        p.start = start; p.cpu = Marshal.ReadInt64(q, 40) + Marshal.ReadInt64(q, 48); p.mem = Marshal.ReadInt64(q, 144); p.round = round; Host(p);
      }
      if (next == 0) break;
      at += next;
    }
    Gone();
  }
  static bool Quick() {
    if (List(252) != 0) return false;
    round++;
    for (long at = buf.ToInt64(); ; ) {
      IntPtr q = new IntPtr(at); P p; int next = Marshal.ReadInt32(q, 0);
      int pid = (int)Marshal.ReadInt64(q, 8); long seq = Marshal.ReadInt64(q, 24);
      if (pid != 0) {
        if (live.TryGetValue(pid, out p) && p.seq != seq && p.seq != 0) { End(p); p = null; }
        if (p == null) p = New(pid, q, 16, 32);
        p.seq = seq; p.round = round; Host(p);
      }
      if (next == 0) break;
      at += next;
    }
    Gone();
    return true;
  }
  static void Loop() {
    bool quick = true;
    while (true) {
      lock (gate) { if (quick) quick = Quick(); if (!quick) Full(); }
      Thread.Sleep(!quick ? FULL_MS : unchecked(Environment.TickCount - freshAt) < BUSY_FOR_MS ? BUSY_MS : IDLE_MS);
    }
  }
  public static void Start() {
    if (IntPtr.Size != 8) throw new NotSupportedException();
    lock (gate) Full();
    Thread t = new Thread(Loop); t.IsBackground = true; t.Priority = ThreadPriority.AboveNormal; t.Start();
  }
  static void Line(StringBuilder s, P p) {
    s.Append(p.pid).Append(',').Append(p.ppid).Append(',').Append(p.start).Append(',').Append(p.end).Append(',').Append(p.cpu).Append(',').Append(p.mem).Append(',').Append(p.h == IntPtr.Zero || p.host == 1 ? "" : ((p.host & 3) == 1 ? p.host & ~3L : 0).ToString()).Append(',').Append(p.name).Append((char)10);
  }
  public static string Read() {
    lock (gate) {
      Full();
      StringBuilder s = new StringBuilder();
      foreach (P p in over) Line(s, p);
      foreach (P p in live.Values) Line(s, p);
      over.Clear();
      return s.ToString();
    }
  }
}`;

/**
 * Milliseconds between two looks (and OVER_MAX, above): while processes start (for BUSY_FOR_MS after the last one), while none does, and on
 * a Windows without the quick list.
 */
const LOOKS = { BUSY_FOR_MS: 2000, BUSY_MS: 15, IDLE_MS: 100, FULL_MS: 250, OVER_MAX: 50_000 };
const CS_LINE = Object.entries(LOOKS).reduce((cs, [name, ms]) => cs.replaceAll(name, String(ms)), CS).replaceAll("'", "''").replace(/\s+/g, ' ').trim();

/** One line for PowerShell's stdin; without the C# (a computer that forbids it) WIN_QUERY gives the table. */
const SETUP = `try { Add-Type -TypeDefinition '${CS_LINE}'; [OmaProcs]::Start(); $oma = $true } catch { $oma = $false }`;
const ASK = `if ($oma) { [OmaProcs]::Read() } else { ${WIN_QUERY} }; '${WIN_END}'`;

/**
 * Windows: the PowerShell, started again after it fails or exits, as starting one costs far more than a reading.
 */
class WinTable {
  private ps: ChildProcess | null = null;
  /** It has given a table: PowerShell is up and the C# compiled. */
  private up = false;
  private buf = '';
  private wait: ((text: string | null) => void) | null = null;

  read(): Promise<string | null> {
    if (this.wait) return Promise.resolve(null);
    const limit = this.ps && this.up ? TABLE_MS : FIRST_MS;
    const ps = this.ps ?? this.start();
    if (!ps?.stdin) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.wait = null; this.stop(); resolve(null); }, limit);
      timer.unref?.();
      this.wait = (text) => { clearTimeout(timer); this.wait = null; resolve(text); };
      this.buf = '';
      try { ps.stdin!.write(`${ASK}\n`); } catch { this.wait(null); }
    });
  }

  /** A line that gives no answer, done in its turn: what is asked next comes after it. */
  tell(line: string) {
    const ps = this.ps ?? this.start();
    try { ps?.stdin?.write(`${line}\n`); } catch { /* gone: what it was for is told again with the next table */ }
  }

  private start(): ChildProcess | null {
    try {
      const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '-'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
      ps.stdout!.setEncoding('utf8');
      ps.stdout!.on('data', (d: string) => {
        this.buf += d;
        const end = this.buf.indexOf(WIN_END);
        if (end >= 0) this.up = true;
        if (end >= 0 && this.wait) this.wait(this.buf.slice(0, end));
      });
      ps.stdin!.on('error', () => { /* gone: the next read starts another */ });
      // Only the running one's end fails the read on its way: one stopped before may exit while the next is asked.
      const gone = () => { if (this.ps !== ps) return; this.ps = null; this.wait?.(null); };
      ps.on('error', (e) => { log.warn('[resources] powershell', e.message); gone(); });
      ps.on('exit', gone);
      ps.stdin!.write(`${SETUP}\n`);
      this.ps = ps;
      this.up = false;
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

/** macOS and Linux: ps, started for each table (cheap there), in the C locale and in UTC so its dates read the same everywhere and always. */
function psTable(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('ps', PS_ARGS, { env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' }, timeout: TABLE_MS, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (err, out) => resolve(err ? null : out));
  });
}

/** The computer's process table. */
export class ProcTable {
  private win = process.platform === 'win32' ? new WinTable() : null;
  /** It tells of what started and ended between two reads. */
  readonly keeps = !!this.win;

  /** The rows now, and on Windows those that ended since the last call; none when it could not be read. */
  async read(): Promise<ProcRow[]> {
    const text = await (this.win ? this.win.read() : psTable());
    return text === null ? [] : this.win ? parseWinProcs(text) : parsePsProcs(text);
  }

  /**
   * Windows: puts processes on the processors of `mask` (shared/cpuLimit.ts); what they start from then on gets them with
   * it. Nothing where the system has no such thing.
   */
  bind(list: readonly Bound[], mask: bigint, before: readonly bigint[]) {
    if (list.length) this.win?.tell(bindLine(list, mask, before));
  }

  stop() {
    this.win?.stop();
  }
}
