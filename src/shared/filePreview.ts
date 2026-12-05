// The Files tab's previews (T-0300): what a reported file shows on its tile, by its kind, and how the small pictures
// made for it are kept. Main makes a preview only for a tile that came on screen (main/previews.ts); the window
// draws it (renderer/ui/files.ts).
import { SHOT_SCHEME, isImagePath, isLocalPath } from './shots';

/** What a file is, for its icon. */
export type FileKind = 'img' | 'html' | 'md' | 'text' | 'code' | 'json' | 'csv' | 'pdf' | 'other';

export const KIND_ICON: Record<FileKind, string> = {
  img: 's-image', html: 's-globe', md: 's-doc', text: 's-doc', code: 's-code', json: 's-code', csv: 's-table', pdf: 's-pdf', other: 's-box',
};

const TEXT = new Set(['txt', 'log', 'text', 'out', 'err', 'diff', 'patch']);
const CODE = new Set([
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'kts', 'swift', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs',
  'php', 'sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd', 'sql', 'css', 'scss', 'less', 'vue', 'svelte', 'xml', 'yml', 'yaml', 'toml', 'ini', 'cfg', 'conf', 'env', 'gradle', 'lua', 'r', 'dart',
]);
const JSONS = new Set(['json', 'jsonl', 'ndjson', 'json5', 'jsonc']);

/** The extension of a path's file name, lower case, without its dot ("" when it has none). */
export function fileExt(p: string): string {
  const name = p.trim().split(/[\\/]/).pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function fileKind(p: string): FileKind {
  if (isImagePath(p)) return 'img';
  const ext = fileExt(p);
  if (ext === 'html' || ext === 'htm') return 'html';
  if (ext === 'md' || ext === 'markdown' || ext === 'mdx') return 'md';
  if (ext === 'csv' || ext === 'tsv') return 'csv';
  if (ext === 'pdf') return 'pdf';
  if (JSONS.has(ext)) return 'json';
  if (TEXT.has(ext)) return 'text';
  if (CODE.has(ext)) return 'code';
  return 'other';
}

/**
 * How a file's preview is made: `image` (the picture, made small), `page` (an HTML file's first screen, drawn in a
 * closed-off hidden page), `text` (its first lines), `table` (its first rows), or `none` (its icon only: a PDF, an
 * archive, anything not known). A path that is not on this computer's own disks from its root has none.
 */
export type PreviewHow = 'image' | 'page' | 'text' | 'table' | 'none';

export function previewHow(p: string): PreviewHow {
  if (!isLocalPath(p.trim())) return 'none';
  const k = fileKind(p);
  if (k === 'img') return 'image';
  if (k === 'html') return 'page';
  if (k === 'csv') return 'table';
  if (k === 'md' || k === 'text' || k === 'code' || k === 'json') return 'text';
  return 'none';
}

export const PREVIEW = {
  /** A picture larger than this is not opened for a preview. */
  imageBytes: 20 * 1024 * 1024,
  /** A picture of a kind main cannot make small (GIF, WebP…) is shown as it is, so its limit is lower. */
  rawImageBytes: 4 * 1024 * 1024,
  /** An HTML file larger than this is not drawn. */
  pageBytes: 4 * 1024 * 1024,
  /** Text is read this far from its start, whatever the file's size. */
  textHead: 4096,
  lines: 9,
  lineChars: 96,
  rows: 9,
  cols: 5,
  cellChars: 24,
  /** The width of a small picture, in pixels: a tile at 2x and the hover card. */
  thumb: 320,
  /** The small pictures kept on disk, in all. */
  cacheBytes: 50 * 1024 * 1024,
} as const;

/** The kinds of picture main can make small itself. */
export const thumbable = (p: string) => /\.(png|jpe?g|jfif)$/i.test(p.trim());

/** The file is too large for its kind of preview: its tile says "no preview" instead. */
export function tooBig(p: string, how: PreviewHow, size: number): boolean {
  if (how === 'image') return size > (thumbable(p) ? PREVIEW.imageBytes : PREVIEW.rawImageBytes);
  if (how === 'page') return size > PREVIEW.pageBytes;
  return false;
}

/** A file's preview as the window gets it. `size`: the file's bytes, when it was found. */
export type Preview =
  | { state: 'ok'; how: 'image'; url: string; size: number }
  | { state: 'ok'; how: 'page'; url: string; size: number }
  | { state: 'ok'; how: 'text'; lines: string[]; size: number }
  | { state: 'ok'; how: 'table'; rows: string[][]; size: number }
  /** A kind that has a preview, but not this file: too large, not readable, or it failed. */
  | { state: 'na'; size: number | null }
  /** A kind with no preview: its icon. */
  | { state: 'none'; size: number | null };

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * The first lines of a text file from its head. `whole`: the head is all of the file, so its last line is whole too.
 * Null when it is not text (a NUL byte, or mostly control characters).
 */
export function textLines(head: string, whole: boolean): string[] | null {
  const s = head.replace(/^\uFEFF/, '');
  if (s.includes('\0')) return null;
  const odd = (s.match(/[\x01-\x08\x0E-\x1F\uFFFD]/g) ?? []).length;
  if (s.length && odd / s.length > 0.1) return null;
  const lines = s.split(/\r\n|\r|\n/);
  // A head cut in the middle of a line: that line is not shown as if it ended there.
  if (!whole && lines.length > 1) lines.pop();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines.slice(0, PREVIEW.lines).map((l) => cut(l.replace(/\t/g, '  ').trimEnd(), PREVIEW.lineChars));
}

/** One CSV line as its cells: commas (or tabs or semicolons), with "quoted, cells" and "" for a quote. */
function cells(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"' && !cur) quoted = true;
    else if (c === sep) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

/** The first rows of a CSV or TSV file from its head, each cut to the first columns. Null when it is not text. */
export function csvRows(head: string, whole: boolean): string[][] | null {
  const s = head.replace(/^\uFEFF/, '');
  if (s.includes('\0')) return null;
  const lines = s.split(/\r\n|\r|\n/);
  if (!whole && lines.length > 1) lines.pop();
  const kept = lines.filter((l) => l.trim()).slice(0, PREVIEW.rows);
  if (!kept.length) return [];
  const first = kept[0];
  const sep = ['\t', ';', ','].reduce((best, c) => (first.split(c).length > first.split(best).length ? c : best), ',');
  return kept.map((l) => cells(l, sep).slice(0, PREVIEW.cols).map((c) => cut(c.trim(), PREVIEW.cellChars)));
}

/**
 * What a small picture is kept under: the file's path, when it last changed and its size, so a file written again
 * gets a new picture and the old one is left to be pruned. Main hashes this for the file name.
 */
export const cacheKey = (p: string, mtimeMs: number, size: number) => `v1|${p}|${Math.floor(mtimeMs)}|${size}`;

export interface CachedFile { name: string; size: number; /** When it was last used, ms. */ at: number }

/** The kept pictures to delete so the rest fit in `cap` bytes: the ones used longest ago first. */
export function pruneList(files: CachedFile[], cap: number = PREVIEW.cacheBytes): string[] {
  let total = files.reduce((n, f) => n + f.size, 0);
  const out: string[] = [];
  for (const f of [...files].sort((a, b) => a.at - b.at || a.name.localeCompare(b.name))) {
    if (total <= cap) break;
    out.push(f.name);
    total -= f.size;
  }
  return out;
}

const THUMB_NAME = /^[0-9a-f]{40}\.png$/;

/** The address the window loads a kept picture from (the shots' scheme, another host). */
export const thumbUrl = (name: string) => `${SHOT_SCHEME}://thumb/${name}`;

/** The kept picture's file name a thumb address names, or null when it is not one: never a path. */
export function thumbName(url: string): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== `${SHOT_SCHEME}:` || u.host !== 'thumb') return null;
  const name = u.pathname.slice(1);
  return THUMB_NAME.test(name) ? name : null;
}

/** "PNG · 212 KB" for the hover card: the extension in capitals, then the size when it is known. */
export function fileMeta(p: string, sizeText: string | null): string {
  return [fileExt(p).toUpperCase(), sizeText].filter(Boolean).join(' · ');
}

/**
 * The previews the window holds, by path, at most `max` of them (the ones set longest ago leave first). `stale`
 * marks every one as worth asking about again (the tab was opened anew) while it still shows what it had.
 */
export class PreviewStore {
  private readonly got = new Map<string, Preview>();
  private readonly old = new Set<string>();
  private readonly asking = new Set<string>();

  constructor(private readonly max = 400) {}

  get(p: string): Preview | undefined { return this.got.get(p); }

  /** Whether the file's tile should ask main now: it has a kind of preview, nothing fresh is held, none is on its way. */
  wants(p: string): boolean {
    if (previewHow(p) === 'none' || this.asking.has(p)) return false;
    return !this.got.has(p) || this.old.has(p);
  }

  /** Nothing is held and it is being asked or will be: the tile shows "loading". */
  loading(p: string): boolean { return previewHow(p) !== 'none' && !this.got.has(p); }

  begin(p: string) { this.asking.add(p); }

  /** Keeps the answer. True when it differs from what was held, so the tile is drawn again. */
  set(p: string, v: Preview): boolean {
    this.asking.delete(p);
    this.old.delete(p);
    const had = this.got.get(p);
    const same = !!had && JSON.stringify(had) === JSON.stringify(v);
    this.got.delete(p);
    this.got.set(p, v);
    for (const k of this.got.keys()) {
      if (this.got.size <= this.max) break;
      this.got.delete(k);
      this.old.delete(k);
    }
    return !same;
  }

  /** The picture did not load (its kept file was pruned): forget it, so it is asked again. */
  drop(p: string) { this.got.delete(p); this.old.delete(p); }

  stale() { for (const k of this.got.keys()) this.old.add(k); }
}
