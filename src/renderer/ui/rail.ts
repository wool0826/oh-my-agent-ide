// The right sidebar's icon rail in the chat (T-0229, shared/insRail.ts): one button an item, in groups, and the
// panel's own button at its foot. Drawn with the right sidebar; the tooltip and the label name each button.

import type { Key } from '../../shared/i18n';
import { RAIL_GROUPS } from '../../shared/insRail';
import { $, type InsTab, sym, t, ui } from './core';

export const RAIL_ICON: Record<InsTab, string> = { results: 's-check', answers: 's-bolt', memo: 's-pencil', mark: 's-mark', files: 's-doc', prompt: 's-sparkle', script: 's-term', auto: 's-refresh' };
export const RAIL_LABEL: Record<InsTab, Key> = { results: 'ins.tabResults', answers: 'ins.tabAnswers', memo: 'ins.tabMemo', mark: 'ins.tabMarks', files: 'ins.tabFiles', prompt: 'prompt.tab', script: 'ins.tabScript', auto: 'ins.tabAuto' };

export function renderRail() {
  const box = $('#ins-rail-tabs');
  const item = (v: InsTab) => {
    const label = t(RAIL_LABEL[v]);
    const on = ui.insTab === v;
    return `<button type="button" class="rail-btn" role="tab" id="ins-tab-${v}" aria-controls="ins-panel" data-action="ins-tab" data-v="${v}" data-tip="${label}" aria-label="${label}" aria-selected="${on}" tabindex="${on ? 0 : -1}">${sym(RAIL_ICON[v])}</button>`;
  };
  const was = document.activeElement instanceof HTMLElement && box.contains(document.activeElement) ? document.activeElement.dataset.v : null;
  box.innerHTML = RAIL_GROUPS.map((g) => g.map(item).join('')).join('<span class="rail-sep" aria-hidden="true"></span>');
  if (was && !box.contains(document.activeElement)) document.getElementById(`ins-tab-${was}`)?.focus();
}
