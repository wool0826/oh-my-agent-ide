/**
 * Whether voice input's engine (whisper.cpp's server, T-0202) can run, and if not, why (T-0213): one short value in
 * Settings › Voice and a line in the log, instead of "Voice engine not available" for every cause. Main gathers the
 * facts (src/main/voice/whisper.ts): the program it found, a `--help` run of it, and the last failed server start.
 */

/**
 * Why the engine cannot run: its program is not in the app ('bin'), a DLL it needs is missing or broken ('dll'), the
 * OS would not start it ('spawn'), it ended on its own ('exit'), or the server never answered ('start').
 */
export type EngineFault = 'bin' | 'dll' | 'spawn' | 'exit' | 'start';

/** How one run of the program went: `--help` to see that it starts, or the server itself. */
export interface EngineRun {
  /** The spawn error's code (ENOENT, EACCES, EPERM, UNKNOWN) when it did not start at all. */
  error?: string | null;
  /** Its exit code; null when a signal ended it. */
  code?: number | null;
  signal?: string | null;
  /** Still not done (or not answering) when its time was up. */
  timeout?: boolean;
}

export interface EngineFacts {
  /** The program found, or null when it is nowhere it is looked for. */
  bin: string | null;
  /** The `--help` run of that program; null before it ran. */
  probe: EngineRun | null;
  /** The server's last start when it failed; null once one answered. */
  server: EngineRun | null;
  /** What the engine's VERSION file says ('' when there is none). */
  version: string;
}

export interface EngineView {
  ok: boolean;
  fault: EngineFault | null;
  /** What goes with the fault: ENOENT, 0xC0000135, SIGKILL, 3 ('' when nothing does). */
  code: string;
  version: string;
}

/** Windows' exit codes for a program whose DLLs are not there or will not load: not found, no entry point, bad image. */
const DLL_EXITS = new Set([0xc0000135, 0xc0000139, 0xc000007b]);

/** An exit code as Windows writes its errors (0xC0000135), a small one as it is; the signal when there is no code. */
export function exitText(code: number | null | undefined, signal?: string | null): string {
  if (code === null || code === undefined) return signal ?? '';
  const u = code >>> 0;
  return u >= 0x80000000 ? `0x${u.toString(16).toUpperCase().padStart(8, '0')}` : String(code);
}

/** What went wrong in a run; null when it was a `--help` that ended well (`ended` is how a run that worked ends). */
function runFault(r: EngineRun, ended: boolean): { fault: EngineFault; code: string } | null {
  if (r.error) return { fault: 'spawn', code: r.error };
  if (r.timeout) return { fault: 'start', code: '' };
  if (ended && r.code === 0) return null;
  if (typeof r.code === 'number' && DLL_EXITS.has(r.code >>> 0)) return { fault: 'dll', code: exitText(r.code) };
  return { fault: 'exit', code: exitText(r.code, r.signal) };
}

/** The engine's state: the program first, then whether it starts, then how the server's last start went. */
export function engineView(f: EngineFacts): EngineView {
  const bad = (x: { fault: EngineFault; code: string }): EngineView => ({ ok: false, ...x, version: f.version });
  if (!f.bin) return { ok: false, fault: 'bin', code: '', version: '' };
  const p = f.probe ? runFault(f.probe, true) : null;
  if (p) return bad(p);
  const s = f.server ? runFault(f.server, false) : null;
  if (s) return bad(s);
  return { ok: true, fault: null, code: '', version: f.version };
}

/**
 * Whether a recording cannot start now. A program that is missing or does not start stops it until it changes; a
 * server that failed only until `cooled` (its wait is over), then it is started again: one bad start is not forever.
 */
export function engineBlocks(f: EngineFacts, cooled: boolean): boolean {
  if (!f.bin) return true;
  if (f.probe && runFault(f.probe, true)) return true;
  return !!f.server && !cooled;
}

/** The short value Settings shows for a fault: "DLL missing · 0xC0000135". */
export function faultText(v: EngineView, t: (key: `set.voiceFault.${EngineFault}`) => string): string {
  if (!v.fault) return '';
  return v.code ? `${t(`set.voiceFault.${v.fault}`)} · ${v.code}` : t(`set.voiceFault.${v.fault}`);
}
