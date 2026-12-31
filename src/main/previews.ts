import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { BrowserWindow, protocol, session, type NativeImage, type Session } from 'electron';
import { log } from './log';
import { paths } from './paths';
import { smallPicture } from './smallPicture';
import { PREVIEW, cacheKey, csvRows, imageSize, previewHow, pruneList, textLines, thumbName, thumbUrl, thumbable, tooBig, tooManyPixels, type Preview } from '../shared/filePreview';
import { Lane } from '../shared/lane';
import { holdsSecret, isSecretFile } from '../shared/secretFiles';
import { isLocalPath, shotUrl } from '../shared/shots';
import { DIFF_LIMITS, isDiffPath, parseDiffText, type DiffRead } from '../shared/diffText';
import { IMAGE_CSP, PAGE_CSP, VIEW_IMAGE_MAX_BYTES, VIEW_SCHEME, imageRoot, viewCap, pageDoc, pagePath, pathIn, viewImageType, viewKind, viewText, type ViewFile } from '../shared/fileView';
import { textOf } from '../shared/multiRead';

/**
 * The previews of the Files tab (T-0300) and of the result cards (T-0689): shared/filePreview.ts says which file gets
 * what. Asked for one file at a time, for what is on screen only. A picture is made small once and kept under data/previews by the file's path, change
 * time and size; text is the file's first 4 KB, read each time. Whatever fails ends as "no preview", never an error.
 */

const dir = () => path.join(paths().data, 'previews');

/** Pictures wait apart from pages: a page takes half a second and up to PAGE_WAIT (T-0878). */
const lanes = { image: new Lane(PREVIEW.images), page: new Lane(PREVIEW.pages) };
/** The pictures on their way, by name: the same one asked for twice is made once. */
const making = new Map<string, Promise<string | null>>();

const PAGE_W = 960, PAGE_H = 600, PAGE_WAIT = 6000, PAGE_SETTLE = 350;

/**
 * A session a hidden page runs in, one page at a time: kept in memory only, and it reaches nothing but files beside
 * the page. Pages drawn at once have one each, so neither reads the other's folder nor shares anything with it.
 */
interface Closed {
  session: Session;
  /**
   * The folder the hidden page may read now (the folder of the file being drawn), as a path ending in a separator.
   * Addresses are turned back into paths to be compared: a file: address may spell a path its own way (a short
   * Windows name's `~` as `%7E`).
   */
  root: string;
}
/** The sessions no page runs in now, and how many were made: PREVIEW.pages at most, as the lane lets no more run. */
const idle: Closed[] = [];
let made = 0;

function closedSession(): Closed {
  const s = session.fromPartition(`oma-preview-${made++}`);
  const c: Closed = { session: s, root: '' };
  s.setPermissionRequestHandler((_wc, _perm, done) => done(false));
  s.setPermissionCheckHandler(() => false);
  s.on('will-download', (e) => e.preventDefault());
  s.webRequest.onBeforeRequest((d, done) => done({ cancel: !allowed(d.url, c.root) }));
  return c;
}

/** Paths are compared without case on Windows only, where the file system ignores it. */
const fold = (u: string) => (process.platform === 'win32' ? u.toLowerCase() : u);

function allowed(url: string, root: string): boolean {
  if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('about:')) return true;
  if (!root || !url.startsWith('file:')) return false;
  // A page may show what is beside it, but not a file that keeps secrets.
  try { const f = path.normalize(fileURLToPath(url)); return fold(f).startsWith(root) && !isSecretFile(f); } catch { return false; }
}

/**
 * An HTML file's first screen, drawn in a hidden page that is closed off: its own in-memory session, sandboxed, no
 * preload, no network (only files in the page's own folder), no new windows, no navigation, no downloads, muted.
 * It is destroyed as soon as the picture is taken, or after a few seconds.
 */
async function drawPage(file: string): Promise<NativeImage> {
  // A page at a drive's root would have the whole drive as its own folder: not drawn.
  if (path.dirname(file) === path.parse(file).root) throw new Error('a page at the root of a drive is not drawn');
  const c = idle.pop() ?? closedSession();
  c.root = fold(path.join(path.dirname(file), path.sep));
  const win = new BrowserWindow({
    show: false, width: PAGE_W, height: PAGE_H, skipTaskbar: true, focusable: false,
    webPreferences: { offscreen: true, session: c.session, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: false },
  });
  let last: NativeImage | null = null;
  let timer: NodeJS.Timeout | undefined;
  try {
    const wc = win.webContents;
    wc.setAudioMuted(true);
    // Requests are cancelled above; this closes the one way out they do not see.
    wc.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (e) => e.preventDefault());
    wc.on('paint', (_e, _dirty, image) => { last = image; });
    const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('the page took too long')), PAGE_WAIT); });
    await Promise.race([win.loadFile(file), late]);
    // Scripts that draw the page run after it loads; one more frame is waited for, not a fixed picture of nothing.
    await Promise.race([new Promise((ok) => setTimeout(ok, PAGE_SETTLE)), late]);
    const painted = last as NativeImage | null;
    const img = painted && !painted.isEmpty() ? painted : await Promise.race([wc.capturePage(), late]);
    if (img.isEmpty()) throw new Error('nothing was drawn');
    return img;
  } finally {
    clearTimeout(timer);
    c.root = '';
    if (!win.isDestroyed()) win.destroy();
    idle.push(c);
  }
}

/** A PNG or JPEG file made small: null when it has too many pixels, by its header's size, or cannot be read as one. */
async function smallImage(file: string, max: number): Promise<Buffer | null> {
  const buf = await fs.promises.readFile(file);
  return tooManyPixels(imageSize(buf)) ? null : smallPicture(buf, max);
}

function small(img: NativeImage, max: number): Buffer {
  const { width } = img.getSize();
  return (width > max ? img.resize({ width: max, quality: 'good' }) : img).toPNG();
}

let pruning = false;

/** Deletes the pictures used longest ago once the folder is over its limit. Not awaited by anyone. */
async function prune() {
  if (pruning) return;
  pruning = true;
  try {
    const names = (await fs.promises.readdir(dir())).filter((n) => n.endsWith('.png'));
    const files = (await Promise.all(names.map(async (name) => {
      try { const st = await fs.promises.stat(path.join(dir(), name)); return { name, size: st.size, at: st.mtimeMs }; } catch { return null; }
    }))).filter((f): f is NonNullable<typeof f> => !!f);
    for (const name of pruneList(files)) await fs.promises.rm(path.join(dir(), name), { force: true });
  } catch (e) { log.warn(`previews: prune failed: ${(e as Error).message}`); } finally { pruning = false; }
}

/** The kept picture for the file as it is now, made when it is not there yet. Null when it cannot be made. */
async function picture(file: string, how: 'image' | 'page', st: fs.Stats, width: number): Promise<string | null> {
  const name = `${crypto.createHash('sha1').update(cacheKey(file, st.mtimeMs, st.size, width)).digest('hex')}.png`;
  const kept = path.join(dir(), name);
  try {
    // Used now: it is the last to be pruned.
    const now = new Date();
    await fs.promises.utimes(kept, now, now);
    return thumbUrl(name);
  } catch { /* not kept yet */ }
  const going = making.get(name);
  if (going) return going;
  const next = lanes[how].run(async () => {
    // Let what is waiting on the main process (the window's other calls) go first.
    await new Promise((ok) => setImmediate(ok));
    try {
      const png = how === 'image' ? await smallImage(file, width) : small(await drawPage(file), width);
      if (!png) return null;
      await fs.promises.mkdir(dir(), { recursive: true });
      // Written beside and renamed, so a picture half written is never served.
      await fs.promises.writeFile(`${kept}.tmp`, png);
      await fs.promises.rename(`${kept}.tmp`, kept);
      void prune();
      return thumbUrl(name);
    } catch (e) {
      log.warn(`previews: ${path.basename(file)}: ${(e as Error).message}`);
      return null;
    }
  }).finally(() => making.delete(name));
  making.set(name, next);
  return next;
}

/** A file's bytes as text, by its byte-order mark (T-0608); with none, one that looks binary is read as UTF-8 too. */
const decoded = (b: Buffer) => textOf(b) ?? b.toString('utf8');

async function head(file: string, size: number): Promise<{ text: string; whole: boolean }> {
  const fh = await fs.promises.open(file, 'r');
  try {
    const buf = Buffer.alloc(Math.min(size, PREVIEW.textHead));
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    return { text: decoded(buf.subarray(0, bytesRead)), whole: size <= PREVIEW.textHead };
  } finally { await fh.close(); }
}

/**
 * The preview of one file. `known`: whether the path is one a Worker reported; no other file is read, so the window
 * can see through this no more than the tab already lists and opens. `width`: of the picture, the card's or the tile's.
 */
export async function filePreview(p: unknown, known: (p: string) => boolean, width: number = PREVIEW.thumb): Promise<Preview> {
  if (typeof p !== 'string' || !path.isAbsolute(p) || !isLocalPath(p) || !known(p)) return { state: 'none', size: null };
  const how = previewHow(p);
  let st: fs.Stats;
  // lstat: a link is not followed, so a reported name cannot show a file elsewhere on its tile.
  try { st = await fs.promises.lstat(p); } catch { return { state: 'none', size: null }; }
  if (!st.isFile() || how === 'none') return { state: 'none', size: st.isFile() ? st.size : null };
  const size = st.size;
  if (tooBig(p, how, size)) return { state: 'na', size };
  try {
    if (how === 'text' || how === 'table') {
      const h = await head(p, size);
      if (holdsSecret(h.text)) return { state: 'none', size };
      if (how === 'table') { const rows = csvRows(h.text, h.whole); return rows?.length ? { state: 'ok', how, rows, size } : { state: 'na', size }; }
      const lines = textLines(h.text, h.whole);
      return lines?.length ? { state: 'ok', how, lines, size } : { state: 'na', size };
    }
    // A picture main cannot make small is shown as it is (the shots' own address); its size limit is lower.
    if (how === 'image' && !thumbable(p)) return { state: 'ok', how, url: shotUrl(p), size };
    const url = await picture(p, how, st, width);
    return url ? { state: 'ok', how, url, size } : { state: 'na', size };
  } catch (e) {
    log.warn(`previews: ${path.basename(p)}: ${(e as Error).message}`);
    return { state: 'na', size };
  }
}

/**
 * A reported `.diff` or `.patch` file as its files, for a result card that opens it in place (T-0367). The same
 * checks as a preview: a path some task reported, a file and not a link; one too big is not read.
 */
export async function diffFile(p: unknown, known: (p: string) => boolean): Promise<DiffRead> {
  if (typeof p !== 'string' || !path.isAbsolute(p) || !isLocalPath(p) || !isDiffPath(p) || !known(p)) return { state: 'none' };
  try {
    const st = await fs.promises.lstat(p);
    if (!st.isFile()) return { state: 'none' };
    if (st.size > DIFF_LIMITS.bytes) return { state: 'big', size: st.size };
    // Read no further than the limit: the file may have grown since its size was read.
    const fh = await fs.promises.open(p, 'r');
    try {
      const buf = Buffer.allocUnsafe(DIFF_LIMITS.bytes + 1);
      const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
      if (bytesRead > DIFF_LIMITS.bytes) return { state: 'big', size: bytesRead };
      return { state: 'ok', files: parseDiffText(decoded(buf.subarray(0, bytesRead))), size: bytesRead };
    } finally { await fh.close(); }
  } catch {
    return { state: 'none' };
  }
}

/**
 * A reported file for the in-app viewer (T-0502). The same checks as a preview: a path some task reported, a file and
 * not a link. A Markdown or HTML file over VIEW_MAX_BYTES is not read; any other kind past VIEW_CUT_BYTES is cut (T-0507).
 */
export async function viewFile(p: unknown, known: (p: string) => boolean): Promise<ViewFile> {
  const kind = typeof p === 'string' ? viewKind(p) : null;
  if (typeof p !== 'string' || !kind || !path.isAbsolute(p) || !known(p)) return { state: 'none', size: null };
  try {
    const st = await fs.promises.lstat(p);
    if (!st.isFile()) return { state: 'none', size: null };
    const cap = viewCap(kind);
    if (st.size > cap.bytes && !cap.cuts) return { state: 'big', size: st.size };
    const fh = await fs.promises.open(p, 'r');
    try {
      // One byte past what it was, to tell a file that grew past the limit since.
      const buf = Buffer.allocUnsafe(Math.min(st.size, cap.bytes) + 1);
      const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
      const cut = bytesRead > cap.bytes;
      if (cut && !cap.cuts) return { state: 'big', size: bytesRead };
      // A cut file's first part: a character the cut split in two is dropped.
      const text = viewText(decoded(buf.subarray(0, Math.min(bytesRead, cap.bytes))));
      return { state: 'ok', kind, text: cut ? text.replace(/�+$/, '') : text, size: cut ? Math.max(st.size, bytesRead) : bytesRead, mtime: st.mtimeMs, ...(cut ? { cut } : {}) };
    } finally { await fh.close(); }
  } catch {
    return { state: 'none', size: null };
  }
}

/** Each reported HTML file's real folder, kept: a page's pictures ask for it once each. */
const pageDirs = new Map<string, string>();
async function pageDir(page: string): Promise<string | null> {
  const kept = pageDirs.get(page);
  if (kept) return kept;
  const dir = await fs.promises.realpath(path.dirname(page)).catch(() => null);
  if (pageDirs.size > 5000) pageDirs.clear();
  if (dir) pageDirs.set(page, dir);
  return dir;
}

/**
 * An image file a viewer page may show (T-0564), or null: an image by its extension (its real one too), a file and
 * not too big, whose real path (links and .. resolved) lies in the image folder (imageRoot) of some reported HTML file.
 * `pages` are the reported HTML files, `home` the user's home.
 */
export async function viewImage(p: string, pages: string[], home = os.homedir()): Promise<{ file: string; type: string; size: number } | null> {
  if (!viewImageType(p) || !path.isAbsolute(p) || !isLocalPath(p)) return null;
  try {
    const file = await fs.promises.realpath(p);
    const type = viewImageType(file);
    if (!type) return null;
    const st = await fs.promises.stat(file);
    if (!st.isFile() || st.size > VIEW_IMAGE_MAX_BYTES) return null;
    const me = await fs.promises.realpath(home).catch(() => home);
    // Only a local, absolute page grants a folder: a relative one would be read against the app's own folder.
    for (const page of pages.filter((h) => path.isAbsolute(h) && isLocalPath(h))) {
      const dir = await pageDir(page);
      const root = dir && imageRoot(dir, path.dirname(dir), me);
      if (root && pathIn(root, file)) return { file, type, size: st.size };
    }
  } catch { /* gone or unreadable */ }
  return null;
}

/**
 * The viewer frame's pages (T-0503): a reported HTML file read as viewFile reads it, under PAGE_CSP as a header and a
 * meta, never cached; and the image files they show (T-0564, viewImage), read only, under IMAGE_CSP, with no CORS
 * header, so a page's script cannot read their pixels. Anything else, a Markdown file included, is not found.
 */
export function servePages(known: (p: string) => boolean, pages: () => string[]) {
  // The reported path as it was written: the address has its slashes as one kind, and repeats as one.
  const same = (a: string) => (/^[A-Za-z]:/.test(a) ? a.replace(/[\\/]+/g, '\\') : a.replace(/\/+/g, '/'));
  const entry = (p: string) => (known(p) ? p : pages().find((h) => viewKind(h) === 'html' && same(h) === same(p)) ?? p);
  protocol.handle(VIEW_SCHEME, async (req) => {
    const p = pagePath(req.url);
    if (p && viewImageType(p)) {
      const img = await viewImage(p, pages().filter((h) => viewKind(h) === 'html'));
      if (!img) return new Response(null, { status: 404 });
      const body = Readable.toWeb(fs.createReadStream(img.file)) as unknown as ReadableStream;
      return new Response(body, { headers: { 'content-type': img.type, 'content-length': String(img.size), 'content-security-policy': IMAGE_CSP, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } });
    }
    const f = p ? await viewFile(entry(p), known) : null;
    if (!f || f.state !== 'ok' || f.kind !== 'html') return new Response(null, { status: 404 });
    return new Response(pageDoc(f.text), { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': PAGE_CSP, 'cache-control': 'no-store' } });
  });
}

/** The kept picture a thumb address names, as a file path under data/previews; null for anything else. */
export function thumbFile(url: string): string | null {
  const name = thumbName(url);
  return name ? path.join(dir(), name) : null;
}
