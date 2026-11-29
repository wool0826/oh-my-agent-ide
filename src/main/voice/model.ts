import fs from 'node:fs';
import path from 'node:path';
import { app, net } from 'electron';
import { fakeMode } from '../fake';
import { log } from '../log';
import { dataDir } from '../settings';
import { serverBin, VAD_MODEL, VOICE_MODEL_DEFAULT, voiceModel, type VoiceModelView } from '../../shared/voiceModel';
import { fetchFile } from './download';
import { fakeVoice } from './fake';

/** The models live with the app's data (not in the install): `<userData>/models`. */
const dir = () => path.join(dataDir(), 'models');
const sized = (file: string, bytes: number) => {
  const p = path.join(dir(), file);
  try { return fs.statSync(p).size === bytes ? p : null; } catch { return null; }
};

let job: { ac: AbortController; done: number } | null = null;
let failed = false;
let changed: (v: VoiceModelView) => void = () => {};
let lastSent = 0;
// The last download until it has let go of its .part file: a new one waits for it (a cancel and a quick retry).
let settled: Promise<unknown> = Promise.resolve();

const spec = () => voiceModel(VOICE_MODEL_DEFAULT);
const total = () => spec().bytes + VAD_MODEL.bytes;

/** whisper-server in the app's resources, in vendor/whisper of a checkout (scripts/build-whisper.mjs), or OMA_WHISPER_BIN. */
export function whisperBin(): string | null {
  const name = serverBin(process.platform);
  const where = [
    process.env.OMA_WHISPER_BIN,
    app.isPackaged ? path.join(process.resourcesPath, 'whisper', name) : path.join(app.getAppPath(), 'vendor', 'whisper', name),
  ];
  return where.find((p): p is string => !!p && fs.existsSync(p)) ?? null;
}

export const voiceModels = {
  onChange(fn: (v: VoiceModelView) => void) { changed = fn; },

  /** The speech model's file once it is all there, or null. */
  model: (): string | null => sized(spec().file, spec().bytes),
  /** The voice activity model's, or null (the server then runs without VAD). */
  vad: (): string | null => sized(VAD_MODEL.file, VAD_MODEL.bytes),

  view(): VoiceModelView {
    const ready = fakeMode() ? fakeVoice.notReady() !== 'model' : !!this.model();
    return { ready, bytes: total(), done: job ? job.done : null, failed };
  },

  /** Both files, the small one first; a second call while one runs does nothing. */
  download() {
    if (job) return;
    failed = false;
    const ac = new AbortController();
    const j = { ac, done: 0 };
    job = j;
    const send = (force = false) => {
      const now = Date.now();
      if (!force && now - lastSent < 150) return;
      lastSent = now;
      changed(this.view());
    };
    send(true);
    const run = settled.then(() => {
      if (ac.signal.aborted) throw new Error('cancelled');
      return fakeMode() ? fakeDownload(j, () => send()) : realDownload(j, () => send());
    });
    settled = run.catch(() => {});
    run.then(
      () => { if (job === j) job = null; send(true); },
      (e) => {
        if (job !== j) return;
        job = null;
        if (!ac.signal.aborted) { failed = true; log.warn('voice: model download', e); }
        send(true);
      },
    );
  },

  cancel() {
    const j = job;
    job = null;
    j?.ac.abort();
    changed(this.view());
  },
};

async function realDownload(j: { ac: AbortController; done: number }, progress: () => void) {
  let base = 0;
  for (const f of [VAD_MODEL, spec()]) {
    await fetchFile(f, dir(), {
      fetch: (url, init) => net.fetch(url, init),
      signal: j.ac.signal,
      onBytes: (n) => { j.done = base + n; if (job === j) progress(); },
    });
    base += f.bytes;
  }
}

/** e2e: the bytes come in ten steps (60 ms each unless e2e:voice says otherwise), and then the fake engine has its model. */
async function fakeDownload(j: { ac: AbortController; done: number }, progress: () => void) {
  for (let i = 1; i <= 10; i++) {
    await new Promise((r) => setTimeout(r, fakeVoice.stepMs()));
    if (j.ac.signal.aborted) throw new Error('cancelled');
    if (fakeVoice.downloadFails()) throw new Error('fake download failed');
    j.done = Math.round((total() * i) / 10);
    progress();
  }
  fakeVoice.set({ notReady: '' });
}
