import { shell, systemPreferences } from 'electron';
import { fakeMode } from '../fake';
import { log } from '../log';
import { uid } from '../util';
import type { VoiceError, VoicePartial } from '../../shared/voice';
import { VoiceFailure, type VoiceEngine, type VoiceSession } from './engine';
import { fakeEngine } from './fake';

/** The microphone as the OS has it for this app. 'granted' on systems that do not ask. */
export type MicAccess = 'granted' | 'denied' | 'restricted' | 'not-determined' | 'unknown';

let engine: VoiceEngine | null = null;
const sessions = new Map<string, VoiceSession>();
let onPartial: (id: string, p: VoicePartial) => void = () => {};
// e2e: what the OS answers about the microphone (the fake device needs no real permission).
let fakeAccess: MicAccess = 'granted';

const pickEngine = (): VoiceEngine | null => (fakeMode() ? fakeEngine : engine);

export const voice = {
  /** The engine that runs outside the tests (whisper.cpp), set once it is there. */
  setEngine(e: VoiceEngine | null) { engine = e; },
  onPartial(fn: (id: string, p: VoicePartial) => void) { onPartial = fn; },
  setFakeAccess(a: MicAccess) { fakeAccess = a; },

  /**
   * Whether the app may use the microphone. macOS asks the user the first time (the Info.plist sentence and the
   * audio-input entitlement make that possible); Windows has a switch in its privacy settings and never asks.
   */
  async access(): Promise<MicAccess> {
    if (fakeMode()) return fakeAccess;
    if (process.platform !== 'darwin' && process.platform !== 'win32') return 'granted';
    try {
      const st = systemPreferences.getMediaAccessStatus('microphone') as MicAccess;
      if (st === 'not-determined' && process.platform === 'darwin') return (await systemPreferences.askForMediaAccess('microphone')) ? 'granted' : 'denied';
      return st;
    } catch (e) {
      log.warn('voice: mic access', e);
      return 'unknown';
    }
  },

  /** The system's microphone privacy page, where the user lets the app in. */
  openPrivacy() {
    const url = process.platform === 'darwin' ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'
      : process.platform === 'win32' ? 'ms-settings:privacy-microphone' : '';
    if (url) void shell.openExternal(url);
  },

  /** Why a recording cannot start now, or null. */
  async ready(): Promise<VoiceError | null> {
    const e = pickEngine();
    return e ? e.ready() : 'engine';
  },

  async begin(): Promise<string> {
    const e = pickEngine();
    if (!e) throw new VoiceFailure('engine');
    const why = await e.ready();
    if (why) throw new VoiceFailure(why);
    const id = uid();
    sessions.set(id, e.open((p) => { if (sessions.has(id)) onPartial(id, p); }));
    return id;
  },

  feed(id: string, data: unknown) {
    const s = sessions.get(id);
    if (!s) return;
    // A view may start at an odd byte (a pooled Buffer): copied, not viewed.
    const pcm = data instanceof Int16Array ? data : data instanceof ArrayBuffer ? new Int16Array(data, 0, data.byteLength >> 1)
      : ArrayBuffer.isView(data) ? new Int16Array(data.buffer.slice(data.byteOffset, data.byteOffset + (data.byteLength & ~1))) : null;
    if (pcm && pcm.length) s.feed(pcm);
  },

  /** The text of a finished recording, or the code of why there is none ({ error }). */
  async end(id: string): Promise<{ text: string } | { error: VoiceError }> {
    const s = sessions.get(id);
    if (!s) return { error: 'engine' };
    // Kept until the text is there, so a cancel meanwhile still reaches the engine.
    try {
      const text = (await s.finish()).trim();
      return text ? { text } : { error: 'nospeech' };
    } catch (e) {
      if (e instanceof VoiceFailure) return { error: e.code };
      log.warn('voice: transcribe', e);
      return { error: 'engine' };
    } finally {
      sessions.delete(id);
    }
  },

  /** Every recording ends with the page that made it (a reload, a crash, the window closed). */
  cancelAll() {
    for (const id of [...sessions.keys()]) this.cancel(id);
  },

  cancel(id: string) {
    const s = sessions.get(id);
    sessions.delete(id);
    s?.cancel();
  },
};
