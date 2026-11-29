import type { VoiceError, VoicePartial } from '../../shared/voice';

/** One recording on its way to text: 16 kHz mono samples go in as they come, the text comes out at the end. */
export interface VoiceSession {
  feed(pcm: Int16Array): void;
  /** The final text ('' when nothing was said). */
  finish(): Promise<string>;
  cancel(): void;
}

/** What turns sound into text: the fake one for tests, whisper.cpp otherwise. */
export interface VoiceEngine {
  /** Why it cannot take a recording now (no model yet, no engine), or null when it can. */
  ready(): Promise<VoiceError | null>;
  open(onPartial: (p: VoicePartial) => void): VoiceSession;
}

/** A failure the window shows as its own row ('model', 'engine', …), not as a raw message. */
export class VoiceFailure extends Error {
  constructor(public code: VoiceError) { super(`voice:${code}`); }
}
