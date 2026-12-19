// The in-app viewer of a reported file, in the right sidebar's Files tab (T-0502, option B of T-0499; T-0507). Its
// head: back to the list, the name and size, the outline (Markdown) and find, prev/next among its task's files, zoom,
// then open in its app, show in folder and copy path (in a … menu when narrow). Markdown is the chat's md(); HTML is a
// sandboxed frame that runs its own scripts and fetches nothing; JSON, YAML and text are shared/codeView.ts's escaped
// HTML, a diff the chat's diff rows. The rules are in shared/fileView.ts.
import { PAGE_SANDBOX, VIEW_CUT_BYTES, ZOOM_WHEEL_GAP, headingLevels, jsonLines, stepViewZoom, viewKind, viewZoom, zoomIntent, navIntent, outlineHtml, pageUrl, viewSiblings, type OutlineItem, type ViewFile } from '../../shared/fileView';
import { jsonFolds, jsonHtml, yamlHtml } from '../../shared/codeView';
import { KIND_ICON, fileKind } from '../../shared/filePreview';
import { fileName } from '../../shared/fileList';
import { sizeText } from '../../shared/diffView';
import { diffRowsHtml } from './chatDiff';
import { findCount, matchRanges } from '../../shared/findMarks';
import { searchWords } from '../../shared/textSearch';
import { call, errLine, esc, iconButton, md, nameHtml, S, sym, t, tryCall, ui, when } from './core';
import { copyBtnHtml } from './copy';
import { revealLabel } from './openWith';
import { navStep } from './history';

interface View {
  path: string;
  /** null while it is read. */
  file: ViewFile | null;
  /** Any file but HTML as drawn, with its notices (cut, not valid JSON) as HTML. */
  doc: { html: string; toc: OutlineItem[]; note: string } | null;
  /** The JSON folds the user opened or closed, by their data-j (jsonFolds). */
  folds: Map<string, boolean>;
  /** An HTML file's page address, escaped once: each draw of the sidebar reuses it. */
  page: string | null;
  /** The outline as a column beside the text (a wide sidebar). */
  toc: boolean;
  find: boolean;
  q: string;
  cur: number;
  count: number;
}

let view: View | null = null;
let draw: () => void = () => {};

/* ---------- zoom (T-0506) ---------- */
// One level for every file, kept in this window, as CSS zoom. On an HTML page's frame it reaches the page (its sandbox
// and policy stay as they are), which is drawn at that scale and laid out at the panel's width over it (T-0516).

const ZOOM_KEY = 'oma.fvZoom';
let zoom = (() => { try { return viewZoom(localStorage.getItem(ZOOM_KEY)); } catch { return 100; } })();
let wheelAt = 0;

/** The viewer's zoom in percent. */
export const viewerZoom = () => zoom;

/** Steps the zoom in (1) or out (-1), or back to 100% (0); also a zoom key the window sent here (app.ts). */
export function zoomViewer(dir: number) {
  const next = stepViewZoom(zoom, dir);
  if (!view || next === zoom) return;
  zoom = next;
  try { localStorage.setItem(ZOOM_KEY, String(zoom)); } catch { /* not kept */ }
  draw();
}

function wheelZoom(dir: number) {
  const now = Date.now();
  if (now - wheelAt < ZOOM_WHEEL_GAP) return;
  wheelAt = now;
  zoomViewer(dir);
}

function zoomHtml() {
  const pct = `${zoom}%`;
  return `<span class="fv-zoom fv-x" role="group" aria-label="${esc(t('files.zoom'))}">${ub('zoom', 's-minus', t('files.zoomOut'), '', ` data-d="-1"${zoom <= 50 ? ' disabled' : ''}`)}<button type="button" class="btn btn-ghost ubtn fv-pct" data-action="fv" data-fv="zoom" data-d="0" aria-label="${esc(t('files.zoomReset'))} ${pct}" data-tip="${esc(t('files.zoomReset'))}">${pct}</button>${ub('zoom', 's-plus', t('files.zoomIn'), '', ` data-d="1"${zoom >= 200 ? ' disabled' : ''}`)}</span>`;
}

/** The file the viewer shows, or null while the Files tab shows its list. */
export const viewing = () => view?.path ?? null;

/** Shows `p` in the viewer and reads it; `redraw` draws the right sidebar again. */
export async function openViewer(p: string, redraw: () => void) {
  draw = redraw;
  const keep = view?.path === p ? view : null;
  // Another file's matches are not this one's.
  if (!keep) clearMarks();
  view = { path: p, file: keep?.file ?? null, doc: keep?.doc ?? null, page: keep?.page ?? null, toc: keep?.toc ?? view?.toc ?? true, find: false, q: '', cur: 0, count: 0, folds: keep?.folds ?? new Map() };
  draw();
  const f = await call<ViewFile>('files:view', p).catch((): ViewFile => ({ state: 'none', size: null }));
  if (view?.path !== p) return;
  view.file = f ?? { state: 'none', size: null };
  view.doc = view.file.state === 'ok' ? docOf(p, view.file) : null;
  view.page = view.file.state === 'ok' && view.file.kind === 'html' ? esc(pageUrl(p, view.file.mtime)) : null;
  draw();
}

/** A file as the viewer draws it, all but an HTML page; a file that is not what its name says is drawn as text. */
function docOf(p: string, f: Extract<ViewFile, { state: 'ok' }>): View['doc'] {
  const notes: string[] = [];
  if (f.cut) notes.push(t('files.cut', { size: sizeText(VIEW_CUT_BYTES) }));
  const doc = (html: string) => ({ html, toc: [], note: notes.map((n) => errLine(esc(n), 'fv-note', '', false)).join('') });
  switch (f.kind) {
    case 'html': return null;
    case 'md': return { ...outlineHtml(md(f.text), headingLevels(f.text)), note: doc('').note };
    case 'yaml': return doc(yamlHtml(f.text));
    case 'diff': { const rows = diffRowsHtml(f.text); if (rows) return doc(rows); break; }
    case 'json': {
      const lines = jsonLines(p);
      // A cut file stops in the middle: its values per line are drawn but the last one, and its end is no error of its own.
      const j = jsonHtml(f.cut && lines ? f.text.slice(0, f.text.lastIndexOf('\n') + 1) : f.text, lines);
      if ('html' in j) return doc(j.html);
      if (!f.cut && j.error) notes.push(t('files.badJson', { ...j.error }));
      break;
    }
  }
  return doc(esc(f.text));
}

function viewerShown() {
  const fv = fvEl();
  // A closed drawer or a folded sidebar only hides the panel (visibility), so it is asked for by name.
  return !!view && !!fv && !ui.insMin && fv.getClientRects().length > 0;
}

/** Back from a mouse side button, the OS or a shortcut (T-0517): closes the viewer when it is on screen, as its back button does. */
export function viewerBack(): boolean {
  if (!viewerShown()) return false;
  closeViewer();
  draw();
  return true;
}

export function closeViewer() {
  view = null;
  clearMarks();
  setTimeout(syncKeys);
}

function clearMarks() {
  highlights()?.delete('fv-find');
  highlights()?.delete('fv-find-cur');
}

/** The other viewer files of the task that reported this one, and where it is among them. */
function siblings(p: string) {
  const task = (S?.tasks ?? []).find((x) => (x.files ?? []).some((f) => f.trim() === p));
  return viewSiblings(task?.files ?? [p], p);
}

/** The file `dir` steps away among its task's viewer files, or null at an end. */
export function stepPath(dir: 1 | -1): string | null {
  if (!view) return null;
  const { list, at } = siblings(view.path);
  return at >= 0 ? list[at + dir] ?? null : null;
}

const ub = (fv: string, icon: string, label: string, cls = '', attrs = '') =>
  iconButton('fv', icon, label, { ghost: true, cls: `ubtn${cls ? ` ${cls}` : ''}`, attrs: ` data-fv="${fv}"${attrs}` });

function headHtml(v: View) {
  const p = esc(v.path);
  const kind = v.file?.state === 'ok' ? v.file.kind : viewKind(v.path) ?? 'md';
  const meta = v.file?.state === 'ok' ? `${sizeText(v.file.size)} · ${when(new Date(v.file.mtime).toISOString())}` : '';
  const title = `<span class="fv-t" data-tip="${p}">${sym(KIND_ICON[fileKind(v.path)])}<b class="nm">${nameHtml(fileName(v.path))}</b></span>${meta ? `<small class="fv-meta">${esc(meta)}</small>` : ''}`;
  const pressed = (on: boolean) => ` aria-pressed="${on}"`;
  const tools = v.doc
    ? (v.doc.toc.length ? ub('toc', 's-toc', t('files.outline'), v.toc ? 'on' : '', pressed(v.toc)) : '') + ub('find', 's-search', t('files.find'), v.find ? 'on' : '', pressed(v.find))
    : kind === 'html' && v.file?.state === 'ok' ? `<span class="fv-lock" role="img" aria-label="${esc(t('files.sandboxed'))}" data-tip="${esc(t('files.sandboxed'))}">${sym('s-lock')}</span>` : '';
  const { list, at } = siblings(v.path);
  const nav = list.length > 1 && at >= 0
    ? `<span class="fv-nav" role="group">${ub('step', 's-chev', t('files.prev'), 'fv-prev', ` data-dir="-1"${at > 0 ? '' : ' disabled'}`)}<output class="fv-at">${at + 1}/${list.length}</output>${ub('step', 's-chev', t('files.next'), '', ` data-dir="1"${at < list.length - 1 ? '' : ' disabled'}`)}</span>`
    : '';
  const ext = iconButton('open-file-app', 's-external', t('files.openApp'), { ghost: true, cls: 'ubtn fv-x', attrs: ` data-path="${p}"` })
    + iconButton('reveal', 's-folder', revealLabel(), { ghost: true, cls: 'ubtn fv-x', attrs: ` data-path="${p}"` })
    + copyBtnHtml('file-copy', `file:${v.path}`, t('open.copyPath'), 'btn btn-icon btn-ghost ubtn fv-x', ` data-path="${p}"`)
    + iconButton('fv-more', 's-more', t('files.more'), { ghost: true, cls: 'ubtn fv-more', attrs: ` data-path="${p}" aria-haspopup="menu"` });
  const zm = v.file?.state === 'ok' ? zoomHtml() : '';
  return `<header class="fv-hd">${ub('back', 's-back', t('files.back'), 'fv-back')}${title}<span class="gap"></span>${tools}${nav}${zm}${ext}</header>`;
}

function findHtml(v: View) {
  if (!v.find || !v.doc) return '';
  return `<div class="findbar fv-find" role="search" aria-label="${esc(t('files.find'))}"><label class="find-q">${sym('s-search')}<input id="fv-q" type="text" spellcheck="false" data-keep="fv-q" aria-label="${esc(t('files.find'))}" value="${esc(v.q)}"></label><span class="cnt" aria-live="polite">${findCount(v.cur, v.count)}</span><i class="vr"></i>${ub('find-step', 's-up', t('find.prev'), '', ' data-dir="-1"')}${ub('find-step', 's-up', t('find.next'), 'flip', ' data-dir="1"')}${ub('find', 's-x', t('find.close'))}</div>`;
}

function bodyHtml(v: View) {
  const f = v.file;
  if (!f) return `<div class="fv-main fv-state">${sym('s-spin')}<span>${esc(t('files.loading'))}</span></div>`;
  if (f.state !== 'ok') return `<div class="fv-main fv-state">${errLine(esc(t(f.state === 'big' ? 'files.tooBig' : 'files.cantRead')), '', '', false)}</div>`;
  if (f.kind === 'html') return `<div class="fv-main fv-pagebox"><iframe class="fv-page" sandbox="${PAGE_SANDBOX}" aria-label="${esc(fileName(v.path))}" src="${v.page ?? 'about:blank'}"></iframe></div>`;
  const d = v.doc!;
  if (f.kind !== 'md') return `<div class="fv-main">${d.note}<article class="fv-doc fv-code fv-${f.kind}">${f.kind === 'json' ? jsonFolds(d.html, v.folds) : d.html}</article></div>`;
  const toc = d.toc.length ? `<nav class="fv-toc" aria-label="${esc(t('files.outline'))}">${d.toc.map((h) => `<a tabindex="0" role="link" class="lv${h.lv}" data-action="fv" data-fv="go" data-id="${h.id}">${h.html}</a>`).join('')}</nav>` : '';
  return `<div class="fv-main${v.toc && toc ? ' toc' : ''}">${toc}<article class="plan-md fv-md fv-doc">${d.html}</article></div>`;
}

/** The viewer in place of the Files tab's list. */
export function viewerHtml(): string {
  const v = view!;
  if (v.find) requestAnimationFrame(() => markFind(false));
  return `<section class="fv" aria-label="${esc(fileName(v.path))}" style="--fvz: ${zoom / 100}">${headHtml(v)}${findHtml(v)}${bodyHtml(v)}</section>`;
}

/* ---------- the outline ---------- */

/** The outline's items, for the … menu it is in while the sidebar is too narrow for its column. */
export const outline = (): OutlineItem[] => view?.doc?.toc ?? [];

/** The outline is a column only in a wide viewer; a narrow one shows it as a menu (app.ts). */
export const tocAsColumn = () => (document.querySelector<HTMLElement>('#chat-ins .fv')?.clientWidth ?? 0) >= 760;

export function goHeading(id: string) {
  document.querySelector(`#chat-ins .fv-md [id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'start' });
}

/* ---------- find in the file ---------- */
// Marked with the CSS Custom Highlight API, so the text the panel patch keeps (ui/patch.ts) is never changed by hand.

const highlights = () => (globalThis.CSS && 'highlights' in CSS ? CSS.highlights : null);

/** Marks what the search finds in the text; `scroll` brings the current match into view. */
function markFind(scroll: boolean) {
  const reg = highlights();
  const art = document.querySelector<HTMLElement>('#chat-ins .fv-doc');
  if (!reg || !view) return;
  reg.delete('fv-find');
  reg.delete('fv-find-cur');
  const words = view.find ? searchWords(view.q) : [];
  const ranges: Range[] = [];
  if (art && words.length) {
    const walk = document.createTreeWalker(art, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
      // Not a folded value's count or a diff's line numbers.
      if (n.parentElement?.closest('.j-more, .ln')) continue;
      for (const [a, b] of matchRanges(n.data, words)) {
        const r = new Range();
        r.setStart(n, a);
        r.setEnd(n, b);
        ranges.push(r);
      }
    }
  }
  view.count = ranges.length;
  view.cur = ranges.length ? Math.min(Math.max(view.cur, 0), ranges.length - 1) : 0;
  const cnt = document.querySelector('#chat-ins .fv-find .cnt');
  if (cnt) cnt.textContent = findCount(view.cur, view.count);
  if (!ranges.length) return;
  reg.set('fv-find', new Highlight(...ranges));
  reg.set('fv-find-cur', new Highlight(ranges[view.cur]));
  const at = ranges[view.cur].startContainer.parentElement;
  // A match in a folded JSON value opens it, so it can be seen.
  if (scroll) for (let d = at?.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true;
  if (scroll) at?.scrollIntoView({ block: 'center' });
}

/** A viewer button: back, outline, find, stepping files or matches, an outline item. */
export function viewerAct(el: HTMLElement) {
  if (!view) return;
  const dir = Number(el.dataset.dir) === -1 ? -1 : 1;
  switch (el.dataset.fv) {
    case 'back': closeViewer(); draw(); return;
    case 'toc': view.toc = !view.toc; draw(); return;
    case 'go': goHeading(el.dataset.id ?? ''); return;
    case 'zoom': zoomViewer(Number(el.dataset.d) || 0); return;
    case 'step': { const p = stepPath(dir); if (p) void openViewer(p, draw); return; }
    case 'find':
      view.find = !view.find;
      if (!view.find) { view.q = ''; view.cur = 0; markFind(false); }
      draw();
      if (view.find) requestAnimationFrame(() => document.querySelector<HTMLInputElement>('#fv-q')?.focus());
      return;
    case 'find-step':
      if (view.count) { view.cur = (view.cur + dir + view.count) % view.count; markFind(true); }
      return;
  }
}

// Typing in the find field marks as it goes; Enter steps through the matches, Escape closes it.
document.addEventListener('input', (e) => {
  if (!view || (e.target as HTMLElement | null)?.id !== 'fv-q') return;
  view.q = (e.target as HTMLInputElement).value;
  view.cur = 0;
  markFind(true);
});
document.addEventListener('keydown', (e) => {
  if (!view || (e.target as HTMLElement | null)?.id !== 'fv-q') return;
  if (e.key === 'Enter') { e.preventDefault(); if (view.count) { view.cur = (view.cur + (e.shiftKey ? -1 : 1) + view.count) % view.count; markFind(true); } }
  // Only the search closes: the app's own Escape (layers, the drawer) is a later listener on the document.
  else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); view.find = false; view.q = ''; markFind(false); draw(); }
});

// A JSON fold the user (or a found match) opened or closed stays so on the next draw.
document.addEventListener('toggle', (e) => {
  const d = e.target as HTMLElement | null;
  if (view && d instanceof HTMLDetailsElement && d.dataset.j && d.closest('#chat-ins .fv-json')) view.folds.set(d.dataset.j, d.open);
}, true);

// Zoom keys (T-0506): the window catches Ctrl/Cmd with + - 0 before any frame (main/index.ts), so it is told while the
// pointer or the focus is on the viewer and sends them here then. Ctrl/Cmd+wheel over the viewer zooms it, and a page
// in its frame posts the turn (PAGE_ZOOM_BRIDGE): read only from that frame and only as a direction.
let hovered = false;
let keysOn = false;
const fvEl = () => document.querySelector<HTMLElement>('#chat-ins .fv');
function syncKeys() {
  const fv = fvEl();
  const on = !!view && !!fv && (hovered || fv.contains(document.activeElement));
  if (on === keysOn) return;
  keysOn = on;
  void tryCall('files:zoomKeys', on).then((r) => { if (!r.ok && keysOn === on) keysOn = !on; });
}
document.addEventListener('mouseover', (e) => { hovered = !!(e.target as Element | null)?.closest?.('#chat-ins .fv'); syncKeys(); });
document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) { hovered = false; syncKeys(); } });
document.addEventListener('focusin', syncKeys);
document.addEventListener('focusout', () => setTimeout(syncKeys));
// Focus going into the page's frame blurs the window; the frame is then the active element.
window.addEventListener('blur', () => setTimeout(syncKeys));
// Leaving the window from inside the page's frame gives the window no mouseout: back in the window, the pointer is
// over the viewer again only once it moves there.
window.addEventListener('focus', () => { hovered = false; setTimeout(syncKeys); });
document.addEventListener('wheel', (e) => {
  if (!view || !(e.ctrlKey || e.metaKey) || !e.deltaY || !(e.target as Element | null)?.closest?.('#chat-ins .fv')) return;
  e.preventDefault();
  wheelZoom(e.deltaY > 0 ? -1 : 1);
}, { passive: false });
window.addEventListener('message', (e) => {
  const frame = fvEl()?.querySelector<HTMLIFrameElement>('iframe.fv-page');
  if (!frame || e.source !== frame.contentWindow) return;
  const d = zoomIntent(e.data);
  if (d) wheelZoom(d);
  // The page's own scripts can post this too: from a frame it only ever closes the viewer, never moves the app.
  if (navIntent(e.data) === 'back' && viewerShown()) navStep('back', 'mouse');
});
