// The right sidebar's icon rail in the chat (T-0229, shared/insRail.ts): one button an item, in groups, and the
// panel's own button at its foot. Drawn with the right sidebar; the tooltip and the label name each button.

import type { Key } from '../../shared/i18n';
import { RAIL_GROUPS } from '../../shared/insRail';
import { PAGE, pagesFor } from '../../shared/paging';
import { seenUpTo, unseenCount } from '../../shared/unseen';
import { $, type InsTab, S, readStored, shownOf, sym, t, ui } from './core';

export const RAIL_ICON: Record<InsTab, string> = { inbox: 's-bell', memo: 's-pencil', mark: 's-mark', files: 's-doc', script: 's-term' };
export const RAIL_LABEL: Record<InsTab, Key> = { inbox: 'ins.tabInbox', memo: 'ins.tabMemo', mark: 'ins.tabMarks', files: 'ins.tabFiles', script: 'ins.tabScript' };

/** The results the user has had on screen, by the time of the newest one (shared/unseen.ts). */
const SEEN_KEY = 'oma.resultsSeen';
let seen = readStored(SEEN_KEY);
/** The count the bell shows. */
let drawn = 0;

/** The results not seen yet. With the inbox on screen they are seen now, so there are none. */
function newResults(): number {
  const list = S?.results ?? [];
  const n = unseenCount(list, seen);
  // What opens has them all: the list shows as many pages as they take.
  if (n) ui.pages.set('results', pagesFor(n - 1, shownOf('results', PAGE.results), PAGE.results));
  const onScreen = ui.view === 'chat' && ui.insTab === 'inbox' && !ui.insMin && !ui.settingsShown && !document.hidden;
  if (!S || (!onScreen && seen !== null)) return n;
  const now = seenUpTo(list, seen);
  if (now !== seen) {
    seen = now;
    try { localStorage.setItem(SEEN_KEY, now); } catch { /* not kept */ }
  }
  return 0;
}

export function renderRail() {
  const box = $('#ins-rail-tabs');
  const n = drawn = newResults();
  const item = (v: InsTab) => {
    const label = t(RAIL_LABEL[v]);
    const on = ui.insTab === v;
    // The decisions that wait are in the tray and on the left sidebar; the inbox counts what is new in it (T-0644).
    const count = v === 'inbox' && n ? `<span class="count" id="tab-count" aria-hidden="true">${n}</span>` : '';
    return `<button type="button" class="rail-btn" role="tab" id="ins-tab-${v}" aria-controls="ins-panel" data-action="ins-tab" data-v="${v}" data-tip="${label}" aria-label="${count ? `${label} ${n}` : label}" aria-selected="${on}" tabindex="${on ? 0 : -1}">${sym(RAIL_ICON[v])}${count}</button>`;
  };
  const was = document.activeElement instanceof HTMLElement && box.contains(document.activeElement) ? document.activeElement.dataset.v : null;
  box.innerHTML = RAIL_GROUPS.map((g) => g.map(item).join('')).join('<span class="rail-sep" aria-hidden="true"></span>');
  if (was && !box.contains(document.activeElement)) document.getElementById(`ins-tab-${was}`)?.focus();
}

/** The panel was opened or put away, Settings closed, or the window came back: the inbox may be on screen now. */
export function syncBell() {
  if (S && newResults() !== drawn) renderRail();
}
