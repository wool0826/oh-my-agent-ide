// How many of the computer's logical processors the Workers and the merge queue's checks use, all together (T-0961). On
// Windows their processes are bound to the same few processors (main/resources.ts, main/procTable.ts), which every
// process they start gets with them. The variables the usual tools read say the same number, so that a tool does not
// start sixteen threads on eight processors; elsewhere they are all there is. Pure.

/** Half of them, for a new install. */
export const defaultCores = (all: number) => Math.max(1, Math.floor(all / 2));

/** A whole number from 1 to all of them; anything unreadable is the default. */
export function clampCores(v: unknown, all: number): number {
  const n = Math.round(Number(v));
  return v === null || v === '' || !Number.isFinite(n) ? defaultCores(all) : Math.min(Math.max(1, all), Math.max(1, n));
}

/** Windows gives a process at most 64 processors at a time in one mask: a computer with more goes by the variables. */
const MASK_MAX = 64;

/**
 * The processors for `cores` of `all`, one bit each: the last ones, as Windows gives its own work the first. null: there
 * is nothing to say with a mask here.
 */
export function coresMask(cores: number, all: number): bigint | null {
  if (all > MASK_MAX || cores < 1) return null;
  const n = BigInt(Math.min(cores, all));
  return ((1n << n) - 1n) << BigInt(all - Number(n));
}

/** A process to bind, known by its start too (ms, as the process table says it); 0 for one just started. */
export interface Bound { pid: number; start: number }

/**
 * One line of PowerShell that puts processes on `mask`. One that chose fewer processors itself keeps those of them that
 * are in the mask; `before` are the masks the app gave earlier, which are no choice of the program's. One that
 * ended meanwhile, or whose pid another program has now, is left alone.
 */
export function bindLine(list: readonly Bound[], mask: bigint, before: readonly bigint[]): string {
  const long = (m: bigint) => `${BigInt.asIntN(64, m)}`;
  const was = before.filter((m) => m !== mask).map(long).join(',');
  return `$m=[long]'${long(mask)}'; $was=@([long[]]@(${was})); foreach ($x in ${list.map((b) => `'${b.pid},${Math.round(b.start)}'`).join(',')}) { try { `
    + `$i,$at=$x.Split(','); $p=[Diagnostics.Process]::GetProcessById([int]$i); `
    + `if ([long]$at -ne 0 -and [math]::Abs(([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds()-[long]$at) -gt 2) { continue }; `
    + `$c=$p.ProcessorAffinity.ToInt64(); $both=$c -band $m; $to=$(if ($both -eq 0 -or $was -contains $c) { $m } else { $both }); `
    + `if ($to -ne $c) { $p.ProcessorAffinity=[IntPtr]$to } } catch { } }`;
}

/** What the usual tools read for how many threads or jobs to run. */
const VARS = ['CARGO_BUILD_JOBS', 'RUST_TEST_THREADS', 'RAYON_NUM_THREADS', 'OMP_NUM_THREADS', 'CMAKE_BUILD_PARALLEL_LEVEL', 'VITEST_MAX_WORKERS'] as const;
type Var = (typeof VARS)[number];
/** What a repository's own files say for some of them. */
export type RepoThreads = Partial<Record<Var, string>>;

/** A number of threads as these tools take it; cargo's "-2" is all but two. null: it says none. */
function threads(v: string | undefined, all: number): number | null {
  const n = Number.parseInt(v ?? '', 10);
  return !Number.isFinite(n) || n === 0 ? null : n < 0 ? Math.max(1, all + n) : n;
}

/**
 * The variables for a process that may use `cores` of `all`; none when that is all of them. The user's own (`env`) or the
 * repository's (`repo`) smaller number stays.
 */
export function cpuEnv(cores: number, all: number, env: Readonly<Record<string, string | undefined>>, repo: RepoThreads = {}): Record<string, string> {
  if (cores >= all) return {};
  return Object.fromEntries(VARS.flatMap((name) => {
    // A variable goes before the repository's file, so that one counts only without it.
    const said = threads(env[name], all) ?? threads(repo[name], all);
    return said !== null && said <= cores && env[name] ? [] : [[name, String(Math.min(cores, said ?? cores))]];
  }));
}

/** The numbers a cargo configuration file (.cargo/config.toml) gives: `jobs` of [build], and the variables of [env]. */
export function cargoThreads(toml: string): RepoThreads {
  const out: RepoThreads = {};
  let table = '';
  for (const line of toml.split(/\r?\n/)) {
    const head = /^\s*\[([^\]]+)\]/.exec(line);
    if (head) { table = head[1].trim(); continue; }
    const m = /^\s*([\w.-]+)\s*=\s*(.+)$/.exec(line);
    if (!m) continue;
    const key = table ? `${table}.${m[1]}` : m[1];
    const value = /-?\d+/.exec(m[2].replace(/#.*$/, ''))?.[0];
    if (!value) continue;
    if (key === 'build.jobs') out.CARGO_BUILD_JOBS = value;
    const name = VARS.find((v) => key === `env.${v}` || key === `env.${v}.value`);
    if (name) out[name] = value;
  }
  return out;
}

/** How much longer a check may take at most: one that hangs must not hold the merge queue for hours. */
const LONGER_MAX = 4;
/** The time limit of a check that was `ms` with all processors: with fewer it takes longer. */
export const checkLimit = (ms: number, cores: number, all: number) => Math.round(ms * Math.min(LONGER_MAX, Math.max(1, all / Math.max(1, cores))));
