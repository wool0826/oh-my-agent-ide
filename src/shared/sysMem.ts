// The computer's memory in use, as each system's own monitor counts it (T-0412). Electron's
// `process.getSystemMemoryInfo()` gives `total` and `free` in KB, but `free` means something else on each system:
// - Windows: the available memory (free + standby list), so `total - free` leaves the file cache out, as Task Manager.
// - macOS: only the free pages, so `total - free` counted Cached Files as used and the chip looked always full.
// - Linux: `MemFree`, which also counts the page cache as used.
// So macOS reads `vm_stat` (and the pressure level from sysctl), Linux reads /proc/meminfo, and Windows keeps
// `total - free`. Main runs the commands; the arithmetic is here, behind one function (`sysMem`).

/** Memory pressure as Activity Monitor colours it: green, yellow, red. */
export type MemPressure = 'ok' | 'warn' | 'critical';

/** Bytes in use and in all, and where the system says so, the file cache (not in `used`) and the pressure. */
export interface SysMem { total: number; used: number; cached?: number; pressure?: MemPressure }

/** A reading's memory fields (ResSample's `mem`, `memTotal`, `memCache`, `memPressure`): the last two only when known. */
export function memFields(m: SysMem): { mem: number; memTotal: number; memCache?: number; memPressure?: MemPressure } {
  return {
    mem: m.used, memTotal: m.total,
    ...(m.cached !== undefined ? { memCache: m.cached } : {}), ...(m.pressure ? { memPressure: m.pressure } : {}),
  };
}

/** What the system gave: Electron's figures (KB), and the text of `vm_stat`, the pressure sysctl or /proc/meminfo. */
export interface MemInput {
  platform: string;
  /** `process.getSystemMemoryInfo()`: KB. */
  totalKb: number;
  freeKb: number;
  vmStat?: string | null;
  pressure?: string | null;
  meminfo?: string | null;
}

const clamp = (v: number, total: number) => Math.max(0, Math.min(total, v));

/** `vm_stat`'s page size and its counts, by their names ("Pages wired down", "File-backed pages"…). */
export function parseVmStat(text: string): { page: number; n: Map<string, number> } | null {
  const page = Number(/page size of (\d+) bytes/.exec(text)?.[1]);
  if (!page) return null;
  const n = new Map<string, number>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^"?([^":]+)"?:\s+(\d+)\.?\s*$/.exec(line.trim());
    if (m) n.set(m[1].trim(), Number(m[2]));
  }
  return { page, n };
}

/**
 * macOS, as Activity Monitor's Memory tab (bytes = pages × page size):
 * - App Memory   = Anonymous pages (internal) − Pages purgeable
 * - Wired Memory = Pages wired down
 * - Compressed   = Pages occupied by compressor
 * - Memory Used  = App Memory + Wired Memory + Compressed
 * - Cached Files = File-backed pages (external) + Pages purgeable — shown on its own, never added to Memory Used.
 * `vm_stat`'s "Anonymous pages" and "File-backed pages" are the kernel's internal and external page counts
 * (`vm.page_pageable_internal_count`, `vm.page_pageable_external_count` in sysctl).
 */
export function macMem(vmStat: string, total: number): SysMem | null {
  const v = parseVmStat(vmStat);
  if (!v) return null;
  const { page, n } = v;
  const anon = n.get('Anonymous pages');
  const wired = n.get('Pages wired down');
  const comp = n.get('Pages occupied by compressor');
  if (anon === undefined || wired === undefined || comp === undefined) return null;
  const purgeable = n.get('Pages purgeable') ?? 0;
  const file = n.get('File-backed pages') ?? 0;
  const app = Math.max(0, anon - purgeable);
  return { total, used: clamp((app + wired + comp) * page, total), cached: clamp((file + purgeable) * page, total) };
}

/** `sysctl -n kern.memorystatus_vm_pressure_level`: 1 normal, 2 warning, 4 critical (the dispatch pressure flags). */
export function macPressure(text: string | null | undefined): MemPressure | undefined {
  const lvl = Number(text?.trim());
  return lvl === 4 ? 'critical' : lvl === 2 ? 'warn' : lvl === 1 ? 'ok' : undefined;
}

/**
 * Linux, as `free` and htop: used = MemTotal − MemAvailable; the cache ("buff/cache") = Buffers + Cached +
 * SReclaimable. A kernel without MemAvailable (before 3.14): MemTotal − MemFree − buff/cache.
 */
export function linuxMem(meminfo: string): SysMem | null {
  const kb = new Map<string, number>();
  for (const m of meminfo.matchAll(/^(\w+(?:\(\w+\))?):\s+(\d+)/gm)) kb.set(m[1], Number(m[2]) * 1024);
  const total = kb.get('MemTotal');
  if (!total) return null;
  const cached = (kb.get('Buffers') ?? 0) + (kb.get('Cached') ?? 0) + (kb.get('SReclaimable') ?? 0);
  const avail = kb.get('MemAvailable');
  const used = avail !== undefined ? total - avail : total - (kb.get('MemFree') ?? 0) - cached;
  return { total, used: clamp(used, total), cached: clamp(cached, total) };
}

/**
 * The memory in use on this system. Windows (and anything the system's text does not give): Electron's
 * `total − free`, where Windows' `free` is already the available memory (standby cache included, as Task Manager).
 */
export function sysMem(i: MemInput): SysMem {
  const total = i.totalKb * 1024;
  const plain: SysMem = { total, used: clamp(total - i.freeKb * 1024, total) };
  if (i.platform === 'darwin') {
    const m = i.vmStat ? macMem(i.vmStat, total) : null;
    const pressure = macPressure(i.pressure);
    return { ...(m ?? plain), ...(pressure ? { pressure } : {}) };
  }
  if (i.platform === 'linux') return (i.meminfo ? linuxMem(i.meminfo) : null) ?? plain;
  return plain;
}
