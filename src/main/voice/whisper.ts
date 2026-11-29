import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { cleanHeard, IDLE_MS, PARTIAL_MS, partialDue, serverArgs, serverThreads, splitPartial, tooShort, wavFile } from '../../shared/voiceModel';
import type { VoicePartial } from '../../shared/voice';
import { engineBlocks, engineView, exitText, type EngineFacts, type EngineRun } from '../../shared/voiceEngine';
import { ServerFailure, VoiceFailure, type VoiceEngine, type VoiceSession } from './engine';

/** Where the engine finds its program and models, and what it tells Whisper; asked again for each recording. */
export interface WhisperSetup {
  bin(): string | null;
  model(): string | null;
  vad(): string | null;
  lang(): string;
  prompt(): string;
  /** Where the program was looked for, for the log when it is nowhere. */
  where(): string[];
  /** What the VERSION file beside the program says ('' when there is none). */
  version(bin: string): string;
  log(msg: string, e?: unknown): void;
  note(msg: string): void;
}

/** How long a server that failed to start is not started again: no respawn every second of a recording. */
const RETRY_MS = 10_000;

interface Ran { run: EngineRun; tail: string }

/** The program's `--help`: it starts, its DLLs load, it ends. What it printed last goes to the log when it fails. */
function runHelp(bin: string): Promise<Ran> {
  return new Promise((resolve) => {
    execFile(bin, ['--help'], { cwd: path.dirname(bin), windowsHide: true, timeout: 15_000 }, (err, stdout, stderr) => {
      const tail = `${stdout ?? ''}${stderr ?? ''}`.trim().split('\n').slice(-3).join(' | ');
      if (!err) { resolve({ run: { code: 0 }, tail }); return; }
      const e = err as Error & { code?: string | number | null; signal?: string | null; killed?: boolean };
      if (typeof e.code === 'string') resolve({ run: { error: e.code }, tail });
      else if (e.killed) resolve({ run: { timeout: true }, tail });
      else resolve({ run: { code: typeof e.code === 'number' ? e.code : null, signal: e.signal ?? null }, tail });
    });
  });
}

interface Server { proc: ChildProcess | null; model: string; up: Promise<string>; stopped: boolean }

const freePort = () => new Promise<number>((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => {
    const port = (s.address() as net.AddressInfo).port;
    s.close(() => resolve(port));
  });
});

/**
 * whisper.cpp's server as a child process on a free localhost port, the model loaded once and kept while recordings
 * come (stopped after IDLE_MS without one). Each recording is sent whole as a WAV file: every second while it grows
 * for the grey partial text, and once more at the end for the final text.
 */
export function whisperEngine(setup: WhisperSetup): VoiceEngine & { stop(): void } {
  let srv: Server | null = null;
  let idle: NodeJS.Timeout | null = null;
  let open = 0;
  let failedAt = 0;
  // The program's --help, run again when its file changes or RETRY_MS after it failed (a DLL put back, a slow first
  // start); the server's last failed start, until one answers.
  let probed: { key: string; ran: Promise<Ran>; badAt: number } | null = null;
  let serverFault: Ran | null = null;
  let logged = '';

  const probe = (bin: string): Promise<Ran> => {
    let key = bin;
    try { const st = fs.statSync(bin); key = `${bin}|${st.size}|${st.mtimeMs}`; } catch { /* gone meanwhile: run it anyway */ }
    if (probed?.key !== key || (probed.badAt && Date.now() - probed.badAt >= RETRY_MS)) {
      const p = { key, ran: runHelp(bin), badAt: 0 };
      void p.ran.then((r) => { if (r.run.code !== 0) p.badAt = Date.now(); });
      probed = p;
    }
    return probed.ran;
  };

  /** The facts and the state they make, written to the log when the state changes (what was looked for, what it said). */
  const state = async () => {
    const bin = setup.bin();
    const help = bin ? await probe(bin) : null;
    const f: EngineFacts = { bin, probe: help?.run ?? null, server: serverFault?.run ?? null, version: bin ? setup.version(bin) : '' };
    const v = engineView(f);
    const key = `${v.fault}|${v.code}|${bin}`;
    if (key !== logged) {
      logged = key;
      if (v.ok) setup.note(`voice: engine ready, ${v.version || 'no VERSION'}: ${bin}`);
      else {
        const said = help && help.run.code !== 0 ? help.tail : serverFault?.tail ?? '';
        setup.log(`voice: engine ${v.fault}${v.code ? ` ${v.code}` : ''}: ${bin ?? `not in ${setup.where().join(', ')}`}${said ? ` | ${said}` : ''}`);
      }
    }
    return { f, v };
  };

  const stop = () => {
    const s = srv;
    srv = null;
    if (!s) return;
    s.stopped = true;
    if (s.proc && s.proc.exitCode === null) s.proc.kill();
  };

  const start = (bin: string, model: string): Server => {
    const vad = setup.vad();
    const s: Server = { proc: null, model, up: Promise.resolve(''), stopped: false };
    s.up = (async () => {
      const port = await freePort();
      if (srv !== s) throw new VoiceFailure('engine');
      const args = serverArgs({ model, port, threads: serverThreads(os.availableParallelism()), vad, lang: setup.lang() });
      const proc = spawn(bin, args, { cwd: path.dirname(bin), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      s.proc = proc;
      let tail = '';
      const keep = (d: Buffer) => { tail = (tail + d.toString()).slice(-1500); };
      proc.stdout?.on('data', keep);
      proc.stderr?.on('data', keep);
      const url = `http://127.0.0.1:${port}`;
      // Up once it answers: loading the model takes a few seconds (longer the first time, from a cold disk).
      const exited = new Promise<never>((_, reject) => {
        proc.once('error', (e: NodeJS.ErrnoException) => reject(new ServerFailure({ error: e.code ?? 'UNKNOWN' }, `whisper-server: ${e.message}`)));
        proc.once('exit', (code, signal) => {
          if (srv?.proc === proc) srv = null;
          reject(new ServerFailure({ code, signal }, `whisper-server exited (${exitText(code, signal)}): ${tail.trim().split('\n').slice(-3).join(' | ')}`));
        });
      });
      exited.catch(() => {});
      const deadline = Date.now() + 120_000;
      for (;;) {
        const ok = await Promise.race([fetch(url, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false), exited]);
        if (ok) { serverFault = null; return url; }
        if (Date.now() > deadline) { proc.kill(); throw new ServerFailure({ timeout: true }, 'whisper-server did not answer in 2 minutes'); }
        await new Promise((r) => setTimeout(r, 200));
      }
    })();
    // A start that ends badly (an exit before it answered too: the exit handler has already let go of it) is the
    // fault to show and waits RETRY_MS; one stopped on purpose (another model, idle, quit) is not.
    s.up.catch((e) => {
      if (s.stopped) return;
      if (srv === s) srv = null;
      failedAt = Date.now();
      serverFault = e instanceof ServerFailure ? { run: e.run, tail: e.message } : { run: { error: (e as NodeJS.ErrnoException)?.code ?? 'UNKNOWN' }, tail: String(e) };
      setup.log('voice: whisper-server', e);
    });
    return s;
  };

  /** The server's address, started (or restarted for another model) when needed. */
  const ensure = (): Promise<string> => {
    const bin = setup.bin();
    const model = setup.model();
    if (!bin) return Promise.reject(new VoiceFailure('engine'));
    if (!model) return Promise.reject(new VoiceFailure('model'));
    if (srv && srv.model !== model) stop();
    if (!srv && Date.now() - failedAt < RETRY_MS) return Promise.reject(new VoiceFailure('engine'));
    srv ??= start(bin, model);
    return srv.up;
  };

  const transcribe = async (pcm: Int16Array, signal: AbortSignal): Promise<string> => {
    const url = await ensure();
    const form = new FormData();
    form.append('file', new Blob([wavFile(pcm) as Uint8Array<ArrayBuffer>], { type: 'audio/wav' }), 'speech.wav');
    form.append('response_format', 'json');
    form.append('temperature', '0');
    form.append('language', setup.lang());
    form.append('prompt', setup.prompt());
    // A pass that hangs (a stuck server) gives up: two minutes is far more than a minute of sound takes on a CPU.
    const r = await fetch(`${url}/inference`, { method: 'POST', body: form, signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]) });
    const j = (await r.json().catch(() => null)) as { text?: unknown; error?: unknown } | null;
    if (!r.ok || typeof j?.text !== 'string') throw new Error(`whisper-server: ${r.status} ${String(j?.error ?? '')}`);
    return cleanHeard(j.text);
  };

  const touch = (d: number) => {
    open += d;
    if (idle) clearTimeout(idle);
    idle = open > 0 ? null : setTimeout(stop, IDLE_MS);
    idle?.unref?.();
  };

  return {
    stop,
    async ready() {
      const { f } = await state();
      if (engineBlocks(f, Date.now() - failedAt >= RETRY_MS)) return 'engine';
      if (!setup.model()) return 'model';
      // Warmed now, so the model is loaded while the user speaks; stopped again if no recording comes.
      ensure().catch(() => {});
      touch(0);
      return null;
    },
    async view() {
      return (await state()).v;
    },
    async check() {
      probed = null;
      serverFault = null;
      failedAt = 0;
      return (await state()).v;
    },
    open(onPartial: (p: VoicePartial) => void): VoiceSession {
      touch(1);
      const chunks: Int16Array[] = [];
      let samples = 0;
      let lastAt = 0;
      let before = '';
      let pass: Promise<void> | null = null;
      let closed = false;
      const ac = new AbortController();
      const all = () => {
        const out = new Int16Array(samples);
        let at = 0;
        for (const c of chunks) { out.set(c, at); at += c.length; }
        return out;
      };
      const close = () => {
        if (closed) return;
        closed = true;
        clearInterval(timer);
        touch(-1);
      };
      const timer = setInterval(() => {
        if (pass || closed || !partialDue(samples, lastAt)) return;
        lastAt = samples;
        pass = transcribe(all(), ac.signal)
          .then((now) => { if (!closed) { onPartial(splitPartial(before, now)); before = now; } })
          .catch((e) => { if (!closed) setup.log('voice: partial pass', e); })
          .finally(() => { pass = null; });
      }, PARTIAL_MS);
      return {
        feed(pcm) {
          if (closed) return;
          chunks.push(pcm);
          samples += pcm.length;
        },
        async finish() {
          clearInterval(timer);
          try {
            await pass;
            if (tooShort(samples)) return '';
            return await transcribe(all(), ac.signal);
          } catch (e) {
            if (ac.signal.aborted) return '';
            if (e instanceof VoiceFailure) throw e;
            setup.log('voice: final pass', e);
            throw new VoiceFailure('engine');
          } finally {
            close();
          }
        },
        cancel() {
          close();
          ac.abort();
        },
      };
    },
  };
}
