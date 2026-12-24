// The in-app viewer of a reported Markdown, HTML, JSON, YAML, diff or text file (T-0502, option B of T-0499; T-0507): which files open in it, the
// outline of a Markdown file, stepping through a task's files, and the closed-off document an HTML file is shown as.

import { fileExt, fileKind } from './filePreview';
import { isLocalPath } from './shots';
import { PANELS, parseWidth } from './panelWidth';

export type ViewKind = 'md' | 'html' | 'json' | 'yaml' | 'diff' | 'text';

/** A file read for the viewer: its text, or why it is not shown (gone, not a reported file, too big). */
export type ViewFile =
  | { state: 'ok'; kind: ViewKind; text: string; size: number; mtime: number; /** Only its first VIEW_CUT_BYTES were read. */ cut?: boolean }
  | { state: 'none' | 'big'; size: number | null };

/** Files over this are not read: the viewer says so, and the file still opens in its app. */
export const VIEW_MAX_BYTES = 4 * 1024 * 1024;

/** A JSON, YAML, diff or text file over this shows only its first part, with a notice (T-0507; 8 MB since T-0558, drawn in chunks). */
export const VIEW_CUT_BYTES = 8 * 1024 * 1024;

/** How much of a file of this kind is read, and whether one past it shows its first part (else it is not shown). */
export const viewCap = (kind: ViewKind) => (kind === 'md' || kind === 'html' ? { bytes: VIEW_MAX_BYTES, cuts: false } : { bytes: VIEW_CUT_BYTES, cuts: true });

/** The viewer's kind of each other extension it opens (T-0507). */
const VIEW_EXTS: Record<string, ViewKind> = {
  json: 'json', jsonl: 'json', ndjson: 'json', yaml: 'yaml', yml: 'yaml', diff: 'diff', patch: 'diff', txt: 'text', text: 'text', log: 'text',
};

/** A JSON file with one value per line. */
export const jsonLines = (p: string) => /^(?:jsonl|ndjson)$/.test(fileExt(p));

/** The right sidebar's width while it shows the viewer, until the user drags it: 344 is too narrow to read in. */
export const VIEW_INS_W = 560;

/** How the viewer shows a path, or null when it opens elsewhere (an image in the image viewer, the rest in their app). */
export function viewKind(p: string): ViewKind | null {
  const path = String(p ?? '').trim();
  if (!isLocalPath(path)) return null;
  const k = fileKind(path);
  return k === 'md' || k === 'html' ? k : (Object.hasOwn(VIEW_EXTS, fileExt(path)) ? VIEW_EXTS[fileExt(path)] : null);
}

/**
 * Where a file chip opens (T-0550), the same on every screen: in the viewer when it shows the file, else in its app;
 * Ctrl/Cmd+click (`toApp`) always in its app, as the viewer's own button does.
 */
export const fileOpens = (p: string, toApp: boolean): 'viewer' | 'app' => (!toApp && viewKind(p) ? 'viewer' : 'app');

/**
 * The right sidebar's two widths (T-0504): `ins` for its panels in every view, `view` while it shows the viewer, so a
 * width chosen to read a file does not leave a task's panel mostly empty. `ins` and `view` are the stored values
 * (oma.insW, oma.viewW). Before oma.viewW there was one width, which the viewer widened the first time it opened
 * (`seen`, T-0502): a stored width of a page's or more then goes to the viewer, and the panels get the default back.
 * `moved` says the two must be stored.
 */
export function insWidths(ins: string | null, view: string | null, seen: boolean): { ins: number; view: number; moved: boolean } {
  const panel = parseWidth('ins', ins);
  if (view != null && view !== '') return { ins: panel, view: Number.isFinite(Number(view)) ? parseWidth('ins', view) : VIEW_INS_W, moved: false };
  if (!seen) return { ins: panel, view: VIEW_INS_W, moved: false };
  const wide = panel >= VIEW_INS_W;
  return { ins: wide ? PANELS.ins.def : panel, view: Math.max(panel, VIEW_INS_W), moved: true };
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
 * The policy an HTML file is shown under, on top of the sandbox: its own inline scripts and styles run (a mock-up
 * that builds itself), but nothing is fetched, so a page cannot call out or load what it names; data:/blob: pictures
 * still show (T-0503, follows T-0502), and image files beside it through the page's own scheme (T-0564, viewImageType).
 */
export const PAGE_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob: oma-view:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'";

/** The policy an image file is served under (T-0564): an SVG opened as a document runs nothing and loads nothing. */
export const IMAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

/** The image files a viewer page may show, by extension, with the type each is served as (T-0564). */
const VIEW_IMAGES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif',
};

/** Image files over this are not served to a page: it shows its broken-image mark. */
export const VIEW_IMAGE_MAX_BYTES = 40 * 1024 * 1024;

/** The type an image file a page names is served as, or null for any other file. */
export function viewImageType(p: string): string | null {
  const ext = fileExt(String(p ?? ''));
  return Object.hasOwn(VIEW_IMAGES, ext) ? VIEW_IMAGES[ext] : null;
}

const winPath = (p: string) => /^[A-Za-z]:/.test(p);

/** Whether `p` is `dir` or inside it; both absolute and resolved. A Windows path in any case or slash. */
export function pathIn(dir: string, p: string): boolean {
  const norm = (s: string) => (winPath(s) ? s.replace(/\//g, '\\').toLowerCase() : s).replace(/[\\/]+$/, '');
  const d = norm(dir), f = norm(p), sep = winPath(dir) ? '\\' : '/';
  return !!d && (f === d || f.startsWith(d + sep));
}

/** A drive's or the file system's top folder. */
const isTop = (p: string) => /^(?:[A-Za-z]:)?[\\/]*$/.test(p);

/**
 * The folder whose image files a reported HTML page may show (T-0564): the parent of the page's folder, so a report
 * in T-1/ can show T-1/img/a.png and ../shots/a.png; only the page's folder when that parent is a drive's top or the
 * user's home or above it; none when the page itself lies there. `dir` and `up` are the page's resolved folder and
 * its parent, `home` the user's resolved home.
 */
export function imageRoot(dir: string, up: string, home: string): string | null {
  if (isTop(dir) || pathIn(dir, home)) return null;
  return up && up !== dir && !isTop(up) && !pathIn(up, home) ? up : dir;
}

/**
 * The page's links to files on this computer as page addresses (T-0564): a `file:` URL or a Windows path in a src,
 * srcset, href or CSS url() would otherwise be no address the frame can load. A Mac path already is one. Script
 * blocks are left as they are, and so is every value with no such link.
 */
export function localRefs(html: string): string {
  const fix = (v: string) => {
    const f = /^file:\/\/(?:localhost)?(\/.*)$/i.exec(v);
    if (f) return f[1];
    return /^[A-Za-z]:[\\/]/.test(v) ? `/${v.replace(/[\\/]+/g, '/').replace(/[%#?]/g, encodeURIComponent)}` : v;
  };
  const list = (v: string) => v.replace(/(^|,)(\s*)([^\s,]+)/g, (_, c: string, s: string, u: string) => c + s + fix(u));
  // A quoted value up to its own quote: a name may hold the other quote or a bracket.
  const attr = (name: string, how: (v: string) => string) => (h: string) =>
    h.replace(new RegExp(`(\\s(?:${name})\\s*=\\s*)(?:"([^"]*)"|'([^']*)')`, 'gi'), (m, a: string, d?: string, s?: string) => {
      const v = d ?? s ?? '', t = how(v.trim());
      return t === v.trim() ? m : `${a}${d !== undefined ? `"${t}"` : `'${t}'`}`;
    });
  const src = attr('src|href|xlink:href|poster', fix), srcset = attr('srcset', list);
  const css = (h: string) => h.replace(/(?<![\w$.-])(url)\(\s*(?:"([^"]*)"|'([^']*)'|([^"'()\s]*))\s*\)/gi, (m, u: string, d?: string, s?: string, b?: string) => {
    const v = d ?? s ?? b ?? '', t = fix(v);
    if (t === v) return m;
    const q = d !== undefined ? '"' : s !== undefined ? "'" : '';
    return `${u}(${q}${t}${q})`;
  });
  return html.split(/(<script\b[^>]*>[\s\S]*?<\/script\s*>)/i).map((part, i) => (i % 2 ? part : css(srcset(src(part))))).join('');
}

/**
 * The iframe sandbox: scripts only. No same-origin (the page keeps an opaque origin of its own and cannot reach the
 * app, its preload or IPC), and no forms, popups or top navigation.
 */
export const PAGE_SANDBOX = 'allow-scripts';

/**
 * The scheme the viewer's frame loads an HTML file through (T-0503). Not srcdoc: a srcdoc (or blob:, data:) document
 * takes the window's own policy too, and that runs no inline script; a page from this scheme has only PAGE_CSP.
 */
export const VIEW_SCHEME = 'oma-view';

/**
 * The address of a reported HTML file's page; its time in it, so the frame loads a changed file anew. Its folders are
 * the address's own (T-0564), so a picture the page names by a relative path resolves beside the file.
 */
export function pageUrl(p: string, mtime: number): string {
  const s = String(p ?? '');
  // A drive path by either slash, a Mac path by / only (\ is a letter of a name there); repeated slashes are one.
  const drive = /^[A-Za-z]:[\\/]/.test(s), posix = /^\/(?!\/)/.test(s);
  const parts = drive ? s.split(/[\\/]+/).filter(Boolean) : posix ? s.split(/\/+/).filter(Boolean) : [];
  const path = (drive && parts.length > 1) || (posix && parts.length > 1 && !parts.some((x) => x.includes('\\'))) ? parts : null;
  return `${VIEW_SCHEME}://page/${path ? path.map(encodeURIComponent).join('/') : encodeURIComponent(p)}?v=${Math.round(Number(mtime) || 0)}`;
}

/**
 * The file a page or picture address names, or null for any other address: `C:/a/b` is `C:\a\b`, `Users/a` is
 * `/Users/a`, and one part alone is the whole path. A part that is empty, `.` or `..`, or holds a slash, names nothing.
 */
export function pagePath(url: string): string | null {
  const m = String(url ?? '').match(/^oma-view:\/\/page\/([^?#]+)(?:[?#]|$)/);
  if (!m) return null;
  let parts: string[];
  // A lone % (a name like 100%.png, written as it is) stays a %.
  try { parts = m[1].split('/').map((s) => decodeURIComponent(s.replace(/%(?![0-9a-f]{2})/gi, '%25'))); } catch { return null; }
  if (parts.some((s) => s.includes('\0'))) return null;
  if (parts.length === 1) return parts[0] || null;
  if (parts.some((s) => s === '' || s === '.' || s === '..' || /[\\/]/.test(s))) return null;
  return /^[A-Za-z]:$/.test(parts[0]) ? parts.join('\\') : `/${parts.join('/')}`;
}

/**
 * Whether the viewer's frame may load this address (T-0503): a page address the window set, or the frame's own page
 * again (a reload, a link to a part of it); a page's script never swaps in another report under the shown name.
 */
export function frameLoads(url: string, frameUrl: string | undefined, byWindow: boolean): boolean {
  const to = pagePath(url);
  if (to === null) return /^about:blank(?:#|$)/.test(String(url ?? ''));
  return byWindow || to === pagePath(frameUrl ?? '');
}

/** The least time between two web links a viewer page opens in the browser. */
export const FRAME_OPEN_GAP = 3000;

/**
 * Whether a viewer page leaving for this address opens it in the browser (T-0503): a web address only, and not within
 * FRAME_OPEN_GAP of the last one. A page runs scripts now, and Electron does not say whether a click made the move,
 * so a script that keeps moving its frame cannot flood the browser with tabs.
 */
export function frameOpens(url: string, now: number, last: number): boolean {
  return /^https?:/i.test(String(url ?? '')) && now - last >= FRAME_OPEN_GAP;
}

/**
 * An HTML file as the page its sandboxed frame shows, its local links as page addresses (localRefs): the policy first, before anything it could load,
 * then the zoom bridge (PAGE_ZOOM_BRIDGE), and a doctype when it has none, so a bare fragment (an artifact-style report) lays out in standards mode.
 */
export function pageDoc(html: string): string {
  const raw = String(html ?? '');
  const src = localRefs(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw);
  const meta = `<meta http-equiv="Content-Security-Policy" content="${PAGE_CSP}">${PAGE_ZOOM_BRIDGE}`;
  // Before the html and head tags a meta still goes into the head the parser makes, and the policy holds from there.
  const lead = src.match(/^\s*(?:<!--[\s\S]*?-->\s*)*<!doctype[^>]*>/i);
  if (lead) return `${lead[0]}${meta}${src.slice(lead[0].length)}`;
  return `<!doctype html>${meta}${src}`;
}

/* ---------- zoom (T-0506) ---------- */

/** The viewer's zoom levels in percent, as a browser steps them; 100 is the file's own size. */
export const VIEW_ZOOMS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200] as const;

/** A stored or asked-for level as one of VIEW_ZOOMS: the nearest, and 100 for anything that is not a number. */
export function viewZoom(v: unknown): number {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : typeof v === 'number' ? v : NaN;
  if (!Number.isFinite(n)) return 100;
  return VIEW_ZOOMS.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a), VIEW_ZOOMS[0]);
}

/** The level one step in (1) or out (-1) from `cur`, held at the ends; 0 goes back to 100. */
export function stepViewZoom(cur: number, dir: number): number {
  if (dir === 0) return 100;
  const at = VIEW_ZOOMS.indexOf(viewZoom(cur) as (typeof VIEW_ZOOMS)[number]);
  return VIEW_ZOOMS[Math.min(VIEW_ZOOMS.length - 1, Math.max(0, at + (dir > 0 ? 1 : -1)))];
}

/** The least time between two zoom steps from the wheel: a trackpad pinch sends many small turns at once. */
export const ZOOM_WHEEL_GAP = 120;

/** The message a viewer page sends its window for a Ctrl/Cmd+wheel turn: `{ omaZoom: 1 }` in, `-1` out. */
export const ZOOM_MSG = 'omaZoom';

/**
 * The zoom step a message from a viewer page asks for, or null. Only a plain `{ omaZoom: 1 | -1 }`: the page runs
 * its own scripts, so anything else it posts is not read (the window also checks that the frame sent it).
 */
export function zoomIntent(data: unknown): 1 | -1 | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const keys = Object.keys(data);
  const d = (data as Record<string, unknown>)[ZOOM_MSG];
  return keys.length === 1 && (d === 1 || d === -1) ? d : null;
}

/** The message a viewer page sends its window for a mouse side button (T-0517): `{ omaNav: 'back' | 'forward' }`. */
export const NAV_MSG = 'omaNav';

/** The Back or Forward a message from a viewer page asks for, or null. Only a plain `{ omaNav: 'back' | 'forward' }`. */
export function navIntent(data: unknown): 'back' | 'forward' | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const keys = Object.keys(data);
  const d = (data as Record<string, unknown>)[NAV_MSG];
  return keys.length === 1 && (d === 'back' || d === 'forward') ? d : null;
}

/* ---------- Left and Right between files (T-0558) ---------- */

/** The message a viewer page sends its window for Left or Right: `{ omaStep: 1 | -1 }`. */
export const STEP_MSG = 'omaStep';

/** The file step a message from a viewer page asks for, or null. Only a plain `{ omaStep: 1 | -1 }`. */
export function stepIntent(data: unknown): 1 | -1 | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const keys = Object.keys(data);
  const d = (data as Record<string, unknown>)[STEP_MSG];
  return keys.length === 1 && (d === 1 || d === -1) ? d : null;
}

/** Elements whose own keys include the arrows: a tab list, a slider, a list box, a menu and the like. */
export const ARROW_OWNERS = ['tablist', 'tab', 'slider', 'listbox', 'option', 'menu', 'menubar', 'menuitem', 'menuitemradio', 'menuitemcheckbox', 'radiogroup', 'radio', 'grid', 'treegrid', 'tree', 'treeitem', 'spinbutton', 'combobox', 'toolbar']
  .map((r) => `[role="${r}"]`).join(',') + ',input,textarea,select,[contenteditable]:not([contenteditable="false"])';

/** A key press as the file step rule reads it; where it went is told by the caller (the page, or the window). */
export interface StepKey {
  key: string;
  alt: boolean; ctrl: boolean; meta: boolean;
  /** Shift: Shift+arrows select text with the keyboard. */
  shift: boolean;
  /** An input method composing, or a handler that took the key already. */
  composing: boolean; prevented: boolean;
  /** The focus is in a field, or in an element of ARROW_OWNERS. */
  owned: boolean;
  /** The focus is in an element that scrolls sideways, which the arrows scroll. */
  sideways: boolean;
}

/** -1 or 1 when Left or Right steps to the previous or next file, else null (the key is left to whoever has it). */
export function fileStepKey(k: StepKey): 1 | -1 | null {
  if (k.key !== 'ArrowLeft' && k.key !== 'ArrowRight') return null;
  if (k.alt || k.ctrl || k.meta || k.shift || k.composing || k.prevented || k.owned || k.sideways) return null;
  return k.key === 'ArrowLeft' ? -1 : 1;
}

/** The file `dir` steps to in `list` from `cur`, or null at an end (no wrapping) or when `cur` is not in it. */
export function stepFile(list: readonly string[], cur: string, dir: 1 | -1): string | null {
  const at = list.indexOf(cur);
  return at >= 0 ? list[at + dir] ?? null : null;
}

/**
 * The page side of fileStepKey, in the frame: after the page's own handlers (a later turn), an arrow the page did not
 * take, with no modifier, outside its fields and arrow-owning elements and outside anything that scrolls sideways (the
 * page itself included), is posted as a step.
 */
const PAGE_STEP = `addEventListener('keydown',function(e){var k=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0;if(!k||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.isComposing)return;var t=e.target instanceof Element?e.target:document.body;if(t&&t.closest(${JSON.stringify(ARROW_OWNERS)}))return;for(var n=t;n;n=n.parentElement){var o=getComputedStyle(n).overflowX;if(n.scrollWidth>n.clientWidth&&(o==='auto'||o==='scroll'||n===document.scrollingElement))return}var s=document.scrollingElement;if(s&&s.scrollWidth>s.clientWidth)return;setTimeout(function(){if(!e.defaultPrevented)parent.postMessage({${STEP_MSG}:k},'*')})});`;

/**
 * Put in each page before its own scripts: Ctrl/Cmd+wheel inside the frame never reaches the window, so the page
 * posts only the direction to it and does not zoom itself. The frame is scaled from outside; the page gets nothing back.
 * A mouse side button inside the frame does not reach the window either (T-0517): the page's own history does not
 * move, and it posts the direction; the window takes only Back from a page, to close the viewer. Left and Right the
 * page does not use are posted too (PAGE_STEP, T-0558). The sandbox stays as it is: the page only ever posts.
 */
export const PAGE_ZOOM_BRIDGE = `<script>addEventListener('wheel',function(e){if((e.ctrlKey||e.metaKey)&&e.deltaY){e.preventDefault();parent.postMessage({${ZOOM_MSG}:e.deltaY>0?-1:1},'*')}},{passive:false,capture:true});['mousedown','auxclick','mouseup'].forEach(function(t){addEventListener(t,function(e){if(e.button===3||e.button===4){e.preventDefault();if(t==='mouseup')parent.postMessage({${NAV_MSG}:e.button===3?'back':'forward'},'*')}},true)});${PAGE_STEP}</script>`;
