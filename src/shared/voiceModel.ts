/*
 * The local voice engine (T-0202 part 2): whisper.cpp's server with a model the app downloads on first use. The rules
 * here are pure: which model, how its download shows, how the server is started, and how what it hears becomes the
 * text in the input.
 */
import { VOICE_RATE } from './voice';

export interface VoiceModel {
  id: string;
  file: string;
  url: string;
  bytes: number;
  sha256: string;
}

const HF = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/';

/** large-v3-turbo, 5-bit: the size and speed the design picked; 8-bit is a little better and half again as big. */
export const VOICE_MODELS: readonly VoiceModel[] = [
  { id: 'large-v3-turbo-q5_0', file: 'ggml-large-v3-turbo-q5_0.bin', url: `${HF}ggml-large-v3-turbo-q5_0.bin`, bytes: 574041195, sha256: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2' },
  { id: 'large-v3-turbo-q8_0', file: 'ggml-large-v3-turbo-q8_0.bin', url: `${HF}ggml-large-v3-turbo-q8_0.bin`, bytes: 874188075, sha256: '317eb69c11673c9de1e1f0d459b253999804ec71ac4c23c17ecf5fbe24e259a1' },
];
export const VOICE_MODEL_DEFAULT = VOICE_MODELS[0].id;
export const voiceModel = (id: unknown): VoiceModel => VOICE_MODELS.find((m) => m.id === id) ?? VOICE_MODELS[0];

/** Silero voice activity detection for whisper.cpp: skips the silence of a long recording (under 1 MB). */
export const VAD_MODEL: VoiceModel = {
  id: 'silero-v5.1.2', file: 'ggml-silero-v5.1.2.bin', url: 'https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v5.1.2.bin',
  bytes: 885098, sha256: '29940d98d42b91fbd05ce489f3ecf7c72f0a42f027e4875919a28fb4c04ea2cf',
};

/** "42% · 252 / 600 MB" for a download on its way. */
export function downloadText(done: number, total: number): string {
  const mb = (n: number) => Math.round(n / 1e6);
  const pct = total > 0 ? Math.min(100, Math.floor((done / total) * 100)) : 0;
  return `${pct}% · ${mb(done)} / ${mb(total)} MB`;
}

/** "0.6 GB" for a model's size. */
export const sizeText = (bytes: number): string => `${(bytes / 1e9).toFixed(1)} GB`;

/** A 16-bit mono WAV file of the samples, as whisper.cpp's server takes it. */
export function wavFile(pcm: Int16Array, rate = VOICE_RATE): Uint8Array {
  const data = pcm.length * 2;
  const out = new Uint8Array(44 + data);
  const v = new DataView(out.buffer);
  const str = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i); };
  str(0, 'RIFF');
  v.setUint32(4, 36 + data, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, data, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, pcm[i], true);
  return out;
}

/**
 * What Whisper says on silence or noise, learnt from subtitles: dropped when it is the whole of a line, never from
 * inside a sentence the user said. A bare "감사합니다" or "thank you" stays: the user may well say just that.
 */
const HALLUCINATIONS = [
  '시청해 주셔서 감사합니다', '시청해주셔서 감사합니다', '구독과 좋아요 부탁드립니다', '구독과 좋아요',
  'MBC 뉴스', '자막 제공', 'thanks for watching', 'thank you for watching', 'subtitles by',
];
const norm = (s: string) => s.toLowerCase().replace(/[\s.,!?·…~"'()[\]-]+/g, '');
const HALL = new Set(HALLUCINATIONS.map(norm));

/** The server's text as it goes into the input: one line per segment joined, Whisper's silence phrases and [tags] out. */
export function cleanHeard(text: string): string {
  return text
    .split(/\n+/)
    .map((l) => l.replace(/\[[^\]]*\]|\([^)]*(음악|music|박수|applause|웃음|laughter)[^)]*\)/gi, '').replace(/\s+/g, ' ').trim())
    .filter((l) => l && !HALL.has(norm(l)))
    .join(' ')
    .trim();
}

/**
 * The partial text from two passes in a row over the growing recording: the words both agree on from the start are
 * settled, the rest is still a guess (drawn grey). Whisper redoes the whole sound each pass, so the end moves.
 */
export function splitPartial(before: string, now: string): { done: string; pending: string } {
  const a = before.split(/\s+/).filter(Boolean);
  const b = now.split(/\s+/).filter(Boolean);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  // The last word heard can still grow ("저장" → "저장소"): it stays grey even when both passes have it.
  if (i === b.length && i > 0) i--;
  return { done: b.slice(0, i).join(' '), pending: b.slice(i).join(' ') };
}

/** Too short to be speech: the engine is not asked (a tap on the key, a click). */
export const MIN_SPEECH_MS = 400;
export const tooShort = (samples: number, rate = VOICE_RATE): boolean => (samples / rate) * 1000 < MIN_SPEECH_MS;

/** whisper.cpp's server on a local port with the model loaded once; Korean, no translation, VAD when it is there. */
export function serverArgs(o: { model: string; port: number; threads: number; vad: string | null; lang?: string }): string[] {
  const args = ['-m', o.model, '--host', '127.0.0.1', '--port', String(o.port), '-t', String(Math.max(1, o.threads)), '-l', o.lang ?? 'ko', '--no-timestamps'];
  if (o.vad) args.push('--vad', '-vm', o.vad);
  return args;
}

/** The server's program file in the app's resources (or vendor/whisper in a checkout). */
export const serverBin = (platform: string): string => (platform === 'win32' ? 'whisper-server.exe' : 'whisper-server');

/** CPU threads for the server: all but one core, at most 8 (more does not help Whisper and starves the window). */
export const serverThreads = (cores: number): number => Math.min(8, Math.max(1, cores - 1));

/**
 * What Whisper is told the speech looks like: Korean sentences with the English words of the work kept in Latin
 * letters. Part 3 adds the repository's own words (file, branch and repository names) after it.
 */
export const VOICE_PROMPT = 'Oh My Agent IDE에서 Worker와 Task를 확인하고, PR, commit, branch, merge, chat.ts 같은 이름은 영어 그대로 쓴다.';

/** A grey partial pass every second, once half a second more of sound has come in since the last one. */
export const PARTIAL_MS = 1000;
export const partialDue = (samples: number, lastAt: number, rate = VOICE_RATE): boolean => !tooShort(samples, rate) && samples - lastAt >= rate / 2;

/** The server is stopped after 10 minutes without a recording: the model holds about 1 GB of memory. */
export const IDLE_MS = 10 * 60_000;

/** A voice model as the window shows it: there, on its way (`done` bytes of `bytes`), or failed. */
export interface VoiceModelView { ready: boolean; bytes: number; done: number | null; failed: boolean }

/** Where a download picks up: after the part already on disk, unless it is empty or as big as the file (redone). */
export const resumeFrom = (partBytes: number, bytes: number): number => (partBytes > 0 && partBytes < bytes ? partBytes : 0);

/** What the server's answer to a (ranged) request means: go on from the part, start over, or a failure. */
export function rangeReply(status: number, from: number): 'append' | 'restart' | 'fail' {
  if (from > 0 && status === 206) return 'append';
  if (status === 200) return 'restart';
  return 'fail';
}
