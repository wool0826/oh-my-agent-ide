import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { cleanHeard, IDLE_MS, PARTIAL_MS, partialDue, serverArgs, serverThreads, splitPartial, tooShort, wavFile } from '../../shared/voiceModel';
import type { VoicePartial } from '../../shared/voice';
import { VoiceFailure, type VoiceEngine, type VoiceSession } from './engine';

/** Where the engine finds its program and models, and what it tells Whisper; asked again for each recording. */
export interface WhisperSetup {
  bin(): string | null;
  model(): string | null;
  vad(): string | null;
  lang(): string;
  prompt(): string;
  log(msg: string, e?: unknown): void;
}

interface Server { proc: ChildProcess | null; model: string; up: Promise<string> }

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
  // A server that failed to start is not started again for a while: no respawn every second of a recording.
  let failedAt = 0;

  const stop = () => {
    const s = srv;
    srv = null;
    if (s?.proc && s.proc.exitCode === null) s.proc.kill();
  };

  const start = (bin: string, model: string): Server => {
    const vad = setup.vad();
    const s: Server = { proc: null, model, up: Promise.resolve('') };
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
        proc.once('error', reject);
        proc.once('exit', (code) => {
          if (srv?.proc === proc) srv = null;
          reject(new Error(`whisper-server exited (${code}): ${tail.trim().split('\n').slice(-3).join(' | ')}`));
        });
      });
      exited.catch(() => {});
      const deadline = Date.now() + 120_000;
      for (;;) {
        const ok = await Promise.race([fetch(url, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false), exited]);
        if (ok) return url;
        if (Date.now() > deadline) { proc.kill(); throw new Error('whisper-server did not start'); }
        await new Promise((r) => setTimeout(r, 200));
      }
    })();
    s.up.catch((e) => {
      if (srv !== s) return;
      srv = null;
      failedAt = Date.now();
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
    if (!srv && Date.now() - failedAt < 10_000) return Promise.reject(new VoiceFailure('engine'));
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
      if (!setup.bin()) return 'engine';
      if (!setup.model()) return 'model';
      // Warmed now, so the model is loaded while the user speaks; stopped again if no recording comes.
      ensure().catch(() => {});
      touch(0);
      return null;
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
