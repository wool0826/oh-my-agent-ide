import { shell, systemPreferences } from 'electron';
import { fakeMode } from '../fake';
import { loadSettings } from '../settings';
import { log } from '../log';
import { uid } from '../util';
import type { VoiceError, VoicePartial } from '../../shared/voice';
import type { VoiceModelView } from '../../shared/voiceModel';
import type { EngineView } from '../../shared/voiceEngine';
import { VoiceFailure, type VoiceEngine, type VoiceSession } from './engine';
import { fakeEngine } from './fake';
import { voiceModels, whisperBin, whisperVersion, whisperWhere } from './model';
import { forgetPrompt, termsView, voicePromptNow } from './terms';
import { whisperEngine } from './whisper';

/** The microphone as the OS has it for this app. 'granted' on systems that do not ask. */
export type MicAccess = 'granted' | 'denied' | 'restricted' | 'not-determined' | 'unknown';

// whisper.cpp's server, started on the first recording (src/main/voice/whisper.ts).
const whisper = whisperEngine({
  bin: whisperBin,
  model: () => voiceModels.model(),
  vad: () => voiceModels.vad(),
  lang: () => loadSettings().voiceLang,
  prompt: voicePromptNow,
  where: whisperWhere,
  version: whisperVersion,
  log: (msg, e) => (e === undefined ? log.warn(msg) : log.warn(msg, e)),
  note: (msg) => log.info(msg),
});
/** The engine's state when there is no engine at all (setEngine(null)). */
const NO_ENGINE: EngineView = { ok: false, fault: 'bin', code: '', version: '' };
let engine: VoiceEngine | null = whisper;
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

  /** The speech model: there or not, and its download (started and cancelled from the window). */
  model: (): VoiceModelView => voiceModels.view(),
  download: () => voiceModels.download(),
  terms: () => termsView(),
  cancelDownload: () => voiceModels.cancel(),
  onModel(fn: (v: VoiceModelView) => void) { voiceModels.onChange(fn); },
  /** The app quits: the server goes with it. */
  stop() {
    this.cancelAll();
    whisper.stop();
  },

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

  /** Whether the engine can run, and why not (Settings › Voice); `again` looks from scratch (its ↻ button). */
  async engine(again = false): Promise<EngineView> {
    const e = pickEngine();
    if (!e) return NO_ENGINE;
    return again ? e.check() : e.view();
  },

  /** Why a recording cannot start now, or null. */
  async ready(): Promise<VoiceError | null> {
    const e = pickEngine();
    return e ? e.ready() : 'engine';
  },

  async begin(): Promise<string> {
    const e = pickEngine();
    if (!e) throw new VoiceFailure('engine');
    forgetPrompt();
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
