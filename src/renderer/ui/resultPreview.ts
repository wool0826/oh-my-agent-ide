// The files of a result card in the chat with their first lines or first screen (T-0689, shared/resultPreview.ts says
// which). A box has its full height before its preview is there, so a card does not grow under the reader; one whose
// file turns out to have none becomes the chip it was before.
import { fileKind, KIND_ICON, previewHow } from '../../shared/filePreview';
import type { ReportLink } from '../../shared/linkify';
import type { Published } from '../../shared/published';
import { RESULT_PREVIEW, resultPreviews, type PreviewItem } from '../../shared/resultPreview';
import { following } from '../../shared/trayRoom';
import { copyBtnHtml } from './copy';
import { base, esc, nameHtml, patchInto, sym, t, threadView, toEnd } from './core';
import { refreshFind } from './find';
import { PreviewFeed, previewTextHtml } from './previewFeed';
import { linkRowHtml, reportLinkHtml } from './reportLink';
import { fileChips } from './shotview';

interface Group { files: string[]; items: PreviewItem[]; chips: Set<string> }

/** The previews each card drew, by its key; those drawn long ago are forgotten first. */
const groups = new Map<string, Group>();
const KEPT = 400;

const feed = new PreviewFeed('card', redraw);

const thread = () => document.querySelector<HTMLElement>('#chat-thread');

function boxHtml({ path, link }: PreviewItem, many: boolean) {
  const v = feed.get(path);
  const p = esc(path);
  const n = many ? RESULT_PREVIEW.many : RESULT_PREVIEW.one;
  const body = v?.state !== 'ok' ? '' : v.how === 'image' || v.how === 'page' ? `<img src="${esc(v.url)}" alt="" draggable="false" decoding="async">` : previewTextHtml(v, n.lines, n.rows, path);
  const how = previewHow(path);
  const end = link ? reportLinkHtml(link) : copyBtnHtml('file-copy', `rpv:${path}`, t('open.copyPath'), 'btn btn-icon btn-sm btn-ghost', ` data-path="${p}"`);
  return `<div class="rpv${how === 'image' || how === 'page' ? ' pic' : ''}" data-action="open-file" data-path="${p}"><div class="rpv-h">${sym(KIND_ICON[fileKind(path)])}<a class="nm" role="link" tabindex="0" data-action="open-file" data-path="${p}" data-tip="${p}">${nameHtml(base(path))}</a>${end}</div><div class="rpv-b">${body}</div></div>`;
}

function groupHtml(key: string, g: Group) {
  const boxes: PreviewItem[] = [], links: ReportLink[] = [], chips = new Set(g.chips);
  for (const it of g.items) {
    const v = feed.get(it.path);
    if (!v || v.state === 'ok') { boxes.push(it); continue; }
    if (it.link) links.push(it.link);
    // Its link says it all when the file is gone.
    if (!it.link || v.size !== null) chips.add(it.path);
  }
  const many = g.items.length > 1;
  return `${boxes.length ? `<div class="rpvs${many ? ' many' : ''}">${boxes.map((x) => boxHtml(x, many)).join('')}</div>` : ''}${fileChips(g.files.filter((f) => chips.has(f)), key)}${links.map(linkRowHtml).join('')}`;
}

/**
 * A card's files (without its screenshots) and the links that are left for its links zone. `key` names the card;
 * `sole`: it is the only file of the card, whose preview needs no count over it. `rev`: when its task last reported, as
 * a later report may bring other files or write the same ones anew.
 */
export function resultFilesHtml(files: string[], links: readonly ReportLink[], said: readonly Published[] | undefined, key: string, sole: boolean, rev: string): { html: string; links: ReportLink[] } {
  const r = resultPreviews(files, links, said);
  groups.delete(key);
  if (!r.items.length) return { html: fileChips(files, key), links: r.links };
  const g: Group = { files, items: r.items, chips: new Set(r.chips) };
  groups.set(key, g);
  if (groups.size > KEPT) groups.delete(groups.keys().next().value!);
  return { html: `<div class="rprev${sole ? ' sole' : ''}" data-key="${esc(key)}" data-rev="${esc(rev)}">${groupHtml(key, g)}</div>`, links: r.links };
}

/** A file's preview came or changed: the cards that show it are drawn again there only, and the reader's place stays. */
function redraw(p: string) {
  const th = thread();
  if (!th) return;
  const follow = following(threadView(th)), height = th.scrollHeight;
  let any = false;
  for (const el of th.querySelectorAll<HTMLElement>('.rprev')) {
    const key = el.dataset.key!;
    const g = groups.get(key);
    if (!g?.items.some((x) => x.path === p)) continue;
    patchInto(el, groupHtml(key, g));
    any = true;
  }
  if (!any) return;
  if (follow && th.scrollHeight !== height) toEnd(th);
  refreshFind('chat-thread');
}

let seen: IntersectionObserver | null = null;
let seenIn: Element | null = null;
/** The card and report each watched element was drawn for, and those on screen now. */
let watched = new WeakMap<Element, { key: string; rev: string }>();
const onScreen = new Set<Element>();

const pathsOf = (el: Element) => groups.get(watched.get(el)?.key ?? '')?.items.map((x) => x.path) ?? [];

function moved(entries: IntersectionObserverEntry[]) {
  for (const e of entries) {
    if (e.isIntersecting) {
      onScreen.add(e.target);
      // Held or not, it is asked about each time it comes on screen: main looks whether the file changed.
      for (const p of pathsOf(e.target)) { feed.stale(p); feed.ask(p); }
    } else {
      onScreen.delete(e.target);
      const still = new Set([...onScreen].flatMap(pathsOf));
      for (const p of pathsOf(e.target)) if (!still.has(p)) feed.leave(p);
    }
  }
}

/** After a draw of the thread: its cards' files are asked about while they are on screen, or close to it. */
export function watchPreviews(th: HTMLElement) {
  if (!seen || seenIn !== th) {
    seen?.disconnect();
    onScreen.clear();
    watched = new WeakMap();
    seenIn = th;
    seen = new IntersectionObserver(moved, { root: th, rootMargin: '160px 0px' });
  }
  for (const el of onScreen) if (!el.isConnected) onScreen.delete(el);
  for (const el of th.querySelectorAll<HTMLElement>('.rprev')) {
    const key = el.dataset.key!, rev = el.dataset.rev!, was = watched.get(el);
    if (was?.key === key && was.rev === rev) continue;
    // An element that now shows another card, or a later report of its task, is asked about anew.
    if (was) seen.unobserve(el);
    watched.set(el, { key, rev });
    seen.observe(el);
  }
}

document.addEventListener('error', (e) => {
  const p = e.target instanceof HTMLImageElement ? e.target.closest<HTMLElement>('#chat-thread .rpv')?.dataset.path : undefined;
  if (p) feed.failed(p);
}, true);
