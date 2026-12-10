// The Memory view.
import type { MemoryFile, MemoryHits } from '../../shared/types';
import { type Key } from '../../shared/i18n';
import { PAGE } from '../../shared/paging';
import { budgetLabel } from '../../shared/memoryBudget';
import { repoLessons } from '../../shared/skillPr';
import { $, ago, call, esc, hhmm, ic, moreBtn, pillTone, S, scrollQuietly, sym, t, ui } from './core';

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
    pill.innerHTML = label ? `<span class="pill"${pillTone(tn)}${m.error ? ` data-tip="${esc(m.error)}" data-tip-kind="warn"` : ''}>${esc(detail ? `${label} · ${detail}` : label)}</span>` : '';
  }
  const row = document.getElementById('set-msync');
  if (!row) return;
  row.hidden = !m.remote || m.state === 'off';
  if (row.hidden) { row.innerHTML = ''; return; }
  const glyph = m.state === 'ok' ? sym('s-check', 'c-green') : m.state === 'error' ? sym('s-alert', 'c-orange') : ic('run');
  const busy = m.state === 'syncing';
  row.innerHTML = `<div class="srow"><span class="msync${m.state === 'error' ? ' bad' : ''}">${glyph}<b>${t(`mem.sync.${m.state}` as Key)}</b><span>${esc(detail)}</span></span><button class="btn" data-action="mem-sync"${busy ? ' disabled' : ''}>${t(m.state === 'error' ? 'mem.sync.retry' : 'mem.sync.now')}</button></div>${m.error ? `<div class="msync-err">${esc(m.error)}</div>` : ''}`;
}

export async function loadMemory() {
  ui.memFiles = (await call<MemoryFile[]>('memory:list')) ?? [];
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
    list.innerHTML = ui.memHits.length
      ? ui.memHits.map((h) => `<div tabindex="0" role="button" class="hit" data-action="mem-select" data-id="${esc(h.path)}"><small>${esc(h.path)}:${h.line}</small><span>${esc(h.text)}</span></div>`).join('') + moreBtn('mem-hits', ui.memTotal - ui.memHits.length, PAGE.memHits)
      : `<div class="empty-view"><span>${t('search.none')}</span></div>`;
  } else {
    list.innerHTML = ui.memFiles.map((f) => `<div tabindex="0" role="button" class="li${ui.memSel === f.path ? ' sel' : ''}" data-action="mem-select" data-id="${esc(f.path)}">${memIcon(f.kind)}<span class="m"><b>${esc(f.title)}</b><span>${esc(f.path)}</span></span><span class="r">${budgetCell(f)}${hhmm(f.updatedAt)}</span></div>`).join('')
      || `<div class="empty-view">${sym('s-sparkle')}<b>${t('mem.emptyTitle')}</b></div>`;
  }
  const ins = $('#mem-ins');
  if (!ui.memSel) {
    ins.innerHTML = `<div class="allclear"><svg class="big" aria-hidden="true"><use href="#s-sparkle"/></svg><b>${t('mem.pickTitle')}</b></div>`;
    return;
  }
  const acts = `${ui.memSel.startsWith('repos/') ? promoteBtns(ui.memSel.slice(6, -3)) : ''}<button class="btn btn-primary" data-action="mem-save">${t('save')}</button>`;
  // The editor of the open file stays as it is (its text, caret and scroll); only its buttons follow the text.
  const edit = ins.querySelector<HTMLTextAreaElement>('#mem-edit');
  const act = ins.querySelector<HTMLElement>('.ins-act');
  if (edit && act && edit.dataset.id === ui.memSel && edit.value === ui.memText && edit.readOnly === !ui.memLoaded) {
    if (act.innerHTML !== acts) act.innerHTML = acts;
    return;
  }
  ins.innerHTML = `<div class="ins-h"><b role="heading" aria-level="2">${esc(ui.memSel)}</b></div>
    <textarea class="inp memedit" id="mem-edit" data-id="${esc(ui.memSel)}" aria-label="${esc(ui.memSel)}" spellcheck="false"${ui.memLoaded ? '' : ' readonly'}>${esc(ui.memText)}</textarea>
    <div class="ins-act">${acts}</div>`;
}

/** A repository's notes: the CLAUDE.md PR, and the skill PR when they hold saved lessons (ui/skillPr.ts). */
function promoteBtns(repo: string) {
  const skill = repoLessons(ui.memText).length
    ? `<button class="btn btn-icon" data-action="mem-skill" data-id="${esc(repo)}" aria-label="${t('mem.skill')}" data-tip="${t('mem.skill')}">${sym('s-bolt')}</button>`
    : '';
  return `${skill}<button class="btn" data-action="mem-promote" data-id="${esc(repo)}" data-tip="${t('mem.promoteHint')}">${t('mem.promote')}</button>`;
}
