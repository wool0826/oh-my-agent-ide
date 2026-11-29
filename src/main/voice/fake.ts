import { VOICE_RATE, type VoiceError, type VoicePartial } from '../../shared/voice';
import { engineView, type EngineFacts, type EngineFault, type EngineView } from '../../shared/voiceEngine';
import { VoiceFailure, type VoiceEngine, type VoiceSession } from './engine';

/**
 * The engine of the e2e runs (OMA_FAKE_AGENT): it "hears" a set sentence, one more word for each 0.3 s of sound fed
 * to it, so the grey partial text grows while the fake microphone plays. `fakeVoice.set` (e2e:voice) changes the
 * sentence, makes it fail, or makes the engine not ready, gives the engine a fault ('engine': 'bin', 'dll', 'spawn',
 * 'exit', 'start'; '' for none), and sets what the correction pass answers.
 */
const DEFAULT_TEXT = '오마이 에이전트 IDE 저장소 챗.ts에서 플랜 페이스트가 줄바꿈을 잃어';
const WORD_SAMPLES = Math.round(VOICE_RATE * 0.3);

const conf: { text: string; fail: VoiceError | null; notReady: VoiceError | null; engine: EngineFault | null; downloadFail: boolean; stepMs: number; fix: string | null; fixMs: number } = {
  text: process.env.OMA_FAKE_VOICE ?? DEFAULT_TEXT, fail: null, notReady: null, engine: null, downloadFail: false, stepMs: 60, fix: null, fixMs: 300,
};

/** What main would have found for the fault the e2e flow set: the facts the real engine gathers, made up. */
function fakeFacts(fault: EngineFault | null): EngineFacts {
  const run = fault === 'spawn' ? { error: 'EACCES' } : fault === 'dll' ? { code: 0xc0000135 } : { code: 0 };
  const server = fault === 'exit' ? { code: 1, signal: null } : fault === 'start' ? { timeout: true } : null;
  return { bin: fault === 'bin' ? null : 'whisper-server', probe: run, server, version: 'whisper.cpp v1.9.6' };
}
const fakeView = (): EngineView => engineView(fakeFacts(conf.engine));

export const fakeVoice = {
  set(o: { text?: unknown; fail?: unknown; notReady?: unknown; engine?: unknown; downloadFail?: unknown; stepMs?: unknown; fix?: unknown; fixMs?: unknown }) {
    if (typeof o.text === 'string') conf.text = o.text;
    if (o.fail !== undefined) conf.fail = (o.fail as VoiceError) || null;
    if (o.notReady !== undefined) conf.notReady = (o.notReady as VoiceError) || null;
    if (o.engine !== undefined) conf.engine = (o.engine as EngineFault) || null;
    if (o.downloadFail !== undefined) conf.downloadFail = o.downloadFail === true;
    if (typeof o.stepMs === 'number' && o.stepMs >= 0) conf.stepMs = o.stepMs;
    if (o.fix !== undefined) conf.fix = typeof o.fix === 'string' ? o.fix : null;
    if (typeof o.fixMs === 'number' && o.fixMs >= 0) conf.fixMs = o.fixMs;
  },
  /** The correction pass's answer after fixMs (null: no pass, the text stays as heard); a cancel ends it. */
  fix: (text: string, signal: AbortSignal) => new Promise<string | null>((resolve) => {
    if (conf.fix === null) { resolve(null); return; }
    const t = setTimeout(() => resolve(conf.fix), conf.fixMs);
    signal.addEventListener('abort', () => { clearTimeout(t); resolve(null); }, { once: true });
    void text;
  }),
  notReady: () => conf.notReady,
  /** The fake model download (voice/model.ts) fails on its way. */
  downloadFails: () => conf.downloadFail,
  /** How long each of the fake download's ten steps takes. */
  stepMs: () => conf.stepMs,
};

export const fakeEngine: VoiceEngine = {
  ready: async () => (fakeView().ok ? conf.notReady : 'engine'),
  view: async () => fakeView(),
  check: async () => fakeView(),
  open(onPartial: (p: VoicePartial) => void): VoiceSession {
    const words = conf.text.split(/\s+/).filter(Boolean);
    let samples = 0;
    let shown = 0;
    return {
      feed(pcm) {
        samples += pcm.length;
        const n = Math.min(words.length, Math.floor(samples / WORD_SAMPLES));
        if (n === shown || n === 0) return;
        shown = n;
        // The last two words heard are still a guess.
        const cut = Math.max(0, n - 2);
        onPartial({ done: words.slice(0, cut).join(' '), pending: words.slice(cut, n).join(' ') });
      },
      async finish() {
        if (conf.fail) throw new VoiceFailure(conf.fail);
        return conf.text;
      },
      cancel() {},
    };
  },
};
