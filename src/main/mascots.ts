// Mascot packs (T-0435): the built-in placeholder shipped under dist/mascot, the user's under <settings>/mascots/<id>,
// importing a folder or a zip into it after the shared checks (shared/mascot.ts), and the oma-mascot: protocol that
// serves the files a checked manifest names, nothing else.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nativeImage, protocol } from 'electron';
import { unzipSync } from 'fflate';
import {
  BUILTIN_PACK, MASCOT_SCHEME, PACK_LIMITS, checkFrames, checkManifest, checkPackFiles, manifestFiles, parseMascotUrl, pngInfo, safePackPath,
  type ImportResult, type MascotIssue, type MascotManifest, type PackFile, type PackView,
} from '../shared/mascot';
import { dataDir } from './settings';

const here = path.dirname(fileURLToPath(import.meta.url));
/** The placeholder pack build.mjs copies next to dist/main.mjs; OMA_MASCOT_BUILTIN points elsewhere in unit tests. */
const builtinDir = () => process.env.OMA_MASCOT_BUILTIN ?? path.join(here, 'mascot', BUILTIN_PACK);
export const packsDir = () => path.join(dataDir(), 'mascots');

/** RGBA (or BGRA: only alpha is read) pixels of a PNG; null when it cannot be decoded here. */
export type Decode = (buf: Buffer) => { w: number; h: number; px: Uint8Array } | null;
const decodePng: Decode = (buf) => {
  const img = nativeImage.createFromBuffer(buf);
  if (img.isEmpty()) return null;
  const { width, height } = img.getSize();
  return { w: width, h: height, px: new Uint8Array(img.toBitmap()) };
};

const MIME: Record<string, string> = { png: 'image/png', webp: 'image/webp', gif: 'image/gif', apng: 'image/apng', json: 'application/json' };

/** The files under `dir` (relative, forward slashes) with their sizes; stops early past the limits. */
function walk(dir: string): { name: string; bytes: number }[] {
  const out: { name: string; bytes: number }[] = [];
  let total = 0;
  const go = (rel: string, depth: number) => {
    if (depth > 3) return;
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      if (out.length > PACK_LIMITS.files || total > PACK_LIMITS.bytes) return;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) go(r, depth + 1);
      else if (e.isFile()) { const bytes = fs.statSync(path.join(dir, r)).size; total += bytes; out.push({ name: r, bytes }); }
    }
  };
  go('', 0);
  return out;
}

/** Reads and checks the pack in `dir`: the manifest, its files, then the frames of every sheet row and PNG strip. */
export function checkPackDir(dir: string, decode: Decode = decodePng): { manifest: MascotManifest | null; issues: MascotIssue[] } {
  let raw: unknown;
  try { raw = JSON.parse(fs.readFileSync(path.join(dir, 'mascot.json'), 'utf8')); } catch (e) {
    return { manifest: null, issues: [{ code: (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'json', file: 'mascot.json' }] };
  }
  const r = checkManifest(raw);
  if (!r.manifest) return r;
  const m = r.manifest;
  const listed = walk(dir);
  const total = listed.reduce((n, f) => n + f.bytes, 0);
  const files: PackFile[] = listed.map((f) => ({
    ...f,
    png: /\.png$/i.test(f.name) && total <= PACK_LIMITS.bytes ? pngInfo(fs.readFileSync(path.join(dir, f.name))) : undefined,
  }));
  const issues = [...r.issues, ...checkPackFiles(m, files)];
  if (issues.some((i) => !i.warn)) return { manifest: null, issues };
  const pixels = new Map<string, ReturnType<Decode>>();
  const px = (file: string) => {
    if (!pixels.has(file)) pixels.set(file, decode(fs.readFileSync(path.join(dir, file))));
    return pixels.get(file)!;
  };
  for (const [state, a] of Object.entries(m.states)) {
    if (a.row !== undefined && m.sheet) {
      const p = px(m.sheet);
      if (p) issues.push(...checkFrames(p.px, p.w, a.row * m.frame.h, m, a.frames ?? 1, m.sheet, state));
    } else if (a.file && /\.png$/i.test(a.file)) {
      const p = px(a.file);
      if (p) issues.push(...checkFrames(p.px, p.w, 0, m, a.frames ?? 1, a.file, state));
    }
  }
  return { manifest: issues.some((i) => !i.warn) ? null : m, issues };
}

/* ---------- The list ---------- */

let cache: PackView[] | null = null;

function view(id: string, dir: string, builtin: boolean): PackView {
  const r = checkPackDir(dir);
  let rev = 0;
  try { rev = Math.round(fs.statSync(path.join(dir, 'mascot.json')).mtimeMs); } catch { /* no manifest: the issue says so */ }
  return { id, name: r.manifest?.name ?? id, builtin, rev, manifest: r.manifest, issues: r.issues };
}

/** The built-in pack first, then the user's by name; checked once and kept until an import or a removal. */
export function listPacks(): PackView[] {
  if (cache) return cache;
  const mine: PackView[] = [];
  try {
    for (const e of fs.readdirSync(packsDir(), { withFileTypes: true })) {
      if (e.isDirectory() && !e.name.startsWith('.') && e.name !== BUILTIN_PACK) mine.push(view(e.name, path.join(packsDir(), e.name), false));
    }
  } catch { /* no folder yet */ }
  mine.sort((a, b) => a.name.localeCompare(b.name));
  cache = [view(BUILTIN_PACK, builtinDir(), true), ...mine];
  return cache;
}

const packDir = (id: string) => (id === BUILTIN_PACK ? builtinDir() : path.join(packsDir(), id));

/* ---------- Import and removal ---------- */

/** Unpacks a zip into `to`, refusing paths that leave it and stopping past the size and count limits before inflating. */
function unzipTo(zip: string, to: string): MascotIssue[] {
  if (fs.statSync(zip).size > PACK_LIMITS.bytes) return [{ code: 'tooBig', vars: { mb: Math.round(fs.statSync(zip).size / 1048576), max: PACK_LIMITS.bytes / 1048576 } }];
  let total = 0, count = 0;
  const bad: MascotIssue[] = [];
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(fs.readFileSync(zip)), {
      filter: (f) => {
        if (f.name.endsWith('/')) return false;
        if (!safePackPath(f.name)) { bad.push({ code: 'zip', file: f.name }); return false; }
        total += f.originalSize; count++;
        return total <= PACK_LIMITS.bytes && count <= PACK_LIMITS.files;
      },
    });
  } catch { return [{ code: 'zip', file: path.basename(zip) }]; }
  if (bad.length) return bad;
  if (total > PACK_LIMITS.bytes) return [{ code: 'tooBig', vars: { mb: Math.round(total / 1048576), max: PACK_LIMITS.bytes / 1048576 } }];
  if (count > PACK_LIMITS.files) return [{ code: 'tooMany', vars: { n: count, max: PACK_LIMITS.files } }];
  // A zip of the folder itself: its one top folder is the pack.
  const names = Object.keys(files);
  const top = names[0]?.split('/')[0];
  const strip = !names.includes('mascot.json') && top && names.every((n) => n.startsWith(`${top}/`)) ? `${top}/` : '';
  for (const [n, data] of Object.entries(files)) {
    const rel = n.slice(strip.length);
    fs.mkdirSync(path.dirname(path.join(to, rel)), { recursive: true });
    fs.writeFileSync(path.join(to, rel), data);
  }
  return [];
}

/**
 * Imports the pack at `src` (a folder, its mascot.json, or a zip): unpacked or copied to a scratch folder, checked, then
 * moved to <settings>/mascots/<id>. An id already there is not replaced unless `replace`.
 */
export function importPack(src: string, replace = false, decode: Decode = decodePng): ImportResult {
  const root = packsDir();
  fs.mkdirSync(root, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(root, '.import-'));
  try {
    const st = fs.statSync(src);
    const from = st.isFile() && path.basename(src).toLowerCase() === 'mascot.json' ? path.dirname(src) : src;
    if (st.isFile() && /\.zip$/i.test(src)) {
      const issues = unzipTo(src, tmp);
      if (issues.length) return { ok: false, issues };
    } else if (fs.statSync(from).isDirectory()) {
      const list = walk(from);
      const total = list.reduce((n, f) => n + f.bytes, 0);
      if (total > PACK_LIMITS.bytes) return { ok: false, issues: [{ code: 'tooBig', vars: { mb: Math.round(total / 1048576), max: PACK_LIMITS.bytes / 1048576 } }] };
      if (list.length > PACK_LIMITS.files) return { ok: false, issues: [{ code: 'tooMany', vars: { n: list.length, max: PACK_LIMITS.files } }] };
      for (const f of list) {
        fs.mkdirSync(path.dirname(path.join(tmp, f.name)), { recursive: true });
        fs.copyFileSync(path.join(from, f.name), path.join(tmp, f.name));
      }
    } else return { ok: false, issues: [{ code: 'missing', file: 'mascot.json' }] };
    const r = checkPackDir(tmp, decode);
    if (!r.manifest) return { ok: false, issues: r.issues };
    const id = r.manifest.id;
    if (id === BUILTIN_PACK) return { ok: false, issues: [{ code: 'reserved', file: 'mascot.json', vars: { id } }] };
    const to = path.join(root, id);
    const there = fs.existsSync(to);
    if (there && !replace) return { ok: false, exists: id };
    const count = listPacks().filter((p) => !p.builtin).length;
    if (!there && count >= PACK_LIMITS.packs) return { ok: false, issues: [{ code: 'packs', vars: { max: PACK_LIMITS.packs } }] };
    if (there) fs.rmSync(to, { recursive: true, force: true });
    fs.renameSync(tmp, to);
    cache = null;
    return { ok: true, id };
  } catch {
    return { ok: false, issues: [{ code: 'missing', file: path.basename(src) }] };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Removes a pack the user imported; the built-in one stays. */
export function removePack(id: string): boolean {
  if (id === BUILTIN_PACK || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) return false;
  fs.rmSync(path.join(packsDir(), id), { recursive: true, force: true });
  cache = null;
  return true;
}

/** The file on disk behind a mascot URL: only a file the pack's checked manifest names. */
export function packFile(url: string): string | null {
  const u = parseMascotUrl(url);
  if (!u) return null;
  const p = listPacks().find((x) => x.id === u.id);
  if (!p?.manifest || !manifestFiles(p.manifest).includes(u.file)) return null;
  return path.join(packDir(p.id), ...u.file.split('/'));
}

export function serveMascots() {
  protocol.handle(MASCOT_SCHEME, async (req) => {
    const file = packFile(req.url);
    if (!file) return new Response(null, { status: 404 });
    try {
      const ext = path.extname(file).slice(1).toLowerCase();
      return new Response(new Uint8Array(await fs.promises.readFile(file)), { headers: { 'content-type': MIME[ext] ?? 'application/octet-stream', 'cache-control': 'no-store' } });
    } catch { return new Response(null, { status: 404 }); }
  });
}
