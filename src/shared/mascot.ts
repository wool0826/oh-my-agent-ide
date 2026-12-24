// The mascot (T-0435, plan T-0432): the pack format and its checks, the fallback when a pack lacks a state, and the
// mood the app state puts it in. The window only plays what these rules pick; the art comes from outside, drawn to
// docs/mascot/ART-SPEC.md.

import { currentTask } from './currentTask';
import type { AppState, Task } from './types';
import { canStop } from './canStop';
import { lastFailed } from './workerState';

/** What the app does with a state; a pack may leave out any state but idle (T-0561). */
export interface StateInfo {
  /** Played once, then the mood again. */
  once?: true;
  /** The pack's other states to play when it lacks this one, in order; past them, idle. */
  alt?: readonly string[];
  /** Played once first when the pack has it (a cheer starts with a jump). */
  lead?: string;
  /** Shown as a faded idle when the pack has neither it nor an alt. */
  dim?: true;
  /** All its frames may be off the ground: no baseline warning. */
  air?: true;
  /** It may take `arc`, a lift drawn in code over some of its frames. */
  arc?: true;
}

/**
 * Every state the app plays, one row each. dangle (held), fall (let go) and land were code transforms of idle only
 * (T-0534); the window still swings, drops and squashes, and a pack's sprite for the state plays inside that motion.
 */
const INFO = {
  idle: {},
  walk: {},
  work: {},
  alert: {},
  cheer: { once: true, alt: ['poke'], lead: 'jump' },
  worried: {},
  sleep: { dim: true },
  poke: { once: true, alt: ['cheer'] },
  yawn: { once: true },
  dangle: {},
  fall: { alt: ['dangle'], air: true },
  land: { once: true },
  jump: { once: true, arc: true },
} satisfies Record<string, StateInfo>;
export type MascotState = keyof typeof INFO;
export const STATE_INFO: Readonly<Record<MascotState, StateInfo>> = INFO;
export const MASCOT_STATES = Object.keys(INFO) as MascotState[];
const isState = (s: unknown): s is MascotState => typeof s === 'string' && Object.hasOwn(INFO, s);
/** States played once, then the mood again. */
export const ONCE_STATES: readonly MascotState[] = MASCOT_STATES.filter((s) => STATE_INFO[s].once);
export const SOUND_STATES = ['alert', 'cheer', 'worried', 'poke'] as const;
export type SoundState = (typeof SOUND_STATES)[number];

/** The pack every install has; it cannot be removed. */
export const BUILTIN_PACK = 'placeholder';
export const PACK_LIMITS = { bytes: 20 * 1024 * 1024, files: 200, packs: 20 } as const;
/**
 * Settings' sizes: the frame's box on screen, in px. A third, two thirds and all of a 128 px frame, so a pixel-art cell of
 * 3 frame px is a whole 1, 2 or 3 CSS px on screen (T-0554).
 */
export const MASCOT_SIZES = { s: 128 / 3, m: 256 / 3, l: 128 } as const;
export type MascotSize = keyof typeof MASCOT_SIZES;
export type MascotMotion = 'full' | 'calm' | 'still';

export interface MascotAnim {
  /** A row of `sheet`, a strip or animated image, or a Lottie file: exactly one. */
  row?: number;
  file?: string;
  lottie?: string;
  /** Frames in the row or strip; for a strip read from its width when not given. */
  frames?: number;
  fps: number;
  loop: boolean;
  /** The state after a one-shot ends. */
  then: MascotState;
  /** walk only: ground speed in 1x frame px per second. */
  speed?: number;
  /** A state with `arc` in STATE_INFO (jump): lifted `height` 1x frame px at most, along a parabola from frame `from` to frame `to` (0-based, `to` not included). */
  arc?: MascotArc;
}
export interface MascotArc { from: number; to: number; height: number }

export interface MascotManifest {
  schema: 1;
  id: string;
  name: string;
  author: string;
  license: string;
  source: string;
  frame: { w: number; h: number };
  anchor: { x: number; y: number };
  facing: 'right' | 'left';
  pixelArt: boolean;
  sheet: string | null;
  sheet2x: string | null;
  states: Partial<Record<MascotState, MascotAnim>>;
  sounds: Partial<Record<SoundState, string>>;
}

/** What a pack check found; `warn` ones do not stop an import. The window words each code (settings i18n `mascot.e.*`). */
export type IssueCode =
  | 'json' | 'field' | 'value' | 'path' | 'missing' | 'sheetSize' | 'sheet2x' | 'stripSize' | 'noAlpha' | 'notPng'
  | 'tooBig' | 'tooMany' | 'imgSize' | 'license' | 'packs' | 'reserved' | 'io' | 'blank' | 'unused' | 'edge' | 'baseline' | 'decode' | 'long' | 'lottieExpr' | 'lottieAsset' | 'zip';
export interface MascotIssue { code: IssueCode; file?: string; vars?: Record<string, string | number>; warn?: boolean }

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** Pack files reach the window as oma-mascot://<id>/<file>?v=<rev>; main serves only files a checked manifest names. */
export const MASCOT_SCHEME = 'oma-mascot';
export const mascotUrl = (id: string, file: string, rev: number) => `${MASCOT_SCHEME}://${id}/${file.split('/').map(encodeURIComponent).join('/')}?v=${rev}`;
/** The pack id and file of a mascot URL, or null when it is not one or the file would leave the pack. */
export function parseMascotUrl(url: string): { id: string; file: string } | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== `${MASCOT_SCHEME}:` || !ID.test(u.hostname)) return null;
  let file: string;
  try { file = u.pathname.replace(/^\//, '').split('/').map(decodeURIComponent).join('/'); } catch { return null; }
  return safePackPath(file) ? { id: u.hostname, file } : null;
}
/** Every file a manifest names: the only ones served. */
export function manifestFiles(m: MascotManifest): string[] {
  const out = [m.sheet, m.sheet2x, ...Object.values(m.states).flatMap((a) => [a.file, a.lottie])];
  return [...new Set(out.filter((x): x is string => !!x))];
}

/** What Settings lists of a pack: its manifest when it can play, else why not. `rev` changes when it is replaced. */
export interface PackView { id: string; name: string; builtin: boolean; rev: number; manifest: MascotManifest | null; issues: MascotIssue[] }
/** An import's outcome: the pack's id, an id already taken (ask before replacing), or why it was refused. */
export type ImportResult = { ok: true; id: string } | { ok: false; exists: string } | { ok: false; issues: MascotIssue[] };
const IMG = /\.(png|webp|gif|apng)$/i;

/** A file name inside a pack: relative, forward slashes, no `..`, no drive or scheme. */
export function safePackPath(p: unknown): p is string {
  if (typeof p !== 'string' || !p || p.length > 120) return false;
  if (p.startsWith('/') || p.includes('\\') || p.includes(':') || p.includes('\0')) return false;
  return p.split('/').every((x) => x && x !== '.' && x !== '..');
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number, int = false) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi && (!int || Number.isInteger(v));

/** Reads mascot.json (parsed) into a manifest with every default filled in, or the reasons it cannot be used. */
export function checkManifest(raw: unknown): { manifest: MascotManifest | null; issues: MascotIssue[] } {
  const issues: MascotIssue[] = [];
  const F = 'mascot.json';
  const bad = (field: string) => issues.push({ code: 'value', file: F, vars: { field } });
  if (!isObj(raw)) return { manifest: null, issues: [{ code: 'json', file: F }] };
  for (const k of ['schema', 'id', 'name', 'license', 'frame', 'anchor', 'states']) if (!(k in raw)) issues.push({ code: 'field', file: F, vars: { field: k } });
  const known = ['$schema', 'schema', 'id', 'name', 'author', 'license', 'source', 'frame', 'anchor', 'facing', 'pixelArt', 'sheet', 'sheet2x', 'states', 'sounds'];
  for (const k of Object.keys(raw)) if (!known.includes(k)) issues.push({ code: 'value', file: F, vars: { field: k }, warn: true });
  if ('schema' in raw && raw.schema !== 1) bad('schema');
  if ('id' in raw && (typeof raw.id !== 'string' || !ID.test(raw.id))) bad('id');
  const str = (k: string, max: number, need: boolean) => {
    const v = raw[k];
    if (v === undefined) return '';
    if (typeof v !== 'string' || v.length > max || (need && !v.trim())) { bad(k); return ''; }
    return v.trim();
  };
  const name = str('name', 40, true), author = str('author', 80, false), license = str('license', 80, true), source = str('source', 300, false);
  if ('license' in raw && !license && !issues.some((i) => i.vars?.field === 'license')) bad('license');
  const fr = isObj(raw.frame) && num(raw.frame.w, 16, 512, true) && num(raw.frame.h, 16, 512, true) ? { w: raw.frame.w as number, h: raw.frame.h as number } : null;
  if ('frame' in raw && !fr) bad('frame');
  const an = isObj(raw.anchor) && fr && num(raw.anchor.x, 0, fr.w) && num(raw.anchor.y, 0, fr.h) ? { x: raw.anchor.x as number, y: raw.anchor.y as number } : null;
  if ('anchor' in raw && !an) bad('anchor');
  const facing = raw.facing === undefined ? 'right' : raw.facing;
  if (facing !== 'right' && facing !== 'left') bad('facing');
  if (raw.pixelArt !== undefined && typeof raw.pixelArt !== 'boolean') bad('pixelArt');
  const img = (k: 'sheet' | 'sheet2x') => {
    const v = raw[k];
    if (v === undefined) return null;
    if (!safePackPath(v) || !/\.png$/i.test(v)) { issues.push({ code: 'path', file: F, vars: { field: k } }); return null; }
    return v;
  };
  const sheet = img('sheet'), sheet2x = img('sheet2x');
  if (sheet2x && !sheet) bad('sheet2x');

  const states: Partial<Record<MascotState, MascotAnim>> = {};
  if ('states' in raw) {
    if (!isObj(raw.states)) bad('states');
    else {
      if (!('idle' in raw.states)) issues.push({ code: 'field', file: F, vars: { field: 'states.idle' } });
      for (const [k, v] of Object.entries(raw.states)) {
        const field = `states.${k}`;
        // A state of a newer app: skipped with a warning, so the pack still loads here.
        if (!isState(k)) { issues.push({ code: 'value', file: F, vars: { field }, warn: true }); continue; }
        const a = checkAnim(k, v, field, !!sheet, issues);
        if (a) states[k] = a;
      }
    }
  }
  const sounds: Partial<Record<SoundState, string>> = {};
  if (raw.sounds !== undefined) {
    if (!isObj(raw.sounds)) bad('sounds');
    else for (const [k, v] of Object.entries(raw.sounds)) {
      if (!(SOUND_STATES as readonly string[]).includes(k)) bad(`sounds.${k}`);
      else if (!safePackPath(v) || !/\.(ogg|mp3|wav)$/i.test(v)) issues.push({ code: 'path', file: F, vars: { field: `sounds.${k}` } });
      else sounds[k as SoundState] = v;
    }
  }
  if (issues.some((i) => !i.warn) || !fr || !an) return { manifest: null, issues };
  return {
    manifest: {
      schema: 1, id: raw.id as string, name, author, license, source, frame: fr, anchor: an, facing: facing as 'right' | 'left',
      pixelArt: raw.pixelArt === true, sheet, sheet2x, states, sounds,
    },
    issues,
  };
}

function checkAnim(id: MascotState, v: unknown, field: string, hasSheet: boolean, issues: MascotIssue[]): MascotAnim | null {
  const F = 'mascot.json';
  const bad = (f: string) => { issues.push({ code: 'value', file: F, vars: { field: `${field}.${f}` } }); return null; };
  if (!isObj(v)) return bad('');
  for (const k of Object.keys(v)) if (!['row', 'file', 'lottie', 'frames', 'fps', 'loop', 'then', 'speed', 'arc'].includes(k)) return bad(k);
  const kinds = ['row', 'file', 'lottie'].filter((k) => v[k] !== undefined);
  if (kinds.length !== 1) return bad(kinds.length ? kinds.join('+') : 'row');
  const once = ONCE_STATES.includes(id);
  const a: MascotAnim = { fps: 8, loop: !once, then: 'idle' };
  if (v.row !== undefined) {
    if (!num(v.row, 0, 63, true)) return bad('row');
    if (!hasSheet) return bad('row');
    if (v.frames === undefined) { issues.push({ code: 'field', file: F, vars: { field: `${field}.frames` } }); return null; }
    a.row = v.row as number;
  }
  if (v.file !== undefined) {
    if (!safePackPath(v.file) || !IMG.test(v.file)) { issues.push({ code: 'path', file: F, vars: { field: `${field}.file` } }); return null; }
    a.file = v.file;
  }
  if (v.lottie !== undefined) {
    if (!safePackPath(v.lottie) || !/\.json$/i.test(v.lottie)) { issues.push({ code: 'path', file: F, vars: { field: `${field}.lottie` } }); return null; }
    a.lottie = v.lottie;
  }
  if (v.frames !== undefined) { if (!num(v.frames, 1, 32, true)) return bad('frames'); a.frames = v.frames as number; }
  if (v.fps !== undefined) { if (!num(v.fps, 1, 30)) return bad('fps'); a.fps = v.fps as number; }
  if (v.loop !== undefined) { if (typeof v.loop !== 'boolean') return bad('loop'); a.loop = v.loop; }
  if (v.then !== undefined) {
    if (!isState(v.then) || ONCE_STATES.includes(v.then)) return bad('then');
    a.then = v.then;
  }
  if (v.speed !== undefined) { if (id !== 'walk' || !num(v.speed, 4, 120)) return bad('speed'); a.speed = v.speed as number; }
  if (v.arc !== undefined) {
    const r = v.arc;
    if (!STATE_INFO[id].arc || !isObj(r) || Object.keys(r).some((k) => !['from', 'to', 'height'].includes(k))) return bad('arc');
    if (!num(r.from, 0, 31, true) || !num(r.to, 1, 32, true) || (r.from as number) >= (r.to as number) || !num(r.height, 0, 128)) return bad('arc');
    if (a.frames !== undefined && (r.to as number) > a.frames) return bad('arc');
    a.arc = { from: r.from as number, to: r.to as number, height: r.height as number };
  }
  if (id === 'walk' && a.speed === undefined) a.speed = 28;
  return a;
}

/** The PNG's size and whether it carries alpha (colour type 4 or 6, or a tRNS chunk), from its bytes; null when it is not a PNG. */
export function pngInfo(b: Uint8Array): { w: number; h: number; alpha: boolean } | null {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (b.length < 33 || sig.some((x, i) => b[i] !== x)) return null;
  const u32 = (o: number) => ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;
  const tag = (o: number) => String.fromCharCode(b[o]!, b[o + 1]!, b[o + 2]!, b[o + 3]!);
  if (tag(12) !== 'IHDR') return null;
  const w = u32(16), h = u32(20), ct = b[25]!;
  let alpha = ct === 4 || ct === 6;
  for (let o = 8; !alpha && o + 8 <= b.length;) {
    const len = u32(o), t = tag(o + 4);
    if (t === 'tRNS') alpha = true;
    if (t === 'IDAT' || t === 'IEND') break;
    o += 12 + len;
  }
  return { w, h, alpha };
}

/** A file of a pack as main sees it: its size, and for a PNG its header. */
export interface PackFile { name: string; bytes: number; png?: { w: number; h: number; alpha: boolean } | null }

/**
 * The manifest against the pack's files: every file it names is there, the sheet and strips have the frame grid, the
 * images have alpha, a licence file is there and the pack stays inside the size limits. Fills in a strip's frame count.
 */
export function checkPackFiles(m: MascotManifest, files: PackFile[]): MascotIssue[] {
  const issues: MascotIssue[] = [];
  const by = new Map(files.map((f) => [f.name.toLowerCase(), f]));
  const total = files.reduce((n, f) => n + f.bytes, 0);
  if (total > PACK_LIMITS.bytes) issues.push({ code: 'tooBig', vars: { mb: Math.round(total / 1048576), max: PACK_LIMITS.bytes / 1048576 } });
  if (files.length > PACK_LIMITS.files) issues.push({ code: 'tooMany', vars: { n: files.length, max: PACK_LIMITS.files } });
  for (const f of files) if (f.png && (f.png.w > 4096 || f.png.h > 4096)) issues.push({ code: 'imgSize', file: f.name, vars: { got: `${f.png.w}×${f.png.h}`, max: 4096 } });
  if (!by.has('license.txt') && !by.has('license') && !by.has('license.md')) issues.push({ code: 'license', file: 'LICENSE.txt' });
  const need = (name: string) => {
    const f = by.get(name.toLowerCase());
    if (!f) issues.push({ code: 'missing', file: name });
    return f ?? null;
  };
  const { w, h } = m.frame;
  const anims = Object.values(m.states);
  if (m.sheet) {
    const f = need(m.sheet);
    const rows = Math.max(0, ...anims.filter((a) => a.row !== undefined).map((a) => a.row! + 1));
    const cols = Math.max(1, ...anims.filter((a) => a.row !== undefined).map((a) => a.frames ?? 1));
    if (f) {
      if (!f.png) issues.push({ code: 'notPng', file: m.sheet });
      else {
        const W = Math.max(cols * w, f.png.w - (f.png.w % w)), H = Math.max(rows * h, f.png.h - (f.png.h % h));
        if (f.png.w % w || f.png.h % h || f.png.w < cols * w || f.png.h < rows * h) issues.push({ code: 'sheetSize', file: m.sheet, vars: { got: `${f.png.w}×${f.png.h}`, want: `${W}×${H}`, rows: H / h, size: h } });
        if (!f.png.alpha) issues.push({ code: 'noAlpha', file: m.sheet });
      }
    }
    if (m.sheet2x) {
      const g = need(m.sheet2x);
      if (g && f?.png && (!g.png || g.png.w !== f.png.w * 2 || g.png.h !== f.png.h * 2)) issues.push({ code: 'sheet2x', file: m.sheet2x, vars: { got: g.png ? `${g.png.w}×${g.png.h}` : '?', want: `${f.png.w * 2}×${f.png.h * 2}` } });
      else if (g?.png && !g.png.alpha) issues.push({ code: 'noAlpha', file: m.sheet2x });
    }
  }
  for (const a of anims) {
    if (a.file) {
      const f = need(a.file);
      if (f && /\.png$/i.test(a.file)) {
        if (!f.png) issues.push({ code: 'notPng', file: a.file });
        else {
          const n = a.frames ?? f.png.w / w;
          if (f.png.h !== h || f.png.w % w || n * w > f.png.w || n < 1 || n > 32) issues.push({ code: 'stripSize', file: a.file, vars: { got: `${f.png.w}×${f.png.h}`, want: `${(a.frames ?? Math.max(1, Math.round(f.png.w / w))) * w}×${h}` } });
          else {
            a.frames = n;
            // A strip's frame count is known only now: its arc must end within it.
            const st = Object.entries(m.states).find(([, x]) => x === a)?.[0];
            if (a.arc && a.arc.to > n) issues.push({ code: 'value', file: 'mascot.json', vars: { field: `states.${st}.arc` } });
          }
          if (!f.png.alpha) issues.push({ code: 'noAlpha', file: a.file });
        }
      }
    }
    if (a.lottie) need(a.lottie);
  }
  for (const s of Object.values(m.sounds)) if (s) need(s);
  return issues;
}

/**
 * The drawn frames of a sheet row or strip, from its RGBA pixels (`stride` px wide, the row starting at `y0`): a blank
 * frame stops an import; paint in a cell past `frames`, within 2 px of a cell's edge, or feet off the baseline by more
 * than 2 px is a warning.
 */
export function checkFrames(rgba: Uint8Array, stride: number, y0: number, m: Pick<MascotManifest, 'frame' | 'anchor'>, frames: number, file: string, state: string): MascotIssue[] {
  const { w, h } = m.frame;
  const cols = Math.floor(stride / w);
  const out: MascotIssue[] = [];
  const a = (x: number, y: number) => rgba[((y0 + y) * stride + x) * 4 + 3]! > 8;
  let bottom = -1;
  const edged: number[] = [];
  for (let c = 0; c < cols; c++) {
    let any = false, edge = false;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!a(c * w + x, y)) continue;
      any = true;
      if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) edge = true;
      if (c < frames && y > bottom) bottom = y;
    }
    if (c < frames && !any) out.push({ code: 'blank', file, vars: { state, n: c + 1 } });
    if (c >= frames && any) out.push({ code: 'unused', file, vars: { state, n: c + 1 }, warn: true });
    if (c < frames && edge) edged.push(c + 1);
  }
  if (edged.length) out.push({ code: 'edge', file, vars: { state, n: edged.join(', ') }, warn: true });
  if (!(isState(state) && STATE_INFO[state].air) && bottom >= 0 && Math.abs(bottom - m.anchor.y) > 2) out.push({ code: 'baseline', file, vars: { state, got: bottom, want: m.anchor.y }, warn: true });
  return out;
}

/**
 * The state to play when the pack lacks `want` (its `alt` in order, then idle), and whether to dim it (sleep shown as a
 * faded idle). idle is always there (checkManifest requires it).
 */
export function fallback(want: MascotState, has: (s: MascotState) => boolean): { state: MascotState; dim: boolean } {
  if (has(want)) return { state: want, dim: false };
  const info = STATE_INFO[want];
  for (const s of info.alt ?? []) if (isState(s) && has(s)) return { state: s, dim: false };
  return { state: 'idle', dim: !!info.dim };
}

/**
 * The one-shots to play for `want`, in order: its `lead` first when the pack has it (cheer → jump, cheer), then it or
 * its alt. None when the pack has neither (an idle in its place would look like nothing happened).
 */
export function onceRun(want: MascotState, has: (s: MascotState) => boolean): MascotState[] {
  const f = fallback(want, has);
  if (f.state === 'idle' && want !== 'idle') return [];
  const lead = f.state === want ? STATE_INFO[want].lead : undefined;
  return isState(lead) && has(lead) ? [lead, f.state] : [f.state];
}

/** How fast the dangle loop plays while held: faster as the pointer moves faster across (px/s), up to 2.5×. */
export const dangleRate = (vx: number) => 1 + Math.min(1.5, Math.abs(vx) / 400);

/**
 * The keyframes of a one-shot's code arc over its whole run (`frames` frames): the lift up in 1x frame px at each offset,
 * a parabola from the start of frame `from` to the start of frame `to`, on the ground before and after.
 */
export function arcKeys(arc: MascotArc, frames: number, steps = 8): { offset: number; lift: number }[] {
  // An animated image may decode to fewer frames than the arc names: then no lift (offsets past 1 would throw).
  if (arc.from >= frames) return [{ offset: 0, lift: 0 }, { offset: 1, lift: 0 }];
  const a = arc.from / frames, b = Math.min(arc.to, frames) / frames;
  const out = [{ offset: 0, lift: 0 }];
  if (a > 0) out.push({ offset: a, lift: 0 });
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    out.push({ offset: a + (b - a) * t, lift: 4 * arc.height * t * (1 - t) });
  }
  out.push({ offset: b, lift: 0 });
  if (b < 1) out.push({ offset: 1, lift: 0 });
  return out;
}

/* ---------- Mood ---------- */

/** The app state the mood reads. */
export type MoodSource = Pick<AppState, 'accounts' | 'workers' | 'tasks' | 'decisions' | 'away' | 'sleep'>;
export interface MoodFacts { away: boolean; limited: boolean; sleepArmed: boolean; idleMs: number; night: boolean; running: number; pending: number; failing: boolean }

const IDLE_SLEEP = 15 * 60_000, NIGHT_SLEEP = 5 * 60_000, FAIL_FRESH = 10 * 60_000;

/** 22:00–06:00 local. */
export const isNight = (d: Date) => d.getHours() >= 22 || d.getHours() < 6;

/**
 * What the mood needs from the app state. `lastInput` is the user's last key or click in the window; `seenAt` is when
 * they last looked at a failure (clicked the mascot or opened the item), so an old failure does not keep it worried.
 */
export function moodFacts(s: MoodSource, now: number, lastInput: number, seenAt: number): MoodFacts {
  const byId = new Map<string, Task>(s.tasks.map((x) => [x.id, x]));
  const find = (id: string) => byId.get(id);
  const live = s.workers.filter((w) => w.status !== 'archived');
  const running = live.filter((w) => canStop(w, currentTask(w, find))).length;
  const since = Math.max(seenAt, now - FAIL_FRESH);
  const failing = live.some((w) => {
    if (!lastFailed(w, currentTask(w, find))) return false;
    const x = currentTask(w, find);
    const at = Date.parse(x?.finishedAt ?? x?.updatedAt ?? '') || 0;
    return w.status === 'error' ? (at === 0 ? seenAt === 0 : at > seenAt) : at > since;
  });
  const on = s.accounts.filter((a) => !a.paused);
  return {
    away: !!s.away?.on && !s.away.on.endedAt,
    limited: on.length > 0 && on.every((a) => !!a.limitedUntil && Date.parse(a.limitedUntil) > now),
    sleepArmed: !!s.sleep?.armed,
    idleMs: Math.max(0, now - lastInput),
    night: isNight(new Date(now)),
    running,
    pending: s.decisions.filter((d) => d.status === 'pending').length,
    failing,
  };
}

/** The lasting mood; the first that holds wins: sleep, alert, worried, work, idle. */
export function mascotMood(f: MoodFacts): MascotState {
  const dozing = f.running === 0 && f.idleMs >= (f.night ? NIGHT_SLEEP : IDLE_SLEEP);
  if (f.away || f.limited || f.sleepArmed || dozing) return 'sleep';
  if (f.pending > 0) return 'alert';
  if (f.failing) return 'worried';
  if (f.running > 0) return 'work';
  return 'idle';
}

/**
 * One-shots from one state to the next: cheer when a task is done or its PR merged, worried when a task newly failed.
 * Several in one update are one of each.
 */
export function mascotEvents(prev: Pick<AppState, 'tasks'> | null, next: Pick<AppState, 'tasks'>): MascotState[] {
  if (!prev) return [];
  const old = new Map(prev.tasks.map((x) => [x.id, x]));
  const out = new Set<MascotState>();
  for (const x of next.tasks) {
    const o = old.get(x.id);
    if (!o) continue;
    if ((x.status === 'done' && o.status !== 'done') || (x.prState === 'MERGED' && o.prState !== 'MERGED')) out.add('cheer');
    if (x.status === 'failed' && o.status !== 'failed' && !x.stopped) out.add('worried');
  }
  return [...out];
}

/** The stored mascot settings, each one put back to its default when it is not a value it can take. */
export function cleanMascotSettings(s: Partial<Record<'mascot' | 'mascotPack' | 'mascotWander' | 'mascotSize' | 'mascotMotion', unknown>>) {
  return {
    mascot: s.mascot === true,
    mascotPack: typeof s.mascotPack === 'string' && ID.test(s.mascotPack) ? s.mascotPack : BUILTIN_PACK,
    mascotWander: s.mascotWander !== false,
    mascotSize: (['s', 'm', 'l'] as const).find((x) => x === s.mascotSize) ?? 'm',
    mascotMotion: (['full', 'calm', 'still'] as const).find((x) => x === s.mascotMotion) ?? 'full',
  };
}

/** The frame rate to play at: Calm halves loops, Still shows the first frame only (0). */
export function playFps(a: Pick<MascotAnim, 'fps'>, motion: MascotMotion): number {
  return motion === 'still' ? 0 : motion === 'calm' ? a.fps / 2 : a.fps;
}

/** Whether a one-shot plays at this motion level (only at Full) and whether the mascot walks. */
export const playsOnce = (motion: MascotMotion) => motion === 'full';

/* ---------- Animated images (WebP, APNG, GIF) ---------- */

/** A state file the window decodes into a strip of frames; a plain PNG is a strip already. */
export const isAnimatedFile = (file: string) => /\.(webp|gif|apng)$/i.test(file);

/** The longest an animated image may run, and the most frames its strip keeps (as many as a PNG strip may have). */
export const ANIM_MAX_MS = 10_000;
export const ANIM_MAX_FRAMES = 32;

/** The largest side of an animated image's frame (drawn down to the pack's frame), so one file cannot eat the memory. */
export const ANIM_MAX_SIDE = 1024;

/**
 * What stops an animated image before its frames are decoded: a frame too large, or more frames than 10 s can hold
 * (a frame counts at least 11 ms, see stripTiming).
 */
export function animPrecheck(frames: number, w: number, h: number): { code: 'imgSize' | 'long'; vars?: Record<string, string | number> } | null {
  if (w > ANIM_MAX_SIDE || h > ANIM_MAX_SIDE) return { code: 'imgSize', vars: { got: `${w}×${h}`, max: ANIM_MAX_SIDE } };
  if (frames * 11 > ANIM_MAX_MS) return { code: 'long' };
  return null;
}

/** The files of a pack the window cuts into strips (animated images and Lottie), each once. */
export const animatedFiles = (m: MascotManifest) => [...new Set(Object.values(m.states).flatMap((a) => (a?.lottie ? [a.lottie] : a?.file && isAnimatedFile(a.file) ? [a.file] : [])))];

/** Which of `n` decoded frames go into the strip: all of them, or `max` spread evenly over the run. */
export function stripFrames(n: number, max = ANIM_MAX_FRAMES): number[] {
  if (n <= max) return Array.from({ length: n }, (_, i) => i);
  return Array.from({ length: max }, (_, i) => Math.floor((i * n) / max));
}

/**
 * The strip's even frame rate from the file's frame durations (ms); a duration of 10 ms or less counts as 100 ms, as
 * browsers play it. The issue stops an import: no frames, or a run longer than 10 s.
 */
export function stripTiming(durationsMs: number[], kept: number): { fps: number; issue: 'decode' | 'long' | null } {
  if (!durationsMs.length || kept < 1) return { fps: 0, issue: 'decode' };
  const total = durationsMs.reduce((s, d) => s + (d > 10 ? d : 100), 0);
  if (total > ANIM_MAX_MS) return { fps: 0, issue: 'long' };
  return { fps: Math.min(60, Math.max(0.1, Math.round((kept / (total / 1000)) * 100) / 100)), issue: null };
}

/* ---------- Lottie ---------- */

/** The highest Lottie frame rate taken, so a 10 s file has at most 1200 frames to step over. */
export const LOTTIE_MAX_FR = 120;

/**
 * A Lottie state file's checks, on its parsed JSON: the light player runs no expressions and loads nothing from
 * outside the file, so neither may be in it; it must say its size, frame rate and range, and run 10 s or less.
 * Returns the frame count and rate the strip is cut from.
 */
export function checkLottie(raw: unknown, file: string): { frames: number; fr: number; issues: MascotIssue[] } {
  const no = (code: IssueCode) => ({ frames: 0, fr: 0, issues: [{ code, file }] });
  if (!isObj(raw)) return no('decode');
  const { w, h, fr, ip, op } = raw as Record<string, unknown>;
  if (![w, h, fr, ip, op].every((x) => typeof x === 'number' && Number.isFinite(x))) return no('decode');
  // As lottie-web counts them: whole frames from `ip`.
  const frames = Math.floor((op as number) - (ip as number));
  if ((w as number) <= 0 || (h as number) <= 0 || (fr as number) <= 0 || (fr as number) > LOTTIE_MAX_FR || frames < 1) return no('decode');
  let expr = false, deep = false;
  const seen = (v: unknown, depth: number): void => {
    if (expr || deep) return;
    if (depth > 64) { deep = true; return; }
    if (Array.isArray(v)) { for (const x of v) seen(x, depth + 1); return; }
    if (!isObj(v)) return;
    // An animated property's expression is a string under `x` (easing's `x` is an array, a split position's an object).
    if (typeof v.x === 'string') { expr = true; return; }
    for (const x of Object.values(v)) seen(x, depth + 1);
  };
  seen(raw, 0);
  if (expr) return no('lottieExpr');
  if (deep) return no('decode');
  let outside = false;
  const assets = Array.isArray(raw.assets) ? raw.assets : [];
  // An image asset is inline only as a data: URL marked embedded (`e: 1`).
  for (const a of assets) if (isObj(a) && typeof a.p === 'string' && !(a.e === 1 && a.p.startsWith('data:'))) outside = true;
  // A font loaded from a path or URL.
  const fonts = isObj(raw.fonts) && Array.isArray(raw.fonts.list) ? raw.fonts.list : [];
  for (const f of fonts) if (isObj(f) && typeof f.fPath === 'string' && f.fPath) outside = true;
  if (outside) return no('lottieAsset');
  if (frames / (fr as number) > ANIM_MAX_MS / 1000) return no('long');
  return { frames, fr: fr as number, issues: [] };
}
export const walks = (motion: MascotMotion) => motion === 'full';
