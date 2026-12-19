// The right sidebar's Files tab (item 8 of T-0215, decision 321): every file the Workers reported (Task.files),
// newest first, in a group a task, with a search. Each file is a tile with a preview (T-0300, shared/filePreview.ts):
// it opens its file (an image in the app's viewer, a Markdown or HTML report in the sidebar's, ui/fileView.ts); its buttons show it in its folder or copy its path. A file that
// is gone is dimmed and does not open.
import { fileEntries, fileName, filterFiles, groupFiles, type FileEntry } from '../../shared/fileList';
import { KIND_ICON, PreviewStore, fileExt, fileKind, fileMeta, previewHow, thumbName, type Preview } from '../../shared/filePreview';
import { sizeText } from '../../shared/diffView';
import { isImagePath, isLocalPath } from '../../shared/shots';
import { call, esc, nameHtml, paged, S, sym, t, ui, when } from './core';
import { copyBtnHtml } from './copy';
import { viewerHtml, viewing } from './fileView';
import { revealLabel } from './openWith';
import { placeAttached } from './shotview';
import { addTipCards } from './tip';

const PAGE_FILES = 60;

/** Paths found gone, and the ones asked about (gone or not), so each is asked once a launch. */
const missing = new Set<string>();
const asked = new Set<string>();
let asking = false;
/** Rows came on screen while a check ran: draw again after it, so they are asked too. */
let again = false;

/** Asks main which of the rows on screen are gone, then draws the tab again if any is. */
function checkMissing(list: FileEntry[], redraw: () => void) {
  const ask = list.map((f) => f.path).filter((p) => !asked.has(p));
  if (!ask.length) return;
  if (asking) { again = true; return; }
  asking = true;
  for (const p of ask) asked.add(p);
  void call<string[]>('files:missing', ask).catch(() => [] as string[]).then((gone) => {
    asking = false;
    for (const p of gone ?? []) missing.add(p);
    // Draw again when some are gone, or when rows came on screen (a new page) while this was asked.
    const more = again;
    again = false;
    if (ui.insTab === 'files' && (gone?.length || more)) redraw();
  });
}

const previews = new PreviewStore();

/** A tile's box while its preview is on its way, or when this file has none. */
function stateBox(state: 'load' | 'na') {
  const label = t(state === 'load' ? 'files.loading' : 'files.noPreview');
  return `<div class="pv ${state}" role="img" aria-label="${esc(label)}" data-tip="${esc(label)}">${sym(state === 'load' ? 's-spin' : 's-eyeoff')}</div>`;
}

/** A tile's preview box: the picture, the first lines or rows, a state (loading, none for this file), or the kind's icon. */
function pvHtml(f: FileEntry, gone: boolean) {
  const kind = fileKind(f.path);
  const v = gone ? undefined : previews.get(f.path);
  if (!gone && previews.loading(f.path)) return stateBox('load');
  if (v?.state === 'na') return stateBox('na');
  if (v?.state === 'ok' && (v.how === 'image' || v.how === 'page')) return `<div class="pv pic ${v.how}"><img src="${esc(v.url)}" alt="" draggable="false" decoding="async"></div>`;
  if (v?.state === 'ok') return `<div class="pv"><div class="fmini">${bodyHtml(v, 8, 5)}</div></div>`;
  const ext = fileExt(f.path);
  return `<div class="pv">${sym(KIND_ICON[kind])}${ext ? `<span class="ext">${esc(ext.toUpperCase().slice(0, 6))}</span>` : ''}</div>`;
}

/** Text as its first lines (a Markdown heading stands out), a table as its first rows under its header. */
function bodyHtml(v: Extract<Preview, { how: 'text' | 'table' }>, lines: number, rows: number) {
  if (v.how === 'table') return `<table class="mt">${v.rows.slice(0, rows).map((r, i) => `<tr>${r.map((c) => (i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`)).join('')}</tr>`).join('')}</table>`;
  return `<pre class="ftx">${v.lines.slice(0, lines).map((l) => (l.startsWith('#') ? `<b>${esc(l)}</b>` : esc(l))).join('\n')}</pre>`;
}

const folderOf = (p: string) => p.slice(0, Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1);

/** The hover card of a tile (the tooltip's card, #338): the preview larger, the name, its folder, its kind and size. */
function cardHtml(p: string) {
  const v = previews.get(p);
  const state = (cls: string, icon: string) => `<div class="fpp state ${cls}">${sym(icon)}</div>`;
  const pv = previewHow(p) === 'none' || v?.state === 'none' ? ''
    : !v ? state('load', 's-spin')
      : v.state === 'na' ? state('na', 's-eyeoff')
        : v.state !== 'ok' ? ''
          : v.how === 'image' || v.how === 'page' ? `<div class="fpp art ${v.how}" data-path="${esc(p)}"><img src="${esc(v.url)}" alt="" draggable="false"></div>`
            : `<div class="fpp txt">${bodyHtml(v, 9, 9)}</div>`;
  const meta = fileMeta(p, typeof v?.size === 'number' ? sizeText(v.size) : null);
  return `${pv}<div class="pi"><b class="nm">${nameHtml(fileName(p))}</b><span class="pd">${esc(folderOf(p))}</span>${meta ? `<span class="pmeta">${esc(meta)}</span>` : ''}</div>`;
}

addTipCards((key) => (key.startsWith('file:') ? cardHtml(key.slice(5)) : ''));

function tileHtml(f: FileEntry, task: string[]) {
  const gone = missing.has(f.path);
  const img = isImagePath(f.path) && isLocalPath(f.path);
  // An image opens in the viewer with its task's other images a step away; a report in the sidebar (app.ts open-file).
  const open = gone ? '' : img ? ` data-action="shot-open" data-key="files:${esc(f.taskId)}"` : ' data-action="open-file"';
  if (img && !gone) placeAttached(task, `files:${f.taskId}`);
  const acts = `<span class="facts">${gone ? `<i class="pill">${t('files.gone')}</i>` : `<button type="button" class="btn btn-icon btn-sm f-act" data-action="reveal" data-path="${esc(f.path)}" data-tip="${esc(revealLabel())}" aria-label="${esc(revealLabel())}">${sym('s-folder')}</button>`}${copyBtnHtml('file-copy', `file:${f.path}`, t('open.copyPath'), 'btn btn-icon btn-sm f-act', ` data-path="${esc(f.path)}"`)}</span>`;
  // A file that is there says itself on its card; one that is gone keeps its path as a line.
  const tip = gone ? ` aria-disabled="true" data-tip="${esc(f.path)}"` : ` data-tip-card="file:${esc(f.path)}"`;
  const ask = !gone && previews.wants(f.path) ? ' data-pv' : '';
  return `<div class="ftile${gone ? ' gone' : ''}" role="button" tabindex="-1"${open} data-path="${esc(f.path)}" data-task="${esc(f.taskId)}" data-worker="${esc(f.workerId ?? '')}" data-ctx="file" data-nav="file:${esc(f.path)}" data-focus="file-${esc(f.path)}"${tip}${ask}>${pvHtml(f, gone)}<div class="tn"><b class="nm">${nameHtml(f.name)}</b><span>${sym(KIND_ICON[fileKind(f.path)])}<span>${esc([f.workerId ?? '', when(f.at)].filter(Boolean).join(' · '))}</span></span></div>${acts}</div>`;
}

let seen: IntersectionObserver | null = null;
/** The box the tiles scroll in, which `seen` watches them against: it is made anew when the tab is. */
let seenIn: Element | null = null;
let watching = 0;

/** Asks main for the preview of one tile that came on screen, then draws that tile's box again (not the tab). */
function ask(p: string) {
  if (!previews.wants(p)) return;
  previews.begin(p);
  void call<Preview>('files:preview', p).catch((): Preview => ({ state: 'na', size: null })).then((v) => {
    if (!previews.set(p, v ?? { state: 'na', size: null })) return;
    const f = fileEntries(S?.tasks ?? []).find((x) => x.path === p);
    if (!f) return;
    for (const box of document.querySelectorAll<HTMLElement>('#chat-ins .ftile > .pv')) {
      const tile = box.parentElement!;
      if (tile.dataset.path === p) { box.outerHTML = pvHtml(f, tile.classList.contains('gone')); tile.removeAttribute('data-pv'); }
    }
  });
}

/** Watches the tiles that still need a preview: each is asked about once it is on screen, or close to it. */
function watchTiles() {
  cancelAnimationFrame(watching);
  watching = requestAnimationFrame(() => {
    const box = document.querySelector('#chat-ins .ins-body');
    if (!seen || seenIn !== box) {
      seen?.disconnect();
      seenIn = box;
      // A row past the fold is asked about too, so scrolling on does not show it loading.
      seen = new IntersectionObserver((entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          seen?.unobserve(e.target);
          ask((e.target as HTMLElement).dataset.path ?? '');
        }
      }, { root: box, rootMargin: '160px 0px' });
    }
    seen.disconnect();
    for (const tile of document.querySelectorAll('#chat-ins .ftile[data-pv]')) seen.observe(tile);
  });
}

/** The files whose kept picture failed and were asked for again: a second failure is "no preview", not another ask. */
const reasked = new Set<string>();

// A kept picture that is gone (pruned, or the folder was emptied): the tile asks again and shows its state meanwhile.
document.addEventListener('error', (e) => {
  const img = e.target instanceof HTMLImageElement ? e.target : null;
  // The hover card's larger picture is the same kept file: the card is drawn again from what the tile gets.
  const card = img?.closest<HTMLElement>('#tip .fpp');
  const p = (card ?? img?.closest<HTMLElement>('#chat-ins .ftile'))?.dataset.path;
  const had = p ? previews.get(p) : undefined;
  if (!img || !p || had?.state !== 'ok' || (had.how !== 'image' && had.how !== 'page')) return;
  // The file itself did not load as a picture: asking again would only fail again.
  if (thumbName(had.url) === null || reasked.has(had.url)) { previews.set(p, { state: 'na', size: had.size }); if (!card) img.parentElement!.outerHTML = stateBox('na'); return; }
  reasked.add(had.url);
  previews.drop(p);
  if (card) { img.remove(); const pv = document.querySelector<HTMLElement>(`#chat-ins .ftile[data-path="${CSS.escape(p)}"] .pv`); if (pv) pv.outerHTML = stateBox('load'); } else img.parentElement!.outerHTML = stateBox('load');
  ask(p);
}, true);

export function filesHtml(redraw: () => void) {
  // A report opened in the viewer (T-0502) shows in place of the list, until its back button.
  if (viewing()) return viewerHtml();
  const s = S!;
  const all = fileEntries(s.tasks);
  const list = filterFiles(all, ui.filesQ);
  const search = `<label class="search ssearch fsearch">${sym('s-search')}<input id="files-q" type="search" data-keep="files-q" placeholder="${t('set.search')}" aria-label="${t('files.search')}" value="${esc(ui.filesQ)}"></label>`;
  const head = `<div class="files-h">${search}<div class="ins-h"><span class="gap"></span><small id="files-count">${list.length}</small></div></div>`;
  if (!all.length) return `${head}<div class="allclear"><svg class="big" aria-hidden="true"><use href="#s-doc"/></svg><b>${t('files.empty')}</b></div>`;
  if (!list.length) return `${head}<div class="allclear"><b>${t('search.none')}</b></div>`;
  const shown = paged('files', list, PAGE_FILES);
  checkMissing(shown.items, redraw);
  const byTask = new Map<string, string[]>();
  for (const x of s.tasks) byTask.set(x.id, x.files);
  const groups = groupFiles(shown.items);
  watchTiles();
  return head + groups.map((g) => `<div class="sect"><div class="ins-h"><b role="heading" aria-level="2"><span class="fg-id">${esc(g.key)}</span> ${esc(g.title)}</b><span class="gap"></span><small>${g.items.length}</small></div><div class="fgrid">${g.items.map((f) => tileHtml(f, byTask.get(f.taskId) ?? [])).join('')}</div></div>`).join('') + shown.more;
}

/** The tab was opened: files may have gone since they were asked about. */
export function recheckFiles() {
  asked.clear();
  missing.clear();
  // What is held still shows; each tile asks again once, and is drawn again only if its file changed.
  previews.stale();
}
