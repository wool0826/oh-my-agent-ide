// The microphone's sound for voice input (T-0202), on the audio thread: 16 kHz Int16 blocks of about 0.1 s for the
// engine, with the loudness of each for the recording row's wave. 'flush' sends what is left and says it was the last.
import { VOICE_RATE, downsample, rms, toInt16 } from '../shared/voice';

declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor { readonly port: MessagePort; }

const BLOCK = VOICE_RATE / 10;

class VoiceTap extends AudioWorkletProcessor {
  private carry = { pos: 0, sum: 0, n: 0 };
  private buf = new Float32Array(BLOCK);
  private fill = 0;
  private stopped = false;

  constructor() {
    super();
    this.port.onmessage = (e) => {
      if (e.data !== 'flush') return;
      this.send(true);
      this.stopped = true;
    };
  }

  private send(last: boolean) {
    const part = this.buf.slice(0, this.fill);
    this.fill = 0;
    const pcm = toInt16(part);
    this.port.postMessage({ pcm: pcm.buffer, level: rms(part), last }, [pcm.buffer]);
  }

  process(inputs: Float32Array[][]): boolean {
    if (this.stopped) return false;
    const ch = inputs[0]?.[0];
    if (!ch) return true;
    const out = downsample(ch, sampleRate, VOICE_RATE, this.carry);
    for (let i = 0; i < out.length; i++) {
      this.buf[this.fill++] = out[i];
      if (this.fill === BLOCK) this.send(false);
    }
    return true;
  }
}

registerProcessor('oma-voice', VoiceTap);
