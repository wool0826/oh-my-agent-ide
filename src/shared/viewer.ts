// The document viewer (T-0267, option C of the T-0264 mock-up): a Worker's .md or .html result, opened with
// Ctrl/⌘+click beside the chat. Which files it may read, how an HTML file is fenced in, and how it is laid out.
// Pure: main reads the file, the renderer draws it.

export type ViewerKind = 'md' | 'html';

/** The kind of document the viewer shows for a path, or null for any other file (those keep opening outside). */
export function viewerKind(p: string | undefined): ViewerKind | null {
  const m = String(p ?? '').trim().match(/\.([A-Za-z]+)$/);
  const ext = m?.[1].toLowerCase();
  if (ext === 'md' || ext === 'markdown') return 'md';
  if (ext === 'html' || ext === 'htm') return 'html';
  return null;
}

/** The largest file the viewer reads; a bigger one opens outside. */
export const VIEWER_MAX_BYTES = 2 * 1024 * 1024;
/** Images an HTML file shows from its own folder: each, and all of them together. */
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const IMAGES_MAX_BYTES = 20 * 1024 * 1024;
/** Open documents at most; the oldest one gives way. */
export const VIEWER_MAX_DOCS = 12;

const norm = (p: string, win: boolean) => {
  const s = p.trim().replace(/\\/g, '/').replace(/\/+/g, '/');
  return win ? s.toLowerCase() : s;
};

/**
 * Whether `p` is one of the files the tasks reported: the viewer reads nothing else. Slashes are normalised, and on
 * Windows the case too. A path with a ".." step is never one.
 */
export function knownFile(p: string, files: readonly string[], win: boolean): boolean {
  if (!p || p.split(/[\\/]/).includes('..')) return false;
  const want = norm(p, win);
  return files.some((f) => typeof f === 'string' && norm(f, win) === want);
}

/** What the HTML frame allows: inline styles, and images and fonts already in the page. No scripts, no requests. */
export const FRAME_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'";

/** A tag's attributes up to its closing ">", where a quoted value may hold a ">". */
const TAG_BODY = String.raw`(?:[^>"']|"[^"]*"|'[^']*')*`;

/**
 * An HTML document as the sandboxed frame's srcdoc. Its own <meta http-equiv> (a CSP of its own, a refresh) and <base>
 * tags are taken out, and the frame's CSP goes first, after any doctype, so it holds before anything else is parsed.
 */
export function frameDoc(html: string): string {
  const body = String(html ?? '')
    .replace(new RegExp(String.raw`<meta\b${TAG_BODY}>`, 'gi'), (m) => (/\bhttp-equiv\b/i.test(m) ? '' : m))
    .replace(new RegExp(String.raw`<base\b${TAG_BODY}>`, 'gi'), '');
  const head = `<meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}"><meta name="referrer" content="no-referrer">`;
  const doctype = body.match(/^\s*<!doctype[^>]*>/i)?.[0] ?? '';
  return `${doctype}${head}${body.slice(doctype.length)}`;
}

const REMOTE = String.raw`\s*["']?\s*(?:https?:)?\/\/`;

/** What the frame blocks in an HTML document, for the badge: its scripts and its requests to other hosts. */
export function blockedCounts(html: string): { scripts: number; requests: number } {
  const h = String(html ?? '');
  const scripts = (h.match(/<script\b/gi) ?? []).length;
  const requests = [
    new RegExp(String.raw`\b(?:src|srcset|poster|data|background)\s*=${REMOTE}`, 'gi'),
    new RegExp(String.raw`<link\b[^>]*\bhref\s*=${REMOTE}`, 'gi'),
    new RegExp(String.raw`url\(${REMOTE}`, 'gi'),
    new RegExp(String.raw`@import${REMOTE}`, 'gi'),
  ].reduce((n, re) => n + (h.match(re) ?? []).length, 0);
  return { scripts, requests };
}

const IMG_SRC = /(<img\b[^>]*?\bsrc\s*=\s*)(["'])([^"']*)\2/gi;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)$/i;

/**
 * Whether an <img src> may be read from the HTML file's folder: a relative path to an image, below that folder.
 * Never a URL, a scheme, an absolute or network path, or a ".." step.
 */
export function localImageRef(src: string): boolean {
  const s = src.trim();
  if (!s || /^[A-Za-z][\w+.-]*:/.test(s) || /^[\\/]/.test(s)) return false;
  const clean = s.split(/[?#]/)[0];
  const parts = clean.split(/[\\/]/);
  return !parts.includes('..') && IMAGE_EXT.test(clean);
}

/** The relative image paths an HTML document shows, each once, as written. */
export function localImages(html: string): string[] {
  const out = new Set<string>();
  for (const m of String(html ?? '').matchAll(IMG_SRC)) if (localImageRef(m[3])) out.add(m[3]);
  return [...out];
}

/** The document with those image paths swapped for the data: URIs main read for them; the rest stay as they are. */
export function withImages(html: string, data: Record<string, string>): string {
  return String(html ?? '').replace(IMG_SRC, (all, pre: string, q: string, src: string) =>
    Object.prototype.hasOwnProperty.call(data, src) ? `${pre}${q}${data[src]}${q}` : all);
}

/** The image type of a file name, for its data: URI. */
export function imageMime(name: string): string {
  const ext = name.match(IMAGE_EXT)?.[1].toLowerCase() ?? '';
  return ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', ico: 'image/x-icon' } as Record<string, string>)[ext] ?? `image/${ext}`;
}

/** The chat's width beside the viewer, and the room the viewer keeps. */
export const VIEWER_CHAT = { def: 430, min: 360 };
export const VIEWER_MIN = 480;
/** The rails on both sides of the window while the viewer is open (shared/panelWidth.ts RAIL_W, INS_RAIL_W). */
const RAILS = 52 + 52;

/**
 * How the viewer sits in a window `winW` wide. Side by side, the chat keeps the width it was dragged to, within its
 * limits and the room the viewer needs; when both cannot fit, the viewer takes the chat's place (solo).
 */
export function viewerLayout(winW: number, chatW: number): { solo: boolean; chatW: number } {
  const room = winW - RAILS - VIEWER_MIN;
  const want = Number.isFinite(chatW) ? chatW : VIEWER_CHAT.def;
  if (room < VIEWER_CHAT.min) return { solo: true, chatW: VIEWER_CHAT.min };
  return { solo: false, chatW: Math.round(Math.max(VIEWER_CHAT.min, Math.min(room, want))) };
}

export interface ViewerDoc { path: string; task?: string }

/** The open documents after opening `doc`: one already open is only shown; a new one goes last, the oldest giving way. */
export function openDoc(list: readonly ViewerDoc[], doc: ViewerDoc, max = VIEWER_MAX_DOCS): ViewerDoc[] {
  if (list.some((d) => d.path === doc.path)) return [...list];
  const out = [...list, doc];
  return out.length > max ? out.slice(out.length - max) : out;
}

/** The open documents after closing `path`, and which one shows next: the one after it, else the one before. */
export function closeDoc(list: readonly ViewerDoc[], path: string, active: string): { list: ViewerDoc[]; active: string } {
  const i = list.findIndex((d) => d.path === path);
  if (i < 0) return { list: [...list], active };
  const out = list.filter((_, j) => j !== i);
  if (active !== path) return { list: out, active };
  return { list: out, active: out[Math.min(i, out.length - 1)]?.path ?? '' };
}

/** Where `q` occurs in `text`, ignoring case: start offsets, at most `max`. */
export function findRanges(text: string, q: string, max = 1000): number[] {
  const needle = q.toLowerCase();
  if (!needle) return [];
  const hay = text.toLowerCase();
  const out: number[] = [];
  for (let i = hay.indexOf(needle); i >= 0 && out.length < max; i = hay.indexOf(needle, i + needle.length)) out.push(i);
  return out;
}
