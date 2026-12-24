// The right sidebar's Files tab (item 8 of T-0215, decision 321): every file the Workers reported (Task.files),
// newest first by when each was made, a day a heading that folds and in it a group a task (T-0563), with a search. Each file is a tile with a preview (T-0300, shared/filePreview.ts):
// it opens its file (an image in the app's viewer, a Markdown or HTML report in the sidebar's, ui/fileView.ts); its buttons show it in its folder or copy its path. A file that
// is gone is dimmed and does not open.
import { FILE_DAYS_KEY, datedFiles, fileDays, fileDaysToStore, fileEntries, fileName, filesOrder, filterFiles, storedFileDays, type FileDay, type FileEntry, type FileGroup } from '../../shared/fileList';
import { KIND_ICON, PreviewStore, fileExt, fileKind, fileMeta, previewHow, thumbName, type Preview } from '../../shared/filePreview';
import { sizeText } from '../../shared/diffView';
import { isImagePath, isLocalPath } from '../../shared/shots';
import { dayDate, dayKey, dayStep, toMidnight } from '../../shared/today';
import { call, esc, locale, moreBtn, nameHtml, S, shownOf, sym, t, ui, when } from './core';
import { copyBtnHtml } from './copy';
import { viewerHtml, viewing } from './fileView';
import { revealLabel } from './openWith';
import { placeAttached } from './shotview';
import { addTipCards } from './tip';

const PAGE_FILES = 60;
/** The page of a day, or of the whole list with a search (null), as "Show more" keeps it (ui.pages). */
const pageKey = (day: string | null) => (day === null ? 'files' : `files:${day}`);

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

/** How many creation times are asked for in one call. */
const BORN_BATCH = 200;
/** When each file was made, by path, asked once a launch; null when it is not known. */
const born = new Map<string, string | null>();
let reading = false;

/** Reads the creation times the list still lacks, a batch at a time, then draws the tab again with all of them. */
async function readBorn(list: FileEntry[], redraw: () => void) {
  const ask = reading ? [] : list.map((f) => f.path).filter((p) => !born.has(p));
  if (!ask.length) return;
  reading = true;
  for (let i = 0; i < ask.length; i += BORN_BATCH) {
    const part = ask.slice(i, i + BORN_BATCH);
    const got = await call<(string | null)[]>('files:born', part).catch(() => null);
    part.forEach((p, j) => born.set(p, got?.[j] ?? null));
  }
  reading = false;
  if (ui.insTab === 'files') redraw();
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
  // An image opens in the viewer with its task's other images a step away; a report in the sidebar (actions/files.ts open-file).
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

/** The Today and Yesterday headings turn at midnight, with or without a change of state. */
let turn = 0, drawnOn = '', turned = () => {};
function midnight(now: Date, redraw: () => void) {
  drawnOn = dayKey(now);
  turned = () => { if (ui.insTab === 'files') redraw(); };
  clearTimeout(turn);
  turn = window.setTimeout(turned, toMidnight(now) + 1000);
}
// A timer stands still while the computer sleeps: coming back on another day draws the list again.
window.addEventListener('focus', () => { if (drawnOn && drawnOn !== dayKey(new Date())) turned(); });

/** A day's name and, beside it, the rest of its date: Today with its date, an earlier day with its weekday. */
function dayNames(key: string, now: Date): [string, string] {
  const d = dayDate(key);
  const write = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(locale(), o);
  const today = dayKey(now);
  if (key === today || key === dayStep(today, -1)) return [t(key === today ? 'files.today' : 'files.yesterday'), write({ weekday: 'short', month: 'short', day: 'numeric' })];
  return [write({ month: 'short', day: 'numeric', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) }), write({ weekday: 'short' })];
}

/** Keeps the days the user pressed, without those the list no longer has (shared/fileList.ts fileDaysToStore). */
function keepFileDays() {
  if (!S) return;
  const list = fileEntries(S.tasks);
  // A file whose creation time is not read yet is still at its task's day: nothing is dropped by that guess.
  const kept = fileDaysToStore(ui.fileDays, list.every((f) => born.has(f.path)) ? datedFiles(list, born) : null);
  ui.fileDays = storedFileDays(kept);
  try { localStorage.setItem(FILE_DAYS_KEY, kept); } catch { /* not kept */ }
}

/** Opens or folds a day from its heading, which keeps the focus and stays in view: folded from far down in it, its place is above. */
export function pickFileDay(el: HTMLElement, redraw: () => void) {
  const day = el.dataset.v ?? '', open = el.getAttribute('aria-expanded') !== 'true';
  // Without a search the press is kept across restarts; a fold during a search lasts as long as the search.
  if (!ui.filesQ.trim()) { ui.fileDays.set(day, open); keepFileDays(); }
  else if (open) ui.fileFolds.delete(day);
  else ui.fileFolds.add(day);
  redraw();
  const b = document.querySelector<HTMLElement>(`#chat-ins .fday-b[data-v="${day}"]`);
  b?.focus({ preventScroll: true });
  if (!open) b?.closest('.fdays')?.scrollIntoView({ block: 'nearest' });
}

export function filesHtml(redraw: () => void) {
  // A report opened in the viewer (T-0502) shows in place of the list, until its back button.
  if (viewing()) return viewerHtml();
  const s = S!;
  const all = datedFiles(fileEntries(s.tasks), born);
  void readBorn(all, redraw);
  const list = filterFiles(all, ui.filesQ);
  const search = `<label class="search ssearch fsearch">${sym('s-search')}<input id="files-q" type="search" data-keep="files-q" placeholder="${t('set.search')}" aria-label="${t('files.search')}" value="${esc(ui.filesQ)}"></label>`;
  const head = `<div class="files-h">${search}<div class="ins-h"><span class="gap"></span><small id="files-count">${list.length}</small></div></div>`;
  if (!all.length) return `${head}<div class="allclear"><svg class="big" aria-hidden="true"><use href="#s-doc"/></svg><b>${t('files.empty')}</b></div>`;
  if (!list.length) return `${head}<div class="allclear"><b>${t('search.none')}</b></div>`;
  const now = new Date();
  midnight(now, redraw);
  const { days, left } = fileDays(list, { now, picked: ui.fileDays, folded: ui.filesQ.trim() ? ui.fileFolds : null, shown: (day) => shownOf(pageKey(day), PAGE_FILES) });
  checkMissing(days.flatMap((d) => d.groups.flatMap((g) => g.items)), redraw);
  const byTask = new Map<string, string[]>();
  for (const x of s.tasks) byTask.set(x.id, x.files);
  watchTiles();
  const sect = (g: FileGroup) => `<div class="sect" data-key="${esc(g.key)}"><div class="ins-h"><b role="heading" aria-level="3"><span class="fg-id">${esc(g.key)}</span> ${esc(g.title)}</b><span class="gap"></span><small>${g.items.length}</small></div><div class="fgrid">${g.items.map((f) => tileHtml(f, byTask.get(f.taskId) ?? [])).join('')}</div></div>`;
  const dayHtml = (d: FileDay) => {
    const [name, date] = dayNames(d.key, now);
    const h = `<div class="fday" role="heading" aria-level="2"><button type="button" class="fday-b" data-action="files-day" data-v="${d.key}" data-focus="fday-${d.key}" aria-expanded="${d.open}">${sym('s-chev')}<b>${esc(name)}</b><span class="fday-d">${esc(date)}</span><span class="gap"></span><small>${d.n}</small></button></div>`;
    return `<div class="fdays" data-key="${d.key}">${h}${d.open ? `<div class="fday-in">${d.groups.map(sect).join('')}${moreBtn(pageKey(d.key), d.left, PAGE_FILES)}</div>` : ''}</div>`;
  };
  return `${head}<div class="fdl">${days.map(dayHtml).join('')}</div>${moreBtn(pageKey(null), left, PAGE_FILES)}`;
}

/** The tab's files with its search, in its order with every day open (T-0558): the viewer's Left and Right follow it. */
export const filesInOrder = (): string[] => (S ? filesOrder(filterFiles(datedFiles(fileEntries(S.tasks), born), ui.filesQ), new Date()) : []);

/** The tab was opened: files may have gone since they were asked about. */
export function recheckFiles() {
  asked.clear();
  missing.clear();
  // A file with no creation time may be back.
  for (const [p, at] of born) if (at === null) born.delete(p);
  // What is held still shows; each tile asks again once, and is drawn again only if its file changed.
  previews.stale();
}
