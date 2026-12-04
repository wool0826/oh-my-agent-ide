// The right sidebar's Files tab (item 8 of T-0215, decision 321): every file the Workers reported (Task.files),
// newest first, in a group a task that folds (T-0260), with a search. A row opens its file (an image in the app's
// viewer); its buttons show it in its folder or copy its path. A file that is gone is dimmed and does not open.
import { fileDay, fileEntries, filterFiles, groupFiles, type FileDay, type FileEntry, type FileGroup } from '../../shared/fileList';
import { handoutState, taskPill } from '../../shared/handouts';
import type { Key } from '../../shared/i18n';
import type { Task } from '../../shared/types';
import { isImagePath, isLocalPath } from '../../shared/shots';
import { call, esc, locale, nameHtml, paged, pillTone, S, sym, t, ui } from './core';
import { copyBtnHtml } from './copy';
import { revealLabel } from './openWith';
import { placeAttached } from './shotview';

const PAGE_FILES = 60;
const DAY_KEY: Partial<Record<FileDay, Key>> = { today: 'files.today', yesterday: 'files.yesterday' };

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

/** A group's day: Today or Yesterday, else its date. */
function dayText(at: string) {
  const key = DAY_KEY[fileDay(at, new Date())];
  return key ? t(key) : new Date(at).toLocaleDateString(locale(), { month: 'short', day: 'numeric' });
}

const timeText = (at: string) => new Date(at).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });

/** A task's heading: it folds its files; its id and title, Worker and day, where it stands, and its count. */
function groupHead(g: FileGroup, x: Task | undefined, open: boolean, waits: boolean, count: number) {
  const [tone, key] = x ? taskPill(x, handoutState(x, waits)) : ['', null];
  const meta = [g.workerId ?? '', dayText(g.at)].filter(Boolean).join(' · ');
  return `<div role="heading" aria-level="2"><button type="button" class="tg-h" data-action="files-fold" data-v="${esc(g.taskId)}" aria-expanded="${open}">${sym('s-chev', 'chev')}<span class="m"><b><span class="fg-id">${esc(g.taskId)}</span> ${esc(g.title)}</b><small>${esc(meta)}</small></span>${key ? `<span class="pill"${pillTone(tone)}>${esc(t(key))}</span>` : ''}<small class="n">${count}</small></button></div>`;
}

function rowHtml(f: FileEntry, task: string[]) {
  const gone = missing.has(f.path);
  const img = isImagePath(f.path) && isLocalPath(f.path);
  // An image opens in the viewer with its task's other images a step away; the rest open in their app.
  const open = gone ? '' : img ? ` data-action="shot-open" data-key="files:${esc(f.taskId)}"` : ' data-action="open-file"';
  if (img && !gone) placeAttached(task, `files:${f.taskId}`);
  const acts = `<span class="r">${gone ? `<i class="pill">${t('files.gone')}</i>` : `<button type="button" class="btn btn-icon btn-sm btn-ghost f-act" data-action="reveal" data-path="${esc(f.path)}" data-tip="${esc(revealLabel())}" aria-label="${esc(revealLabel())}">${sym('s-folder')}</button>`}${copyBtnHtml('file-copy', `file:${f.path}`, t('open.copyPath'), 'btn btn-icon btn-sm btn-ghost f-act', ` data-path="${esc(f.path)}"`)}</span>`;
  return `<div class="li frow${gone ? ' gone' : ''}" role="button" tabindex="-1"${open} data-path="${esc(f.path)}" data-task="${esc(f.taskId)}" data-worker="${esc(f.workerId ?? '')}" data-ctx="file" data-nav="file:${esc(f.path)}" data-focus="file-${esc(f.path)}"${gone ? ' aria-disabled="true"' : ''} data-tip="${esc(f.path)}">${sym(img ? 's-image' : 's-doc', 'ti')}<span class="m"><b class="nm">${nameHtml(f.name)}</b><span>${esc(timeText(f.at))}</span></span>${acts}</div>`;
}

export function filesHtml(redraw: () => void) {
  const s = S!;
  const all = fileEntries(s.tasks);
  const list = filterFiles(all, ui.filesQ);
  const search = `<label class="ssearch fsearch">${sym('s-search')}<input id="files-q" type="search" data-keep="files-q" placeholder="${t('set.search')}" aria-label="${t('files.search')}" value="${esc(ui.filesQ)}"></label>`;
  const head = `<div class="files-h">${search}<small id="files-count">${list.length}</small></div>`;
  if (!all.length) return `${head}<div class="allclear"><svg class="big" aria-hidden="true"><use href="#s-doc"/></svg><b>${t('files.empty')}</b></div>`;
  if (!list.length) return `${head}<div class="allclear"><b>${t('search.none')}</b></div>`;
  const shown = paged('files', list, PAGE_FILES);
  checkMissing(shown.items, redraw);
  const byTask = new Map<string, string[]>();
  for (const x of s.tasks) byTask.set(x.id, x.files);
  const tasks = new Map(s.tasks.map((x) => [x.id, x]));
  const pending = new Set(s.decisions.filter((d) => d.status === 'pending' && d.taskId).map((d) => d.taskId));
  // A task's count is of all its files found, not only of the ones on the pages shown so far.
  const counts = new Map<string, number>();
  for (const f of list) counts.set(f.taskId, (counts.get(f.taskId) ?? 0) + 1);
  return head + groupFiles(shown.items).map((g) => {
    const open = !ui.filesShut.has(g.taskId);
    const rows = open ? `<div class="group">${g.items.map((f) => rowHtml(f, byTask.get(f.taskId) ?? [])).join('')}</div>` : '';
    return `<div class="sect tg">${groupHead(g, tasks.get(g.taskId), open, pending.has(g.taskId), counts.get(g.taskId) ?? g.items.length)}${rows}</div>`;
  }).join('') + shown.more;
}

/** The tab was opened: files may have gone since they were asked about. */
export function recheckFiles() {
  asked.clear();
  missing.clear();
}

/** Folds or opens a task's files. */
export function foldFiles(taskId: string | undefined) {
  if (!taskId) return;
  if (!ui.filesShut.delete(taskId)) ui.filesShut.add(taskId);
}

