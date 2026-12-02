// The right sidebar's Files tab (item 8 of T-0215, decision 321): every file the Workers reported (Task.files),
// newest first, in groups by date, Worker or task, with a search. A row opens its file (an image in the app's
// viewer); its buttons show it in its folder or copy its path. A file that is gone is dimmed and does not open.
import { FILE_GROUPS, fileDay, fileEntries, filterFiles, groupFiles, type FileDay, type FileEntry, type FileGroupBy } from '../../shared/fileList';
import type { Key } from '../../shared/i18n';
import { middleName } from '../../shared/middleName';
import { isImagePath, isLocalPath } from '../../shared/shots';
import { call, esc, locale, paged, S, sym, t, ui, when } from './core';
import { copyBtnHtml } from './copy';
import { revealLabel } from './openWith';
import { placeAttached } from './shotview';

const PAGE_FILES = 60;
/** The name's budget in characters: the row keeps room for its two buttons, so a longer name would lose its extension to the ellipsis. */
const NAME_BUDGET = 24;
const DAY_KEY: Record<FileDay, Key> = { today: 'files.today', yesterday: 'files.yesterday', week: 'files.week', older: 'files.older' };
const BY_KEY: Record<FileGroupBy, Key> = { date: 'files.byDate', worker: 'files.byWorker', task: 'files.byTask' };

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

function groupLabel(by: FileGroupBy, key: string, title?: string) {
  if (by === 'date') return esc(t(DAY_KEY[key as FileDay]));
  if (by === 'worker') return esc(key || t('files.noWorker'));
  return `<span class="fg-id">${esc(key)}</span> ${esc(title ?? '')}`;
}

/** What the row's second line says: what its group does not already. */
function rowMeta(f: FileEntry, by: FileGroupBy) {
  // Under Today or Yesterday the time alone; anywhere else the time today, the date before.
  const day = by === 'date' ? fileDay(f.at, new Date()) : null;
  const time = day === 'today' || day === 'yesterday' ? new Date(f.at).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }) : when(f.at);
  return [by === 'task' ? '' : f.taskId, by === 'worker' ? '' : f.workerId ?? '', time].filter(Boolean).join(' · ');
}

function rowHtml(f: FileEntry, by: FileGroupBy, task: string[]) {
  const gone = missing.has(f.path);
  const img = isImagePath(f.path) && isLocalPath(f.path);
  // An image opens in the viewer with its task's other images a step away; the rest open in their app.
  const open = gone ? '' : img ? ` data-action="shot-open" data-key="files:${esc(f.taskId)}"` : ' data-action="open-file"';
  if (img && !gone) placeAttached(task, `files:${f.taskId}`);
  const acts = `<span class="r">${gone ? `<i class="pill">${t('files.gone')}</i>` : `<button type="button" class="btn btn-icon btn-sm btn-ghost f-act" data-action="reveal" data-path="${esc(f.path)}" data-tip="${esc(revealLabel())}" aria-label="${esc(revealLabel())}">${sym('s-folder')}</button>`}${copyBtnHtml('file-copy', `file:${f.path}`, t('open.copyPath'), 'btn btn-icon btn-sm btn-ghost f-act', ` data-path="${esc(f.path)}"`)}</span>`;
  return `<div class="li frow${gone ? ' gone' : ''}" role="button" tabindex="-1"${open} data-path="${esc(f.path)}" data-task="${esc(f.taskId)}" data-worker="${esc(f.workerId ?? '')}" data-ctx="file" data-nav="file:${esc(f.path)}" data-focus="file-${esc(f.path)}"${gone ? ' aria-disabled="true"' : ''} data-tip="${esc(f.path)}">${sym(img ? 's-image' : 's-doc', 'ti')}<span class="m"><b>${esc(middleName(f.name, NAME_BUDGET))}</b><span>${esc(rowMeta(f, by))}</span></span>${acts}</div>`;
}

export function filesHtml(redraw: () => void) {
  const s = S!;
  const all = fileEntries(s.tasks);
  const list = filterFiles(all, ui.filesQ);
  const by = ui.filesBy;
  const search = `<label class="ssearch fsearch">${sym('s-search')}<input id="files-q" type="search" data-keep="files-q" placeholder="${t('set.search')}" aria-label="${t('files.search')}" value="${esc(ui.filesQ)}"></label>`;
  const seg = `<div class="seg files-by" role="group" aria-label="${t('files.by')}">${FILE_GROUPS.map((v) => `<button type="button" data-action="files-by" data-v="${v}" aria-pressed="${by === v}">${t(BY_KEY[v])}</button>`).join('')}</div>`;
  const head = `<div class="files-h">${search}<div class="ins-h">${seg}<span class="gap"></span><small id="files-count">${list.length}</small></div></div>`;
  if (!all.length) return `${head}<div class="allclear"><svg class="big" aria-hidden="true"><use href="#s-doc"/></svg><b>${t('files.empty')}</b></div>`;
  if (!list.length) return `${head}<div class="allclear"><b>${t('search.none')}</b></div>`;
  const shown = paged('files', list, PAGE_FILES);
  checkMissing(shown.items, redraw);
  const byTask = new Map<string, string[]>();
  for (const x of s.tasks) byTask.set(x.id, x.files);
  const groups = groupFiles(shown.items, by, new Date());
  return head + groups.map((g) => `<div class="sect"><div class="ins-h"><b role="heading" aria-level="2">${groupLabel(by, g.key, g.title)}</b><span class="gap"></span><small>${g.items.length}</small></div><div class="group">${g.items.map((f) => rowHtml(f, by, byTask.get(f.taskId) ?? [])).join('')}</div></div>`).join('') + shown.more;
}

/** The tab was opened: files may have gone since they were asked about. */
export function recheckFiles() {
  asked.clear();
  missing.clear();
}

export function setFilesBy(v: string | undefined) {
  if ((FILE_GROUPS as string[]).includes(v ?? '')) ui.filesBy = v as FileGroupBy;
}

