// The in-app viewer of a reported Markdown or HTML file (T-0502, option B of T-0499): which files open in it, the
// outline of a Markdown file, stepping through a task's files, and the closed-off document an HTML file is shown as.

import { fileKind } from './filePreview';
import { isLocalPath } from './shots';

export type ViewKind = 'md' | 'html';

/** A file read for the viewer: its text, or why it is not shown (gone, not a reported file, too big). */
export type ViewFile =
  | { state: 'ok'; kind: ViewKind; text: string; size: number; mtime: number }
  | { state: 'none' | 'big'; size: number | null };

/** Files over this are not read: the viewer says so, and the file still opens in its app. */
export const VIEW_MAX_BYTES = 4 * 1024 * 1024;

/** The right sidebar's width the first time the viewer opens, when it is narrower: 344 is too narrow to read in. */
export const VIEW_INS_W = 560;

/** How the viewer shows a path, or null when it opens elsewhere (an image in the image viewer, the rest in their app). */
export function viewKind(p: string): ViewKind | null {
  const path = String(p ?? '').trim();
  if (!isLocalPath(path)) return null;
  const k = fileKind(path);
  return k === 'md' || k === 'html' ? k : null;
}

/** The width to open the right sidebar at: VIEW_INS_W the first time the viewer opens, if it is narrower; else as it is. */
export function viewerWidth(now: number, first: boolean): number {
  return first ? Math.max(now, VIEW_INS_W) : now;
}

/** A task's files the viewer shows, in its order, and where `cur` is among them (-1 when it is not one). */
export function viewSiblings(files: readonly string[], cur: string): { list: string[]; at: number } {
  const list = files.map((f) => f.trim()).filter((f, i, a) => viewKind(f) && a.indexOf(f) === i);
  return { list, at: list.indexOf(cur.trim()) };
}

/** A file's text as the viewer reads it: Windows line ends made plain, so md()'s line rules see every line. */
export const viewText = (text: string) => String(text ?? '').replace(/\r\n?/g, '\n');

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
/** Escaped HTML as its words: tags dropped, the entities escHtml makes turned back. */
export const plainText = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|#39);/g, (_, e: string) => ENTITY[e]);

export interface OutlineItem { lv: 1 | 2 | 3; id: string; html: string; /** Its words as plain text, for a menu row. */ text: string }

/**
 * The heading levels of Markdown in the order md() draws its headings (shared/markdown.ts): `#` lines outside code
 * blocks, quoted ones too. Deeper than three is three.
 */
export function headingLevels(src: string): number[] {
  const out: number[] = [];
  // As mdHtml: the text between fences is Markdown, every other part is code.
  String(src ?? '').split(/```[\w-]*\n?/).forEach((part, i) => {
    if (i % 2) return;
    for (const line of part.split('\n')) {
      const m = line.replace(/^(?:\s*> ?)+/, '').match(/^(#{1,6}) +\S/);
      if (m) out.push(Math.min(3, m[1].length));
    }
  });
  return out;
}

/**
 * md()'s output with its headings as h1–h3 with ids, for the outline and its links, and `<br>` written in a table cell
 * as a line break. `levels`: headingLevels of the same source; a heading past them is a level 2.
 */
export function outlineHtml(html: string, levels: readonly number[], idPrefix = 'fv-h'): { html: string; toc: OutlineItem[] } {
  const toc: OutlineItem[] = [];
  const OPEN = '<b class="mh">';
  let out = '';
  let i = 0;
  for (let at = html.indexOf(OPEN); at >= 0; at = html.indexOf(OPEN, i)) {
    // Its end is the </b> that closes it: bold inside a heading is <b>…</b> too.
    const tags = /<b[\s>]|<\/b>/g;
    tags.lastIndex = at + OPEN.length;
    let depth = 1;
    let m: RegExpExecArray | null = null;
    while (depth && (m = tags.exec(html))) depth += m[0] === '</b>' ? -1 : 1;
    if (!m || depth) break;
    const inner = html.slice(at + OPEN.length, m.index);
    const lv = Math.min(3, Math.max(1, levels[toc.length] ?? 2)) as 1 | 2 | 3;
    const id = `${idPrefix}-${toc.length}`;
    toc.push({ lv, id, html: inner, text: plainText(inner) });
    out += `${html.slice(i, at)}<h${lv} class="mh" id="${id}">${inner}</h${lv}>`;
    i = m.index + 4;
  }
  out = (out + html.slice(i))
    .replace(/<(t[dh])>([\s\S]*?)<\/\1>/g, (_, tag: string, cell: string) => `<${tag}>${cell.replace(/&lt;br\s*\/?&gt;/gi, '<br>')}</${tag}>`);
  return { html: out, toc };
}

/**
 * The policy an HTML file is shown under, on top of the sandbox (no scripts, forms, popups or navigation of the app):
 * nothing is fetched, so a page cannot call out or load what it names; inline styles and data: pictures still show.
 */
export const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'";

/** The iframe sandbox: an empty list, so the page runs no script and gets an origin of its own. */
export const PAGE_SANDBOX = '';

/**
 * An HTML file as the document its sandboxed frame shows (srcdoc): the policy first, before anything it could load,
 * and a doctype when it has none, so a bare fragment (an artifact-style report) lays out in standards mode.
 */
export function pageDoc(html: string): string {
  const raw = String(html ?? '');
  const src = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  const meta = `<meta http-equiv="Content-Security-Policy" content="${PAGE_CSP}">`;
  // Before the html and head tags a meta still goes into the head the parser makes, and the policy holds from there.
  const lead = src.match(/^\s*(?:<!--[\s\S]*?-->\s*)*<!doctype[^>]*>/i);
  if (lead) return `${lead[0]}${meta}${src.slice(lead[0].length)}`;
  return `<!doctype html>${meta}${src}`;
}
