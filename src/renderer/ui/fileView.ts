// The in-app viewer of a reported file, in the right sidebar's Files tab (T-0502, option B of T-0499; T-0507). Its
// head: back to the list, the name and size, the outline (Markdown) and find, prev/next among its task's files, zoom,
// then open in its app, show in folder and copy path (in a … menu when narrow). Markdown is the chat's md(); HTML is a
// sandboxed frame that runs its own scripts and fetches nothing; JSON, YAML and text are shared/codeView.ts's escaped
// HTML, a diff the chat's diff rows. The rules are in shared/fileView.ts.
import { imeKey } from '../../shared/ime';
import { PAGE_SANDBOX, VIEW_CUT_BYTES, ZOOM_WHEEL_GAP, headingLevels, jsonLines, stepViewZoom, viewKind, viewZoom, zoomIntent, navIntent, stepIntent, fileStepKey, stepFile, ARROW_OWNERS, outlineHtml, pageUrl, viewSiblings, type OutlineItem, type ViewFile } from '../../shared/fileView';
import { JSON_TREE_BYTES, jsonFolds, jsonHtml, jsonLinesHtml, yamlBlockAfter, yamlLinesHtml } from '../../shared/codeView';
import { chunkedDoc, chunksToPlain, lazyBlocks, textAt, MD_GROUP_BLOCKS, PAINT_SLICE_MS, CHUNK_GROUP, fillUntil, type ChunkedDoc } from '../../shared/docChunks';
import { KIND_ICON, fileKind } from '../../shared/filePreview';
import { fileName } from '../../shared/fileList';
import { sizeText } from '../../shared/diffView';
import { diffRowChunks } from './chatDiff';
import { findCount, matchRanges } from '../../shared/findMarks';
import { searchWords } from '../../shared/textSearch';
import { call, errLine, esc, iconButton, md, nameHtml, S, sym, t, tryCall, ui, when } from './core';
import { copyBtnHtml } from './copy';
import { revealLabel } from './openWith';
import { navStep } from './history';

interface View {
  path: string;
  /** The list it was opened from, as shown (T-0558); null: its task's files. */
  list: string[] | null;
  /** null while it is read. */
  file: ViewFile | null;
  /** Any file but HTML as drawn, with its notices (cut, not valid JSON) as HTML. */
  doc: Doc | null;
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

/**
 * A file as the viewer draws it: Markdown and a JSON tree as HTML, the rest in chunks of lines (T-0558,
 * shared/docChunks.ts). The viewer puts it into its article itself (fillDoc): the panel's draw leaves it alone.
 */
interface Doc { html: string; chunks: ChunkedDoc | null; toc: OutlineItem[]; note: string }

let view: View | null = null;
/** Counts the files opened: a read that comes back after a later file was asked for is dropped (T-0558). */
let opened = 0;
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

/**
 * Shows `p` in the viewer and reads it; `redraw` draws the right sidebar again. `list`: the files of the list it was
 * opened from, as shown (shownList), which the steps follow.
 */
export async function openViewer(p: string, redraw: () => void, list: string[] | null = null) {
  draw = redraw;
  const keep = view?.path === p ? view : null;
  // Another file's matches are not this one's.
  if (!keep) { clearMarks(); dropFill(); }
  view = { path: p, list: list?.includes(p) ? list : null, file: keep?.file ?? null, doc: keep?.doc ?? null, page: keep?.page ?? null, toc: keep?.toc ?? view?.toc ?? true, find: false, q: '', cur: 0, count: 0, folds: keep?.folds ?? new Map() };
  const seq = ++opened;
  draw();
  const f = await call<ViewFile>('files:view', p).catch((): ViewFile => ({ state: 'none', size: null }));
  if (seq !== opened || view?.path !== p) return;
  view.file = f ?? { state: 'none', size: null };
  view.doc = view.file.state === 'ok' ? docOf(p, view.file) : null;
  view.page = view.file.state === 'ok' && view.file.kind === 'html' ? esc(pageUrl(p, view.file.mtime)) : null;
  draw();
}

/** A file as the viewer draws it, all but an HTML page; a file that is not what its name says is drawn as text. */
function docOf(p: string, f: Extract<ViewFile, { state: 'ok' }>): View['doc'] {
  const notes: string[] = [];
  if (f.cut) notes.push(t('files.cut', { size: sizeText(VIEW_CUT_BYTES) }));
  const doc = (html: string, chunks: ChunkedDoc | null = null): Doc => ({ html, chunks, toc: [], note: notes.map((n) => errLine(esc(n), 'fv-note', '', false)).join('') });
  switch (f.kind) {
    case 'html': return null;
    case 'md': return { ...outlineHtml(md(f.text), headingLevels(f.text)), chunks: null, note: doc('').note };
    case 'yaml': {
      const lines = f.text.split('\n');
      // The block scalar each chunk starts in: found as far as a chunk being coloured asks, once.
      const blocks = [-1];
      return doc('', chunkedDoc(lines, (c, i, all) => {
        for (let k = blocks.length; k <= i; k++) blocks[k] = yamlBlockAfter(lines, all[k - 1].from, all[k - 1].to, blocks[k - 1]);
        return yamlLinesHtml(lines, c.from, c.to, blocks[i]).html;
      }));
    }
    case 'diff': { const rows = diffRowChunks(f.text); if (rows) return doc('', rows); break; }
    case 'json': {
      // A large one is coloured lines in chunks: a tree holds all of it as elements.
      if (f.cut || f.size > JSON_TREE_BYTES) {
        const ls = f.text.split('\n');
        return doc('', chunkedDoc(ls, (c) => jsonLinesHtml(ls, c.from, c.to)));
      }
      const lines = jsonLines(p);
      // A cut file stops in the middle: its values per line are drawn but the last one, and its end is no error of its own.
      const j = jsonHtml(f.cut && lines ? f.text.slice(0, f.text.lastIndexOf('\n') + 1) : f.text, lines);
      if ('html' in j) return doc(j.html);
      if (!f.cut && j.error) notes.push(t('files.badJson', { ...j.error }));
      break;
    }
  }
  return doc('', chunkedDoc(f.text.split('\n'), null));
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
  dropFill();
  setTimeout(syncKeys);
}

function clearMarks() {
  highlights()?.delete('fv-find');
  highlights()?.delete('fv-find-cur');
}

/**
 * The viewer files of the list this one was opened from, as it was shown (T-0558), and where it is among them; else
 * those of the task that reported it.
 */
function siblings(p: string) {
  if (view?.list?.includes(p)) return { list: view.list, at: view.list.indexOf(p) };
  const task = (S?.tasks ?? []).find((x) => (x.files ?? []).some((f) => f.trim() === p));
  return viewSiblings(task?.files ?? [p], p);
}

/** The file `dir` steps away among its siblings, or null at an end. */
export function stepPath(dir: 1 | -1): string | null {
  if (!view) return null;
  const { list } = siblings(view.path);
  return stepFile(list, view.path, dir);
}

/** Opens the file `dir` steps away, if any: the buttons, Left and Right, and a page's arrows. */
function stepTo(dir: 1 | -1) {
  const p = stepPath(dir);
  if (!p) return;
  void openViewer(p, draw, view?.list ?? null);
  // A step from an HTML page took its frame away, and the focus with it: it stays in the viewer for the next step.
  const a = document.activeElement;
  if (!a || a === document.body || !a.isConnected) focusViewer();
}

/** Where open-file links stop being one list: a message, a decision, a card, a report. */
const LIST_ENDS = '[data-msg], [data-dec], section, article, li, dialog, #chat-ins';

/**
 * The viewer files of the list a link opening `p` is in, in the order shown (T-0558): from a Files tile, every file of
 * the tab (`files`, folded days too); else the open-file links around it up to the first group that holds another one.
 * Null when it is alone.
 */
export function shownList(el: HTMLElement, p: string, files: () => string[]): string[] | null {
  if (el.closest('#chat-ins .ftile')) {
    const { list, at } = viewSiblings(files(), p);
    return at >= 0 && list.length > 1 ? list : null;
  }
  const paths = (box: Element) => [...box.querySelectorAll<HTMLElement>('[data-action="open-file"][data-path]')].map((a) => a.dataset.path ?? '');
  for (let box: Element | null = el.parentElement; box; box = box.parentElement) {
    const { list, at } = viewSiblings(paths(box), p);
    if (at >= 0 && list.length > 1) return list;
    if (box.matches(LIST_ENDS)) break;
  }
  return null;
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
  return `<div class="findbar fv-find" data-key="fv-find" role="search" aria-label="${esc(t('files.find'))}"><label class="find-q">${sym('s-search')}<input id="fv-q" type="text" spellcheck="false" data-keep="fv-q" aria-label="${esc(t('files.find'))}" value="${esc(v.q)}"></label><span class="cnt" aria-live="polite">${findCount(v.cur, v.count)}</span><i class="vr"></i>${ub('find-step', 's-up', t('find.prev'), '', ' data-dir="-1"')}${ub('find-step', 's-up', t('find.next'), 'flip', ' data-dir="1"')}${ub('find', 's-x', t('find.close'))}</div>`;
}

function bodyHtml(v: View) {
  const f = v.file;
  if (!f) return `<div tabindex="-1" class="fv-main fv-state">${sym('s-spin')}<span>${esc(t('files.loading'))}</span></div>`;
  if (f.state !== 'ok') return `<div tabindex="-1" class="fv-main fv-state">${errLine(esc(t(f.state === 'big' ? 'files.tooBig' : 'files.cantRead')), '', '', false)}</div>`;
  if (f.kind === 'html') return `<div tabindex="-1" class="fv-main fv-pagebox"><iframe class="fv-page" sandbox="${PAGE_SANDBOX}" aria-label="${esc(fileName(v.path))}" src="${v.page ?? 'about:blank'}"></iframe></div>`;
  const d = v.doc!;
  // Drawn empty: fillDoc puts the file in once, and a draw of the panel (a Worker's update) never parses it again.
  const art = (cls: string) => `<article class="${cls}" data-fill data-key="fv:${f.mtime}:${esc(v.path)}"></article>`;
  if (f.kind !== 'md') return `<div tabindex="-1" class="fv-main">${d.note}${art(`fv-doc fv-code fv-${f.kind}`)}</div>`;
  const toc = d.toc.length ? `<nav class="fv-toc" aria-label="${esc(t('files.outline'))}">${d.toc.map((h) => `<a tabindex="0" role="link" class="lv${h.lv}" data-action="fv" data-fv="go" data-id="${h.id}">${h.html}</a>`).join('')}</nav>` : '';
  return `<div tabindex="-1" class="fv-main${v.toc && toc ? ' toc' : ''}">${toc}${art(`plan-md fv-md fv-doc${lazyBlocks(f.size) ? ' fv-lazy' : ''}`)}</div>`;
}

/* ---------- the file in its article (T-0558) ---------- */
// Put in once an article is drawn. A file in chunks starts as their plain text; the chunks on or near the screen are
// coloured as they come close, and the colours of ones far away go back to plain text (shared/docChunks.ts).

let filled: { art: HTMLElement; doc: Doc; chunks: HTMLElement[]; io: IntersectionObserver | null; painted: Set<number>; near: Set<number>; slice: number; fill: number; refind: boolean } | null = null;

function fillDoc() {
  const art = document.querySelector<HTMLElement>('#chat-ins .fv-doc[data-fill]');
  const d = view?.doc;
  if (!art || !d || (filled?.art === art && filled.doc === d)) return;
  dropFill();
  const f = filled = { art, doc: d, chunks: [] as HTMLElement[], io: null as IntersectionObserver | null, painted: new Set<number>(), near: new Set<number>(), slice: 0, fill: 0, refind: false };
  const c = d.chunks;
  if (!c) {
    const html = view?.file?.state === 'ok' && view.file.kind === 'json' ? jsonFolds(d.html, view.folds) : d.html;
    if (art.classList.contains('fv-lazy')) art.replaceChildren(blockGroups(html)); else art.innerHTML = html;
    return;
  }
  art.innerHTML = view?.file?.state === 'ok' && view.file.kind === 'diff' && c.paint ? '<div class="df-b u"></div>' : '';
  const box = art.firstElementChild as HTMLElement | null ?? art;
  if (c.paint) f.io = new IntersectionObserver(paintNear, { root: art.closest('.fv-main'), rootMargin: '100% 0px' });
  // In groups of chunks, a group skipped whole while far (a change around the viewer restyles the groups, not every
  // chunk), and as much text at a time as fillUntil says: the rest in the next task.
  let at = 0;
  const more = () => {
    if (filled !== f || !art.isConnected) return;
    const end = fillUntil(c, at);
    let html = '';
    for (let g = at; g < end; g += CHUNK_GROUP) {
      const last = Math.min(g + CHUNK_GROUP, end);
      let lines = 0;
      let part = '';
      for (let i = g; i < last; i++) { lines += c.lines[i]; part += `<div class="fv-ch" data-c="${i}" style="--n: ${c.lines[i]}">${esc(c.text(i))}</div>`; }
      html += `<div class="fv-chg" style="--n: ${lines}">${part}</div>`;
    }
    const n = box.children.length;
    box.insertAdjacentHTML('beforeend', html);
    for (const g of [...box.children].slice(n)) for (const el of g.children) { f.chunks.push(el as HTMLElement); f.io?.observe(el); }
    at = end;
    if (at < c.count) f.fill = window.setTimeout(more);
    else if (view?.find && view.q) markFind(false);
  };
  more();
}

/** The file put in last lets go of its observer, its timers and its nodes (the viewer closed or on another file). */
function dropFill() {
  if (!filled) return;
  filled.io?.disconnect();
  clearTimeout(filled.slice);
  clearTimeout(filled.fill);
  filled = null;
}

/** A long Markdown file's blocks in groups of MD_GROUP_BLOCKS, each laid out and styled only near the screen. */
function blockGroups(html: string): DocumentFragment {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const blocks = [...tpl.content.childNodes];
  const out = document.createDocumentFragment();
  for (let i = 0; i < blocks.length; i += MD_GROUP_BLOCKS) {
    const g = document.createElement('div');
    g.className = 'fv-mdc';
    const part = blocks.slice(i, i + MD_GROUP_BLOCKS);
    g.style.setProperty('--n', String(part.filter((b) => b.nodeType === Node.ELEMENT_NODE).length || 1));
    g.append(...part);
    out.append(g);
  }
  return out;
}

function paintNear(entries: IntersectionObserverEntry[]) {
  const f = filled;
  const c = f?.doc.chunks;
  if (!f?.art.isConnected || !c?.paint) return;
  for (const e of entries) {
    const i = Number((e.target as HTMLElement).dataset.c);
    if (e.isIntersecting) f.near.add(i); else f.near.delete(i);
  }
  paintSome();
}

/**
 * Colours the near chunks closest to the middle first, laid out one by one, for at most PAINT_SLICE_MS at a time;
 * the rest in the next task, so a screen of dense lines never blocks the window at once.
 */
function paintSome() {
  const f = filled;
  const c = f?.doc.chunks;
  if (!f?.art.isConnected || !c?.paint) return;
  clearTimeout(f.slice);
  f.slice = 0;
  const near = [...f.near];
  const mid = near.length ? (Math.min(...near) + Math.max(...near)) / 2 : 0;
  // A plain chunk where the selection starts or ends keeps its text node until the selection lets go of it.
  const sel = getSelection();
  const r = sel?.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0) : null;
  const ends = r ? [r.startContainer, r.endContainer] : [];
  const todo = near.filter((i) => !f.painted.has(i) && !ends.some((n) => f.chunks[i].contains(n))).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid));
  const t0 = performance.now();
  let changed = false;
  for (const i of todo) {
    if (changed && performance.now() - t0 > PAINT_SLICE_MS) { f.slice = window.setTimeout(paintSome); break; }
    const h = c.paint(i);
    if (h !== null) { f.chunks[i].innerHTML = h; f.chunks[i].getBoundingClientRect(); }
    f.painted.add(i);
    changed = true;
  }
  // A chunk the selection reaches keeps its nodes, so the selection does too.
  const held = new Set(r ? [...f.painted].filter((i) => r.intersectsNode(f.chunks[i])) : []);
  for (const i of chunksToPlain([...f.painted], [...f.near], held)) {
    f.chunks[i].textContent = c.text(i);
    f.painted.delete(i);
    changed = true;
  }
  // The found matches were ranges in the nodes just replaced: found again once, when the slices are done.
  if (changed) f.refind = true;
  if (f.refind && !f.slice && view?.find && view.q) { f.refind = false; markFind(false); }
}

/** Puts the focus in the viewer's text, so Up and Down scroll it and Left and Right step files (T-0558). */
export function focusViewer() {
  document.querySelector<HTMLElement>('#chat-ins .fv-main')?.focus({ preventScroll: true });
}

/** The viewer in place of the Files tab's list. */
export function viewerHtml(): string {
  const v = view!;
  queueMicrotask(fillDoc);
  if (v.find) requestAnimationFrame(() => markFind(false));
  return `<section class="fv" aria-label="${esc(fileName(v.path))}" style="--fvz: ${zoom / 100}">${headHtml(v)}${findHtml(v)}${bodyHtml(v)}</section>`;
}

/* ---------- the outline ---------- */

/** The outline's items, for the … menu it is in while the sidebar is too narrow for its column. */
export const outline = (): OutlineItem[] => view?.doc?.toc ?? [];

/** The outline is a column only in a wide viewer; a narrow one shows it as a menu (actions/files.ts). */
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
    // The text as one string, a line end between blocks: a match is the same in a plain chunk and in its colours
    // (T-0558), where a word can cross from one coloured span to the next.
    const nodes: Text[] = [];
    const starts: number[] = [];
    let text = '';
    let block: Element | null = null;
    const walk = document.createTreeWalker(art, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
      // Not a folded value's count or a diff's line numbers.
      if (!n.data || n.parentElement?.closest('.j-more, .ln')) continue;
      const b = n.parentElement?.closest(TEXT_BLOCKS) ?? null;
      if (nodes.length && b !== block) text += '\n';
      block = b;
      starts.push(text.length);
      nodes.push(n);
      text += n.data;
    }
    for (const [a, b] of matchRanges(text, words)) {
      const [i, x] = textAt(starts, a);
      const [j, y] = textAt(starts, b, true);
      const r = new Range();
      r.setStart(nodes[i], x);
      r.setEnd(nodes[j], y);
      ranges.push(r);
    }
  }
  view.count = ranges.length;
  view.cur = ranges.length ? Math.min(Math.max(view.cur, 0), ranges.length - 1) : 0;
  const cnt = document.querySelector('#chat-ins .fv-find .cnt');
  if (cnt) cnt.textContent = findCount(view.cur, view.count);
  if (!ranges.length) return;
  // Added one by one: a spread of a hundred thousand matches would overflow the stack.
  const all = new Highlight();
  for (const x of ranges) all.add(x);
  reg.set('fv-find', all);
  reg.set('fv-find-cur', new Highlight(ranges[view.cur]));
  if (!scroll) return;
  const cur = ranges[view.cur];
  const at = cur.startContainer.parentElement;
  // A match in a folded JSON value opens it, so it can be seen.
  for (let d = at?.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true;
  // Its own line in the middle, not its chunk's (a chunk is many lines).
  at?.scrollIntoView({ block: 'nearest' });
  const box = art?.closest<HTMLElement>('.fv-main');
  if (box) {
    const a = cur.getBoundingClientRect(), b = box.getBoundingClientRect();
    box.scrollTop += a.top - b.top - (b.height - a.height) / 2;
  }
}

/** The elements a line end of the text sits between, for find: a chunk, a diff row, a JSON row, a Markdown block. */
const TEXT_BLOCKS = '.fv-ch, .dr, .j-r, p, li, h1, h2, h3, h4, h5, h6, pre, td, th, blockquote, summary';

/** A viewer button: back, outline, find, stepping files or matches, an outline item. */
export function viewerAct(el: HTMLElement) {
  if (!view) return;
  const dir = Number(el.dataset.dir) === -1 ? -1 : 1;
  switch (el.dataset.fv) {
    case 'back': closeViewer(); draw(); return;
    case 'toc': view.toc = !view.toc; draw(); return;
    case 'go': goHeading(el.dataset.id ?? ''); return;
    case 'zoom': zoomViewer(Number(el.dataset.d) || 0); return;
    case 'step': stepTo(dir); return;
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
  // Left or Right the page did not use (PAGE_STEP); from a frame it only ever opens a sibling file.
  const s = stepIntent(e.data);
  if (s && viewerShown()) stepTo(s);
});

// Left and Right open the previous and next file (T-0558) while the viewer has the focus, or the window has none and
// the viewer was the last thing pressed; never from a field, an element that uses the arrows, or one that scrolls
// sideways (shared/fileView.ts fileStepKey). On the window, after every handler on the page, so a taken key stays taken.
let pressedIn = false;
document.addEventListener('pointerdown', (e) => { pressedIn = !!(e.target as Element | null)?.closest?.('#chat-ins .fv'); }, true);
const scrollsSideways = (from: Element, to: Element) => {
  for (let n: Element | null = from; n && n !== to.parentElement; n = n.parentElement) {
    const o = getComputedStyle(n).overflowX;
    if ((o === 'auto' || o === 'scroll') && n.scrollWidth > n.clientWidth) return true;
  }
  return false;
};
window.addEventListener('keydown', (e) => {
  const fv = fvEl();
  if (!view || !fv || !viewerShown()) return;
  const a = document.activeElement;
  const at = a && a !== document.body ? (fv.contains(a) ? a : null) : pressedIn ? fv : null;
  if (!at || at instanceof HTMLIFrameElement) return;
  const dir = fileStepKey({
    key: e.key, alt: e.altKey, ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey, composing: imeKey(e), prevented: e.defaultPrevented,
    owned: !!at.closest(ARROW_OWNERS), sideways: scrollsSideways(at, fv),
  });
  if (!dir) return;
  e.preventDefault();
  stepTo(dir);
});
