/*
 * Voice input (T-0202, mock-up 2A): the rules both sides use. The window records, main turns the sound into text.
 *
 * One key (Ctrl/Cmd+Shift+M) or the mic button does both ways of talking: held for HOLD_MS or longer it is push to
 * talk and letting go puts the text in; a short press starts a recording that runs until it is pressed again (or ✓,
 * or Enter). Esc throws the recording away. The text goes in where the cursor was, never sent by itself.
 */

/** How the key and the button work: both ways, only while held, or only on and off. */
export type VoiceMode = 'both' | 'ptt' | 'toggle';
export const VOICE_MODES: readonly VoiceMode[] = ['both', 'ptt', 'toggle'];
export const VOICE_MODE_DEFAULT: VoiceMode = 'both';
export const cleanVoiceMode = (v: unknown): VoiceMode => (VOICE_MODES.includes(v as VoiceMode) ? (v as VoiceMode) : VOICE_MODE_DEFAULT);

/** The language Whisper listens for: Korean (English names in it come out in English), English, or its own guess. */
export type VoiceLang = 'ko' | 'en' | 'auto';
export const VOICE_LANGS: readonly VoiceLang[] = ['ko', 'en', 'auto'];
export const cleanVoiceLang = (v: unknown): VoiceLang => (VOICE_LANGS.includes(v as VoiceLang) ? (v as VoiceLang) : 'ko');

/**
 * What turns speech into text (T-0218): the app's own whisper.cpp, or the system's dictation (Windows voice typing,
 * macOS Dictation), which types into whatever input has the focus. With 'os' the app records nothing: the system
 * listens, under its own key and in its own language, and the app's key and mic only put the cursor in the composer.
 */
export type VoiceBy = 'whisper' | 'os';
export const VOICE_BY: readonly VoiceBy[] = ['whisper', 'os'];
export const cleanVoiceBy = (v: unknown): VoiceBy => (VOICE_BY.includes(v as VoiceBy) ? (v as VoiceBy) : 'whisper');

/** The system's dictation: the key that starts it, and the page of its settings where its language is set. */
export interface OsDictation { key: string; settings: string }
/** Null where the system has none the app knows of (Linux): the choice is not offered there. */
export function osDictation(platform: string): OsDictation | null {
  if (platform === 'win32') return { key: 'Win+H', settings: 'ms-settings:regionlanguage' };
  // The Fn (globe) key twice is macOS's default; the user may have set another in Keyboard › Dictation.
  if (platform === 'darwin') return { key: 'Fn Fn', settings: 'x-apple.systempreferences:com.apple.Keyboard-Settings.extension?Dictation' };
  return null;
}
/** The engine in use: the system's dictation only where there is one, whatever the setting says. */
export const voiceBy = (setting: unknown, platform: string): VoiceBy => (cleanVoiceBy(setting) === 'os' && osDictation(platform) ? 'os' : 'whisper');

/** The voice key as the platform writes it. */
export const voiceKeyLabel = (mac: boolean): string => (mac ? '⌘⇧M' : 'Ctrl+Shift+M');

/** A press held this long or longer is push to talk. */
export const HOLD_MS = 300;
/** The rate the engine takes: whisper.cpp wants 16 kHz mono. */
export const VOICE_RATE = 16000;
/** A recording stops by itself after this long, so a forgotten one does not run all day. */
export const VOICE_MAX_MS = 5 * 60_000;

/**
 * What a press of the key or the button does once it is let go, from how long it was held.
 * 'stop' ends the recording and puts the text in; 'keep' leaves it running until the next press.
 */
export function releaseAction(mode: VoiceMode, heldMs: number): 'stop' | 'keep' {
  if (mode === 'ptt') return 'stop';
  if (mode === 'toggle') return 'keep';
  return heldMs >= HOLD_MS ? 'stop' : 'keep';
}

/** The running time on the recording row: "00:07", "01:23"; an hour or more as "1:02:03". */
export function voiceClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
}

/**
 * Sound at the device's rate as 16 kHz samples: each output sample is the mean of the input samples it covers, which
 * keeps what is above 8 kHz from folding back. `carry` is the part of the last block that did not fill a sample yet.
 */
export function downsample(input: Float32Array, inRate: number, outRate = VOICE_RATE, carry: { pos: number; sum: number; n: number } = { pos: 0, sum: 0, n: 0 }): Float32Array {
  if (inRate === outRate) return input.slice();
  const step = inRate / outRate;
  const out: number[] = [];
  let { pos, sum, n } = carry;
  for (let i = 0; i < input.length; i++) {
    sum += input[i];
    n++;
    pos += 1;
    if (pos >= step) {
      out.push(sum / n);
      pos -= step;
      sum = 0;
      n = 0;
    }
  }
  carry.pos = pos;
  carry.sum = sum;
  carry.n = n;
  return Float32Array.from(out);
}

/** -1..1 floats as 16-bit samples, clipped. */
export function toInt16(f: Float32Array): Int16Array {
  const out = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) {
    const v = Math.max(-1, Math.min(1, f[i]));
    out[i] = v < 0 ? Math.round(v * 0x8000) : Math.round(v * 0x7fff);
  }
  return out;
}

/** The loudness of a block, 0..1 (root mean square). */
export function rms(f: Float32Array): number {
  if (!f.length) return 0;
  let s = 0;
  for (let i = 0; i < f.length; i++) s += f[i] * f[i];
  return Math.sqrt(s / f.length);
}

/** How tall a bar of the wave is drawn for a loudness: speech sits around 0.02–0.3, so the scale is a square root. */
export const levelBar = (level: number): number => Math.max(0.08, Math.min(1, Math.sqrt(Math.max(0, level) * 8)));

const space = /\s/;
/**
 * The text put in where the selection was (it replaces a selected part). A space goes between it and a word right
 * before or after, so two utterances do not run together; none at a line start or before a space or punctuation.
 */
export function insertSpoken(value: string, start: number, end: number, text: string): { value: string; start: number; end: number } {
  const s = Math.max(0, Math.min(start, value.length));
  const e = Math.max(s, Math.min(end, value.length));
  const before = value.slice(0, s);
  const after = value.slice(e);
  const t = text.trim();
  if (!t) return { value, start: s, end: s };
  const lead = before && !space.test(before.at(-1)!) ? ' ' : '';
  const trail = after && !space.test(after[0]) && !/^[.,!?;:)\]}]/.test(after) ? ' ' : '';
  const v = before + lead + t + trail + after;
  const at = before.length + lead.length;
  return { value: v, start: at, end: at + t.length };
}

/** What the engine says so far: the part it will not change any more, and the guess for the rest (drawn grey). */
export interface VoicePartial { done: string; pending: string }

/** Why a recording put nothing in; each has its row over the input. */
export type VoiceError = 'denied' | 'nodevice' | 'nospeech' | 'engine' | 'model';

/**
 * Whether the window may have a permission it asks Chromium for. Only the microphone is gated: the app's own page
 * (file://) may record sound, never video, and no other page may use media at all. Everything else keeps Electron's
 * default (allowed), but a file viewer page (T-0503), which runs a report's scripts, gets none.
 * `mediaTypes` is what a request asks for; a check asks for one `mediaType`.
 */
export function allowPermission(permission: string, url: string, mediaTypes: readonly string[] | undefined): boolean {
  if (url.startsWith('oma-view:')) return false;
  if (permission !== 'media') return true;
  if (!url.startsWith('file:')) return false;
  const types = (mediaTypes ?? []).filter(Boolean);
  return types.length > 0 && types.every((t) => t === 'audio');
}
