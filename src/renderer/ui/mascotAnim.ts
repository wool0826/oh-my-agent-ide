// Animated WebP, APNG and GIF states (T-0435, plan T-0432 §1.2): Chromium's ImageDecoder reads the file's frames and
// they are drawn side by side into one strip, so the same player plays them (steps over a strip, a held last frame, a
// one-shot, nothing at Still). The rules (which frames, what rate, what stops an import) are in shared/mascot.ts.
import { animPrecheck, animatedFiles, stripFrames, stripTiming, mascotUrl, type MascotIssue, type MascotManifest } from '../../shared/mascot';

/** A decoded strip: an object URL of a PNG `frames` × the pack's frame, played at `fps`. */
export interface Strip { url: string; frames: number; fps: number }
type Result = Strip | { issue: 'decode' | 'long' | 'imgSize'; vars?: Record<string, string | number> };

/** The parts of ImageDecoder used here (WebCodecs; not in every TypeScript DOM library). */
interface Frame { duration: number | null; displayWidth: number; displayHeight: number; close(): void }
interface Decoder {
  tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } | null };
  decode(o: { frameIndex: number }): Promise<{ image: Frame & CanvasImageSource }>;
  close(): void;
}
type DecoderCtor = new (init: { data: ArrayBuffer; type: string }) => Decoder;

const TYPES: Record<string, string> = { webp: 'image/webp', gif: 'image/gif', apng: 'image/apng' };

/** Strips by their file's URL (which carries the pack's revision): asked once, kept until the packs are read again. */
const asked = new Map<string, Promise<Result>>();
const got = new Map<string, Result>();
/** What to run when a strip still being decoded is ready. */
const waiting = new Map<string, Set<() => void>>();

async function decode(src: string, w: number, h: number): Promise<Result> {
  const Ctor = (globalThis as unknown as { ImageDecoder?: DecoderCtor }).ImageDecoder;
  const type = TYPES[/\.(\w+)(?:\?|$)/.exec(new URL(src).pathname)?.[1]?.toLowerCase() ?? ''];
  if (!Ctor || !type) return { issue: 'decode' };
  let dec: Decoder | null = null;
  try {
    const res = await fetch(src);
    if (!res.ok) return { issue: 'decode' };
    dec = new Ctor({ data: await res.arrayBuffer(), type });
    await dec.tracks.ready;
    const n = dec.tracks.selectedTrack?.frameCount ?? 0;
    const keep = stripFrames(n);
    const canvas = new OffscreenCanvas(Math.max(1, keep.length) * w, h);
    const ctx = canvas.getContext('2d');
    if (!ctx) return { issue: 'decode' };
    const ms: number[] = [];
    for (let i = 0, k = 0; i < n; i++) {
      const { image } = await dec.decode({ frameIndex: i });
      try {
        const pre = i === 0 ? animPrecheck(n, image.displayWidth, image.displayHeight) : null;
        if (pre) return { issue: pre.code, vars: pre.vars };
        ms.push((image.duration ?? 0) / 1000);
        if (keep[k] === i) ctx.drawImage(image, k++ * w, 0, w, h);
      } finally {
        image.close();
      }
      // Past 10 s already: no need to read the rest.
      if (stripTiming(ms, 1).issue === 'long') return { issue: 'long' };
    }
    const time = stripTiming(ms, keep.length);
    if (time.issue) return { issue: time.issue };
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    return { url: URL.createObjectURL(blob), frames: keep.length, fps: time.fps };
  } catch {
    return { issue: 'decode' };
  } finally {
    dec?.close();
  }
}

/**
 * The strip of a pack's file: asked on first use, so null until it is ready or when it failed. `then` runs once it is
 * ready, even when someone else asked for it first.
 */
export function stripOf(p: { id: string; rev: number; manifest: MascotManifest }, file: string, then?: () => void): Strip | null {
  const src = mascotUrl(p.id, file, p.rev);
  const r = got.get(src);
  if (r) return 'url' in r ? r : null;
  if (then) { const w = waiting.get(src) ?? new Set(); w.add(then); waiting.set(src, w); }
  if (!asked.has(src)) {
    const run = decode(src, p.manifest.frame.w, p.manifest.frame.h);
    asked.set(src, run);
    void run.then((x) => {
      if (asked.get(src) !== run) { if ('url' in x) URL.revokeObjectURL(x.url); return; }
      got.set(src, x);
      const w = waiting.get(src);
      waiting.delete(src);
      if ('url' in x) w?.forEach((f) => f());
    });
  }
  return null;
}

/** An import's last check: every animated file decodes, is not too large and runs 10 s or less. */
export async function checkAnimated(p: { id: string; rev: number; manifest: MascotManifest }): Promise<MascotIssue[]> {
  const out: MascotIssue[] = [];
  for (const file of animatedFiles(p.manifest)) {
    const src = mascotUrl(p.id, file, p.rev);
    stripOf(p, file);
    const r = got.get(src) ?? (await asked.get(src));
    if (r && !('url' in r)) out.push({ code: r.issue, file, vars: r.vars });
  }
  return out;
}

/** The packs were read again: strips of packs and revisions no longer in `live` go; the others stay decoded. */
export function dropStrips(live: { id: string; rev: number }[]) {
  const keeps = (src: string) => live.some((p) => src.startsWith(mascotUrl(p.id, '', p.rev).split('?')[0]) && src.endsWith(`?v=${p.rev}`));
  for (const [src, r] of got) if (!keeps(src)) { if ('url' in r) URL.revokeObjectURL(r.url); got.delete(src); }
  for (const src of [...asked.keys()]) if (!keeps(src)) { asked.delete(src); waiting.delete(src); }
}
