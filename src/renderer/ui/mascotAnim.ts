// Animated WebP, APNG and GIF states, and Lottie states (T-0435, plan T-0432 §1.2): Chromium's ImageDecoder reads an
// image's frames, Lottie's light canvas player draws a Lottie file's, and they are drawn side by side into one strip,
// so the same player plays them (steps over a strip, a held last frame, a one-shot, nothing at Still) and a Lottie
// animation costs nothing once cut. The rules (which frames, what rate, what stops an import) are in shared/mascot.ts.
import { animPrecheck, animatedFiles, checkLottie, stripFrames, stripTiming, mascotUrl, type MascotIssue, type MascotManifest } from '../../shared/mascot';

/** A decoded strip: an object URL of a PNG `frames` × the pack's frame, played at `fps`. */
export interface Strip { url: string; frames: number; fps: number }
/** `retry`: the light player did not load, so the file is tried again next time instead of being taken as broken. */
type Result = Strip | { issue: 'decode' | 'long' | 'imgSize'; vars?: Record<string, string | number>; retry?: true };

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

/** The parts of lottie-web's light player used here. */
interface Lottie {
  loadAnimation(o: { renderer: 'canvas'; loop: boolean; autoplay: boolean; animationData: unknown; rendererSettings: { context: CanvasRenderingContext2D; clearCanvas: boolean; preserveAspectRatio: string } }): {
    isLoaded: boolean; goToAndStop(frame: number, isFrame: boolean): void; addEventListener(name: 'DOMLoaded', f: () => void): void; destroy(): void;
  };
}

let lottieLib: Promise<Lottie> | null = null;

/** The light player (dist/renderer/lottie.js, copied by build.mjs), loaded the first time a pack needs it. */
function loadLottie(): Promise<Lottie> {
  lottieLib ??= new Promise<Lottie>((ok, no) => {
    const s = document.createElement('script');
    s.src = 'lottie.js';
    s.onload = () => { const l = (window as unknown as { lottie?: Lottie }).lottie; if (l) ok(l); else no(new Error('lottie')); };
    s.onerror = () => { s.remove(); no(new Error('lottie')); };
    document.head.append(s);
  }).catch((e: unknown) => { lottieLib = null; throw e; });
  return lottieLib;
}

/** A Lottie file's kept frames, each drawn at the pack's frame size, side by side. */
async function cutLottie(src: string, w: number, h: number): Promise<Result> {
  const res = await fetch(src);
  if (!res.ok) return { issue: 'decode' };
  const data: unknown = await res.json();
  const c = checkLottie(data, '');
  if (c.issues.length) return { issue: c.issues[0].code === 'long' ? 'long' : 'decode' };
  let lottie: Lottie;
  try { lottie = await loadLottie(); } catch { return { issue: 'decode', retry: true }; }
  const one = document.createElement('canvas');
  one.width = w;
  one.height = h;
  const ctx = one.getContext('2d');
  const keep = stripFrames(c.frames);
  const strip = new OffscreenCanvas(keep.length * w, h);
  const out = strip.getContext('2d');
  if (!ctx || !out) return { issue: 'decode' };
  const anim = lottie.loadAnimation({ renderer: 'canvas', loop: false, autoplay: false, animationData: data, rendererSettings: { context: ctx, clearCanvas: true, preserveAspectRatio: 'xMidYMid meet' } });
  try {
    // Embedded images load on their own; until they have, the player draws nothing.
    const ready = anim.isLoaded || await new Promise<boolean>((ok) => { anim.addEventListener('DOMLoaded', () => ok(true)); setTimeout(() => ok(anim.isLoaded), 5000); });
    if (!ready) return { issue: 'decode' };
    keep.forEach((f, k) => { anim.goToAndStop(f, true); out.drawImage(one, k * w, 0); });
  } finally {
    anim.destroy();
  }
  const time = stripTiming(Array<number>(keep.length).fill((c.frames * 1000) / c.fr / keep.length), keep.length);
  if (time.issue) return { issue: time.issue };
  return { url: URL.createObjectURL(await strip.convertToBlob({ type: 'image/png' })), frames: keep.length, fps: time.fps };
}

async function decode(src: string, w: number, h: number): Promise<Result> {
  if (/\.json(?:\?|$)/i.test(new URL(src).pathname)) { try { return await cutLottie(src, w, h); } catch { return { issue: 'decode' }; } }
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
      if ('retry' in x) { asked.delete(src); waiting.delete(src); return; }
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
