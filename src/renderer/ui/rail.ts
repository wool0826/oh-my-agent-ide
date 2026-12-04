// The right sidebar's icon rail in the chat (T-0229, shared/insRail.ts): one button an item, in groups, and the
// panel's own button at its foot. Drawn with the right sidebar; the tooltip and the label name each button.

import type { Key } from '../../shared/i18n';
import { RAIL_GROUPS } from '../../shared/insRail';
import { $, type InsTab, S, sym, t, ui } from './core';

export const RAIL_ICON: Record<InsTab, string> = { tasks: 's-cpu', results: 's-check', events: 'e-stack', answers: 's-bolt', memo: 's-pencil', mark: 's-mark', files: 's-doc', prompt: 's-sparkle', script: 's-term', auto: 's-refresh' };
export const RAIL_LABEL: Record<InsTab, Key> = { tasks: 'ins.tabTasks', results: 'ins.tabResults', events: 'ins.tabEvents', answers: 'ins.tabAnswers', memo: 'ins.tabMemo', mark: 'ins.tabMarks', files: 'ins.tabFiles', prompt: 'prompt.tab', script: 'ins.tabScript', auto: 'ins.tabAuto' };

export function renderRail() {
  const box = $('#ins-rail-tabs');
  const n = S?.decisions.filter((d) => d.status === 'pending').length ?? 0;
  const item = (v: InsTab) => {
    const label = t(RAIL_LABEL[v]);
    const on = ui.insTab === v;
    // The tasks count the decisions waiting, so one is seen with the panel put away too.
    const count = v === 'tasks' && n ? `<span class="count" id="tab-count" aria-hidden="true">${n}</span>` : '';
    return `<button type="button" class="rail-btn" role="tab" id="ins-tab-${v}" aria-controls="ins-panel" data-action="ins-tab" data-v="${v}" data-tip="${label}" aria-label="${count ? `${label} ${n}` : label}" aria-selected="${on}" tabindex="${on ? 0 : -1}">${sym(RAIL_ICON[v])}${count}</button>`;
  };
  const was = document.activeElement instanceof HTMLElement && box.contains(document.activeElement) ? document.activeElement.dataset.v : null;
  box.innerHTML = RAIL_GROUPS.map((g) => g.map(item).join('')).join('<span class="rail-sep" aria-hidden="true"></span>');
  if (was && !box.contains(document.activeElement)) document.getElementById(`ins-tab-${was}`)?.focus();
}
