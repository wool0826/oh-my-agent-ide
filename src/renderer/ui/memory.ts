// The Memory view.
import { emptyLine, emptyView, markedHtml } from './viewParts';
import { matchParts } from '../../shared/quickInput';
import { searchWords } from '../../shared/searchWords';
import type { MemoryFile, MemoryHits } from '../../shared/types';
import { type Key } from '../../shared/i18n';
import { PAGE } from '../../shared/paging';
import { VIEW_ICON } from '../../shared/iconRoles';
import { budgetLabel } from '../../shared/memoryBudget';
import { ruleFile } from '../../shared/memoryTopics';
import { repoLessons } from '../../shared/skillPr';
import { Kept } from '../../shared/drafts';
import { keepAdded } from '../../shared/memoryEdit';
import { $, ago, call, esc, hhmm, ic, moreBtn, patchInto, pillTone, S, scrollQuietly, sym, t, toast, tryCall, ui } from './core';

/** What the last sync with the remote did: "Synced, 2m, 3 in · 1 out", or the failure and the commits that wait. */
export function memSyncDetail() {
  const m = S!.memorySync;
  if (m.state === 'error') return m.pending ? t('mem.sync.pending', { n: m.pending }) : '';
  if (m.state !== 'ok' || !m.at) return '';
  return m.pulled || m.pushed ? `${ago(m.at)} · ${t('mem.sync.counts', { in: m.pulled, out: m.pushed })}` : ago(m.at);
}

/** The sync status in Settings (a row under the remote's address) and in the Memory view's header (a pill). */
export function renderMemSync() {
  const m = S!.memorySync;
  const detail = memSyncDetail();
  const pill = $('#mem-sync');
  if (pill) {
    const tn = m.state === 'ok' ? 'success' : m.state === 'error' ? 'warning' : m.state === 'syncing' ? 'accent' : '';
    const label = !m.remote ? t('mem.sync.off') : m.state === 'off' ? '' : t(`mem.sync.${m.state}` as Key);
    patchInto(pill, label ? `<span class="pill"${pillTone(tn)}${m.error ? ` data-tip="${esc(m.error)}" data-tip-kind="warn"` : ''}>${esc(detail ? `${label} · ${detail}` : label)}</span>` : '');
  }
  const row = document.getElementById('set-msync');
  if (!row) return;
  row.hidden = !m.remote || m.state === 'off';
  if (row.hidden) { patchInto(row, ''); return; }
  const glyph = m.state === 'ok' ? sym('s-check', 'c-done') : m.state === 'error' ? sym('s-alert', 'c-wait') : ic('run');
  const busy = m.state === 'syncing';
  patchInto(row, `<div class="srow"><span class="msync${m.state === 'error' ? ' bad' : ''}">${glyph}<b>${t(`mem.sync.${m.state}` as Key)}</b><span>${esc(detail)}</span></span><button class="btn" data-action="mem-sync"${busy ? ' disabled' : ''}>${t(m.state === 'error' ? 'mem.sync.retry' : 'mem.sync.now')}</button></div>${m.error ? `<div class="msync-err">${esc(m.error)}</div>` : ''}`);
}

/**
 * An edit not saved yet, kept while another memory file is open (T-0631): the text, the file's text it was typed on, and
 * whether a tidy is part of it.
 */
interface MemDraft { text: string; base: string; tidied: boolean }
const drafts = new Kept<MemDraft>((d) => d.text === d.base);

/** As the editor holds it (a textarea keeps \n only), so the text read and the text typed compare. */
const asTyped = (text: string) => text.replace(/\r\n?/g, '\n');

/** Another file in the editor: the edit of the one it leaves is kept, and comes back once its file is read again. */
export function swapMemFile(from: string | null, to: string | null) {
  if (from && ui.memDirty) drafts.put(from, { text: ui.memText, base: ui.memBase, tidied: ui.memTidy?.before !== undefined });
  ui.memText = '';
  ui.memBase = '';
  ui.memDirty = false;
  ui.memLoaded = false;
  ui.memFail.file = false;
  ui.memTidy = null;
  if (to) void readMemFile(to);
}

/** Reads the open file into the editor, with the edit kept for it: what came into the file meanwhile is in the text too. */
export async function readMemFile(id: string) {
  const read = await call<string>('memory:read', id);
  if (ui.memSel !== id || ui.memDirty) return;
  // Not read: the editor stays read-only, so an empty text is not saved over the file. A kept edit is shown all the
  // same; its save goes by the text it was typed on.
  if (read === undefined && !drafts.has(id)) {
    if (!ui.memLoaded) { ui.memFail.file = true; renderMemory(); }
    return;
  }
  ui.memFail.file = false;
  const d = drafts.take(id);
  const now = read === undefined ? d!.base : asTyped(read);
  ui.memBase = now;
  ui.memText = d ? keepAdded(d.base, now, d.text) : now;
  ui.memDirty = ui.memText !== now;
  if (d?.tidied && ui.memDirty) ui.memTidy = { path: id, before: now };
  ui.memLoaded = true;
  renderMemory();
  // Nothing of the change fits into the edit (the file emptied, its lines in another order): Save would write over it.
  if (d && now !== d.base) toast(t(ui.memDirty && ui.memText === d.text ? 'mem.changed' : 'mem.merged'));
}

/** Save: the editor's text goes into the open file, with what came into the file since it was read. */
export async function saveMemFile() {
  const path = ui.memSel;
  // Not before the file came: the empty editor is not its text.
  if (!path || !ui.memLoaded) return;
  const saved = ui.memText = $<HTMLTextAreaElement>('#mem-edit').value;
  const r = await tryCall<string>('memory:write', path, saved, ui.memBase);
  // Not saved: what was typed stays an edit, to save again.
  if (!r.ok) { toast(r.error, true); return; }
  if (ui.memSel === path && ui.memLoaded) {
    // The editor shows what was written, with what came into the file meanwhile. What was typed while it was being
    // written stays an edit, of the text it was typed on.
    ui.memBase = ui.memText === saved ? r.v : saved;
    if (ui.memText === saved) { ui.memText = r.v; ui.memDirty = false; ui.memTidy = null; }
    // At once: a key pressed before the editor has the new text would make an edit of the old one.
    renderMemory();
  } else {
    // Another file was opened meanwhile: the same for the edit kept for this one, which is blank once it is all saved.
    const d = drafts.peek(path);
    if (d) drafts.put(path, { ...d, base: saved });
  }
  toast(t(r.v === saved ? 'toast.memSaved' : 'mem.savedMerged'));
  void loadMemory();
}

export async function loadMemory() {
  const files = await call<MemoryFile[]>('memory:list');
  ui.memFail.list = !files;
  // Not read again: the list stays as it was.
  if (files) ui.memFiles = files;
  renderMemory();
}

/** Search memory: a new query's first page, or (`offset`, the hits shown) the page after them. */
export async function searchMem(q: string, offset = 0) {
  ui.memQ = q;
  if (!q) { ui.memHits = null; ui.memTotal = 0; renderMemory(); return; }
  const r = await call<MemoryHits>('memory:search', q, offset);
  // A newer query, or the same page asked twice: this answer is stale.
  if (ui.memQ !== q || (offset && offset !== ui.memHits?.length)) return;
  // Each page is a fresh search, so a memory file edited between pages can shift a hit into the next page: skip repeats.
  const kept = offset ? ui.memHits ?? [] : [];
  const seen = new Set(kept.map((h) => `${h.path}:${h.line}`));
  ui.memHits = [...kept, ...(r?.hits ?? []).filter((h) => !seen.has(`${h.path}:${h.line}`))];
  ui.memTotal = r?.total ?? ui.memHits.length;
  if (!offset) scrollQuietly($('#mem-list'), 0);
  renderMemory();
}

/** Characters against the digest budget; over it, in the warning color (the oldest entries stay out of digests). */
function budgetCell(f: MemoryFile) {
  const label = budgetLabel(f.chars, f.budget);
  return label ? `<span class="mbud${f.budget !== null && f.chars > f.budget ? ' over' : ''}">${label}</span>` : '';
}

export function memIcon(kind: MemoryFile['kind']) {
  return kind === 'preference' ? ic('pref', 'star') : kind === 'repo' ? ic('repo', 'box') : kind === 'decision' ? ic('done') : ic('doc', 'doc');
}

export function renderMemory() {
  const list = $('#mem-list');
  if (ui.memHits) {
    const words = searchWords(ui.memQ);
    list.innerHTML = ui.memHits.length
      ? ui.memHits.map((h) => `<div tabindex="0" role="button" class="hit" data-action="mem-select" data-id="${esc(h.path)}"><small>${esc(h.path)}:${h.line}</small><span>${markedHtml(matchParts(h.text, words))}</span></div>`).join('') + moreBtn('mem-hits', ui.memTotal - ui.memHits.length, PAGE.memHits)
      : emptyLine(t('search.none'));
  } else if (!ui.memFiles) {
    list.innerHTML = ui.memFail.list ? emptyView(VIEW_ICON.memory, t('mem.readFailed')) : emptyLine(t('page.loading'));
  } else {
    list.innerHTML = ui.memFiles.map((f) => `<div tabindex="0" role="button" class="li${ui.memSel === f.path ? ' sel' : ''}" data-action="mem-select" data-id="${esc(f.path)}">${memIcon(f.kind)}<span class="m"><b>${esc(f.title)}</b><span>${esc(f.path)}</span></span><span class="r">${budgetCell(f)}${hhmm(f.updatedAt)}</span></div>`).join('')
      || emptyView(VIEW_ICON.memory, t('mem.emptyTitle'));
  }
  const ins = $('#mem-ins');
  if (!ui.memSel) {
    ins.innerHTML = `<div class="allclear"><svg class="big" aria-hidden="true"><use href="#${VIEW_ICON.memory}"/></svg><b>${t('mem.pickTitle')}</b></div>`;
    return;
  }
  const tidy = ui.memTidy?.path === ui.memSel ? ui.memTidy : null;
  const repo = ruleFile(ui.memSel)?.repo;
  const acts = `${tidyBtns(ui.memSel, tidy)}${repo ? promoteBtns(repo) : ''}<button class="btn btn-primary" data-action="mem-save"${ui.memLoaded ? '' : ' disabled'}>${t('save')}</button>`;
  // Read-only until the file came, and while a tidy is being written for it.
  const editable = ui.memLoaded && !tidy?.busy;
  const wait = ui.memLoaded ? '' : t(ui.memFail.file ? 'mem.readFailed' : 'page.loading');
  // The editor of the open file stays as it is (its text, caret and scroll); only its buttons follow the text.
  const edit = ins.querySelector<HTMLTextAreaElement>('#mem-edit');
  const act = ins.querySelector<HTMLElement>('.ins-act');
  if (edit && act && edit.dataset.id === ui.memSel && edit.readOnly === !editable) {
    if (edit.value !== ui.memText) putText(edit, ui.memText);
    if (act.innerHTML !== acts) act.innerHTML = acts;
    edit.placeholder = wait;
    return;
  }
  ins.innerHTML = `<div class="ins-h"><b role="heading" aria-level="2">${esc(ui.memSel)}</b></div>
    <textarea class="inp memedit" id="mem-edit" data-id="${esc(ui.memSel)}" aria-label="${esc(ui.memSel)}" placeholder="${esc(wait)}" spellcheck="false"${editable ? '' : ' readonly'}>${esc(ui.memText)}</textarea>
    <div class="ins-act">${acts}</div>`;
}

/** Another text for the open file (read again, or saved with what came into the file): the caret and the scroll stay. */
function putText(edit: HTMLTextAreaElement, text: string) {
  const { selectionStart, selectionEnd, scrollTop, value } = edit;
  // The caret stays before the same text: text put in above it moves it along.
  const moved = (at: number) => (text.startsWith(value.slice(0, at)) ? at : text.endsWith(value.slice(at)) ? text.length - (value.length - at) : Math.min(at, text.length));
  edit.value = text;
  edit.setSelectionRange(moved(selectionStart), moved(selectionEnd));
  edit.scrollTop = scrollTop;
}

/**
 * Tidy, on the preferences and repository notes, core and topics (T-0393): the model's shorter file goes into the editor, to Save or to
 * undo. Not while the editor holds edits of the user's own.
 */
function tidyBtns(rel: string, tidy: typeof ui.memTidy) {
  if (!ruleFile(rel)) return '';
  const undo = tidy?.before !== undefined && !tidy.busy
    ? `<button class="btn btn-icon" data-action="mem-untidy" aria-label="${t('mem.untidy')}" data-tip="${t('mem.untidy')}">${sym('s-undo')}</button>`
    : '';
  const off = tidy?.busy ? ' aria-busy="true" disabled' : !ui.memLoaded || (ui.memDirty && !tidy) ? ' disabled' : '';
  return `${undo}<button class="btn btn-icon" data-action="mem-tidy" aria-label="${t('mem.tidy')}" data-tip="${t('mem.tidy')}"${off}>${sym('s-sparkle')}</button>`;
}

/** Tidy the open file: its shorter text in the editor, not saved until Save. */
export async function tidyMemFile() {
  const rel = ui.memSel;
  if (!rel || !ruleFile(rel) || ui.memTidy?.busy || (ui.memDirty && ui.memTidy?.path !== rel)) return;
  // A second Tidy works on the file again, and its undo still goes back to the text before the first.
  const before = ui.memTidy?.path === rel && ui.memTidy.before !== undefined ? ui.memTidy.before : ui.memText;
  ui.memTidy = { path: rel, busy: true, before };
  renderMemory();
  const r = await tryCall<{ before: string; text: string }>('memory:tidy', rel);
  if (ui.memSel !== rel || ui.memTidy?.path !== rel) return;
  if (!r.ok) {
    ui.memTidy = before !== ui.memText ? { path: rel, before } : null;
    renderMemory();
    toast(r.error, true);
    return;
  }
  ui.memTidy = { path: rel, before };
  ui.memBase = r.v.before.replace(/\r\n?/g, '\n');
  ui.memText = r.v.text.replace(/\r\n?/g, '\n');
  ui.memDirty = true;
  renderMemory();
}

/** Undo a tidy not saved yet: the editor gets back the text it had before it. */
export function undoTidy() {
  const x = ui.memTidy;
  if (!x || x.busy || x.before === undefined || x.path !== ui.memSel) return;
  ui.memBase = ui.memText = x.before;
  ui.memDirty = false;
  ui.memTidy = null;
  renderMemory();
}

/** A repository's notes: the CLAUDE.md PR, and the skill PR when they hold saved lessons, here or in a topic file (ui/skillPr.ts). */
function promoteBtns(repo: string) {
  const topics = ui.memFiles?.some((f) => ruleFile(f.path)?.repo === repo && !!ruleFile(f.path)?.topic);
  const skill = topics || repoLessons(ui.memText).length
    ? `<button class="btn btn-icon" data-action="mem-skill" data-id="${esc(repo)}" aria-label="${t('mem.skill')}" data-tip="${t('mem.skill')}">${sym('s-bolt')}</button>`
    : '';
  return `${skill}<button class="btn" data-action="mem-promote" data-id="${esc(repo)}" data-tip="${t('mem.promoteHint')}">${t('mem.promote')}</button>`;
}
