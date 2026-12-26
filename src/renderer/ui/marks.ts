// Bookmarks (item 5 of T-0215, decision 322): the badge on a bubble's corner (T-0302) and the button in a result card's foot, the B
// key, and the right sidebar's Bookmarks tab, which lists them by conversation and opens one at its message with a ring.
// The rules are in shared/bookmarks.ts; main keeps the list in bookmarks.jsonl (main/bookmarks.ts).
import { imeKey } from '../../shared/ime';
import { bookmarkExcerpt, bookmarkKey, filterBookmarks, groupBookmarks, type Bookmark, type BookmarkWho } from '../../shared/bookmarks';
import { $, call, esc, markReplyTarget, paged, S, sym, t, toast, ui, when } from './core';
import { layersOpen } from './layer';
import { jumpToChat } from './palette';
import { jumpLive, newJump, showLogLine } from './workers';

const PAGE_MARKS = 60;

/** What a bookmark button marks: a Bookmark without its id and time. */
export type MarkTarget = Omit<Bookmark, 'id' | 'at' | 'excerpt'> & { text: string };

/** The keys of the messages bookmarked (bookmarkKey), for the buttons' state. */
let keys = new Set<string>();
/** Where each Worker line was found in its log (-1: not found), asked once a launch. */
const lineAt = new Map<string, number>();
let asking = false;

function setMarks(list: Bookmark[]) {
  ui.marks = list;
  keys = new Set(list.map(bookmarkKey));
  syncMarkButtons();
}

export async function loadMarks() {
  const list = await call<Bookmark[]>('bookmarks:list');
  if (list) setMarks(list);
}

const label = (on: boolean) => t(on ? 'chat.unmark' : 'chat.mark');

/** The bookmark button for a message: `corner` is the badge inside a bubble, on its top corner; `foot` goes in a result card's foot. */
export function markBtnHtml(m: MarkTarget, kind: 'corner' | 'foot') {
  const excerpt = bookmarkExcerpt(m.text);
  if (!excerpt) return '';
  const { text: _text, ...rest } = m;
  const k = bookmarkKey(m);
  const on = keys.has(k);
  const corner = kind === 'corner';
  const cls = corner ? 'mcorner' : 'btn btn-icon btn-sm btn-ghost mbtn';
  return `<button type="button" class="${cls}" data-action="mark" data-mk="${esc(k)}" data-m="${esc(JSON.stringify({ ...rest, excerpt }))}" aria-pressed="${on}" data-tip="${label(on)}" data-tip-key="B" aria-label="${label(on)}">${sym(corner || !on ? 's-mark' : 's-mark-on')}</button>`;
}

/** Every bookmark button on screen as the list says. */
function syncMarkButtons() {
  for (const el of document.querySelectorAll<HTMLElement>('[data-action="mark"][data-mk]')) {
    const on = keys.has(el.dataset.mk ?? '');
    if (el.getAttribute('aria-pressed') === String(on)) continue;
    el.setAttribute('aria-pressed', String(on));
    el.setAttribute('aria-label', label(on));
    el.dataset.tip = label(on);
    // The corner badge keeps its outline: its filled shape once on is drawn by the CSS.
    if (!el.classList.contains('mcorner')) el.querySelector('use')?.setAttribute('href', on ? '#s-mark-on' : '#s-mark');
  }
}

/** The bookmark button was pressed: adds the bookmark, or takes it off. */
export async function toggleMark(el: HTMLElement) {
  let m: Partial<Bookmark>;
  try { m = JSON.parse(el.dataset.m ?? '{}') as Partial<Bookmark>; } catch { return; }
  const list = await call<Bookmark[]>('bookmarks:toggle', { ...m, id: crypto.randomUUID(), at: new Date().toISOString() });
  if (list) setMarks(list);
}

export async function removeMark(id: string) {
  const list = await call<Bookmark[]>('bookmarks:remove', id);
  if (list) setMarks(list);
}

/** A Worker's bookmark whose conversation or line is gone: listed, dimmed, and not opened. */
function gone(b: Bookmark) {
  if (b.box === 'chat') return false;
  return !S!.workers.some((w) => w.id === b.workerId) || lineAt.get(bookmarkKey(b)) === -1;
}

/** Asks main where the Worker lines on screen are, then draws the tab again if one is gone. */
function checkLines(list: Bookmark[], redraw: () => void) {
  if (asking) return;
  const ask = list.filter((b) => b.box === 'worker' && !lineAt.has(bookmarkKey(b)));
  if (!ask.length) return;
  asking = true;
  // Only an answer is kept: a call that failed is asked again on the next draw.
  void Promise.all(ask.map((b) => call<number>('worker:findLine', b.workerId, b.line).catch(() => undefined).then((i) => { if (typeof i === 'number') lineAt.set(bookmarkKey(b), i); }))).then(() => {
    asking = false;
    if (ui.insTab === 'mark') redraw();
  });
}

const WHO_ICON: Record<BookmarkWho, string> = { result: 's-check', dispatcher: 's-chat', worker: 's-cpu', user: 's-chat' };

function rowMeta(b: Bookmark) {
  const who = b.who === 'result' ? t('marks.result') : b.who === 'dispatcher' && b.box === 'worker' ? 'Dispatcher' : '';
  return [who, b.taskId ?? '', when(b.ts ?? b.at)].filter(Boolean).join(' · ');
}

function rowHtml(b: Bookmark) {
  const off = gone(b);
  const del = `<button type="button" class="btn btn-icon btn-sm btn-ghost f-act" data-action="mark-del" data-id="${esc(b.id)}" data-tip="${t('chat.unmark')}" aria-label="${t('chat.unmark')}">${sym('s-trash')}</button>`;
  return `<div class="li frow mrow${off ? ' gone' : ''}" role="button" tabindex="-1"${off ? ' aria-disabled="true"' : ' data-action="mark-open"'} data-id="${esc(b.id)}" data-nav="mark:${esc(b.id)}" data-focus="mark-${esc(b.id)}">${sym(WHO_ICON[b.who], 'ti')}<span class="m"><b>${esc(b.excerpt)}</b><span>${esc(rowMeta(b))}</span></span><span class="r">${off ? `<i class="pill">${t('marks.gone')}</i>` : ''}${del}</span></div>`;
}

export function marksHtml(redraw: () => void) {
  const list = filterBookmarks(ui.marks, ui.marksQ);
  const head = `<div class="files-h"><label class="search ssearch fsearch">${sym('s-search')}<input id="marks-q" type="search" data-keep="marks-q" placeholder="${t('set.search')}" aria-label="${t('marks.search')}" value="${esc(ui.marksQ)}"></label></div>`;
  if (!ui.marks.length) return `${head}<div class="allclear"><svg class="big" aria-hidden="true"><use href="#s-mark"/></svg><b>${t('marks.empty')}</b></div>`;
  if (!list.length) return `${head}<div class="allclear"><b>${t('search.none')}</b></div>`;
  const shown = paged('marks', list, PAGE_MARKS);
  checkLines(shown.items, redraw);
  return head + groupBookmarks(shown.items).map((g) => `<div class="sect"><div class="ins-h"><b role="heading" aria-level="2">${esc(g.box === 'chat' ? 'Dispatcher' : g.workerId ?? '')}</b><span class="gap"></span><small>${g.items.length}</small></div><div class="group">${g.items.map(rowHtml).join('')}</div></div>`).join('') + shown.more;
}

/** Rings the message a bookmark was opened at, until the next press anywhere. */
function ring(box: 'chat' | 'ws', src: string) {
  ui.markHit = { box, src };
  markReplyTarget(box);
}

/** Opens a bookmark's conversation at its message, ringed. False when the message is no longer there. */
export async function openMark(id: string, redraw: () => void): Promise<boolean> {
  const b = ui.marks.find((x) => x.id === id);
  if (!b) return false;
  if (b.box === 'chat') {
    const shown = b.chatId ? await jumpToChat(b.chatId) : false;
    // null: another jump, or the user went elsewhere, while the pages came.
    if (shown === null) return false;
    if (!shown) { toast(t('marks.gone'), true); return false; }
    ring('chat', b.who === 'result' && b.taskId ? `card:${b.taskId}` : b.chatId ?? '');
    return true;
  }
  const wid = b.workerId ?? '';
  const n = newJump();
  // Where the user was: a view or Worker left while the line is looked for ends the jump (T-0323).
  const from = `${ui.view}|${ui.wSel}`;
  const at = S!.workers.some((w) => w.id === wid) ? await call<number>('worker:findLine', wid, b.line) : -1;
  if (`${ui.view}|${ui.wSel}` !== from) return false;
  if (typeof at !== 'number') return false; // the call failed and said so
  lineAt.set(bookmarkKey(b), at);
  if (at < 0) { redraw(); return false; }
  if (!jumpLive(n) || (await showLogLine(wid, at, n)) === 'left') return false;
  // Its own button finds the line among others written at the same time.
  const el = $('#ws-thread').querySelector<HTMLElement>(`[data-action="mark"][data-mk="${CSS.escape(bookmarkKey(b))}"]`)?.closest<HTMLElement>('.bub');
  if (!el) { toast(t('marks.gone'), true); return false; }
  ring('ws', `log:${b.line?.ts ?? ''}`);
  el.scrollIntoView({ block: 'center' });
  return true;
}

/** B on a message, focused or under the pointer, bookmarks it; the next press anywhere takes the ring off. */
export function bindMarks() {
  let over: HTMLElement | null = null;
  for (const sel of ['#chat-thread', '#ws-thread']) {
    const th = $(sel);
    th.addEventListener('mouseover', (e) => { over = e.target as HTMLElement; });
    th.addEventListener('mouseleave', () => { over = null; });
  }
  document.addEventListener('keydown', (e) => {
    // Not through a layer (a screenshot, Settings, the palette, a dialog) to the message behind it.
    if (e.code !== 'KeyB' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || imeKey(e) || e.repeat || layersOpen()) return;
    const focus = document.activeElement as HTMLElement | null;
    if (focus?.matches('input, textarea, [contenteditable], [contenteditable] *')) return;
    const inThread = (el: HTMLElement | null) => (el?.closest('#chat-thread, #ws-thread') ? el : null);
    const from = inThread(focus) ?? (over?.isConnected ? inThread(over) : null);
    const msg = from?.closest<HTMLElement>('.bline, .attach, .bub.me');
    const btn = msg?.querySelector<HTMLElement>('[data-action="mark"]');
    if (!btn) return;
    e.preventDefault();
    btn.click();
  });
  document.addEventListener('pointerdown', () => {
    const hit = ui.markHit;
    if (!hit) return;
    ui.markHit = null;
    markReplyTarget(hit.box);
  }, true);
}
