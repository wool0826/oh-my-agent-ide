// A patch in the chat (T-0367): a reported `.diff` file opens in its result card, file by file, with the Changes tab's
// cards and lines that only read; a ```diff block in a message is drawn as diff lines. The rules are shared/diffText.ts
// and shared/diffView.ts; the lines are ui/diffView.ts's.
import { DIFF_LIMITS, diffTotals, hasLineNumbers, isDiffPath, parseDiffText, type DiffRead } from '../../shared/diffText';
import { bigFile, numberedLines, sizeText, type DiffLine } from '../../shared/diffView';
import { chunkedDoc, type ChunkedDoc } from '../../shared/docChunks';
import type { DiffFile } from '../../shared/types';
import { call, esc, sym, t } from './core';
import { bigHtml, binaryHtml, counts, foldHtml, readRows } from './diffView';

/** Each reported patch as main read it, by path; read once, the first time a card shows its chip. */
const reads = new Map<string, DiffRead | 'loading'>();
/** The patches open in a card, by card key and path; the files folded or opened by hand; big files drawn; cards showing every file. */
const shown = new Set<string>();
const folds = new Map<string, boolean>();
const bigs = new Set<string>();
const every = new Set<string>();
/** Code blocks folded or opened by hand, by their text's key. */
const codeFolds = new Map<string, boolean>();

const cardId = (key: string, path: string) => `${key}\n${path}`;
const fileId = (key: string, path: string, file: number) => `${key}\n${path}\n${file}`;
const at = (key: string, path: string) => `data-key="${esc(key)}" data-path="${esc(path)}"`;

/**
 * Reads a patch from main and draws its cards again. `again`: read it anew although it was read (a card opening it,
 * as a Worker may have written it since). A read that failed is not kept, so the next draw asks again.
 */
function load(path: string, again = false) {
  if (reads.has(path) && !again) return;
  if (!reads.has(path)) reads.set(path, 'loading');
  void call<DiffRead>('files:diff', path).then((v) => {
    reads.set(path, v ?? { state: 'none' });
    redraw(path);
  }, () => { if (reads.get(path) === 'loading') reads.delete(path); });
}

/** A file's lines that only read; numbered only when its hunks give numbers. */
function rowsHtml(f: DiffFile) {
  const lines = numberedLines(f.patch);
  return readRows(hasLineNumbers(f.patch) ? lines : lines.map((l) => ({ ...l, old: null, new: null })), f.path || 'x.diff');
}

const filesOf = (path: string): DiffFile[] | null => {
  const r = reads.get(path);
  return r && r !== 'loading' && r.state === 'ok' && r.files.length ? r.files : null;
};

/** After a chip: the patch's counts and the button that opens it in the card (its size alone when too big to read). */
function sumInner(key: string, path: string) {
  const r = reads.get(path);
  if (r && r !== 'loading' && r.state === 'big') return `<span class="n">${esc(sizeText(r.size))}</span>`;
  const files = filesOf(path);
  if (!files) return '';
  const open = shown.has(cardId(key, path));
  const label = t(open ? 'cdiff.hide' : 'cdiff.show');
  return `${counts(diffTotals(files))}<button type="button" class="btn btn-icon btn-sm btn-ghost dfold${open ? ' on' : ''}" data-action="cdiff" ${at(key, path)} aria-expanded="${open}" aria-label="${esc(label)}" data-tip="${esc(label)}">${sym('s-chev')}</button>`;
}

/** The chip's companion; empty (and hidden) until the patch is read, or when it holds none. */
export function diffSumHtml(key: string, path: string) {
  if (!isDiffPath(path)) return '';
  if (!reads.has(path)) queueMicrotask(() => load(path));
  return `<span class="dsum" ${at(key, path)}>${sumInner(key, path)}</span>`;
}

function fileHtml(key: string, path: string, f: DiffFile, i: number) {
  const id = fileId(key, path, i);
  const open = folds.get(id) ?? i === 0;
  const attrs = `data-action="cdiff-file" ${at(key, path)} data-i="${i}"`;
  let body = '';
  if (open) {
    if (!f.patch) body = binaryHtml();
    else if (bigFile(f) && !bigs.has(id)) body = bigHtml(f.bytes ?? f.patch.length, `data-action="cdiff-big" ${at(key, path)} data-i="${i}"`);
    else body = `<div class="df-b u">${rowsHtml(f)}</div>`;
  }
  return `<section class="df${open ? ' open' : ''}"><div class="df-h">${foldHtml(f, open, attrs)}${counts(f)}</div>${body}</section>`;
}

function stackInner(key: string, path: string) {
  const files = filesOf(path);
  if (!files || !shown.has(cardId(key, path))) return '';
  const all = every.has(cardId(key, path));
  const list = all ? files : files.slice(0, DIFF_LIMITS.cardFiles);
  const more = files.length - list.length;
  const moreRow = more ? `<div class="df dmore"><div class="df-big">${sym('s-doc')}<span>${esc(t('cdiff.more', { n: more }))}</span><button type="button" class="btn btn-icon" data-action="cdiff-all" ${at(key, path)} aria-label="${esc(t('diff.expand'))}" data-tip="${esc(t('diff.expand'))}">${sym('s-chev')}</button></div></div>` : '';
  return `<div class="dfs">${list.map((f, i) => fileHtml(key, path, f, i)).join('')}${moreRow}</div>`;
}

/** Under a card's chips: each open patch's files. */
export function diffStacksHtml(key: string, paths: string[]) {
  return paths.filter(isDiffPath).map((p) => `<div class="cdiff" ${at(key, p)}>${stackInner(key, p)}</div>`).join('');
}

/**
 * Draws a patch's companions and files again in every card that shows it (or in one card). A control of theirs that
 * had the focus (or `keep`, the one just pressed) hands it to the same control drawn anew; a control that is gone (a
 * drawn big file's Expand, a shown "+N" row) leaves it.
 */
function redraw(path: string, key?: string, keep?: HTMLElement) {
  const was = keep ?? (document.activeElement instanceof HTMLElement && document.activeElement.closest('.dsum, .cdiff') ? document.activeElement : null);
  const sel = (cls: string) => `.${cls}[data-path="${CSS.escape(path)}"]${key === undefined ? '' : `[data-key="${CSS.escape(key)}"]`}`;
  for (const el of document.querySelectorAll<HTMLElement>(sel('dsum'))) el.innerHTML = sumInner(el.dataset.key ?? '', path);
  for (const el of document.querySelectorAll<HTMLElement>(sel('cdiff'))) el.innerHTML = stackInner(el.dataset.key ?? '', path);
  const d = was?.dataset;
  if (!d?.action || was!.isConnected || d.path !== path) return;
  const i = d.i === undefined ? '' : `[data-i="${CSS.escape(d.i)}"]`;
  document.querySelector<HTMLElement>(`[data-action="${CSS.escape(d.action)}"][data-key="${CSS.escape(d.key ?? '')}"][data-path="${CSS.escape(path)}"]${i}`)?.focus();
}

/** The card's controls: open or close the patch, fold a file, draw a big file, show every file. */
export function diffAction(a: string, el: HTMLElement) {
  const key = el.dataset.key ?? '', path = el.dataset.path ?? '';
  const card = cardId(key, path);
  const i = Number(el.dataset.i);
  if (a === 'cdiff') {
    if (shown.has(card)) shown.delete(card);
    else { shown.add(card); load(path, true); }
  }
  else if (a === 'cdiff-file') folds.set(fileId(key, path, i), !(folds.get(fileId(key, path, i)) ?? i === 0));
  else if (a === 'cdiff-big') bigs.add(fileId(key, path, i));
  else if (a === 'cdiff-all') every.add(card);
  else return;
  redraw(path, key, el);
}

/* ---------- a ```diff block in a message ---------- */

/** A diff block's bar: its counts, a fold button when it is long, then the copy button the caller adds. */
export function diffCodeHead(code: string, id: string) {
  const files = parseDiffText(code);
  if (!files.length) return null;
  const n = diffTotals(files);
  const long = code.split('\n').length > DIFF_LIMITS.codeLines;
  const open = codeFolds.get(id) ?? !long;
  const label = t(open ? 'cdiff.hide' : 'cdiff.show');
  const fold = long ? `<button type="button" class="code-copy dfold${open ? ' on' : ''}" data-action="code-fold" data-id="${esc(id)}" aria-expanded="${open}" aria-label="${esc(label)}" data-tip="${esc(label)}">${sym('s-chev')}</button>` : '';
  return { label: `diff · ${counts(n)}`, fold, open };
}

/**
 * A diff block's lines: each file's path as a header row, then its lines with their numbers (none when its hunks give
 * none). Text that holds no patch is left as plain code. The code itself stays in a hidden `pre` for the copy button.
 */
export function diffCodeBody(code: string): string | null {
  const rows = diffRowsHtml(code);
  return rows === null ? null : `${rows}<pre hidden>${esc(code)}</pre>`;
}

/** A patch's lines as a diff block draws them, also the file viewer's (T-0507); null when the text holds no patch. */
export function diffRowsHtml(code: string): string | null {
  const files = parseDiffText(code);
  if (!files.length) return null;
  const rows = files.map((f) => (f.path ? headRow(f.path) : '') + (f.patch ? rowsHtml(f) : '')).join('');
  return `<div class="df-b u">${rows}</div>`;
}

const headRow = (p: string) => `<div class="dr h"><span class="ln"></span><span class="ln"></span><span class="dc">${esc(p)}</span></div>`;

/**
 * The same rows in chunks, for a long patch in the file viewer (T-0558, shared/docChunks.ts): a chunk's plain text is
 * its rows' lines (a file's path for its header row), and painted it is those rows. Null when the text holds no patch.
 */
export function diffRowChunks(code: string): ChunkedDoc | null {
  const files = parseDiffText(code);
  if (!files.length) return null;
  const rows: ({ head: string } | { file: number; line: DiffLine })[] = [];
  files.forEach((f, file) => {
    if (f.path) rows.push({ head: f.path });
    if (!f.patch) return;
    const nums = hasLineNumbers(f.patch);
    for (const l of numberedLines(f.patch)) rows.push({ file, line: nums ? l : { ...l, old: null, new: null } });
  });
  return chunkedDoc(rows.map((r) => ('head' in r ? r.head : r.line.text)), (c) => {
    let out = '';
    let seg: DiffLine[] = [];
    let at = -1;
    const flush = () => { if (seg.length) out += readRows(seg, files[at].path || 'x.diff'); seg = []; };
    for (let i = c.from; i < c.to; i++) {
      const r = rows[i];
      if ('head' in r) { flush(); out += headRow(r.head); continue; }
      if (r.file !== at) { flush(); at = r.file; }
      // Coloured by its place in the segment, which is the line's index here (not in its file's whole patch).
      seg.push({ ...r.line, i: seg.length });
    }
    flush();
    return out;
  });
}

/** Folds or opens a long diff block: its class and its button, kept for the next time it is drawn. */
export function foldCode(el: HTMLElement) {
  const id = el.dataset.id ?? '';
  const box = el.closest<HTMLElement>('.code');
  if (!box) return;
  const open = box.classList.contains('shut');
  codeFolds.set(id, open);
  box.classList.toggle('shut', !open);
  const label = t(open ? 'cdiff.hide' : 'cdiff.show');
  el.classList.toggle('on', open);
  el.setAttribute('aria-expanded', String(open));
  el.setAttribute('aria-label', label);
  el.dataset.tip = label;
}
